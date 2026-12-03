// Loja ✦ com dinheiro de verdade, pelo Stripe Checkout (página de pagamento hospedada pelo Stripe).
// Sem SDK: duas chamadas à API REST. Sem webhook: o jogo confere a sessão no Stripe quando o jogador
// volta do pagamento e sempre que entra com o personagem (POST /api/premium/claim).
//
// Configuração (variáveis de ambiente do serviço):
//   STRIPE_SECRET_KEY  chave secreta ou restrita (sk_/rk_, test ou live). Sem ela a loja
//                      mostra "em breve" e nada é cobrado.
//   PUBLIC_URL         endereço público do jogo, para a volta do pagamento (ex.: https://rockvita.com.br).
import { randomUUID } from 'node:crypto';
import { PREMIUM_PACKS, WALLET_PACKS, brl, parsePlayerState, premiumPack, walletPack } from '@vida-musical/shared';
import type { Market } from './market';
import { allowGains } from './guard';
import { transaction, type Db } from './db';
import { GameError } from './game';

const STRIPE = 'https://api.stripe.com/v1';
/** Sessões abertas há mais que isso não são mais conferidas (o Checkout expira em 24 h). */
const CLAIM_WINDOW_MS = 48 * 3_600_000;

interface PurchaseRow { id: string; session_id: string; coins: number; created_at: number; kind: string }

export class Premium {
  constructor(private readonly db: Db, private readonly key = process.env.STRIPE_SECRET_KEY ?? '', private readonly market?: Market) {
    db.exec(`
      -- Uma linha por Checkout aberto. status: open | credited | expired.
      CREATE TABLE IF NOT EXISTS purchases (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL UNIQUE,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        pack TEXT NOT NULL,
        coins INTEGER NOT NULL,
        amount_cents INTEGER NOT NULL,
        status TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        credited_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS purchases_player ON purchases (player_id, status);
    `);
    // kind: especial (pacote de ✦) | saldo (recarga do Saldo RockVita, em centavos, para o mercado).
    const cols = db.prepare('PRAGMA table_info(purchases)').all() as unknown as { name: string }[];
    if (!cols.some((c) => c.name === 'kind')) db.exec("ALTER TABLE purchases ADD COLUMN kind TEXT NOT NULL DEFAULT 'especial'");
  }

  /** Chave secreta (sk_) ou restrita (rk_) com permissão de escrita em Checkout Sessions. */
  get enabled(): boolean { return /^(sk|rk)_(test|live)_/.test(this.key); }

  private async stripe(method: 'GET' | 'POST', path: string, form?: Record<string, string>): Promise<Record<string, unknown>> {
    let res: Response;
    try {
      res = await fetch(STRIPE + path, {
        method,
        headers: { authorization: `Bearer ${this.key}`, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
        body: form ? new URLSearchParams(form).toString() : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new GameError(502, 'O pagamento está fora do ar agora. Tente em alguns minutos.');
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      console.warn('Stripe', res.status, (data.error as { message?: string } | undefined)?.message);
      throw new GameError(502, 'Não foi possível falar com o pagamento. Tente de novo.');
    }
    return data;
  }

  /** Abre o Checkout de um pacote para o personagem e devolve o endereço da página de pagamento. */
  async checkout(player: string, packId: unknown, origin: string): Promise<{ url: string }> {
    if (!this.enabled) throw new GameError(503, 'A loja ✦ abre em breve.');
    // Pacote de ✦ ou recarga do Saldo RockVita (mercado).
    const special = premiumPack(packId);
    const wallet = special ? undefined : walletPack(packId);
    if (!special && !wallet) throw new GameError(400, 'Pacote inválido.');
    if (wallet && !this.market) throw new GameError(503, 'O mercado abre em breve.');
    const pack = special
      ? { id: special.id, priceCents: special.priceCents, coins: special.coins, kind: 'especial', name: `RockVita · ${special.name} (✦ ${special.coins})`, about: `${special.coins} moedas especiais para usar no jogo.` }
      : { id: wallet!.id, priceCents: wallet!.cents, coins: wallet!.cents, kind: 'saldo', name: `RockVita · Saldo de ${brl(wallet!.cents)}`, about: 'Saldo para o mercado de itens raros. Não pode ser sacado; só é usado dentro do jogo.' };
    // Limite simples: no máximo 10 pagamentos em aberto por personagem na última hora.
    const recent = this.db.prepare("SELECT COUNT(*) AS n FROM purchases WHERE player_id = ? AND status = 'open' AND created_at > ?")
      .get(player, Date.now() - 3_600_000) as unknown as { n: number };
    if (recent.n >= 10) throw new GameError(429, 'Muitos pagamentos em aberto. Termine um deles ou espere um pouco.');
    const base = (process.env.PUBLIC_URL || origin).replace(/\/+$/, '');
    const session = await this.stripe('POST', '/checkout/sessions', {
      mode: 'payment',
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'brl',
      'line_items[0][price_data][unit_amount]': String(pack.priceCents),
      'line_items[0][price_data][product_data][name]': pack.name,
      'line_items[0][price_data][product_data][description]': pack.about,
      client_reference_id: player,
      'metadata[player]': player,
      'metadata[pack]': pack.id,
      'metadata[coins]': String(pack.coins),
      'metadata[kind]': pack.kind,
      locale: 'pt-BR',
      success_url: `${base}/?compra=ok`,
      cancel_url: `${base}/?compra=cancelada`,
    });
    const id = String(session.id ?? ''), url = String(session.url ?? '');
    if (!id || !url) throw new GameError(502, 'Não foi possível abrir o pagamento.');
    this.db.prepare(`INSERT INTO purchases (id, session_id, player_id, pack, coins, amount_cents, status, created_at, kind)
      VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)`).run(randomUUID(), id, player, pack.id, pack.coins, pack.priceCents, Date.now(), pack.kind);
    return { url };
  }

  /**
   * Confere no Stripe os pagamentos em aberto do personagem. Os pagos viram ✦: somados no progresso
   * salvo (uma vez só: a troca de status é condicional) e devolvidos ao aparelho para somar na cópia dele.
   */
  async claim(player: string): Promise<{ coins: number; walletCents: number }> {
    if (!this.enabled) return { coins: 0, walletCents: 0 };
    const open = this.db.prepare("SELECT id, session_id, coins, created_at, kind FROM purchases WHERE player_id = ? AND status = 'open'")
      .all(player) as unknown as PurchaseRow[];
    let coins = 0;
    let walletCents = 0;
    for (const row of open) {
      if (Date.now() - row.created_at > CLAIM_WINDOW_MS) {
        this.db.prepare("UPDATE purchases SET status = 'expired' WHERE id = ? AND status = 'open'").run(row.id);
        continue;
      }
      const s = await this.stripe('GET', `/checkout/sessions/${encodeURIComponent(row.session_id)}`).catch(() => null);
      if (!s) continue;
      if (s.status === 'expired') { this.db.prepare("UPDATE purchases SET status = 'expired' WHERE id = ? AND status = 'open'").run(row.id); continue; }
      if (s.payment_status !== 'paid' || s.client_reference_id !== player) continue;
      if (row.kind === 'saldo') {
        // Recarga do Saldo RockVita: vai para a carteira da conta (uma vez só).
        walletCents += transaction(this.db, () => {
          const changed = this.db.prepare("UPDATE purchases SET status = 'credited', credited_at = ? WHERE id = ? AND status = 'open'").run(Date.now(), row.id);
          if (!changed.changes || !this.market) return 0;
          this.market.creditInTx(this.market.accountOf(player), row.coins, `Recarga de saldo ${brl(row.coins)}`, row.id);
          return row.coins;
        });
        continue;
      }
      coins += transaction(this.db, () => {
        const changed = this.db.prepare("UPDATE purchases SET status = 'credited', credited_at = ? WHERE id = ? AND status = 'open'").run(Date.now(), row.id);
        if (!changed.changes) return 0;
        const p = this.db.prepare('SELECT progress FROM players WHERE id = ?').get(player) as unknown as { progress: string | null } | undefined;
        let raw: unknown = null;
        try { raw = p?.progress ? JSON.parse(p.progress) : null; } catch { raw = null; }
        const progress = parsePlayerState(raw);
        progress.especial += row.coins;
        this.db.prepare('UPDATE players SET progress = ? WHERE id = ?').run(JSON.stringify(progress), player);
        allowGains(this.db, player, { especial: row.coins });
        return row.coins;
      });
    }
    return { coins, walletCents };
  }

  info(): { enabled: boolean; packs: typeof PREMIUM_PACKS; walletPacks: typeof WALLET_PACKS } { return { enabled: this.enabled, packs: PREMIUM_PACKS, walletPacks: WALLET_PACKS }; }
}
