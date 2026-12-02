// Agentes e shows (GDD 09–11). O agente abre as categorias de show: garagem → bar → boate → palco
// grande, cada uma num palco da cidade e com fama própria (0–100). Todo personagem começa com a Marina
// (Agência Panorama), sem custo; agentes melhores pedem nível, contratação, mensalidade semanal e
// comissão sobre o cachê. Tudo em moeda padrão.
import type { PlayerState } from './player';
import { STAT_MAX, grantXp } from './player';
import { trackMission } from './missions';
import { spendEnergy } from './vitals';

export const SHOW_CATEGORIES = ['garagem', 'bar', 'boate', 'palco'] as const;
export type ShowCategory = (typeof SHOW_CATEGORIES)[number];

export interface ShowCategoryDef {
  label: string;
  /** Local da cidade (id do Place) onde a apresentação acontece. */
  venue: string;
  energia: number;
  /** Cachê base, antes da fama, da afinidade, do carisma e da comissão. */
  cache: number;
  /** Fama ganha na categoria por show (antes do carisma). */
  fama: number;
  /** XP do show. */
  xp: number;
}

export const SHOW_DEFS: Record<ShowCategory, ShowCategoryDef> = {
  garagem: { label: 'Garagem', venue: '3.2', energia: 10, cache: 120, fama: 4, xp: 35 },
  bar: { label: 'Bar', venue: '6.5', energia: 18, cache: 280, fama: 5, xp: 60 },
  boate: { label: 'Boate', venue: '3.4', energia: 28, cache: 650, fama: 6, xp: 100 },
  palco: { label: 'Palco grande', venue: '2.0', energia: 40, cache: 1600, fama: 8, xp: 180 },
};

export interface AgentDef {
  id: string;
  name: string;
  office: string;
  /** Nível mínimo do personagem para contratar. */
  nivel: number;
  contrato: number;
  semanal: number;
  /** Fração do cachê bruto que fica com o agente. */
  comissao: number;
  categorias: readonly ShowCategory[];
  about: string;
}

export const AGENTS: readonly AgentDef[] = [
  { id: 'marina', name: 'Marina', office: 'Agência Panorama', nivel: 1, contrato: 0, semanal: 0, comissao: 0.2, categorias: ['garagem'],
    about: 'Começou agenciando a banda do primo. Arruma shows de garagem e, de vez em quando, um bar.' },
  { id: 'bruno', name: 'Bruno Batera', office: 'Som de Bar Produções', nivel: 3, contrato: 350, semanal: 50, comissao: 0.15, categorias: ['garagem', 'bar'],
    about: 'Conhece todo dono de bar da cidade. Garante palco toda semana.' },
  { id: 'carla', name: 'Carla Noturna', office: 'Noite Paulistana', nivel: 6, contrato: 1200, semanal: 180, comissao: 0.12, categorias: ['garagem', 'bar', 'boate'],
    about: 'Lista VIP em todas as boates. Leva o seu som para a pista.' },
  { id: 'leo', name: 'Léo Arena', office: 'Grandes Palcos', nivel: 10, contrato: 4000, semanal: 500, comissao: 0.1, categorias: ['garagem', 'bar', 'boate', 'palco'],
    about: 'Já lotou a Praça da Sé. Só trabalha com quem tem estrada.' },
];
export const agentById = (id: string | undefined): AgentDef | undefined => AGENTS.find((a) => a.id === id);

export const WEEK_MS = 7 * 86_400_000;

/** Contrato atual. Sem contrato salvo, vale a Marina (agente inicial, sem custo). */
export interface AgentContract { id: string; desde: number; pagoAte: number }

export function parseContract(raw: unknown): AgentContract | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  if (!agentById(r.id as string)) return undefined;
  const t = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  return { id: r.id as string, desde: t(r.desde), pagoAte: t(r.pagoAte) };
}

export const currentAgent = (player: PlayerState): AgentDef => agentById(player.career.agente?.id) ?? AGENTS[0]!;

/** Mensalidade em atraso (0 se em dia ou se o agente não cobra). */
export function feeDue(player: PlayerState, now = Date.now()): number {
  const agent = currentAgent(player);
  const contract = player.career.agente;
  if (!agent.semanal || !contract || now <= contract.pagoAte) return 0;
  const weeks = Math.ceil((now - contract.pagoAte) / WEEK_MS);
  return weeks * agent.semanal;
}

/** Contrata um agente: paga a contratação e a primeira semana. Devolve a mensagem de erro, ou null. */
export function hireAgent(player: PlayerState, id: string, now = Date.now()): string | null {
  const agent = agentById(id);
  if (!agent) return 'Agente desconhecido.';
  if (currentAgent(player).id === id) return `${agent.name} já é seu agente.`;
  if (player.nivel < agent.nivel) return `${agent.name} só trabalha com artistas a partir do nível ${agent.nivel}.`;
  if (feeDue(player, now)) return 'Acerte a mensalidade do agente atual antes de trocar.';
  const cost = agent.contrato + agent.semanal;
  if (player.dinheiro < cost) return `Saldo insuficiente: a contratação e a primeira semana custam $ ${cost}.`;
  player.dinheiro -= cost;
  player.career.agente = { id, desde: now, pagoAte: now + WEEK_MS };
  return null;
}

/** Paga a mensalidade em atraso. Devolve a mensagem de erro, ou null. */
export function payFee(player: PlayerState, now = Date.now()): string | null {
  const due = feeDue(player, now);
  const contract = player.career.agente;
  if (!due || !contract) return 'Não há mensalidade em atraso.';
  if (player.dinheiro < due) return `Saldo insuficiente: faltam $ ${due - player.dinheiro}.`;
  player.dinheiro -= due;
  contract.pagoAte += Math.ceil((now - contract.pagoAte) / WEEK_MS) * WEEK_MS;
  return null;
}

const hash = (s: string): number => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 11);

/** Categorias que o agente oferece no dia. A Marina às vezes (1 dia em 3) arruma um bar. */
export function offeredCategories(player: PlayerState, day: string): ShowCategory[] {
  const agent = currentAgent(player);
  const list = [...agent.categorias];
  if (agent.id === 'marina' && hash(day + player.missoes.semente) % 3 === 0) list.push('bar');
  return list;
}

/** Fama em cada categoria (0–100). */
export type CategoryFame = Record<ShowCategory, number>;
export const emptyFame = (): CategoryFame => Object.fromEntries(SHOW_CATEGORIES.map((c) => [c, 0])) as CategoryFame;
export function parseFame(raw: unknown): CategoryFame {
  const fame = emptyFame();
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  for (const c of SHOW_CATEGORIES) { const v = r[c]; fame[c] = typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0; }
  return fame;
}

/** Carisma que dá para investir num show (opcional, GDD 09). */
export const MAX_CHARISMA_BET = 30;

export interface ShowResult {
  bruto: number;
  comissao: number;
  liquido: number;
  fama: number;
  energia: number;
  carisma: number;
  xp: number;
}

/**
 * Apresenta um show agendado. Gasta energia (obrigatória) e o carisma escolhido (opcional), paga o
 * cachê (com fama da categoria, afinidade e carisma, menos a comissão) e soma fama. Devolve o
 * relatório, ou a mensagem de erro.
 */
export function performShow(player: PlayerState, category: ShowCategory, carismaBet: number, affinityLevel: number, now = Date.now()): ShowResult | string {
  const def = SHOW_DEFS[category];
  const carisma = Math.max(0, Math.min(MAX_CHARISMA_BET, Math.floor(carismaBet), Math.floor(player.stats.carisma)));
  if (player.stats.energia < def.energia) return `Energia insuficiente: o show pede ${def.energia}. Durma ou tome algo na lanchonete.`;
  spendEnergy(player, def.energia, now);
  player.stats.carisma -= carisma;
  const fameNow = player.career.fama[category];
  // Qualidade da música (GDD 10): cada faixa profissional do repertório soma 5% (até 20%).
  const pro = Math.min(0.2, player.career.songs.filter((s) => s.quality === 'pro').length * 0.05);
  const multiplier = 1 + fameNow / 200 + 0.05 * Math.max(0, affinityLevel - 1) + carisma * 0.01 + pro;
  const bruto = Math.round(def.cache * multiplier);
  const comissao = Math.round(bruto * currentAgent(player).comissao);
  const liquido = bruto - comissao;
  const fama = Math.round(def.fama * (1 + carisma * 0.02) * 10) / 10;
  player.dinheiro += liquido;
  player.career.fama[category] = Math.min(100, fameNow + fama);
  player.stats.fama = Math.min(STAT_MAX, player.stats.fama + Math.max(1, Math.round(fama / 2)));
  trackMission(player, 'show', 1, now);
  player.extras.contadores.showsFeitos++;
  grantXp(player, def.xp);
  return { bruto, comissao, liquido, fama, energia: def.energia, carisma, xp: def.xp };
}
