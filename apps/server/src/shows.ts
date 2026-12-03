// Shows públicos entre jogadores de verdade: agenda, ingressos, plateia ao vivo e o repasse da
// bilheteria. O progresso do personagem é guardado pelo aparelho; aqui o servidor confere o saldo
// salvo antes de cobrar, desconta dele e deixa os créditos dos outros jogadores numa caixa de entrada
// (earnings), entregue quando eles entram no jogo (claim): assim ninguém recebe nada duas vezes.
import { randomUUID } from 'node:crypto';
import {
  INSTRUMENTS, PUBLIC_SHOWS, SHOW_CATEGORIES, SHOW_VENUES, XP_GAINS, grantXp, parsePlayerState, showPhase,
  type EarningsClaim, type InstrumentId, type PlayerState, type PublicShow, type SetlistSong, type ShowCategory,
} from '@vida-musical/shared';
import { allowGains } from './guard';
import { transaction, type Db } from './db';
import { GameError } from './game';

interface ShowRow {
  id: string; performer_id: string; title: string; category: string; starts_at: number; price: number; vip_price: number;
  capacity: number; featured_until: number; status: string; performed: number; setlist: string; instrument: string; created_at: number;
  band: string | null;
}

/** Formação da banda guardada no show (quem estava na banda quando o show foi marcado). */
interface BandSnapshot { id: string; name: string; members: { id: string; name: string; instrument: InstrumentId }[] }

type Delta = Partial<Pick<EarningsClaim, 'xp' | 'dinheiro' | 'especial' | 'fama' | 'criatividade' | 'carisma'>>;

const INSTRUMENT_IDS = INSTRUMENTS.map(([id]) => id) as readonly string[];

export class Shows {
  /** Banda do artista (index.ts liga em bands.ts). */
  bandOf: (player: string) => BandSnapshot | null = () => null;

  constructor(private readonly db: Db, private readonly now: () => number = Date.now) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS public_shows (
        id TEXT PRIMARY KEY,
        performer_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        starts_at INTEGER NOT NULL,
        price INTEGER NOT NULL,
        vip_price INTEGER NOT NULL,
        capacity INTEGER NOT NULL,
        featured_until INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        performed INTEGER NOT NULL DEFAULT 0,
        setlist TEXT NOT NULL,
        instrument TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS public_shows_time ON public_shows (status, starts_at);
      CREATE TABLE IF NOT EXISTS tickets (
        show_id TEXT NOT NULL REFERENCES public_shows(id) ON DELETE CASCADE,
        buyer_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        paid INTEGER NOT NULL,
        attended INTEGER NOT NULL DEFAULT 0,
        cheers INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (show_id, buyer_id)
      );
      -- Caixa de entrada de créditos de cada personagem (bilheteria, inspiração, reembolsos).
      CREATE TABLE IF NOT EXISTS earnings (
        id TEXT PRIMARY KEY,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        delta TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        claimed_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS earnings_open ON earnings (player_id, claimed_at);
      -- Plateia dos shows de moradores (NPC), que não têm ingresso: só para dar a inspiração uma vez.
      CREATE TABLE IF NOT EXISTS npc_attendance (
        show_id TEXT NOT NULL, player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE, cheers INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (show_id, player_id)
      );
    `);
    const cols = db.prepare('PRAGMA table_info(public_shows)').all() as unknown as { name: string }[];
    if (!cols.some((c) => c.name === 'band')) db.exec('ALTER TABLE public_shows ADD COLUMN band TEXT');
  }

  private bandSnapshot(r: ShowRow): BandSnapshot | null {
    if (!r.band) return null;
    try { return JSON.parse(r.band) as BandSnapshot; } catch { return null; }
  }

  /** Quem recebe a bilheteria e a fama do show: a banda inteira ou só o artista. */
  private earners(r: ShowRow): string[] {
    const b = this.bandSnapshot(r);
    const ids = b?.members.map((m) => m.id).filter((id) => this.db.prepare('SELECT 1 FROM players WHERE id = ?').get(id)) ?? [];
    return ids.length ? ids : [r.performer_id];
  }

  // ---------------------------------------------------------------- progresso salvo

  private progress(player: string): PlayerState {
    const row = this.db.prepare('SELECT progress FROM players WHERE id = ?').get(player) as unknown as { progress: string | null } | undefined;
    if (!row) throw new GameError(404, 'Personagem não encontrado.');
    let raw: unknown = null;
    try { raw = row.progress ? JSON.parse(row.progress) : null; } catch { raw = null; }
    return parsePlayerState(raw);
  }

  private apply(player: string, delta: Delta): void {
    const p = this.progress(player);
    p.dinheiro = Math.max(0, p.dinheiro + (delta.dinheiro ?? 0));
    p.especial = Math.max(0, p.especial + (delta.especial ?? 0));
    for (const stat of ['fama', 'criatividade', 'carisma'] as const) p.stats[stat] = Math.max(0, Math.min(100, p.stats[stat] + (delta[stat] ?? 0)));
    grantXp(p, delta.xp ?? 0);
    this.db.prepare('UPDATE players SET progress = ? WHERE id = ?').run(JSON.stringify(p), player);
    // O aparelho soma o mesmo crédito no progresso dele: a trava de ganhos tem de deixar passar.
    allowGains(this.db, player, { dinheiro: delta.dinheiro, especial: delta.especial, fama: delta.fama, xp: delta.xp }, this.now());
  }

  /** Prêmio que vem de fora dos shows (convite de amigo): mesma caixa de entrada. */
  gift(player: string, delta: Delta, message: string): void { this.credit(player, delta, message); }

  /** Shows ao vivo agora destes artistas (aviso de "amigo fazendo show"). */
  liveBy(performers: string[]): { id: string; performerId: string; title: string }[] {
    if (!performers.length) return [];
    const now = this.now();
    const rows = this.db.prepare(`SELECT id, performer_id, title FROM public_shows WHERE status = 'scheduled' AND starts_at <= ? AND starts_at > ?
      AND performer_id IN (${performers.map(() => '?').join(',')})`).all(now, now - PUBLIC_SHOWS.liveMs, ...performers) as unknown as { id: string; performer_id: string; title: string }[];
    return rows.map((r) => ({ id: r.id, performerId: r.performer_id, title: r.title }));
  }

  private credit(player: string, delta: Delta, message: string): void {
    this.db.prepare('INSERT INTO earnings (id, player_id, delta, message, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(randomUUID(), player, JSON.stringify(delta), message.slice(0, 200), this.now());
  }

  private nameOf(player: string): string {
    const r = this.db.prepare('SELECT name FROM players WHERE id = ?').get(player) as unknown as { name: string } | undefined;
    return r?.name ?? 'Alguém';
  }

  /** Entrega os créditos pendentes: soma no progresso salvo e devolve o total para o aparelho somar no dele. */
  claim(player: string): EarningsClaim {
    const out: EarningsClaim = { xp: 0, dinheiro: 0, especial: 0, fama: 0, criatividade: 0, carisma: 0, messages: [] };
    transaction(this.db, () => {
      const rows = this.db.prepare('SELECT id, delta, message FROM earnings WHERE player_id = ? AND claimed_at IS NULL ORDER BY created_at LIMIT 200')
        .all(player) as unknown as { id: string; delta: string; message: string }[];
      if (!rows.length) return;
      for (const r of rows) {
        const d = JSON.parse(r.delta) as Delta;
        for (const k of ['xp', 'dinheiro', 'especial', 'fama', 'criatividade', 'carisma'] as const) out[k] += d[k] ?? 0;
        out.messages.push(r.message);
      }
      const mark = this.db.prepare('UPDATE earnings SET claimed_at = ? WHERE id = ?');
      for (const r of rows) mark.run(this.now(), r.id);
      this.apply(player, out);
    });
    out.fama = Math.round(out.fama * 100) / 100;
    out.messages = out.messages.slice(-12);
    return out;
  }

  // ---------------------------------------------------------------- agenda

  private toShow(r: ShowRow, viewer: string): PublicShow {
    const t = this.db.prepare('SELECT kind FROM tickets WHERE show_id = ? AND buyer_id = ?').get(r.id, viewer) as unknown as { kind: 'normal' | 'vip' } | undefined;
    const sold = this.db.prepare('SELECT COUNT(*) AS n FROM tickets WHERE show_id = ?').get(r.id) as unknown as { n: number };
    return {
      id: r.id, performerId: r.performer_id, performer: this.nameOf(r.performer_id), instrument: r.instrument as InstrumentId,
      title: r.title, category: r.category as ShowCategory, startsAt: r.starts_at, price: r.price, vipPrice: r.vip_price,
      capacity: r.capacity, sold: sold.n, featured: r.featured_until > this.now(), status: r.status as PublicShow['status'],
      performed: Boolean(r.performed), setlist: JSON.parse(r.setlist) as SetlistSong[],
      ...(t ? { ticket: t.kind } : {}), ...(r.performer_id === viewer ? { mine: true } : {}),
      ...((): Partial<PublicShow> => {
        const b = this.bandSnapshot(r);
        return b ? { band: { name: b.name, members: b.members.map((m) => ({ name: m.name, instrument: m.instrument })) } } : {};
      })(),
    };
  }

  private row(id: unknown): ShowRow {
    const r = typeof id === 'string' ? this.db.prepare('SELECT * FROM public_shows WHERE id = ?').get(id) as unknown as ShowRow | undefined : undefined;
    if (!r || r.status !== 'scheduled') throw new GameError(404, 'Show não encontrado.');
    return r;
  }

  /** Agenda pública (próximos 7 dias e os ao vivo), meus shows e os shows dos meus ingressos. */
  list(viewer: string): { upcoming: PublicShow[]; mine: PublicShow[]; tickets: PublicShow[] } {
    const now = this.now();
    const live = now - PUBLIC_SHOWS.liveMs;
    const players = (this.db.prepare(`SELECT * FROM public_shows WHERE status = 'scheduled' AND starts_at > ? AND starts_at < ?
      ORDER BY (featured_until > ?) DESC, starts_at LIMIT 60`).all(live, now + PUBLIC_SHOWS.maxLeadMs + 3_600_000, now) as unknown as ShowRow[])
      .map((r) => this.toShow(r, viewer));
    const featured = players.filter((s) => s.featured);
    const upcoming = [...featured, ...players.filter((s) => !s.featured).sort((a, b) => a.startsAt - b.startsAt)];
    const mine = (this.db.prepare(`SELECT * FROM public_shows WHERE status = 'scheduled' AND performer_id = ? AND starts_at > ? ORDER BY starts_at`)
      .all(viewer, now - 86_400_000) as unknown as ShowRow[]).map((r) => this.toShow(r, viewer));
    const tickets = (this.db.prepare(`SELECT s.* FROM public_shows s JOIN tickets t ON t.show_id = s.id
      WHERE t.buyer_id = ? AND s.status = 'scheduled' AND s.starts_at > ? ORDER BY s.starts_at`).all(viewer, now - 86_400_000) as unknown as ShowRow[])
      .map((r) => this.toShow(r, viewer));
    return { upcoming, mine, tickets };
  }

  /** Agenda um show: confere fama e saldo salvos, cobra o aluguel e guarda o repertório gravado. */
  create(viewer: string, raw: unknown): { show: PublicShow; rent: number } {
    const b = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const category = b.category as ShowCategory;
    if (!(SHOW_CATEGORIES as readonly string[]).includes(category)) throw new GameError(400, 'Local inválido.');
    const venue = SHOW_VENUES[category];
    const title = typeof b.title === 'string' ? b.title.trim().replace(/\s+/g, ' ').slice(0, 48) : '';
    if (title.length < 3) throw new GameError(400, 'Dê um nome ao show (3 letras ou mais).');
    const now = this.now();
    const startsAt = Math.round(Number(b.startsAt) / 60_000) * 60_000;
    if (!Number.isFinite(startsAt) || startsAt < now + PUBLIC_SHOWS.minLeadMs - 60_000) throw new GameError(400, 'Marque o show para daqui a pelo menos 10 minutos.');
    if (startsAt > now + PUBLIC_SHOWS.maxLeadMs) throw new GameError(400, 'Dá para agendar até 7 dias à frente.');
    const price = Math.floor(Number(b.price));
    const vip = Math.floor(Number(b.vipPrice ?? 0));
    if (!(price >= PUBLIC_SHOWS.price[0] && price <= PUBLIC_SHOWS.price[1])) throw new GameError(400, `Ingresso entre $ ${PUBLIC_SHOWS.price[0]} e $ ${PUBLIC_SHOWS.price[1]}.`);
    if (!(vip >= PUBLIC_SHOWS.vip[0] && vip <= PUBLIC_SHOWS.vip[1])) throw new GameError(400, `VIP entre ✦ ${PUBLIC_SHOWS.vip[0]} e ✦ ${PUBLIC_SHOWS.vip[1]}.`);
    return transaction(this.db, () => {
      const p = this.progress(viewer);
      if (p.nivel < venue.minLevel) throw new GameError(403, `${venue.label} pede nível ${venue.minLevel}. Você está no nível ${p.nivel}.`);
      if (p.stats.fama < venue.minFama) throw new GameError(403, `${venue.label} pede ${venue.minFama} de fama. Você tem ${Math.floor(p.stats.fama)}.`);
      if (p.dinheiro < venue.rent) throw new GameError(402, `O aluguel do local é $ ${venue.rent}.`);
      const open = this.db.prepare("SELECT COUNT(*) AS n FROM public_shows WHERE performer_id = ? AND status = 'scheduled' AND starts_at > ?")
        .get(viewer, now - PUBLIC_SHOWS.liveMs) as unknown as { n: number };
      if (open.n >= PUBLIC_SHOWS.maxScheduled) throw new GameError(409, `Você já tem ${PUBLIC_SHOWS.maxScheduled} shows marcados.`);
      const clash = this.db.prepare("SELECT 1 FROM public_shows WHERE performer_id = ? AND status = 'scheduled' AND ABS(starts_at - ?) < ?")
        .get(viewer, startsAt, PUBLIC_SHOWS.liveMs);
      if (clash) throw new GameError(409, 'Você já tem um show nesse horário.');
      const look = this.db.prepare('SELECT look FROM players WHERE id = ?').get(viewer) as unknown as { look: string | null } | undefined;
      let instrument = 'guitarra';
      try { const l = look?.look ? JSON.parse(look.look) as { instrumento?: string } : null; if (l?.instrumento && INSTRUMENT_IDS.includes(l.instrumento)) instrument = l.instrumento; } catch { /* visual antigo */ }
      const setlist: SetlistSong[] = p.career.songs.slice(-5).map((s) => ({ name: s.name.slice(0, 48), notes: s.notes.slice(0, 128), ...(s.times ? { times: s.times.slice(0, 128) } : {}) }));
      const id = randomUUID();
      // Quem está numa banda (com mais alguém) toca com ela: a formação fica guardada no show.
      const band = this.bandOf(viewer);
      const bandJson = band && band.members.length > 1 ? JSON.stringify(band) : null;
      this.db.prepare(`INSERT INTO public_shows (id, performer_id, title, category, starts_at, price, vip_price, capacity, status, setlist, instrument, created_at, band)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?)`)
        .run(id, viewer, title, category, startsAt, price, vip, venue.capacity, JSON.stringify(setlist), instrument, now, bandJson);
      this.apply(viewer, { dinheiro: -venue.rent });
      return { show: this.toShow(this.row(id), viewer), rent: venue.rent };
    });
  }

  /** Cancela: quem comprou ingresso recebe o dinheiro de volta (o aluguel não volta). */
  cancel(viewer: string, id: unknown): void {
    const r = this.row(id);
    if (r.performer_id !== viewer) throw new GameError(403, 'Esse show não é seu.');
    if (showPhase({ startsAt: r.starts_at }, this.now()) !== 'soon') throw new GameError(409, 'O show já começou.');
    transaction(this.db, () => {
      const sold = this.db.prepare('SELECT buyer_id, kind, paid FROM tickets WHERE show_id = ?').all(r.id) as unknown as { buyer_id: string; kind: string; paid: number }[];
      for (const t of sold) {
        this.credit(t.buyer_id, t.kind === 'vip' ? { especial: t.paid } : { dinheiro: t.paid }, `Show "${r.title}" foi cancelado: ingresso reembolsado.`);
        // A bilheteria já entregue ao artista volta (se ele ainda não recebeu, só some).
        const who = this.earners(r);
        const total = t.kind === 'vip' ? Math.floor(t.paid * (1 - PUBLIC_SHOWS.feeSpecial)) : Math.floor(t.paid * (1 - PUBLIC_SHOWS.feeMoney));
        const each = Math.floor(total / who.length);
        const share = t.kind === 'vip' ? { especial: -each } : { dinheiro: -each };
        if (each > 0) for (const id of who) this.credit(id, share, `Reembolso de ingresso do show "${r.title}".`);
      }
      this.db.prepare("UPDATE public_shows SET status = 'cancelled' WHERE id = ?").run(r.id);
    });
  }

  /** Compra de ingresso por outro jogador: confere e desconta o saldo salvo e manda a bilheteria ao artista. */
  buy(viewer: string, id: unknown, kindRaw: unknown): { show: PublicShow; paid: number; kind: 'normal' | 'vip' } {
    const r = this.row(id);
    const kind = kindRaw === 'vip' ? 'vip' : 'normal';
    if (r.performer_id === viewer) throw new GameError(409, 'Você é o artista desse show!');
    if (showPhase({ startsAt: r.starts_at }, this.now()) === 'over') throw new GameError(409, 'Esse show já acabou.');
    if (kind === 'vip' && !r.vip_price) throw new GameError(400, 'Esse show não tem área VIP.');
    const paid = kind === 'vip' ? r.vip_price : r.price;
    return transaction(this.db, () => {
      if (this.db.prepare('SELECT 1 FROM tickets WHERE show_id = ? AND buyer_id = ?').get(r.id, viewer)) throw new GameError(409, 'Você já tem ingresso para esse show.');
      const sold = this.db.prepare('SELECT COUNT(*) AS n FROM tickets WHERE show_id = ?').get(r.id) as unknown as { n: number };
      if (sold.n >= r.capacity) throw new GameError(409, 'Ingressos esgotados!');
      const p = this.progress(viewer);
      if (kind === 'vip' ? p.especial < paid : p.dinheiro < paid) throw new GameError(402, kind === 'vip' ? `O VIP custa ✦ ${paid}.` : `O ingresso custa $ ${paid}.`);
      this.db.prepare('INSERT INTO tickets (show_id, buyer_id, kind, paid, created_at) VALUES (?, ?, ?, ?, ?)').run(r.id, viewer, kind, paid, this.now());
      if (paid > 0) {
        this.apply(viewer, kind === 'vip' ? { especial: -paid } : { dinheiro: -paid });
        // Show de banda: a bilheteria é dividida entre os integrantes.
        const who = this.earners(r);
        const total = kind === 'vip' ? Math.floor(paid * (1 - PUBLIC_SHOWS.feeSpecial)) : Math.floor(paid * (1 - PUBLIC_SHOWS.feeMoney));
        const each = Math.floor(total / who.length);
        const share = kind === 'vip' ? { especial: each } : { dinheiro: each };
        const label = kind === 'vip' ? `✦ ${each}` : `$ ${each}`;
        if (each > 0) for (const id of who) this.credit(id, share, `${this.nameOf(viewer)} comprou ${kind === 'vip' ? 'VIP' : 'ingresso'} para "${r.title}": +${label}${who.length > 1 ? ' (sua parte da banda)' : ''}.`);
      } else {
        this.credit(r.performer_id, {}, `${this.nameOf(viewer)} garantiu ingresso para "${r.title}".`);
      }
      return { show: this.toShow(r, viewer), paid, kind };
    });
  }

  /** Destaque na agenda por 24 h, pago em ✦ (descontado do saldo salvo). */
  boost(viewer: string, id: unknown): { show: PublicShow; cost: number } {
    const r = this.row(id);
    if (r.performer_id !== viewer) throw new GameError(403, 'Esse show não é seu.');
    if (showPhase({ startsAt: r.starts_at }, this.now()) === 'over') throw new GameError(409, 'Esse show já acabou.');
    return transaction(this.db, () => {
      const p = this.progress(viewer);
      if (p.especial < PUBLIC_SHOWS.boostCost) throw new GameError(402, `Impulsionar custa ✦ ${PUBLIC_SHOWS.boostCost}.`);
      this.apply(viewer, { especial: -PUBLIC_SHOWS.boostCost });
      const until = Math.max(this.now(), r.featured_until) + PUBLIC_SHOWS.boostMs;
      this.db.prepare('UPDATE public_shows SET featured_until = ? WHERE id = ?').run(until, r.id);
      return { show: this.toShow(this.row(r.id), viewer), cost: PUBLIC_SHOWS.boostCost };
    });
  }

  /** Plateia ao vivo: quem tem ingresso entra; na primeira vez ganha inspiração e dá fama ao artista. */
  attend(viewer: string, id: unknown): { show: PublicShow; audience: string[]; cheers: number; first: boolean } {
    const r = this.row(id);
    if (showPhase({ startsAt: r.starts_at }, this.now()) !== 'live') throw new GameError(409, 'O show não está ao vivo agora.');
    const mine = r.performer_id === viewer;
    let first = false;
    if (!mine) {
      const t = this.db.prepare('SELECT attended FROM tickets WHERE show_id = ? AND buyer_id = ?').get(r.id, viewer) as unknown as { attended: number } | undefined;
      if (!t) throw new GameError(403, 'Você precisa de ingresso.');
      if (!t.attended) {
        first = true;
        transaction(this.db, () => {
          this.db.prepare('UPDATE tickets SET attended = 1 WHERE show_id = ? AND buyer_id = ?').run(r.id, viewer);
          this.credit(viewer, { ...PUBLIC_SHOWS.inspiration, xp: XP_GAINS.attendShow }, `Show de ${this.nameOf(r.performer_id)} te inspirou: +${PUBLIC_SHOWS.inspiration.criatividade} criatividade, +${PUBLIC_SHOWS.inspiration.carisma} carisma, +${XP_GAINS.attendShow} XP.`);
          for (const id of this.earners(r)) this.credit(id, { fama: PUBLIC_SHOWS.famePerFan, xp: XP_GAINS.fanAtMyShow }, `${this.nameOf(viewer)} está na plateia de "${r.title}"!`);
        });
      }
    }
    return { show: this.toShow(r, viewer), ...this.crowd(r.id), first };
  }

  private crowd(id: string): { audience: string[]; cheers: number } {
    const rows = this.db.prepare('SELECT p.name, t.cheers FROM tickets t JOIN players p ON p.id = t.buyer_id WHERE t.show_id = ? AND t.attended = 1 LIMIT 80')
      .all(id) as unknown as { name: string; cheers: number }[];
    return { audience: rows.map((x) => x.name), cheers: rows.reduce((a, x) => a + x.cheers, 0) };
  }

  /** Aplauso da plateia: cada um conta um pouco de fama para o artista (com limite por pessoa). */
  cheer(viewer: string, id: unknown): { audience: string[]; cheers: number } {
    const r = this.row(id);
    if (showPhase({ startsAt: r.starts_at }, this.now()) !== 'live') throw new GameError(409, 'O show não está ao vivo agora.');
    const changed = this.db.prepare('UPDATE tickets SET cheers = cheers + 1 WHERE show_id = ? AND buyer_id = ? AND attended = 1 AND cheers < ?')
      .run(r.id, viewer, PUBLIC_SHOWS.maxCheersPerFan);
    if (changed.changes) {
      const t = this.db.prepare('SELECT cheers FROM tickets WHERE show_id = ? AND buyer_id = ?').get(r.id, viewer) as unknown as { cheers: number };
      // A fama dos aplausos vai em lotes de 10, para a caixa de entrada não lotar.
      if (t.cheers % 10 === 0) this.credit(r.performer_id, { fama: PUBLIC_SHOWS.famePerCheer * 10 }, `${this.nameOf(viewer)} não para de aplaudir "${r.title}"!`);
    }
    return this.crowd(r.id);
  }

  /** O artista sobe ao palco (uma vez por show): o aparelho paga o cachê pelas regras dos shows. */
  perform(viewer: string, id: unknown): { show: PublicShow; audience: string[]; cheers: number } {
    const r = this.row(id);
    if (r.performer_id !== viewer) throw new GameError(403, 'Esse show não é seu.');
    if (showPhase({ startsAt: r.starts_at }, this.now()) !== 'live') throw new GameError(409, 'O show ainda não começou.');
    const changed = this.db.prepare('UPDATE public_shows SET performed = 1 WHERE id = ? AND performed = 0').run(r.id);
    if (!changed.changes) throw new GameError(409, 'Você já subiu ao palco nesse show.');
    return { show: this.toShow(this.row(r.id), viewer), ...this.crowd(r.id) };
  }
}
