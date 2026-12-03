// Jogo ocioso: o que o personagem está fazendo continua com o jogo fechado. Dormir e praticar com a
// coleta automática ficam anotados no progresso com a hora (do servidor) até onde já foram contados;
// na volta, `settleAway` acerta o período de ausência pelo relógio, como o streaming (income.ts).
import { brasiliaHour } from './daylight';
import type { AwayKind } from './away-activity';
import type { InstrumentId } from './instruments';
import { STAT_MAX, grantXp, type PlayerState } from './player';
import { PRACTICE, addPractice } from './practice';
import { ENERGY, sleepTick, spendPractice } from './vitals';

export const AWAY = {
  /** Ausência máxima que conta: quem some por dias não volta com uma fortuna. */
  maxHours: 12,
  /** Abaixo disto (recarregar a página) o acerto é feito sem aviso. */
  reportAfterSec: 120,
  /** A prática com o jogo fechado rende esta parte do que as orbes comuns dariam ao vivo. */
  practiceShare: 0.5,
} as const;

/** Começa (ou troca) a atividade que segue com o jogo fechado. */
export function startActivity(player: PlayerState, tipo: AwayKind, now: number, instrumento?: InstrumentId): void {
  player.atividade = tipo === 'praticar' && instrumento ? { tipo, desde: now, instrumento } : { tipo: 'dormir', desde: now };
}

/** Com o jogo aberto a cena já conta o tempo: avança a marca para a ausência não contar de novo. */
export function touchActivity(player: PlayerState, now: number): void {
  if (player.atividade) player.atividade.desde = now;
}

export function stopActivity(player: PlayerState): void {
  player.atividade = null;
}

/** Quanto cada tipo de orbe comum rende por segundo de prática ao vivo, em média. */
function orbRates(): Record<'xp' | 'criatividade' | 'fama' | 'carisma' | 'dinheiro', number> {
  const total = Object.values(PRACTICE.weights).reduce((a, b) => a + b, 0);
  const orbsPerSec = 2 / (PRACTICE.spawnInterval[0] + PRACTICE.spawnInterval[1]);
  const rate = (kind: 'xp' | 'criatividade' | 'fama' | 'carisma' | 'dinheiro'): number => {
    const [min, max] = PRACTICE.values[kind][0];
    return orbsPerSec * (PRACTICE.weights[kind] / total) * ((min + max) / 2);
  };
  return { xp: rate('xp'), criatividade: rate('criatividade'), fama: rate('fama'), carisma: rate('carisma'), dinheiro: rate('dinheiro') };
}

export interface AwayReport {
  tipo: AwayKind;
  /** Segundos de ausência que contaram (já com o teto). */
  seconds: number;
  /** A ausência passou do teto. */
  capped: boolean;
  /** Energia ganha dormindo (positiva) ou gasta praticando (negativa). */
  energia: number;
  /** O sono encheu a barra, ou a prática parou por falta de energia. */
  ended: boolean;
  instrumento?: InstrumentId;
  /** Segundos de prática de fato (até a energia acabar). */
  practiced: number;
  xp: number;
  dinheiro: number;
  criatividade: number;
  fama: number;
  carisma: number;
  /** Novo nível de afinidade com o instrumento, se subiu. */
  afinidade: number | null;
  /** Subiu de nível de carreira. */
  leveled: boolean;
  /** Vale mostrar o resumo (ausência longa o bastante). */
  show: boolean;
}

/**
 * Acerta o que a atividade rendeu enquanto o jogo esteve fechado e encerra a atividade (o personagem
 * volta acordado e parado). Devolve null se não havia nada em andamento.
 */
export function settleAway(player: PlayerState, now: number): AwayReport | null {
  const activity = player.atividade;
  if (!activity) return null;
  player.atividade = null;
  const elapsed = Math.max(0, (now - activity.desde) / 1000);
  const seconds = Math.min(AWAY.maxHours * 3600, elapsed);
  const report: AwayReport = {
    tipo: activity.tipo, seconds, capped: elapsed > seconds, energia: 0, ended: false, practiced: 0,
    xp: 0, dinheiro: 0, criatividade: 0, fama: 0, carisma: 0, afinidade: null, leveled: false,
    show: seconds >= AWAY.reportAfterSec,
  };
  if (seconds <= 0) return report;
  const start = now - seconds * 1000;
  const before = player.stats.energia;

  if (activity.tipo === 'dormir') {
    // Minuto a minuto, porque a noite (22h–6h de Brasília) rende o dobro.
    for (let t = 0; t < seconds && player.stats.energia < STAT_MAX; t += 60) {
      const at = start + t * 1000;
      sleepTick(player, Math.min(60, seconds - t), brasiliaHour(at), at);
    }
    report.energia = player.stats.energia - before;
    report.ended = player.stats.energia >= STAT_MAX;
    return report;
  }

  const instrument = activity.instrumento!;
  report.instrumento = instrument;
  // Pratica até a energia acabar: 1 ponto a cada ENERGY.practiceCostEverySec.
  const lasts = Math.max(0, before * ENERGY.practiceCostEverySec - player.vitals.praticaSeg);
  const practiced = Math.min(seconds, lasts);
  report.practiced = practiced;
  report.ended = !spendPractice(player, practiced, now);
  report.energia = player.stats.energia - before;
  report.afinidade = addPractice(player, instrument, practiced, now);
  const rates = orbRates();
  const gain = (kind: keyof typeof rates): number => Math.floor(practiced * rates[kind] * AWAY.practiceShare);
  for (const stat of ['criatividade', 'fama', 'carisma'] as const) {
    const value = Math.min(STAT_MAX - player.stats[stat], gain(stat));
    player.stats[stat] += value;
    report[stat] = value;
  }
  report.dinheiro = gain('dinheiro');
  player.dinheiro += report.dinheiro;
  report.xp = gain('xp');
  report.leveled = grantXp(player, report.xp);
  return report;
}
