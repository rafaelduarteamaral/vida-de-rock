// Missões diárias (GDD 16): todo dia, pela data de Brasília, cada personagem recebe 4 objetivos de
// carreira sorteados. Cada um vale XP e dinheiro; completar todos dá um bônus. Sem penalidade por
// ausência: missões não feitas simplesmente somem na virada do dia.
import { GAME_TIME_ZONE } from './daylight';
import type { PlayerState } from './player';
import { markTutorial } from './tutorial';

export type MissionEvent = 'praticar' | 'orbe' | 'dormir' | 'show' | 'viagem' | 'compra' | 'bebida' | 'local' | 'energia' | 'compor' | 'bico';

export interface MissionDef {
  id: string;
  label: string;
  event: MissionEvent;
  /** Meta na unidade do evento (segundos de prática, orbes, pontos de energia...). */
  goal: number;
  /** Como mostrar o progresso: segundos viram minutos. */
  unit?: 'min';
  xp: number;
  dinheiro: number;
}

export const MISSION_POOL: readonly MissionDef[] = [
  { id: 'praticar_5', label: 'Pratique por 5 minutos', event: 'praticar', goal: 300, unit: 'min', xp: 25, dinheiro: 60 },
  { id: 'praticar_15', label: 'Pratique por 15 minutos', event: 'praticar', goal: 900, unit: 'min', xp: 60, dinheiro: 140 },
  { id: 'orbes_20', label: 'Colete 20 orbes', event: 'orbe', goal: 20, xp: 25, dinheiro: 60 },
  { id: 'orbes_50', label: 'Colete 50 orbes', event: 'orbe', goal: 50, xp: 55, dinheiro: 130 },
  { id: 'dormir_30', label: 'Recupere 30 de energia dormindo', event: 'dormir', goal: 30, xp: 20, dinheiro: 50 },
  { id: 'show_1', label: 'Faça um show', event: 'show', goal: 1, xp: 50, dinheiro: 120 },
  { id: 'viagem_2', label: 'Faça 2 viagens pela cidade', event: 'viagem', goal: 2, xp: 20, dinheiro: 50 },
  { id: 'compra_1', label: 'Compre algo numa loja', event: 'compra', goal: 1, xp: 15, dinheiro: 40 },
  { id: 'bebida_1', label: 'Tome uma bebida da lanchonete', event: 'bebida', goal: 1, xp: 15, dinheiro: 40 },
  { id: 'local_3', label: 'Visite 3 lugares da cidade', event: 'local', goal: 3, xp: 25, dinheiro: 60 },
  { id: 'compor_1', label: 'Crie uma música no laptop', event: 'compor', goal: 1, xp: 40, dinheiro: 80 },
  { id: 'energia_25', label: 'Gaste 25 de energia', event: 'energia', goal: 25, xp: 25, dinheiro: 60 },
];
export const MISSIONS_PER_DAY = 4;
export const MISSION_BONUS = { xp: 60, dinheiro: 200 } as const;
export const missionById = (id: string): MissionDef | undefined => MISSION_POOL.find((m) => m.id === id);

export interface MissionState {
  /** Dia (AAAA-MM-DD, Brasília) das missões atuais. */
  dia: string;
  /** Semente do personagem para o sorteio (fixa para sempre). */
  semente: number;
  ids: string[];
  progresso: Record<string, number>;
  resgatadas: string[];
  bonus: boolean;
}

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: GAME_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
/** Data de Brasília (AAAA-MM-DD) de um instante. */
export const missionDay = (ms: number): string => dayFormat.format(new Date(ms));

/** Gerador simples e determinístico (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hashDay = (day: string): number => [...day].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

/** As missões do dia para a semente: 4 distintas, sem repetir o mesmo tipo de evento. */
export function dailyMissionIds(day: string, seed: number): string[] {
  const random = rng(hashDay(day) ^ seed);
  const pool = [...MISSION_POOL];
  const picked: MissionDef[] = [];
  while (picked.length < MISSIONS_PER_DAY && pool.length) {
    const m = pool.splice(Math.floor(random() * pool.length), 1)[0]!;
    if (!picked.some((p) => p.event === m.event)) picked.push(m);
  }
  return picked.map((m) => m.id);
}

export function initialMissions(seed = Math.floor(Math.random() * 2 ** 31)): MissionState {
  return { dia: '', semente: seed, ids: [], progresso: {}, resgatadas: [], bonus: false };
}

export function parseMissions(raw: unknown): MissionState {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const state = initialMissions(typeof r.semente === 'number' && Number.isInteger(r.semente) ? r.semente : undefined);
  if (typeof r.dia === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.dia)) state.dia = r.dia;
  if (Array.isArray(r.ids)) state.ids = r.ids.filter((id): id is string => typeof id === 'string' && Boolean(missionById(id))).slice(0, MISSIONS_PER_DAY);
  const prog = (typeof r.progresso === 'object' && r.progresso !== null ? r.progresso : {}) as Record<string, unknown>;
  for (const id of state.ids) {
    const v = prog[id];
    state.progresso[id] = typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(v, missionById(id)!.goal) : 0;
  }
  if (Array.isArray(r.resgatadas)) state.resgatadas = r.resgatadas.filter((id): id is string => typeof id === 'string' && state.ids.includes(id));
  state.bonus = r.bonus === true;
  return state;
}

/** Troca para as missões de hoje, se o dia virou. */
export function syncMissions(player: PlayerState, now = Date.now()): MissionState {
  const m = player.missoes;
  const today = missionDay(now);
  if (m.dia !== today || m.ids.length === 0) {
    m.dia = today;
    m.ids = dailyMissionIds(today, m.semente);
    m.progresso = Object.fromEntries(m.ids.map((id) => [id, 0]));
    m.resgatadas = [];
    m.bonus = false;
  }
  return m;
}

/** Conta um evento nas missões de hoje. Devolve as missões que ficaram completas agora. */
export function trackMission(player: PlayerState, event: MissionEvent, amount: number, now = Date.now()): MissionDef[] {
  // Os primeiros passos (tutorial) contam as mesmas ações.
  if (amount > 0 && (event === 'praticar' || event === 'viagem' || event === 'bico' || event === 'show')) markTutorial(player, event);
  if (amount > 0 && event === 'compor') markTutorial(player, 'musica');
  if (!(amount > 0) || !player.missoes) return [];
  const m = syncMissions(player, now);
  const done: MissionDef[] = [];
  for (const id of m.ids) {
    const def = missionById(id)!;
    if (def.event !== event) continue;
    const before = m.progresso[id] ?? 0;
    const after = Math.min(def.goal, before + amount);
    m.progresso[id] = after;
    if (before < def.goal && after >= def.goal) done.push(def);
  }
  return done;
}

export const missionComplete = (m: MissionState, id: string): boolean => (m.progresso[id] ?? 0) >= (missionById(id)?.goal ?? Infinity);

/** Ms até a virada do dia em Brasília (UTC-3, sem horário de verão). */
export function msToNextMissionDay(now = Date.now()): number {
  const BRT = -3 * 3_600_000;
  const local = now + BRT;
  const nextMidnight = (Math.floor(local / 86_400_000) + 1) * 86_400_000;
  return nextMidnight - local;
}
