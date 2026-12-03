// RockVita VIP: assinatura mensal pelo Stripe Checkout (modo assinatura). Sem SDK e sem webhook, como a
// loja ✦: o jogo confere a sessão e a assinatura no Stripe quando o jogador volta do pagamento e, de
// tempos em tempos, quando o período pago acaba (renovação ou cancelamento). Cancelar e trocar o cartão
// é pelo portal do cliente do Stripe.
//
// Com o navegador fechado o personagem do VIP "continua jogando": cada pedido da conta marca a hora em
// que ela foi vista; um intervalo sem nenhum pedido (VIP.awayMinMinutes ou mais) vira ausência, paga na
// próxima conferência da caixa de entrada (awayEarnings), para o personagem que estiver em jogo.
import { VIP, awayEarnings, awayMessage, parsePlayerState, type VipStatus } from '@vida-musical/shared';
import type { Db } from './db';
import { GameError } from './game';

const STRIPE = 'https://api.stripe.com/v1';
/** De quanto em quanto tempo a assinatura é conferida de novo no Stripe, no máximo. */
const RECHECK_MS = 10 * 60_000;
/** Status do Stripe que ainda valem como VIP (past_due: o cartão falhou e o Stripe está tentando de novo). */
const ACTIVE = new Set(['active', 'trialing', 'past_due']);
/** Pedidos da conta mais próximos que isso não regravam a hora em que ela foi vista. */
const TOUCH_MS = 60_000;

type StripeCall = (method: 'GET' | 'POST', path: string, form?: Record<string, string>) => Promise<Record<string, unknown>>;
type Credit = (player: string, delta: { dinheiro: number; xp: number }, message: string) => void;

interface SubRow {
  account_id: string; session_id: string | null; customer_id: string | null; subscription_id: string | null;
  until: number; renews: number; checked_at: number;
}

export class Vip {
  private readonly touched = new Map<string, number>();
  private readonly call: StripeCall;

  constructor(
    private readonly db: Db,
    private readonly key = process.env.STRIPE_SECRET_KEY ?? '',
    private readonly credit: Credit = () => undefined,
    private readonly now: () => number = Date.now,
    stripe?: StripeCall,
  ) {
    db.exec(`
      -- Uma linha por conta que já abriu o pagamento do VIP. until: até quando vale (ms).
      CREATE TABLE IF NOT EXISTS vip_subs (
        account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
        session_id TEXT,
        customer_id TEXT,
        subscription_id TEXT,
        until INTEGER NOT NULL DEFAULT 0,
        renews INTEGER NOT NULL DEFAULT 0,
        checked_at INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      -- Quando a conta foi vista pela última vez e quanto tempo de ausência (como VIP) ainda não foi pago.
      CREATE TABLE IF NOT EXISTS vip_seen (
        account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
        last_seen INTEGER NOT NULL,
        away_ms INTEGER NOT NULL DEFAULT 0
      );
    `);
    this.call = stripe ?? ((m, p, f) => this.stripe(m, p, f));
  }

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
      console.warn('Stripe (VIP)', res.status, (data.error as { message?: string } | undefined)?.message);
      throw new GameError(502, 'Não foi possível falar com o pagamento. Tente de novo.');
    }
    return data;
  }

  private row(account: string): SubRow | undefined {
    return this.db.prepare('SELECT account_id, session_id, customer_id, subscription_id, until, renews, checked_at FROM vip_subs WHERE account_id = ?')
      .get(account) as unknown as SubRow | undefined;
  }

  private accountOfPlayer(player: string): string | null {
    const r = this.db.prepare('SELECT account_id FROM players WHERE id = ?').get(player) as unknown as { account_id: string | null } | undefined;
    return r?.account_id ?? null;
  }

  /** VIP agora (pelo que está salvo; quem confere o Stripe é refresh). */
  isActive(account: string, at = this.now()): boolean { return (this.row(account)?.until ?? 0) > at; }

  status(account: string): VipStatus {
    const r = this.row(account);
    const now = this.now();
    return { enabled: this.enabled, active: (r?.until ?? 0) > now, until: r?.until ?? 0, renews: Boolean(r?.renews) && (r?.until ?? 0) > now, priceCents: VIP.priceCents };
  }

  /** Abre o pagamento da assinatura e devolve o endereço do Stripe Checkout. */
  async checkout(account: string, origin: string): Promise<{ url: string }> {
    if (!this.enabled) throw new GameError(503, 'O VIP abre em breve.');
    await this.refresh(account).catch(() => undefined);
    const r = this.row(account);
    if (r && r.until > this.now() && r.renews) throw new GameError(409, 'Você já é VIP. Para mudar o cartão ou cancelar, use "Gerenciar assinatura".');
    const base = (process.env.PUBLIC_URL || origin).replace(/\/+$/, '');
    const form: Record<string, string> = {
      mode: 'subscription',
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'brl',
      'line_items[0][price_data][unit_amount]': String(VIP.priceCents),
      'line_items[0][price_data][recurring][interval]': 'month',
      'line_items[0][price_data][product_data][name]': VIP.name,
      client_reference_id: account,
      'metadata[account]': account,
      'metadata[kind]': 'vip',
      'subscription_data[metadata][account]': account,
      'subscription_data[metadata][kind]': 'vip',
      locale: 'pt-BR',
      success_url: `${base}/?vip=ok`,
      cancel_url: `${base}/?vip=cancelado`,
    };
    if (r?.customer_id) form.customer = r.customer_id;
    const session = await this.call('POST', '/checkout/sessions', form);
    const id = String(session.id ?? ''), url = String(session.url ?? '');
    if (!id || !url) throw new GameError(502, 'Não foi possível abrir o pagamento.');
    this.db.prepare(`INSERT INTO vip_subs (account_id, session_id, created_at) VALUES (?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET session_id = excluded.session_id`).run(account, id, this.now());
    return { url };
  }

  /**
   * Confere no Stripe: o pagamento aberto (vira assinatura) e a assinatura (renovou? cancelou?).
   * `force` confere mesmo que a última conferência seja recente (volta do pagamento).
   */
  async refresh(account: string, force = false): Promise<VipStatus> {
    const r = this.row(account);
    if (!this.enabled || !r) return this.status(account);
    const now = this.now();
    if (!force && now - r.checked_at < RECHECK_MS) return this.status(account);
    // Pagamento aberto: se terminou, guarda a assinatura e o cliente.
    if (r.session_id) {
      const s = await this.call('GET', `/checkout/sessions/${encodeURIComponent(r.session_id)}`).catch(() => null);
      if (s && s.status === 'complete' && s.client_reference_id === account && typeof s.subscription === 'string') {
        this.db.prepare('UPDATE vip_subs SET subscription_id = ?, customer_id = ?, session_id = NULL WHERE account_id = ?')
          .run(s.subscription, typeof s.customer === 'string' ? s.customer : r.customer_id, account);
      } else if (s && s.status === 'expired') {
        this.db.prepare('UPDATE vip_subs SET session_id = NULL WHERE account_id = ?').run(account);
      }
    }
    const sub = this.row(account)?.subscription_id;
    // Só pergunta da assinatura quando precisa: na volta do pagamento ou quando o período pago acabou.
    if (sub && (force || r.until <= now || now - r.checked_at > 6 * 3_600_000)) {
      const s = await this.call('GET', `/subscriptions/${encodeURIComponent(sub)}`).catch(() => null);
      if (s) {
        const items = (s.items as { data?: { current_period_end?: number }[] } | undefined)?.data ?? [];
        const end = Number(s.current_period_end ?? items[0]?.current_period_end ?? 0) * 1000;
        const status = String(s.status ?? '');
        const active = ACTIVE.has(status);
        const until = active ? end : Math.min(end || now, now);
        const renews = active && !s.cancel_at_period_end && !s.cancel_at;
        this.db.prepare('UPDATE vip_subs SET until = ?, renews = ?, checked_at = ? WHERE account_id = ?').run(until, renews ? 1 : 0, now, account);
        return this.status(account);
      }
    }
    this.db.prepare('UPDATE vip_subs SET checked_at = ? WHERE account_id = ?').run(now, account);
    return this.status(account);
  }

  /** Portal do Stripe para trocar o cartão ou cancelar. */
  async portal(account: string, origin: string): Promise<{ url: string }> {
    if (!this.enabled) throw new GameError(503, 'O VIP abre em breve.');
    const customer = this.row(account)?.customer_id;
    if (!customer) throw new GameError(404, 'Você ainda não tem assinatura VIP.');
    const base = (process.env.PUBLIC_URL || origin).replace(/\/+$/, '');
    const s = await this.call('POST', '/billing_portal/sessions', { customer, return_url: `${base}/?vip=portal` });
    const url = String(s.url ?? '');
    if (!url) throw new GameError(502, 'Não foi possível abrir o portal da assinatura.');
    return { url };
  }

  // ---------------------------------------------------------------- jogo com o navegador fechado

  /** Cada pedido da conta: marca que ela foi vista; um intervalo longo sem pedidos (sendo VIP) vira ausência. */
  touch(account: string): void {
    const now = this.now();
    if (now - (this.touched.get(account) ?? 0) < TOUCH_MS) return;
    this.touched.set(account, now);
    const seen = this.db.prepare('SELECT last_seen FROM vip_seen WHERE account_id = ?').get(account) as unknown as { last_seen: number } | undefined;
    if (!seen) {
      this.db.prepare('INSERT INTO vip_seen (account_id, last_seen) VALUES (?, ?)').run(account, now);
      return;
    }
    const gap = now - seen.last_seen;
    // Só conta a parte da ausência em que a conta era VIP. Assinatura que renova conta inteira (o período
    // salvo pode ter vencido no meio da ausência; settleFor confere no Stripe antes de pagar).
    const sub = this.row(account);
    const vipUntil = sub?.renews && sub.subscription_id ? now : (sub?.until ?? 0);
    const paid = Math.max(0, Math.min(now, vipUntil) - seen.last_seen);
    const away = gap >= VIP.awayMinMinutes * 60_000 ? paid : 0;
    this.db.prepare('UPDATE vip_seen SET last_seen = ?, away_ms = away_ms + ? WHERE account_id = ?').run(now, away, account);
  }

  /** Paga a ausência acumulada para o personagem em jogo (pela caixa de entrada). Devolve o que foi pago. */
  settle(player: string): { dinheiro: number; xp: number } | null {
    const account = this.accountOfPlayer(player);
    if (!account) return null;
    const seen = this.db.prepare('SELECT away_ms FROM vip_seen WHERE account_id = ?').get(account) as unknown as { away_ms: number } | undefined;
    if (!seen?.away_ms) return null;
    this.db.prepare('UPDATE vip_seen SET away_ms = 0 WHERE account_id = ?').run(account);
    const p = this.db.prepare('SELECT progress FROM players WHERE id = ?').get(player) as unknown as { progress: string | null } | undefined;
    let raw: unknown = null;
    try { raw = p?.progress ? JSON.parse(p.progress) : null; } catch { raw = null; }
    const report = awayEarnings(seen.away_ms, parsePlayerState(raw).nivel);
    if (!report) return null;
    this.credit(player, { dinheiro: report.dinheiro, xp: report.xp }, awayMessage(report));
    return { dinheiro: report.dinheiro, xp: report.xp };
  }

  /** Atalho para a rota da caixa de entrada: confere o VIP no Stripe se o período acabou e paga a ausência. */
  async settleFor(player: string): Promise<void> {
    const account = this.accountOfPlayer(player);
    if (!account) return;
    const r = this.row(account);
    if (r && r.subscription_id && r.until <= this.now()) await this.refresh(account).catch(() => undefined);
    // Deixou de ser VIP (cancelou ou o cartão não passou): a ausência guardada não vale mais.
    if (!this.isActive(account)) { this.db.prepare('UPDATE vip_seen SET away_ms = 0 WHERE account_id = ?').run(account); return; }
    this.settle(player);
  }
}
