// Prática musical e orbes (GDD seções 05 a 07). Os números marcados como "a validar" no GDD
// ficam todos aqui, para o balanceamento não exigir mudança na lógica.
import type { InstrumentId } from './instruments';
import { BAR_STATS, CURRENCY_DEFS, STAT_DEFS, STAT_MAX, xpForNextLevel, type BarStat, type PlayerState } from './player';

export const ORB_KINDS = [...BAR_STATS, 'dinheiro', 'especial'] as const;
export type OrbKind = (typeof ORB_KINDS)[number];

/** Cores das orbes: as mesmas dos recursos no HUD. */
export const ORB_COLORS: Record<OrbKind, { color: string; light: string }> = {
  xp: STAT_DEFS.xp, energia: STAT_DEFS.energia, criatividade: STAT_DEFS.criatividade,
  fama: STAT_DEFS.fama, carisma: STAT_DEFS.carisma,
  dinheiro: CURRENCY_DEFS.dinheiro, especial: CURRENCY_DEFS.especial,
};

export const PRACTICE = {
  /** Posição X em que o personagem fica para tocar, ao lado do instrumento. */
  entryX: 700,
  /** Tempo por quadro. O número de quadros vem da largura de cada folha. */
  frameTime: 0.17,
  /** Intervalo entre orbes, em segundos (mín., máx.) — a validar. */
  spawnInterval: [0.9, 1.9],
  /** Velocidade de queda em pixels do cenário por segundo (mín., máx.) — a validar. */
  fallSpeed: [95, 150],
  /** Orbes comuns valem de 1 a 5 pontos; especiais, de 10 a 20 (GDD). */
  commonValue: [1, 5],
  specialValue: [10, 20],
  /** Chance base de orbe especial (GDD: 5% a 10%) e bônus por nível de afinidade acima do 1 — a validar. */
  specialChance: 0.07,
  specialChancePerAffinity: 0.01,
  /** Moeda especial: sempre 1%, sem nenhum bônus (regra absoluta do GDD). */
  currencyChance: 0.01,
  /** Quantidade de moeda por orbe — a definir no GDD. */
  currencyValue: 1,
  /** Peso de cada tipo de orbe comum no sorteio — a validar. */
  weights: { xp: 30, energia: 12, criatividade: 22, fama: 10, carisma: 11, dinheiro: 15 },
  /** Afinidade: 1 ponto oculto por segundo de prática; pontos totais para chegar a cada nível (1 a 5) — a validar. */
  affinityPerSecond: 1,
  affinityThresholds: [0, 300, 900, 2100, 4500],
} as const;

export interface OrbReward {
  kind: OrbKind;
  special: boolean;
  value: number;
}

const between = ([min, max]: readonly [number, number], roll: number): number => Math.round(min + (max - min) * roll);

/** Sorteia a próxima orbe. `random` devolve números em [0, 1), como Math.random. */
export function rollOrb(affinityLevel: number, random: () => number = Math.random): OrbReward {
  // A moeda especial tem sorteio próprio, separado da chance modificável de orbes especiais.
  if (random() < PRACTICE.currencyChance) return { kind: 'especial', special: true, value: PRACTICE.currencyValue };

  const entries = Object.entries(PRACTICE.weights) as [Exclude<OrbKind, 'especial'>, number][];
  let pick = random() * entries.reduce((sum, [, weight]) => sum + weight, 0);
  let kind = entries[0]![0];
  for (const [name, weight] of entries) {
    kind = name;
    pick -= weight;
    if (pick < 0) break;
  }
  const chance = PRACTICE.specialChance + PRACTICE.specialChancePerAffinity * Math.max(0, affinityLevel - 1);
  const special = random() < chance;
  return { kind, special, value: between(special ? PRACTICE.specialValue : PRACTICE.commonValue, random()) };
}

/** Aplica a recompensa de uma orbe coletada. Devolve `true` se o personagem subiu de nível. */
export function applyReward(player: PlayerState, orb: OrbReward): boolean {
  if (orb.kind === 'dinheiro') { player.dinheiro += orb.value; return false; }
  if (orb.kind === 'especial') { player.especial += orb.value; return false; }
  const stat: BarStat = orb.kind;
  if (stat !== 'xp') {
    player.stats[stat] = Math.min(STAT_MAX, player.stats[stat] + orb.value);
    return false;
  }
  let xp = player.stats.xp + orb.value;
  let leveled = false;
  let target = xpForNextLevel(player.nivel);
  while (xp >= target) {
    xp -= target;
    player.nivel++;
    leveled = true;
    target = xpForNextLevel(player.nivel);
  }
  player.stats.xp = xp;
  return leveled;
}

export const MAX_AFFINITY = PRACTICE.affinityThresholds.length;

/** Soma tempo de prática à afinidade oculta do instrumento. Devolve o novo nível se ele subiu. */
export function addPractice(player: PlayerState, instrument: InstrumentId, seconds: number): number | null {
  const affinity = player.afinidade[instrument];
  affinity.pontos += seconds * PRACTICE.affinityPerSecond;
  let level = affinity.nivel;
  while (level < MAX_AFFINITY && affinity.pontos >= PRACTICE.affinityThresholds[level]!) level++;
  if (level === affinity.nivel) return null;
  affinity.nivel = level;
  return level;
}

/** Folha de quadros do personagem tocando: uma por personagem (`m`/`f`) e instrumento. */
export const practiceSheet = (set: 'm' | 'f', instrument: InstrumentId): string => `room/play_${set}_${instrument}.png`;
