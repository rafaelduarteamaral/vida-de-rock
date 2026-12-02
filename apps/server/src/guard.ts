// Trava de ganhos do progresso. O progresso é calculado no aparelho (prática, bicos, missões, agentes),
// então o servidor não refaz cada conta: ele limita quanto dinheiro, XP, fama e ✦ podem aumentar
// entre um salvamento e outro, pelo tempo real que passou. Cada recurso tem um "balde" por personagem
// que enche com o tempo (`rate` por segundo, até `cap`) e esvazia com o que o jogador ganha.
// O que o próprio servidor paga (shows, ✦ comprado) entra no balde via `allowGains`.
// Os limites ficam bem acima do que dá para ganhar jogando, para nunca cortar quem joga de verdade.
import { grantXp, xpForNextLevel, type PlayerState } from '@vida-musical/shared';
import { type Db } from './db';

export type GuardedKind = 'dinheiro' | 'xp' | 'fama' | 'especial';
export const GUARDED: readonly GuardedKind[] = ['dinheiro', 'xp', 'fama', 'especial'];

/** Por recurso: quanto o balde enche por segundo e o máximo que ele guarda. */
export const GAIN_LIMITS: Record<GuardedKind, { rate: number; cap: number }> = {
  // Palco grande paga ~1.600 de uma vez; bicos, prêmios de nível e missões somam pouco por hora.
  dinheiro: { rate: 3, cap: 8_000 },
  // Orbes rendem ~2 XP/s no máximo; shows de agente dão até 180 de uma vez.
  xp: { rate: 4, cap: 2_500 },
  // Fama é uma barra de 0 a 100 que sobe devagar.
  fama: { rate: 0.1, cap: 60 },
  // ✦ das orbes: 1% de chance por orbe (~15 por hora). O comprado vem do servidor.
  especial: { rate: 0.02, cap: 10 },
};

/** XP total acumulado (níveis anteriores + barra atual). */
export function totalXp(p: PlayerState): number {
  let sum = p.stats.xp;
  for (let level = 1; level < p.nivel; level++) sum += xpForNextLevel(level);
  return sum;
}

const amount = (p: PlayerState, kind: GuardedKind): number =>
  kind === 'dinheiro' ? p.dinheiro : kind === 'especial' ? p.especial : kind === 'fama' ? p.stats.fama : totalXp(p);

interface Bucket { at: number; dinheiro: number; xp: number; fama: number; especial: number }

function ensureTable(db: Db): void {
  db.exec(`CREATE TABLE IF NOT EXISTS progress_guard (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    at INTEGER NOT NULL, dinheiro REAL NOT NULL, xp REAL NOT NULL, fama REAL NOT NULL, especial REAL NOT NULL
  )`);
}

function load(db: Db, player: string, now: number): Bucket {
  ensureTable(db);
  const row = db.prepare('SELECT at, dinheiro, xp, fama, especial FROM progress_guard WHERE player_id = ?').get(player) as unknown as Bucket | undefined;
  // Primeira vez: balde cheio (quem já estava jogando não é cortado na virada).
  const b: Bucket = row ?? { at: now, dinheiro: GAIN_LIMITS.dinheiro.cap, xp: GAIN_LIMITS.xp.cap, fama: GAIN_LIMITS.fama.cap, especial: GAIN_LIMITS.especial.cap };
  const dt = Math.max(0, (now - b.at) / 1000);
  for (const k of GUARDED) {
    const { rate, cap } = GAIN_LIMITS[k];
    // O que veio do servidor pode passar do teto; o tempo só enche até o teto.
    if (b[k] < cap) b[k] = Math.min(cap, b[k] + rate * dt);
  }
  b.at = now;
  return b;
}

function store(db: Db, player: string, b: Bucket): void {
  db.prepare(`INSERT INTO progress_guard (player_id, at, dinheiro, xp, fama, especial) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(player_id) DO UPDATE SET at = excluded.at, dinheiro = excluded.dinheiro, xp = excluded.xp, fama = excluded.fama, especial = excluded.especial`)
    .run(player, b.at, b.dinheiro, b.xp, b.fama, b.especial);
}

/** O servidor pagou isso ao jogador (show, compra): o aparelho pode somar sem ser cortado. */
export function allowGains(db: Db, player: string, delta: Partial<Record<GuardedKind, number>>, now = Date.now()): void {
  const b = load(db, player, now);
  for (const k of GUARDED) if ((delta[k] ?? 0) > 0) b[k] += delta[k]!;
  store(db, player, b);
}

/**
 * Confere o progresso novo contra o salvo: o que subir além do balde é cortado (o resto do progresso
 * é salvo normalmente). Gastos e perdas nunca são limitados. Devolve o que foi cortado, para o log.
 */
export function guardProgress(db: Db, player: string, prev: PlayerState, next: PlayerState, now = Date.now()): Partial<Record<GuardedKind, number>> {
  const b = load(db, player, now);
  const cut: Partial<Record<GuardedKind, number>> = {};
  for (const k of GUARDED) {
    const gain = amount(next, k) - amount(prev, k);
    if (gain <= 0) continue;
    const allowed = Math.max(0, Math.floor(b[k]));
    if (gain > allowed) {
      cut[k] = gain - allowed;
      if (k === 'dinheiro') next.dinheiro = prev.dinheiro + allowed;
      else if (k === 'especial') next.especial = prev.especial + allowed;
      else if (k === 'fama') next.stats.fama = prev.stats.fama + allowed;
      else {
        // Volta ao nível/XP salvos e soma só o permitido (o prêmio em dinheiro do nível fica de fora).
        const tmp = structuredClone(prev);
        grantXp(tmp, allowed);
        next.nivel = tmp.nivel;
        next.stats.xp = tmp.stats.xp;
      }
      b[k] -= allowed;
    } else b[k] -= gain;
  }
  store(db, player, b);
  return cut;
}
