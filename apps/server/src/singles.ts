// Singles publicados (GDD 13 e 17): o jogador publica uma faixa da biblioteca para a cidade ouvir.
// O ranking conta só reproduções válidas, conferidas aqui: uma por ouvinte por dia, nunca do próprio
// artista nem de outro personagem da mesma conta. Cada reprodução válida paga o artista pela caixa
// de entrada (earnings).
import { randomUUID } from 'node:crypto';
import {
  INSTRUMENTS, LIBRARY, NPC_ARTISTS, genreLabel, missionDay, npcSetlist, parsePlayerState, type PublicSingle,
} from '@vida-musical/shared';
import { type Db } from './db';
import { GameError } from './game';

interface SingleRow {
  id: string; player_id: string; song_id: string; title: string; genre: string; quality: string;
  notes: string; times: string | null; instrument: string; created_at: number;
}

const INSTRUMENT_IDS = INSTRUMENTS.map(([id]) => id) as readonly string[];
const WEEK_MS = 7 * 86_400_000;
const MAX_PUBLISHED = 10;

export class Singles {
  constructor(private readonly db: Db, private readonly now: () => number = Date.now) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS singles (
        id TEXT PRIMARY KEY,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        song_id TEXT NOT NULL,
        title TEXT NOT NULL,
        genre TEXT NOT NULL,
        quality TEXT NOT NULL,
        notes TEXT NOT NULL,
        times TEXT,
        instrument TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE (player_id, song_id)
      );
      CREATE TABLE IF NOT EXISTS single_plays (
        single_id TEXT NOT NULL REFERENCES singles(id) ON DELETE CASCADE,
        listener_id TEXT NOT NULL,
        day TEXT NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (single_id, listener_id, day)
      );
      CREATE INDEX IF NOT EXISTS single_plays_at ON single_plays (single_id, at);
      CREATE TABLE IF NOT EXISTS earnings (
        id TEXT PRIMARY KEY,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        delta TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        claimed_at INTEGER
      );
    `);
  }

  private toSingle(r: SingleRow, viewer: string): PublicSingle {
    const name = this.db.prepare('SELECT name FROM players WHERE id = ?').get(r.player_id) as unknown as { name: string } | undefined;
    const plays = this.db.prepare('SELECT COUNT(*) AS n FROM single_plays WHERE single_id = ?').get(r.id) as unknown as { n: number };
    const week = this.db.prepare('SELECT COUNT(*) AS n FROM single_plays WHERE single_id = ? AND at > ?').get(r.id, this.now() - WEEK_MS) as unknown as { n: number };
    return {
      id: r.id, songId: r.song_id, title: r.title, genre: r.genre, quality: r.quality === 'pro' ? 'pro' : 'independente',
      artist: name?.name ?? 'Alguém', instrument: r.instrument, plays: plays.n, weekPlays: week.n,
      notes: JSON.parse(r.notes) as number[], ...(r.times ? { times: JSON.parse(r.times) as number[] } : {}),
      ...(r.player_id === viewer ? { mine: true } : {}),
    };
  }

  /** Ranking da semana, novidades e os singles do próprio jogador. */
  list(viewer: string): { top: PublicSingle[]; recent: PublicSingle[]; mine: PublicSingle[] } {
    const since = this.now() - WEEK_MS;
    const top = this.db.prepare(`SELECT s.* FROM singles s LEFT JOIN single_plays p ON p.single_id = s.id AND p.at > ?
      GROUP BY s.id ORDER BY COUNT(p.single_id) DESC, s.created_at DESC LIMIT 20`).all(since) as unknown as SingleRow[];
    const recent = this.db.prepare('SELECT * FROM singles ORDER BY created_at DESC LIMIT 20').all() as unknown as SingleRow[];
    const mine = this.db.prepare('SELECT * FROM singles WHERE player_id = ? ORDER BY created_at DESC').all(viewer) as unknown as SingleRow[];
    // Músicas de moradores (NPC) aparecem nos lançamentos, identificadas, e nunca no ranking.
    const npc: PublicSingle[] = NPC_ARTISTS.flatMap((a) => npcSetlist(a).map((song, k) => ({
      id: `npc-${a.id}-${k}`, songId: `npc-${a.id}-${k}`, title: song.name, genre: a.genre, quality: 'independente' as const,
      artist: a.name, instrument: a.instrument, plays: 0, weekPlays: 0, notes: song.notes, ...(song.times ? { times: song.times } : {}), npc: true,
    })));
    const pick = (k: number): PublicSingle[] => { const d = Math.floor(this.now() / 86_400_000); return [0, 1, 2].map((i) => npc[(d * 3 + i + k) % npc.length]!); };
    const players = recent.map((r) => this.toSingle(r, viewer));
    return { top: top.map((r) => this.toSingle(r, viewer)), recent: [...players, ...pick(0)].slice(0, 20), mine: mine.map((r) => this.toSingle(r, viewer)) };
  }

  /** Publica (ou atualiza) uma faixa da biblioteca salva do personagem. */
  publish(viewer: string, songId: unknown): PublicSingle {
    if (typeof songId !== 'string' || !songId) throw new GameError(400, 'Música inválida.');
    const row = this.db.prepare('SELECT progress, look FROM players WHERE id = ?').get(viewer) as unknown as { progress: string | null; look: string | null } | undefined;
    if (!row) throw new GameError(404, 'Personagem não encontrado.');
    let raw: unknown = null;
    try { raw = row.progress ? JSON.parse(row.progress) : null; } catch { raw = null; }
    const song = parsePlayerState(raw).career.songs.find((s) => s.id === songId);
    if (!song) throw new GameError(404, 'Essa música não está na sua biblioteca.');
    let instrument = 'guitarra';
    try { const l = row.look ? JSON.parse(row.look) as { instrumento?: string } : null; if (l?.instrumento && INSTRUMENT_IDS.includes(l.instrumento)) instrument = l.instrumento; } catch { /* visual antigo */ }
    const existing = this.db.prepare('SELECT id FROM singles WHERE player_id = ? AND song_id = ?').get(viewer, songId) as unknown as { id: string } | undefined;
    const data = [song.name, song.genre ?? 'estudio', song.quality === 'pro' ? 'pro' : 'independente', JSON.stringify(song.notes), song.times ? JSON.stringify(song.times) : null, instrument] as const;
    if (existing) {
      this.db.prepare('UPDATE singles SET title = ?, genre = ?, quality = ?, notes = ?, times = ?, instrument = ? WHERE id = ?').run(...data, existing.id);
      return this.toSingle(this.db.prepare('SELECT * FROM singles WHERE id = ?').get(existing.id) as unknown as SingleRow, viewer);
    }
    const count = this.db.prepare('SELECT COUNT(*) AS n FROM singles WHERE player_id = ?').get(viewer) as unknown as { n: number };
    if (count.n >= MAX_PUBLISHED) throw new GameError(409, `Dá para ter até ${MAX_PUBLISHED} singles publicados.`);
    const id = randomUUID();
    this.db.prepare(`INSERT INTO singles (id, player_id, song_id, title, genre, quality, notes, times, instrument, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, viewer, songId, ...data, this.now());
    return this.toSingle(this.db.prepare('SELECT * FROM singles WHERE id = ?').get(id) as unknown as SingleRow, viewer);
  }

  unpublish(viewer: string, id: unknown): void {
    const r = this.db.prepare('DELETE FROM singles WHERE id = ? AND player_id = ?').run(String(id), viewer);
    if (!r.changes) throw new GameError(404, 'Single não encontrado.');
  }

  /**
   * Reprodução: conta (e paga o artista) só se for válida — outro jogador, outra conta, uma vez por
   * dia por ouvinte. Devolve se contou e o total de reproduções.
   */
  play(viewer: string, id: unknown): { counted: boolean; plays: number } {
    if (typeof id === 'string' && id.startsWith('npc-')) return { counted: false, plays: 0 };
    const s = this.db.prepare('SELECT * FROM singles WHERE id = ?').get(String(id)) as unknown as SingleRow | undefined;
    if (!s) throw new GameError(404, 'Single não encontrado.');
    const acc = this.db.prepare('SELECT account_id FROM players WHERE id IN (?, ?)').all(viewer, s.player_id) as unknown as { account_id: string | null }[];
    const sameAccount = s.player_id === viewer || (acc.length === 2 && acc[0]!.account_id !== null && acc[0]!.account_id === acc[1]!.account_id);
    let counted = false;
    if (!sameAccount) {
      const r = this.db.prepare('INSERT OR IGNORE INTO single_plays (single_id, listener_id, day, at) VALUES (?, ?, ?, ?)')
        .run(s.id, viewer, missionDay(this.now()), this.now());
      counted = r.changes > 0;
      if (counted) {
        const pay = s.quality === 'pro' ? LIBRARY.payPerPlayPro : LIBRARY.payPerPlay;
        const name = this.db.prepare('SELECT name FROM players WHERE id = ?').get(viewer) as unknown as { name: string } | undefined;
        this.db.prepare('INSERT INTO earnings (id, player_id, delta, message, created_at) VALUES (?, ?, ?, ?, ?)').run(
          randomUUID(), s.player_id, JSON.stringify({ dinheiro: pay, fama: LIBRARY.famePerPlay }),
          `${name?.name ?? 'Alguém'} ouviu "${s.title}" (${genreLabel(s.genre)}): +$ ${pay}.`, this.now());
      }
    }
    const plays = this.db.prepare('SELECT COUNT(*) AS n FROM single_plays WHERE single_id = ?').get(s.id) as unknown as { n: number };
    return { counted, plays: plays.n };
  }
}
