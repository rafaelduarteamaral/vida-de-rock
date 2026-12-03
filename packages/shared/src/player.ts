import { initialTutorial, parseTutorial, type TutorialState } from './tutorial';
import { readCareer, type Career } from './career';
import type { InstrumentId } from './instruments';
import { initialPets, parsePets, type PetState } from './pets';
import { initialMissions, parseMissions, type MissionState } from './missions';
import { initialIncome, parseIncome, type IncomeState } from './income';
import { parseAwayActivity, type AwayActivity } from './away-activity';
import { initialPlaceActivityState, parsePlaceActivityState, type PlaceActivityState } from './activities';
import { emptyBag, initialVitals, parseBag, parseVitals, type DrinkBag, type Vitals } from './vitals';
import { initialExtras, parseExtras, type ExtrasState } from './extras';

// Recursos do HUD (GDD seção 04). Cores e símbolos seguem o protótipo do quarto.

export const BAR_STATS = ['xp', 'energia', 'criatividade', 'fama', 'carisma'] as const;
export type BarStat = (typeof BAR_STATS)[number];

export interface StatDef {
  label: string;
  symbol: string;
  color: string;
  light: string;
}

export const STAT_DEFS: Record<BarStat, StatDef> = {
  xp: { label: 'XP', symbol: '★', color: '#178ed1', light: '#5ddafa' },
  energia: { label: 'Energia', symbol: 'ϟ', color: '#e5c30d', light: '#fff279' },
  criatividade: { label: 'Criatividade', symbol: '♫', color: '#d92b37', light: '#ff7771' },
  fama: { label: 'Fama', symbol: '★', color: '#7947bd', light: '#b38cf9' },
  carisma: { label: 'Carisma', symbol: '♥', color: '#d33c9d', light: '#ff9adb' },
};

export const CURRENCY_DEFS = {
  dinheiro: { symbol: '$', color: '#578f2c', light: '#a9db62' },
  especial: { symbol: '✦', color: '#d5a11c', light: '#ffdc63' },
} as const;

/** Limite dos atributos que não acumulam XP. */
export const STAT_MAX = 100;

/**
 * XP para passar do nível `level` para o próximo: 120 × nível^1,7 (médio-difícil). O nível 2 sai na
 * primeira sessão; o 10 leva semanas de jogo diário; depois disso cada nível é uma conquista.
 */
export function xpForNextLevel(level: number): number {
  return Math.round(120 * Math.max(1, level) ** 1.7 / 5) * 5;
}

/** Prêmio em dinheiro ao chegar num nível novo. */
export const levelReward = (level: number): number => 60 * level;

/**
 * Soma XP e sobe de nível quantas vezes for preciso; cada nível novo paga o prêmio. Devolve `true`
 * se subiu.
 */
export function grantXp(player: PlayerState, value: number): boolean {
  if (!(value > 0)) return false;
  let xp = player.stats.xp + value;
  let leveled = false;
  let target = xpForNextLevel(player.nivel);
  while (xp >= target) {
    xp -= target;
    player.nivel++;
    player.dinheiro += levelReward(player.nivel);
    leveled = true;
    target = xpForNextLevel(player.nivel);
  }
  player.stats.xp = xp;
  return leveled;
}

/** XP de cada atividade (além das orbes e das missões). */
export const XP_GAINS = {
  gig: 10,
  createSong: 50,
  produceSong: 60,
  attendShow: 20,
  fanAtMyShow: 5,
} as const;

/** O que cada nível libera (mostrado ao subir). */
export const LEVEL_UNLOCKS: Readonly<Record<number, string>> = {
  3: 'Agente Bruno Batera e shows públicos no Bar',
  4: 'Produção profissional no estúdio',
  6: 'Agente Carla Noturna e shows públicos na Boate',
  10: 'Agente Léo Arena e shows públicos no Palco grande',
};

export interface PlayerState {
  career: Career;
  nivel: number;
  stats: Record<BarStat, number>;
  dinheiro: number;
  especial: number;
  /** Afinidade por instrumento: nível visível (1 a 5) e pontos ocultos de progresso. */
  afinidade: Record<InstrumentId, { nivel: number; pontos: number }>;
  /** Bichos de estimação, comida e móveis de pet. */
  pets: PetState;
  /** Relógios da energia (recarga, prática, sono). */
  vitals: Vitals;
  /** Bebidas da lanchonete guardadas na mochila. */
  bebidas: DrinkBag;
  /** Missões diárias. */
  missoes: MissionState;
  /** Streaming, bicos do dia e contrato de gravadora (ver income.ts). */
  renda: IncomeState;
  /** O que o personagem está fazendo e segue fazendo com o jogo fechado (ver away.ts). */
  atividade: AwayActivity | null;
  /** Atividades nos lugares e missões da cidade (ver activities.ts). */
  cidade: PlaceActivityState;
  /** Primeiros passos (tutorial) e prêmio. */
  tutorial: TutorialState;
  /** Prêmio diário, conquistas e contadores (ver extras.ts). */
  extras: ExtrasState;
}

const INSTRUMENT_IDS: readonly InstrumentId[] = ['guitarra', 'violao', 'baixo', 'bateria', 'teclado', 'vocal'];

/** Valores iniciais ilustrativos, iguais aos do protótipo do quarto v0.1. */
export const initialPlayerState = (): PlayerState => ({
  nivel: 1,
  career: readCareer(),
  stats: { xp: 35, energia: 100, criatividade: 0, fama: 12, carisma: 20 },
  dinheiro: 500,
  especial: 0,
  pets: initialPets(),
  vitals: initialVitals(),
  bebidas: emptyBag(),
  missoes: initialMissions(),
  renda: initialIncome(),
  atividade: null,
  cidade: initialPlaceActivityState(),
  tutorial: initialTutorial(),
  extras: initialExtras(),
  afinidade: Object.fromEntries(INSTRUMENT_IDS.map((id) => [id, { nivel: 1, pontos: 0 }])) as PlayerState['afinidade'],
});

/** Valida um estado salvo; campos ausentes ou inválidos voltam ao valor inicial. */
export function parsePlayerState(raw: unknown): PlayerState {
  const state = initialPlayerState();
  if (typeof raw !== 'object' || raw === null) return state;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, fallback: number, max = Infinity): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(max, v) : fallback;
  state.nivel = Math.max(1, Math.floor(num(r.nivel, state.nivel)));
  state.career = readCareer(r.career as Partial<Career> | undefined);
  state.dinheiro = num(r.dinheiro, state.dinheiro);
  state.especial = num(r.especial, state.especial);
  state.pets = parsePets(r.pets);
  state.vitals = parseVitals(r.vitals);
  state.bebidas = parseBag(r.bebidas);
  state.missoes = parseMissions(r.missoes);
  state.renda = parseIncome(r.renda);
  state.atividade = parseAwayActivity(r.atividade);
  state.cidade = parsePlaceActivityState(r.cidade);
  state.tutorial = parseTutorial(r.tutorial);
  state.extras = parseExtras(r.extras);
  const stats = (typeof r.stats === 'object' && r.stats !== null ? r.stats : {}) as Record<string, unknown>;
  for (const stat of BAR_STATS) {
    const max = stat === 'xp' ? xpForNextLevel(state.nivel) : STAT_MAX;
    state.stats[stat] = num(stats[stat], state.stats[stat], max);
  }
  const affinity = (typeof r.afinidade === 'object' && r.afinidade !== null ? r.afinidade : {}) as Record<string, unknown>;
  for (const id of INSTRUMENT_IDS) {
    const saved = (typeof affinity[id] === 'object' && affinity[id] !== null ? affinity[id] : {}) as Record<string, unknown>;
    state.afinidade[id] = { nivel: Math.max(1, Math.min(5, Math.floor(num(saved.nivel, 1)))), pontos: num(saved.pontos, 0) };
  }
  return state;
}
