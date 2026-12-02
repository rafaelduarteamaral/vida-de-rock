// Mercado da comunidade: Saldo RockVita (reais, não sacável), inventário de itens raros numerados,
// anúncios, compras entre jogadores e drops. Tudo por CONTA (como na Steam): o item serve para
// qualquer personagem da conta. O servidor é a única fonte de verdade de saldo e inventário.
import { randomUUID } from 'node:crypto';
import {
  MARKET, RARE_ITEMS, RARITIES, parsePlayerState, rareItem, sellerGets,
  type MarketEntry, type MarketListing, type MarketMe, type MarketSale, type OwnedRare, type RareItemDef,
} from '@vida-musical/shared';
import { transaction, type Db } from './db';
import { GameError } from './game';

interface ItemRow { id: string; def: string; serial: number; owner: string }
interface ListingRow { id: string; item_id: string; seller: string; price_cents: number; created_at: number; def: string; serial: number }

export class Market {
  constructor(private readonly db: Db, private readonly now: () => number = Date.now, private readonly random: () => number = Math.random) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS wallets (account_id TEXT PRIMARY KEY, cents INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS wallet_tx (
        id TEXT PRIMARY KEY, account_id TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, ref TEXT, created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS wallet_tx_account ON wallet_tx (account_id, created_at);
      -- Cada item raro existe uma vez, com número de série dentro da tiragem.
      CREATE TABLE IF NOT EXISTS rare_items (
        id TEXT PRIMARY KEY, def TEXT NOT NULL, serial INTEGER NOT NULL, owner TEXT NOT NULL, origin TEXT NOT NULL, created_at INTEGER NOT NULL,
        UNIQUE (def, serial)
      );
      CREATE INDEX IF NOT EXISTS rare_items_owner ON rare_items (owner);
      -- status: open | sold | cancelled.
      CREATE TABLE IF NOT EXISTS market_listings (
        id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES rare_items(id), seller TEXT NOT NULL, price_cents INTEGER NOT NULL,
        status TEXT NOT NULL, buyer TEXT, created_at INTEGER NOT NULL, sold_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS market_listings_open ON market_listings (status, price_cents);
      CREATE TABLE IF NOT EXISTS market_drops (account_id TEXT PRIMARY KEY, last_at INTEGER NOT NULL);
    `);
  }

  // ---------------------------------------------------------------- contas e saldo

  /** Conta do personagem (o mercado é por conta). */
  accountOf(player: string): string {
    const r = this.db.prepare('SELECT account_id FROM players WHERE id = ?').get(player) as unknown as { account_id: string | null } | undefined;
    if (!r?.account_id) throw new GameError(403, 'Crie uma conta para usar o mercado.');
    return r.account_id;
  }

  balance(account: string): number {
    const r = this.db.prepare('SELECT cents FROM wallets WHERE account_id = ?').get(account) as unknown as { cents: number } | undefined;
    return r?.cents ?? 0;
  }

  /** Movimenta o saldo (dentro de uma transação de quem chama). */
  private move(account: string, delta: number, reason: string, ref: string | null): void {
    if (delta < 0 && this.balance(account) + delta < 0) throw new GameError(402, 'Saldo RockVita insuficiente.');
    this.db.prepare('INSERT INTO wallets (account_id, cents) VALUES (?, ?) ON CONFLICT(account_id) DO UPDATE SET cents = cents + excluded.cents').run(account, delta);
    this.db.prepare('INSERT INTO wallet_tx (id, account_id, delta, reason, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(randomUUID(), account, delta, reason.slice(0, 120), ref, this.now());
  }

  /** Recarga paga pelo Stripe, dentro da transação de quem chama (a loja, ao confirmar o pagamento). */
  creditInTx(account: string, cents: number, reason: string, ref: string): void {
    this.move(account, cents, reason, ref);
  }

  // ---------------------------------------------------------------- itens

  private minted(def: string): number {
    const r = this.db.prepare('SELECT COUNT(*) AS n FROM rare_items WHERE def = ?').get(def) as unknown as { n: number };
    return r.n;
  }

  /** Cria um item novo (se a tiragem ainda permite) para a conta. */
  private mint(def: RareItemDef, account: string, origin: string): OwnedRare | null {
    const n = this.minted(def.id);
    if (n >= def.supply) return null;
    const id = randomUUID();
    this.db.prepare('INSERT INTO rare_items (id, def, serial, owner, origin, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, def.id, n + 1, account, origin, this.now());
    return { id, def: def.id, serial: n + 1 };
  }

  /** Sorteia um raro pela raridade (só entre os que ainda têm tiragem). */
  private rollDef(): RareItemDef | null {
    const open = RARE_ITEMS.filter((d) => this.minted(d.id) < d.supply);
    if (!open.length) return null;
    const total = open.reduce((s, d) => s + RARITIES[d.rarity].weight / RARE_ITEMS.filter((x) => x.rarity === d.rarity).length, 0);
    let pick = this.random() * total;
    for (const d of open) {
      pick -= RARITIES[d.rarity].weight / RARE_ITEMS.filter((x) => x.rarity === d.rarity).length;
      if (pick <= 0) return d;
    }
    return open[open.length - 1]!;
  }

  private levelOf(player: string): number {
    const r = this.db.prepare('SELECT progress FROM players WHERE id = ?').get(player) as unknown as { progress: string | null } | undefined;
    let raw: unknown = null;
    try { raw = r?.progress ? JSON.parse(r.progress) : null; } catch { raw = null; }
    return parsePlayerState(raw).nivel;
  }

  private nextDrop(account: string): number | null {
    const r = this.db.prepare('SELECT last_at FROM market_drops WHERE account_id = ?').get(account) as unknown as { last_at: number } | undefined;
    return r ? r.last_at + MARKET.dropEveryMs : null;
  }

  /** Drop semanal grátis (jogando): uma vez por semana por conta, com personagem a partir do nível mínimo. */
  claimDrop(player: string): OwnedRare | null {
    const account = this.accountOf(player);
    if (this.levelOf(player) < MARKET.dropMinLevel) throw new GameError(403, `O drop semanal libera no nível ${MARKET.dropMinLevel}.`);
    const next = this.nextDrop(account);
    if (next && next > this.now()) throw new GameError(409, 'Você já pegou o drop desta semana.');
    return transaction(this.db, () => {
      this.db.prepare('INSERT INTO market_drops (account_id, last_at) VALUES (?, ?) ON CONFLICT(account_id) DO UPDATE SET last_at = excluded.last_at').run(account, this.now());
      const def = this.rollDef();
      return def ? this.mint(def, account, 'drop-semanal') : null;
    });
  }

  /** Chance de drop ao subir ao palco num show público (chamado depois do perform). */
  showDrop(player: string): OwnedRare | null {
    if (this.random() >= MARKET.showDropChance) return null;
    const account = this.accountOf(player);
    return transaction(this.db, () => { const def = this.rollDef(); return def ? this.mint(def, account, 'show') : null; });
  }

  // ---------------------------------------------------------------- mercado

  private listingRows(where: string, ...args: (string | number)[]): ListingRow[] {
    return this.db.prepare(`SELECT l.id, l.item_id, l.seller, l.price_cents, l.created_at, i.def, i.serial FROM market_listings l
      JOIN rare_items i ON i.id = l.item_id WHERE ${where}`).all(...args) as unknown as ListingRow[];
  }

  private sellerName(account: string): string {
    const r = this.db.prepare('SELECT username FROM accounts WHERE id = ?').get(account) as unknown as { username: string } | undefined;
    return r?.username ?? 'Alguém';
  }

  private toListing(r: ListingRow, account: string | null): MarketListing {
    return { id: r.id, itemId: r.item_id, def: r.def, serial: r.serial, priceCents: r.price_cents, seller: this.sellerName(r.seller), createdAt: r.created_at, ...(r.seller === account ? { mine: true } : {}) };
  }

  /** Vitrine: cada raro com tiragem, quantos à venda, o menor preço e a última venda. */
  catalog(): MarketEntry[] {
    return RARE_ITEMS.map((d) => {
      const open = this.db.prepare(`SELECT COUNT(*) AS n, MIN(l.price_cents) AS low FROM market_listings l JOIN rare_items i ON i.id = l.item_id
        WHERE l.status = 'open' AND i.def = ?`).get(d.id) as unknown as { n: number; low: number | null };
      const last = this.db.prepare(`SELECT l.price_cents AS p FROM market_listings l JOIN rare_items i ON i.id = l.item_id
        WHERE l.status = 'sold' AND i.def = ? ORDER BY l.sold_at DESC LIMIT 1`).get(d.id) as unknown as { p: number } | undefined;
      return { def: d.id, minted: this.minted(d.id), listings: open.n, lowestCents: open.low, lastSaleCents: last?.p ?? null };
    });
  }

  /** Anúncios abertos de um item (mais baratos primeiro) e o histórico de vendas. */
  item(player: string, defId: unknown): { listings: MarketListing[]; sales: MarketSale[] } {
    const def = rareItem(defId);
    if (!def) throw new GameError(404, 'Item desconhecido.');
    const account = this.accountOf(player);
    const listings = this.listingRows("l.status = 'open' AND i.def = ? ORDER BY l.price_cents, l.created_at LIMIT 30", def.id).map((r) => this.toListing(r, account));
    const sales = (this.db.prepare(`SELECT l.price_cents AS p, l.sold_at AS at FROM market_listings l JOIN rare_items i ON i.id = l.item_id
      WHERE l.status = 'sold' AND i.def = ? ORDER BY l.sold_at DESC LIMIT 40`).all(def.id) as unknown as { p: number; at: number }[])
      .map((s) => ({ priceCents: s.p, at: s.at })).reverse();
    return { listings, sales };
  }

  /** Saldo, inventário, meus anúncios, extrato e o drop semanal. */
  me(player: string): MarketMe {
    const account = this.accountOf(player);
    const items = (this.db.prepare('SELECT id, def, serial, owner FROM rare_items WHERE owner = ? ORDER BY created_at').all(account) as unknown as ItemRow[]);
    const listed = new Map(this.listingRows("l.status = 'open' AND l.seller = ?", account).map((l) => [l.item_id, l.id]));
    const listings = this.listingRows("l.status = 'open' AND l.seller = ? ORDER BY l.created_at DESC", account).map((r) => this.toListing(r, account));
    const history = (this.db.prepare('SELECT delta, reason, created_at AS at FROM wallet_tx WHERE account_id = ? ORDER BY created_at DESC LIMIT 20').all(account) as unknown as { delta: number; reason: string; at: number }[]);
    const next = this.nextDrop(account);
    return {
      walletCents: this.balance(account),
      items: items.map((i) => ({ id: i.id, def: i.def, serial: i.serial, ...(listed.has(i.id) ? { listed: listed.get(i.id)! } : {}) })),
      listings, history,
      nextDropAt: next,
      canDrop: (!next || next <= this.now()) && this.levelOf(player) >= MARKET.dropMinLevel,
    };
  }

  /** Anuncia um item do inventário por um preço em centavos. */
  list(player: string, itemId: unknown, priceRaw: unknown): MarketListing {
    const account = this.accountOf(player);
    const price = Math.round(Number(priceRaw));
    if (!(price >= MARKET.minCents && price <= MARKET.maxCents)) throw new GameError(400, `Preço entre R$ ${(MARKET.minCents / 100).toFixed(2)} e R$ ${(MARKET.maxCents / 100).toFixed(2)}.`);
    return transaction(this.db, () => {
      const item = this.db.prepare('SELECT id, def, serial, owner FROM rare_items WHERE id = ?').get(String(itemId)) as unknown as ItemRow | undefined;
      if (!item || item.owner !== account) throw new GameError(404, 'Esse item não é seu.');
      if (this.db.prepare("SELECT 1 FROM market_listings WHERE item_id = ? AND status = 'open'").get(item.id)) throw new GameError(409, 'Esse item já está à venda.');
      const n = this.db.prepare("SELECT COUNT(*) AS n FROM market_listings WHERE seller = ? AND status = 'open'").get(account) as unknown as { n: number };
      if (n.n >= MARKET.maxListings) throw new GameError(409, `Até ${MARKET.maxListings} anúncios ao mesmo tempo.`);
      const id = randomUUID();
      this.db.prepare("INSERT INTO market_listings (id, item_id, seller, price_cents, status, created_at) VALUES (?, ?, ?, ?, 'open', ?)").run(id, item.id, account, price, this.now());
      return this.toListing({ id, item_id: item.id, seller: account, price_cents: price, created_at: this.now(), def: item.def, serial: item.serial }, account);
    });
  }

  cancel(player: string, listingId: unknown): void {
    const account = this.accountOf(player);
    const r = this.db.prepare("UPDATE market_listings SET status = 'cancelled' WHERE id = ? AND seller = ? AND status = 'open'").run(String(listingId), account);
    if (!r.changes) throw new GameError(404, 'Anúncio não encontrado.');
  }

  /** Compra: debita o comprador, paga o vendedor (menos a taxa) e passa o item, tudo de uma vez. */
  buy(player: string, listingId: unknown): OwnedRare {
    const account = this.accountOf(player);
    return transaction(this.db, () => {
      const l = this.listingRows("l.id = ? AND l.status = 'open'", String(listingId))[0];
      if (!l) throw new GameError(404, 'Esse anúncio já foi vendido ou cancelado.');
      if (l.seller === account) throw new GameError(409, 'Esse anúncio é seu.');
      const def = rareItem(l.def)!;
      const label = `${def.name} #${l.serial}`;
      this.move(account, -l.price_cents, `Compra: ${label}`, l.id);
      this.move(l.seller, sellerGets(l.price_cents), `Venda: ${label}`, l.id);
      this.db.prepare("UPDATE market_listings SET status = 'sold', buyer = ?, sold_at = ? WHERE id = ?").run(account, this.now(), l.id);
      this.db.prepare('UPDATE rare_items SET owner = ? WHERE id = ?').run(account, l.item_id);
      return { id: l.item_id, def: l.def, serial: l.serial };
    });
  }
}
