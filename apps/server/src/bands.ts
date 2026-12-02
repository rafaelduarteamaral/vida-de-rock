// Bandas: até 4 amigos tocando juntos. Um jogador fica em uma banda por vez; quem cria é o líder e
// pode convidar amigos (convites aceitos viram integrantes) e tirar integrantes. Uma vez por dia a
// banda pode ensaiar se houver 2 ou mais integrantes com o jogo aberto: todos que estão online ganham
// XP e criatividade. Shows marcados por um integrante viram shows da banda (shows.ts) e a bilheteria
// é dividida.
import { randomUUID } from 'node:crypto';
import { INSTRUMENTS, missionDay, type InstrumentId } from '@vida-musical/shared';
import { transaction, type Db } from './db';
import { GameError } from './game';

export const BANDS = {
  maxMembers: 4,
  /** Prêmio do ensaio para cada integrante online. */
  rehearsal: { xp: 60, criatividade: 5, carisma: 2 },
  minRehearsal: 2,
} as const;

export interface BandMember { id: string; name: string; instrument: InstrumentId; leader: boolean; online?: boolean }
export interface BandInfo {
  id: string;
  name: string;
  members: BandMember[];
  /** Convites enviados que ainda não foram aceitos. */
  pending: { id: string; name: string }[];
  rehearsedToday: boolean;
}
export interface BandInvite { bandId: string; bandName: string; members: string[] }

const INSTRUMENT_IDS = INSTRUMENTS.map(([id]) => id) as readonly string[];

export class Bands {
  /** Diz se o personagem está com o jogo aberto (index.ts liga). */
  online: (player: string) => boolean = () => false;
  /** Credita na caixa de entrada (index.ts liga em shows.gift). */
  reward: (player: string, delta: { xp?: number; criatividade?: number; carisma?: number }, message: string) => void = () => {};

  constructor(private readonly db: Db, private readonly areFriends: (a: string, b: string) => boolean, private readonly now: () => number = Date.now) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS bands (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        leader_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        rehearsed_day TEXT
      );
      CREATE TABLE IF NOT EXISTS band_members (
        band_id TEXT NOT NULL REFERENCES bands(id) ON DELETE CASCADE,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        status TEXT NOT NULL,
        joined_at INTEGER NOT NULL,
        PRIMARY KEY (band_id, player_id)
      );
      CREATE INDEX IF NOT EXISTS band_members_player ON band_members (player_id, status);
    `);
  }

  private instrumentOf(player: string): InstrumentId {
    const r = this.db.prepare('SELECT look FROM players WHERE id = ?').get(player) as unknown as { look: string | null } | undefined;
    try { const l = r?.look ? JSON.parse(r.look) as { instrumento?: string } : null; if (l?.instrumento && INSTRUMENT_IDS.includes(l.instrumento)) return l.instrumento as InstrumentId; } catch { /* visual antigo */ }
    return 'guitarra';
  }

  /** Banda em que o jogador toca (ou null). */
  bandIdOf(player: string): string | null {
    const r = this.db.prepare(`SELECT band_id FROM band_members WHERE player_id = ? AND status = 'membro'`).get(player) as unknown as { band_id: string } | undefined;
    return r?.band_id ?? null;
  }

  /** Integrantes (para shows e perfil). */
  members(bandId: string): BandMember[] {
    const band = this.db.prepare('SELECT leader_id FROM bands WHERE id = ?').get(bandId) as unknown as { leader_id: string } | undefined;
    const rows = this.db.prepare(`SELECT m.player_id AS id, p.name FROM band_members m JOIN players p ON p.id = m.player_id
      WHERE m.band_id = ? AND m.status = 'membro' ORDER BY m.joined_at`).all(bandId) as unknown as { id: string; name: string }[];
    return rows.map((r) => ({ id: r.id, name: r.name, instrument: this.instrumentOf(r.id), leader: r.id === band?.leader_id, online: this.online(r.id) }));
  }

  nameOf(bandId: string): string {
    const r = this.db.prepare('SELECT name FROM bands WHERE id = ?').get(bandId) as unknown as { name: string } | undefined;
    return r?.name ?? 'Banda';
  }

  /** A banda do jogador e os convites recebidos. */
  mine(player: string): { band: BandInfo | null; invites: BandInvite[] } {
    const id = this.bandIdOf(player);
    let band: BandInfo | null = null;
    if (id) {
      const b = this.db.prepare('SELECT name, rehearsed_day FROM bands WHERE id = ?').get(id) as unknown as { name: string; rehearsed_day: string | null };
      const pending = this.db.prepare(`SELECT m.player_id AS id, p.name FROM band_members m JOIN players p ON p.id = m.player_id
        WHERE m.band_id = ? AND m.status = 'convite'`).all(id) as unknown as { id: string; name: string }[];
      band = { id, name: b.name, members: this.members(id), pending, rehearsedToday: b.rehearsed_day === missionDay(this.now()) };
    }
    const rows = this.db.prepare(`SELECT b.id, b.name FROM band_members m JOIN bands b ON b.id = m.band_id
      WHERE m.player_id = ? AND m.status = 'convite'`).all(player) as unknown as { id: string; name: string }[];
    const invites = rows.map((r) => ({ bandId: r.id, bandName: r.name, members: this.members(r.id).map((m) => m.name) }));
    return { band, invites };
  }

  create(player: string, rawName: unknown): BandInfo {
    const name = typeof rawName === 'string' ? rawName.replace(/\s+/g, ' ').trim().slice(0, 32) : '';
    if (name.length < 3) throw new GameError(400, 'Dê um nome à banda (3 letras ou mais).');
    if (this.bandIdOf(player)) throw new GameError(409, 'Você já está numa banda. Saia dela antes de criar outra.');
    if (this.db.prepare('SELECT 1 FROM bands WHERE name = ?').get(name)) throw new GameError(409, 'Já existe uma banda com esse nome.');
    const id = randomUUID();
    transaction(this.db, () => {
      this.db.prepare('INSERT INTO bands (id, name, leader_id, created_at) VALUES (?, ?, ?, ?)').run(id, name, player, this.now());
      this.db.prepare(`INSERT INTO band_members (band_id, player_id, status, joined_at) VALUES (?, ?, 'membro', ?)`).run(id, player, this.now());
      // Convites recebidos de outras bandas deixam de valer.
      this.db.prepare(`DELETE FROM band_members WHERE player_id = ? AND status = 'convite'`).run(player);
    });
    return this.mine(player).band!;
  }

  private count(bandId: string): number {
    const r = this.db.prepare('SELECT COUNT(*) AS n FROM band_members WHERE band_id = ?').get(bandId) as unknown as { n: number };
    return r.n;
  }

  invite(player: string, friendId: unknown): void {
    const id = this.bandIdOf(player);
    if (!id) throw new GameError(409, 'Crie uma banda primeiro.');
    if (typeof friendId !== 'string' || !this.areFriends(player, friendId)) throw new GameError(403, 'Só dá para convidar amigos.');
    if (this.bandIdOf(friendId)) throw new GameError(409, 'Essa pessoa já está numa banda.');
    if (this.count(id) >= BANDS.maxMembers) throw new GameError(409, `A banda já tem ${BANDS.maxMembers} pessoas (contando convites).`);
    this.db.prepare(`INSERT OR IGNORE INTO band_members (band_id, player_id, status, joined_at) VALUES (?, ?, 'convite', ?)`).run(id, friendId, this.now());
  }

  accept(player: string, bandId: unknown): BandInfo {
    if (this.bandIdOf(player)) throw new GameError(409, 'Você já está numa banda.');
    const r = this.db.prepare(`SELECT 1 FROM band_members WHERE band_id = ? AND player_id = ? AND status = 'convite'`).get(String(bandId), player);
    if (!r) throw new GameError(404, 'Convite não encontrado.');
    transaction(this.db, () => {
      this.db.prepare(`UPDATE band_members SET status = 'membro', joined_at = ? WHERE band_id = ? AND player_id = ?`).run(this.now(), String(bandId), player);
      this.db.prepare(`DELETE FROM band_members WHERE player_id = ? AND status = 'convite'`).run(player);
    });
    return this.mine(player).band!;
  }

  decline(player: string, bandId: unknown): void {
    this.db.prepare(`DELETE FROM band_members WHERE band_id = ? AND player_id = ? AND status = 'convite'`).run(String(bandId), player);
  }

  /** Sai da banda. O líder que sai passa a liderança ao integrante mais antigo; o último apaga a banda. */
  leave(player: string): void {
    const id = this.bandIdOf(player);
    if (!id) throw new GameError(409, 'Você não está numa banda.');
    transaction(this.db, () => {
      this.db.prepare('DELETE FROM band_members WHERE band_id = ? AND player_id = ?').run(id, player);
      const left = this.db.prepare(`SELECT player_id FROM band_members WHERE band_id = ? AND status = 'membro' ORDER BY joined_at LIMIT 1`).get(id) as unknown as { player_id: string } | undefined;
      if (!left) { this.db.prepare('DELETE FROM bands WHERE id = ?').run(id); return; }
      this.db.prepare('UPDATE bands SET leader_id = ? WHERE id = ? AND leader_id = ?').run(left.player_id, id, player);
    });
  }

  /** O líder tira um integrante (ou cancela um convite). */
  kick(player: string, target: unknown): void {
    const id = this.bandIdOf(player);
    const band = id ? this.db.prepare('SELECT leader_id FROM bands WHERE id = ?').get(id) as unknown as { leader_id: string } : undefined;
    if (!id || band?.leader_id !== player) throw new GameError(403, 'Só o líder da banda pode fazer isso.');
    if (target === player) throw new GameError(400, 'Para sair, use "Sair da banda".');
    const r = this.db.prepare('DELETE FROM band_members WHERE band_id = ? AND player_id = ?').run(id, String(target));
    if (!r.changes) throw new GameError(404, 'Essa pessoa não está na banda.');
  }

  /** Ensaio do dia: pede 2+ integrantes online; todos os online ganham o prêmio. */
  rehearse(player: string): { rewarded: string[] } {
    const id = this.bandIdOf(player);
    if (!id) throw new GameError(409, 'Você não está numa banda.');
    const day = missionDay(this.now());
    const b = this.db.prepare('SELECT name, rehearsed_day FROM bands WHERE id = ?').get(id) as unknown as { name: string; rehearsed_day: string | null };
    if (b.rehearsed_day === day) throw new GameError(409, 'A banda já ensaiou hoje. Amanhã tem mais!');
    const online = this.members(id).filter((m) => m.id === player || m.online);
    if (online.length < BANDS.minRehearsal) throw new GameError(409, 'O ensaio precisa de pelo menos 2 integrantes com o jogo aberto agora.');
    this.db.prepare('UPDATE bands SET rehearsed_day = ? WHERE id = ?').run(day, id);
    const r = BANDS.rehearsal;
    for (const m of online) {
      this.reward(m.id, r, `Ensaio da ${b.name} com ${online.length} integrantes: +${r.xp} XP, +${r.criatividade} criatividade, +${r.carisma} carisma.`);
    }
    return { rewarded: online.map((m) => m.name) };
  }
}
