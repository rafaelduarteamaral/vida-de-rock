// Paradas da semana, festival de fim de semana e perfil público.
// - Semana de jogo: de segunda 00h a domingo 23h59 (Brasília). As paradas contam as reproduções
//   válidas dos singles na semana (single_plays) e somam por artista e por banda.
// - Festival: sábado e domingo. Vence quem tiver mais reproduções nesses dois dias. Os 3 primeiros
//   recebem prêmio pela caixa de entrada, pago uma vez só, no primeiro pedido depois que o festival
//   acaba (festival_results guarda o pódio).
// - Perfil: o que é público de um personagem (visual, nível, fama, conquistas, singles, banda).
import {
  ACHIEVEMENTS, parseCharacterConfig, parsePlayerState, type CharacterConfig, type ExtrasState,
} from '@vida-musical/shared';
import { transaction, type Db } from './db';
import { GameError } from './game';

const DAY = 86_400_000;
const BRT = 3 * 3_600_000;

export const FESTIVAL_PRIZES: readonly { dinheiro: number; especial: number; fama: number }[] = [
  { dinheiro: 1500, especial: 5, fama: 6 },
  { dinheiro: 800, especial: 3, fama: 4 },
  { dinheiro: 400, especial: 2, fama: 2 },
];

/** Segunda-feira 00h (Brasília) da semana de `now`, em ms. */
export function weekStart(now: number): number {
  const local = now - BRT;
  const day = Math.floor(local / DAY);
  // 01/01/1970 foi quinta-feira: (day + 3) % 7 = 0 na segunda.
  const sinceMonday = (((day + 3) % 7) + 7) % 7;
  return (day - sinceMonday) * DAY + BRT;
}

/** Janela do festival da semana de `now`: sábado 00h a segunda 00h. */
export function festivalWindow(now: number): { start: number; end: number; key: string } {
  const start = weekStart(now) + 5 * DAY;
  return { start, end: start + 2 * DAY, key: new Date(start - BRT).toISOString().slice(0, 10) };
}

export interface ChartSingle { id: string; title: string; artist: string; artistId: string; genre: string; plays: number }
export interface ChartArtist { id: string; name: string; plays: number; band?: string }
export interface ChartBand { id: string; name: string; plays: number; members: number }
export interface FestivalEntry { id: string; name: string; plays: number; band?: string }

export interface PublicProfile {
  id: string;
  name: string;
  look: CharacterConfig | null;
  nivel: number;
  fama: number;
  conquistas: { id: string; at: number }[];
  totalConquistas: number;
  contadores: ExtrasState['contadores'];
  melhorSequencia: number;
  musicas: number;
  singles: { title: string; plays: number; weekPlays: number }[];
  banda: string | null;
  medalhas: { key: string; place: number }[];
  friend: boolean;
  me: boolean;
}

export class Charts {
  /** Prêmio pela caixa de entrada (index.ts liga em shows.gift). */
  reward: (player: string, delta: { dinheiro?: number; especial?: number; fama?: number }, message: string) => void = () => {};

  constructor(
    private readonly db: Db,
    private readonly bandOf: (player: string) => { id: string; name: string } | null,
    private readonly areFriends: (a: string, b: string) => boolean,
    private readonly now: () => number = Date.now,
  ) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS festival_results (
        festival TEXT NOT NULL,
        place INTEGER NOT NULL,
        player_id TEXT NOT NULL,
        plays INTEGER NOT NULL,
        PRIMARY KEY (festival, place)
      );
    `);
  }

  /** Reproduções por artista numa janela de tempo. */
  private artistPlays(from: number, to: number, limit: number): { id: string; name: string; plays: number }[] {
    return this.db.prepare(`SELECT s.player_id AS id, p.name, COUNT(*) AS plays FROM single_plays sp
      JOIN singles s ON s.id = sp.single_id JOIN players p ON p.id = s.player_id
      WHERE sp.at >= ? AND sp.at < ? GROUP BY s.player_id ORDER BY plays DESC, MIN(sp.at) LIMIT ?`).all(from, to, limit) as unknown as { id: string; name: string; plays: number }[];
  }

  /** Paradas da semana: singles, artistas e bandas. */
  weekly(): { since: number; singles: ChartSingle[]; artists: ChartArtist[]; bands: ChartBand[] } {
    const now = this.now();
    const since = weekStart(now);
    const singles = this.db.prepare(`SELECT s.id, s.title, s.genre, s.player_id AS artistId, p.name AS artist, COUNT(sp.single_id) AS plays
      FROM singles s JOIN players p ON p.id = s.player_id JOIN single_plays sp ON sp.single_id = s.id AND sp.at >= ?
      GROUP BY s.id ORDER BY plays DESC, s.created_at LIMIT 10`).all(since) as unknown as ChartSingle[];
    const all = this.artistPlays(since, now + 1, 200);
    const artists: ChartArtist[] = all.slice(0, 10).map((a) => { const b = this.bandOf(a.id); return { ...a, ...(b ? { band: b.name } : {}) }; });
    const bands = new Map<string, ChartBand>();
    for (const a of all) {
      const b = this.bandOf(a.id);
      if (!b) continue;
      const cur = bands.get(b.id) ?? { id: b.id, name: b.name, plays: 0, members: 0 };
      cur.plays += a.plays;
      cur.members++;
      bands.set(b.id, cur);
    }
    return { since, singles, artists, bands: [...bands.values()].sort((x, y) => y.plays - x.plays).slice(0, 10) };
  }

  /** Paga o pódio dos festivais que já acabaram e ainda não foram pagos (até as últimas 4 semanas). */
  settle(): void {
    const now = this.now();
    for (let w = 0; w < 4; w++) {
      const f = festivalWindow(now - w * 7 * DAY);
      if (f.end > now) continue;
      const done = this.db.prepare('SELECT 1 FROM festival_results WHERE festival = ?').get(f.key);
      if (done) continue;
      transaction(this.db, () => {
        if (this.db.prepare('SELECT 1 FROM festival_results WHERE festival = ?').get(f.key)) return;
        const top = this.artistPlays(f.start, f.end, 3);
        // Festival sem ninguém: marca como pago com o lugar 0 vazio.
        if (!top.length) { this.db.prepare('INSERT INTO festival_results (festival, place, player_id, plays) VALUES (?, 0, ?, 0)').run(f.key, ''); return; }
        top.forEach((a, i) => {
          this.db.prepare('INSERT INTO festival_results (festival, place, player_id, plays) VALUES (?, ?, ?, ?)').run(f.key, i + 1, a.id, a.plays);
          const prize = FESTIVAL_PRIZES[i]!;
          this.reward(a.id, prize, `🏆 Festival RockVita: ${i + 1}º lugar com ${a.plays} reproduções! +$ ${prize.dinheiro}, ✦ ${prize.especial}, +${prize.fama} de fama.`);
        });
      });
    }
  }

  /** Festival desta semana (ao vivo no fim de semana; senão, quanto falta) e o pódio do último. */
  festival(): { start: number; end: number; live: boolean; standings: FestivalEntry[]; last: { key: string; podium: FestivalEntry[] } | null; prizes: typeof FESTIVAL_PRIZES } {
    this.settle();
    const now = this.now();
    const f = festivalWindow(now);
    const live = now >= f.start && now < f.end;
    const standings = live ? this.artistPlays(f.start, now + 1, 10).map((a) => { const b = this.bandOf(a.id); return { ...a, ...(b ? { band: b.name } : {}) }; }) : [];
    const lastRow = this.db.prepare(`SELECT festival FROM festival_results WHERE place > 0 ORDER BY festival DESC LIMIT 1`).get() as unknown as { festival: string } | undefined;
    let last = null;
    if (lastRow) {
      const podium = this.db.prepare(`SELECT r.player_id AS id, p.name, r.plays FROM festival_results r JOIN players p ON p.id = r.player_id
        WHERE r.festival = ? AND r.place > 0 ORDER BY r.place`).all(lastRow.festival) as unknown as FestivalEntry[];
      last = { key: lastRow.festival, podium };
    }
    return { start: f.start, end: f.end, live, standings, last, prizes: FESTIVAL_PRIZES };
  }

  /** Perfil público de um personagem. */
  profile(viewer: string, id: unknown): PublicProfile {
    if (typeof id !== 'string') throw new GameError(400, 'Perfil inválido.');
    const row = this.db.prepare('SELECT id, name, look, progress FROM players WHERE id = ?').get(id) as unknown as { id: string; name: string; look: string | null; progress: string | null } | undefined;
    if (!row) throw new GameError(404, 'Jogador não encontrado.');
    let raw: unknown = null;
    try { raw = row.progress ? JSON.parse(row.progress) : null; } catch { raw = null; }
    const p = parsePlayerState(raw);
    let look: CharacterConfig | null = null;
    try { look = row.look ? parseCharacterConfig(JSON.parse(row.look)) : null; } catch { look = null; }
    const since = weekStart(this.now());
    const singles = this.db.prepare(`SELECT s.title,
        (SELECT COUNT(*) FROM single_plays sp WHERE sp.single_id = s.id) AS plays,
        (SELECT COUNT(*) FROM single_plays sp WHERE sp.single_id = s.id AND sp.at >= ?) AS weekPlays
      FROM singles s WHERE s.player_id = ? ORDER BY plays DESC LIMIT 5`).all(since, id) as unknown as PublicProfile['singles'];
    const medals = this.db.prepare('SELECT festival AS key, place FROM festival_results WHERE player_id = ? AND place > 0 ORDER BY festival DESC')
      .all(id) as unknown as { key: string; place: number }[];
    return {
      id: row.id, name: row.name, look, nivel: p.nivel, fama: Math.floor(p.stats.fama),
      conquistas: Object.entries(p.extras.conquistas).map(([k, at]) => ({ id: k, at })).sort((a, b) => b.at - a.at),
      totalConquistas: ACHIEVEMENTS.length,
      contadores: p.extras.contadores, melhorSequencia: p.extras.diario.melhor, musicas: p.career.songs.length,
      singles, banda: this.bandOf(id)?.name ?? null, medalhas: medals,
      friend: id !== viewer && this.areFriends(viewer, id), me: id === viewer,
    };
  }
}
