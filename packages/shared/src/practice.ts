// Prática musical e orbes (GDD seções 05 a 07). Os números marcados como "a validar" no GDD
// ficam todos aqui, para o balanceamento não exigir mudança na lógica.
import type { InstrumentId } from './instruments';
import { BAR_STATS, CURRENCY_DEFS, STAT_DEFS, STAT_MAX, grantXp, type BarStat, type PlayerState } from './player';
import { MISSION_BONUS, missionById, missionComplete, syncMissions, trackMission } from './missions';
import { spendPractice } from './vitals';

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
  /**
   * Intervalo entre orbes, em segundos (mín., máx.): ~1 orbe a cada 14 s. Uma barra de energia dura
   * 2h30 de prática (ver ENERGY em vitals.ts), seis vezes mais que os 25 min de antes; as orbes ficaram
   * seis vezes mais raras para a barra render o mesmo que rendia (~600 XP e ~$830 ao vivo).
   */
  spawnInterval: [10, 18],
  /** Velocidade de queda em pixels do cenário por segundo (mín., máx.) — a validar. */
  fallSpeed: [95, 150],
  /**
   * Valor de cada tipo de orbe: [comum, especial]. Dentro das faixas do GDD (comuns 1 a 5, especiais
   * 10 a 20), mais estreitas em fama e energia: fama vem sobretudo dos shows, e a energia das orbes
   * não pode pagar a própria prática (senão dá para praticar para sempre).
   */
  values: {
    xp: [[1, 2], [10, 12]],
    energia: [[1, 1], [10, 10]],
    criatividade: [[1, 2], [10, 12]],
    fama: [[1, 1], [10, 10]],
    carisma: [[1, 2], [10, 12]],
    dinheiro: [[1, 4], [10, 20]],
  } satisfies Record<Exclude<OrbKind, 'especial'>, readonly [readonly [number, number], readonly [number, number]]>,
  /** Chance base de orbe especial (GDD: 5% a 10%) e bônus por nível de afinidade acima do 1 — a validar. */
  specialChance: 0.07,
  specialChancePerAffinity: 0.01,
  /** Moeda especial: sempre 1%, sem nenhum bônus (regra absoluta do GDD). */
  currencyChance: 0.01,
  /** Quantidade de moeda por orbe — a definir no GDD. */
  currencyValue: 1,
  /** Peso de cada tipo de orbe no sorteio. */
  // A prática gasta 1 de energia a cada 90 s; as orbes de energia devolvem menos da metade disso.
  weights: { xp: 30, energia: 3, criatividade: 4, fama: 1, carisma: 5, dinheiro: 25 },
  /** Afinidade: 1 ponto oculto por segundo de prática; pontos totais para chegar a cada nível (1 a 5) — a validar. */
  affinityPerSecond: 1,
  // Seis vezes os limites antigos, pelo mesmo motivo das orbes: nível 5 pede 7h30 de prática.
  affinityThresholds: [0, 1800, 5400, 12600, 27000],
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
  return { kind, special, value: between(PRACTICE.values[kind][special ? 1 : 0], random()) };
}

/** Aplica a recompensa de uma orbe coletada. Devolve `true` se o personagem subiu de nível. */
export function applyReward(player: PlayerState, orb: OrbReward, now = Date.now()): boolean {
  trackMission(player, 'orbe', 1, now);
  if (orb.kind === 'dinheiro') { player.dinheiro += orb.value; return false; }
  if (orb.kind === 'especial') { player.especial += orb.value; return false; }
  const stat: BarStat = orb.kind;
  if (stat !== 'xp') {
    player.stats[stat] = Math.min(STAT_MAX, player.stats[stat] + orb.value);
    return false;
  }
  return grantXp(player, orb.value);
}

/** Resgata uma missão diária completa. Devolve a mensagem de erro, ou null. */
export function claimMission(player: PlayerState, id: string, now = Date.now()): string | null {
  const m = syncMissions(player, now);
  const def = missionById(id);
  if (!def || !m.ids.includes(id)) return 'Essa missão não é de hoje.';
  if (m.resgatadas.includes(id)) return 'Recompensa já resgatada.';
  if (!missionComplete(m, id)) return 'Complete a missão primeiro.';
  m.resgatadas.push(id);
  player.dinheiro += def.dinheiro;
  grantXp(player, def.xp);
  return null;
}

/** Bônus por completar e resgatar todas as missões do dia. */
export function claimMissionBonus(player: PlayerState, now = Date.now()): string | null {
  const m = syncMissions(player, now);
  if (m.bonus) return 'Bônus de hoje já resgatado.';
  if (m.resgatadas.length < m.ids.length) return 'Resgate todas as missões de hoje primeiro.';
  m.bonus = true;
  player.dinheiro += MISSION_BONUS.dinheiro;
  grantXp(player, MISSION_BONUS.xp);
  return null;
}

export const MAX_AFFINITY = PRACTICE.affinityThresholds.length;

/** Soma tempo de prática à afinidade oculta do instrumento. Devolve o novo nível se ele subiu. */
export function addPractice(player: PlayerState, instrument: InstrumentId, seconds: number, now = Date.now()): number | null {
  trackMission(player, 'praticar', seconds, now);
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

/** O que rendeu a prática enquanto o jogo estava em segundo plano. */
export interface PracticeCatchUp {
  /** Segundos de prática que contaram (para quando a energia acaba). */
  seconds: number;
  orbs: number;
  /** Soma de cada recurso ganho nas orbes. */
  totals: Partial<Record<OrbKind, number>>;
  /** Novo nível de afinidade, se subiu. */
  level: number | null;
  leveled: boolean;
  /** A energia acabou no meio do tempo fora. */
  outOfEnergy: boolean;
}

/**
 * Prática com a aba em segundo plano e a coleta automática ligada: o navegador para de desenhar o jogo,
 * então as orbes desse tempo são sorteadas aqui, no mesmo ritmo da tela, e coletadas direto. A energia
 * é cobrada trecho a trecho; quando acaba, a prática para e só o tempo até ali conta.
 */
export function practiceCatchUp(player: PlayerState, instrument: InstrumentId, seconds: number,
  now = Date.now(), random: () => number = Math.random): PracticeCatchUp {
  const out: PracticeCatchUp = { seconds: 0, orbs: 0, totals: {}, level: null, leveled: false, outOfEnergy: false };
  let left = Math.max(0, seconds);
  while (left > 0) {
    const [min, max] = PRACTICE.spawnInterval;
    const step = Math.min(left, min + random() * (max - min));
    if (!spendPractice(player, step, now)) { out.outOfEnergy = true; break; }
    out.seconds += step;
    left -= step;
    if (left <= 0 && step < min) break; // sobra curta: não chega a cair outra orbe
    const orb = rollOrb(player.afinidade[instrument].nivel, random);
    if (applyReward(player, orb, now)) out.leveled = true;
    out.orbs++;
    out.totals[orb.kind] = (out.totals[orb.kind] ?? 0) + orb.value;
  }
  out.level = addPractice(player, instrument, out.seconds, now);
  return out;
}
