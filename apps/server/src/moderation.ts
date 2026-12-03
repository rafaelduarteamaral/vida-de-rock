// Moderação do chat: cada jogador pode silenciar (bloquear) alguém só para si e denunciar uma mensagem.
// Denúncias de 3 contas diferentes em 24 h silenciam o autor por 24 h sozinhas; os administradores
// (contas em ADMIN_USERNAMES) veem a fila de denúncias no computador e decidem: silenciar 24 h,
// 7 dias, banir do chat, tirar o silêncio ou arquivar.
import { randomUUID } from 'node:crypto';
import { type Db } from './db';
import { GameError } from './game';

export const MODERATION = {
  /** Denúncias de contas diferentes que silenciam o autor sozinhas. */
  autoMuteReports: 3,
  autoMuteWindowMs: 86_400_000,
  autoMuteMs: 86_400_000,
  /** Denúncias por jogador por dia (contra abuso do botão). */
  reportsPerDay: 20,
} as const;

export type ModAction = 'mute24' | 'mute7d' | 'ban' | 'unmute' | 'dismiss';
const ACTIONS: readonly ModAction[] = ['mute24', 'mute7d', 'ban', 'unmute', 'dismiss'];

export interface ReportGroup {
  targetId: string;
  name: string;
  reports: number;
  reporters: number;
  mutedUntil: number;
  messages: { text: string; channel: string; at: number; reason: string }[];
}

const BAN = Number.MAX_SAFE_INTEGER;

export class Moderation {
  private admins: Set<string>;

  constructor(private readonly db: Db, admins: string = '', private readonly now: () => number = Date.now) {
    this.admins = new Set(admins.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
    db.exec(`
      CREATE TABLE IF NOT EXISTS chat_blocks (
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        blocked_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (player_id, blocked_id)
      );
      CREATE TABLE IF NOT EXISTS chat_reports (
        id TEXT PRIMARY KEY,
        reporter_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        target_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        channel TEXT NOT NULL,
        text TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'open'
      );
      CREATE INDEX IF NOT EXISTS chat_reports_open ON chat_reports (status, target_id);
      CREATE TABLE IF NOT EXISTS chat_mutes (
        player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
        until INTEGER NOT NULL,
        reason TEXT NOT NULL
      );
    `);
  }

  isAdmin(accountId: string): boolean {
    if (!this.admins.size) return false;
    const r = this.db.prepare('SELECT username FROM accounts WHERE id = ?').get(accountId) as unknown as { username: string } | undefined;
    return Boolean(r && this.admins.has(r.username.toLowerCase()));
  }

  /** Quem este jogador silenciou. */
  blockedBy(viewer: string): Set<string> {
    const rows = this.db.prepare('SELECT blocked_id FROM chat_blocks WHERE player_id = ?').all(viewer) as unknown as { blocked_id: string }[];
    return new Set(rows.map((r) => r.blocked_id));
  }

  blockedList(viewer: string): { id: string; name: string }[] {
    return this.db.prepare(`SELECT b.blocked_id AS id, p.name FROM chat_blocks b JOIN players p ON p.id = b.blocked_id
      WHERE b.player_id = ? ORDER BY b.created_at DESC`).all(viewer) as unknown as { id: string; name: string }[];
  }

  block(viewer: string, target: string): void {
    if (viewer === target) throw new GameError(400, 'Você não pode silenciar a si mesmo.');
    this.db.prepare('INSERT OR IGNORE INTO chat_blocks (player_id, blocked_id, created_at) VALUES (?, ?, ?)').run(viewer, target, this.now());
  }

  unblock(viewer: string, target: string): void {
    this.db.prepare('DELETE FROM chat_blocks WHERE player_id = ? AND blocked_id = ?').run(viewer, target);
  }

  /** Até quando o jogador está sem poder falar (0 = pode). */
  mutedUntil(player: string): number {
    const r = this.db.prepare('SELECT until FROM chat_mutes WHERE player_id = ?').get(player) as unknown as { until: number } | undefined;
    if (!r) return 0;
    if (r.until <= this.now()) { this.db.prepare('DELETE FROM chat_mutes WHERE player_id = ?').run(player); return 0; }
    return r.until;
  }

  /** Confere antes de mandar mensagem. */
  assertCanTalk(player: string): void {
    const until = this.mutedUntil(player);
    if (!until) return;
    if (until === BAN) throw new GameError(403, 'Você foi removido do chat por descumprir as regras de convivência.');
    const left = Math.ceil((until - this.now()) / 3_600_000);
    throw new GameError(403, `Você está sem poder falar no chat por mais ${left} h (denúncias de outros jogadores).`);
  }

  private accountOf(player: string): string | null {
    const r = this.db.prepare('SELECT account_id FROM players WHERE id = ?').get(player) as unknown as { account_id: string | null } | undefined;
    return r?.account_id ?? null;
  }

  /**
   * Denuncia uma mensagem. Devolve `muted: true` quando esta denúncia completou o limite e o autor
   * foi silenciado sozinho (o servidor tira as mensagens dele do chat).
   */
  report(viewer: string, msg: { from: string; channel: string; text: string }, rawReason: unknown): { muted: boolean } {
    if (msg.from === viewer) throw new GameError(400, 'Você não pode denunciar a própria mensagem.');
    const reason = typeof rawReason === 'string' ? rawReason.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
    const now = this.now();
    const today = this.db.prepare('SELECT COUNT(*) AS n FROM chat_reports WHERE reporter_id = ? AND created_at > ?').get(viewer, now - 86_400_000) as unknown as { n: number };
    if (today.n >= MODERATION.reportsPerDay) throw new GameError(429, 'Você já fez muitas denúncias hoje. Obrigado por ajudar!');
    const same = this.db.prepare(`SELECT 1 FROM chat_reports WHERE reporter_id = ? AND target_id = ? AND text = ? AND created_at > ?`)
      .get(viewer, msg.from, msg.text, now - 86_400_000);
    if (!same) {
      this.db.prepare('INSERT INTO chat_reports (id, reporter_id, target_id, channel, text, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(randomUUID(), viewer, msg.from, msg.channel, msg.text.slice(0, 200), reason || 'Sem motivo informado', now);
    }
    // Quem denuncia também deixa de ver a pessoa.
    this.block(viewer, msg.from);
    if (this.mutedUntil(msg.from)) return { muted: false };
    // Contas diferentes (vários personagens da mesma conta contam uma vez só).
    const rows = this.db.prepare(`SELECT DISTINCT reporter_id FROM chat_reports WHERE target_id = ? AND status = 'open' AND created_at > ?`)
      .all(msg.from, now - MODERATION.autoMuteWindowMs) as unknown as { reporter_id: string }[];
    const accounts = new Set(rows.map((r) => this.accountOf(r.reporter_id) ?? r.reporter_id));
    if (accounts.size >= MODERATION.autoMuteReports) {
      this.mute(msg.from, now + MODERATION.autoMuteMs, 'Denúncias de outros jogadores');
      return { muted: true };
    }
    return { muted: false };
  }

  private mute(player: string, until: number, reason: string): void {
    this.db.prepare('INSERT INTO chat_mutes (player_id, until, reason) VALUES (?, ?, ?) ON CONFLICT(player_id) DO UPDATE SET until = excluded.until, reason = excluded.reason')
      .run(player, until, reason);
  }

  /** Fila de denúncias abertas, agrupadas por autor (para os administradores). */
  queue(): ReportGroup[] {
    const rows = this.db.prepare(`SELECT r.target_id, r.reporter_id, r.channel, r.text, r.reason, r.created_at, p.name
      FROM chat_reports r JOIN players p ON p.id = r.target_id WHERE r.status = 'open' ORDER BY r.created_at DESC LIMIT 500`)
      .all() as unknown as { target_id: string; reporter_id: string; channel: string; text: string; reason: string; created_at: number; name: string }[];
    const groups = new Map<string, ReportGroup & { who: Set<string> }>();
    for (const r of rows) {
      let g = groups.get(r.target_id);
      if (!g) { g = { targetId: r.target_id, name: r.name, reports: 0, reporters: 0, mutedUntil: this.mutedUntil(r.target_id), messages: [], who: new Set() }; groups.set(r.target_id, g); }
      g.reports++;
      g.who.add(r.reporter_id);
      if (g.messages.length < 8) g.messages.push({ text: r.text, channel: r.channel, at: r.created_at, reason: r.reason });
    }
    return [...groups.values()].map(({ who, ...g }) => ({ ...g, reporters: who.size })).sort((a, b) => b.reporters - a.reporters || b.reports - a.reports);
  }

  /** Decisão de um administrador sobre um autor denunciado. Devolve se o autor ficou sem falar. */
  act(adminAccount: string, target: string, rawAction: unknown): { silenced: boolean } {
    if (!this.isAdmin(adminAccount)) throw new GameError(403, 'Só a moderação pode fazer isso.');
    const action = ACTIONS.find((a) => a === rawAction);
    if (!action) throw new GameError(400, 'Ação inválida.');
    const now = this.now();
    if (action === 'mute24') this.mute(target, now + 86_400_000, 'Moderação: 24 h');
    else if (action === 'mute7d') this.mute(target, now + 7 * 86_400_000, 'Moderação: 7 dias');
    else if (action === 'ban') this.mute(target, BAN, 'Moderação: banido do chat');
    else if (action === 'unmute') this.db.prepare('DELETE FROM chat_mutes WHERE player_id = ?').run(target);
    this.db.prepare(`UPDATE chat_reports SET status = ? WHERE target_id = ? AND status = 'open'`).run(action === 'dismiss' || action === 'unmute' ? 'dismissed' : 'resolved', target);
    return { silenced: action === 'mute24' || action === 'mute7d' || action === 'ban' };
  }
}
