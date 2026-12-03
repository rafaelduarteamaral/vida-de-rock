// Energia do personagem: recarga com o tempo de jogo aberto, gasto ao praticar e nos shows, sono que
// recupera (mais rápido à noite, pelo horário de Brasília) e bebidas da lanchonete.
// GDD 05: máximo de 100; com o jogo fechado não há recarga; sem barras de fome, sede ou higiene.
import { STAT_MAX, type PlayerState } from './player';
import { trackMission } from './missions';
import { tutorialSleep } from './tutorial';

export const ENERGY = {
  /**
   * O dia do músico se mede em horas: uma barra cheia aguenta umas 2h30 de prática seguida e o sono
   * leva horas para repor. A recarga de quem só está acordado é um fiapo (+1 a cada 10 minutos, com o
   * jogo aberto), bem menor que o sono — senão ninguém precisaria dormir.
   */
  regenAmount: 1,
  regenEverySec: 600,
  /** Praticar gasta 1 de energia a cada 90 segundos (100 em 2h30). */
  practiceCostEverySec: 90,
  /** Dormir recupera esta energia por minuto (100 em 3h20); à noite (22h–6h de Brasília), o dobro (1h40). */
  sleepPerMinute: 0.5,
  nightMultiplier: 2,
} as const;

/** Noite para o sono render mais: das 22h às 6h. */
export const isNight = (hour: number): boolean => hour >= 22 || hour < 6;

/** Relógios internos da energia (segundos acumulados até a próxima unidade). */
export interface Vitals {
  recargaSeg: number;
  praticaSeg: number;
  sonoSeg: number;
  /** Relógios da queda de fama, carisma e criatividade (ver DECAY). */
  famaSeg: number;
  carismaSeg: number;
  criatividadeSeg: number;
}
export const initialVitals = (): Vitals => ({ recargaSeg: 0, praticaSeg: 0, sonoSeg: 0, famaSeg: 0, carismaSeg: 0, criatividadeSeg: 0 });

const num = (v: unknown, max: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(max, v) : 0);
export function parseVitals(raw: unknown): Vitals {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    recargaSeg: num(r.recargaSeg, ENERGY.regenEverySec), praticaSeg: num(r.praticaSeg, ENERGY.practiceCostEverySec), sonoSeg: num(r.sonoSeg, 60 / ENERGY.sleepPerMinute),
    famaSeg: num(r.famaSeg, DECAY.fama.every), carismaSeg: num(r.carismaSeg, DECAY.carisma.every), criatividadeSeg: num(r.criatividadeSeg, DECAY.criatividade.every),
  };
}

export const addEnergy = (player: PlayerState, amount: number): number => {
  const before = player.stats.energia;
  player.stats.energia = Math.min(STAT_MAX, before + amount);
  return player.stats.energia - before;
};

/** Recarga automática: chamada a cada segundo com o jogo aberto. Devolve a energia ganha (0 ou 1). */
export function tickRecharge(player: PlayerState, seconds: number): number {
  if (player.stats.energia >= STAT_MAX) { player.vitals.recargaSeg = 0; return 0; }
  player.vitals.recargaSeg += seconds;
  if (player.vitals.recargaSeg < ENERGY.regenEverySec) return 0;
  player.vitals.recargaSeg = 0;
  return addEnergy(player, ENERGY.regenAmount);
}

/**
 * Queda dos atributos com o tempo de jogo aberto (com o jogo fechado nada cai, como no GDD 05):
 * a fama esfria sem shows nem músicas tocando, o carisma cansa e as ideias que você não usa escapam.
 * Cada um só cai até um piso; a fama tem piso maior conforme o nível (a carreira não some).
 */
export const DECAY = {
  fama: { every: 240, floor: (nivel: number) => Math.min(40, nivel * 4) },
  carisma: { every: 180, floor: () => 15 },
  criatividade: { every: 300, floor: () => 25 },
} as const;
const DECAY_KEYS = { fama: 'famaSeg', carisma: 'carismaSeg', criatividade: 'criatividadeSeg' } as const;

/** Chamada a cada segundo com o jogo aberto. Devolve quanto caiu de cada atributo (vazio se nada). */
export function tickDecay(player: PlayerState, seconds: number): Partial<Record<keyof typeof DECAY, number>> {
  const out: Partial<Record<keyof typeof DECAY, number>> = {};
  for (const stat of Object.keys(DECAY) as (keyof typeof DECAY)[]) {
    const rule = DECAY[stat];
    const key = DECAY_KEYS[stat];
    const floor = rule.floor(player.nivel);
    if (player.stats[stat] <= floor) { player.vitals[key] = 0; continue; }
    player.vitals[key] += seconds;
    if (player.vitals[key] < rule.every) continue;
    player.vitals[key] -= rule.every;
    const before = player.stats[stat];
    player.stats[stat] = Math.max(floor, before - 1);
    if (player.stats[stat] < before) out[stat] = before - player.stats[stat];
  }
  return out;
}

/** Segundos até a próxima recarga automática, ou null com a energia cheia. */
export const secondsToRecharge = (player: PlayerState): number | null =>
  player.stats.energia >= STAT_MAX ? null : Math.max(0, Math.ceil(ENERGY.regenEverySec - player.vitals.recargaSeg));

/** Gasta energia (shows, prática). Devolve false se não houver o suficiente, sem gastar nada. */
export function spendEnergy(player: PlayerState, amount: number, now = Date.now()): boolean {
  if (player.stats.energia < amount) return false;
  player.stats.energia -= amount;
  trackMission(player, 'energia', amount, now);
  return true;
}

/** Tempo de prática: a cada 90 s gasta 1 de energia. Devolve false quando a energia acabou. */
export function spendPractice(player: PlayerState, seconds: number, now = Date.now()): boolean {
  if (player.stats.energia <= 0) return false;
  player.vitals.praticaSeg += seconds;
  while (player.vitals.praticaSeg >= ENERGY.practiceCostEverySec) {
    player.vitals.praticaSeg -= ENERGY.practiceCostEverySec;
    if (!spendEnergy(player, 1, now)) { player.vitals.praticaSeg = 0; return false; }
  }
  return player.stats.energia > 0;
}

/** Energia recuperada por minuto de sono na hora dada. */
export const sleepRate = (hour: number): number => ENERGY.sleepPerMinute * (isNight(hour) ? ENERGY.nightMultiplier : 1);

/** Sono: chamado enquanto o personagem dorme. Devolve a energia ganha neste trecho. */
export function sleepTick(player: PlayerState, seconds: number, hour: number, now = Date.now()): number {
  tutorialSleep(player, seconds);
  if (player.stats.energia >= STAT_MAX) { player.vitals.sonoSeg = 0; return 0; }
  player.vitals.sonoSeg += seconds;
  const perPoint = 60 / sleepRate(hour);
  let gained = 0;
  while (player.vitals.sonoSeg >= perPoint && player.stats.energia < STAT_MAX) {
    player.vitals.sonoSeg -= perPoint;
    gained += addEnergy(player, 1);
  }
  if (gained) trackMission(player, 'dormir', gained, now);
  return gained;
}

// ---------------------------------------------------------------- bebidas da lanchonete

export const DRINK_IDS = ['cafe', 'agua_coco', 'acai', 'energetico'] as const;
export type DrinkId = (typeof DRINK_IDS)[number];

export interface Drink {
  id: DrinkId;
  name: string;
  price: number;
  energia: number;
  /** Bônus extra além da energia. */
  extra?: { stat: 'criatividade' | 'carisma'; value: number };
  about: string;
}

export const DRINKS: readonly Drink[] = [
  { id: 'cafe', name: 'Café coado', price: 12, energia: 10, about: 'Pretinho passado na hora. Acorda qualquer baterista.' },
  { id: 'agua_coco', name: 'Água de coco', price: 15, energia: 8, extra: { stat: 'carisma', value: 3 }, about: 'Gelada, direto do coco. Deixa a voz e o sorriso em dia.' },
  { id: 'acai', name: 'Açaí na tigela', price: 35, energia: 20, extra: { stat: 'criatividade', value: 5 }, about: 'Com granola e banana: energia e ideia nova para a próxima música.' },
  { id: 'energetico', name: 'Energético RockVita', price: 45, energia: 30, about: 'A lata oficial dos ensaios que viram a madrugada.' },
];
export const drinkById = (id: string): Drink | undefined => DRINKS.find((d) => d.id === id);

/** Bebidas guardadas na mochila (máximo de 9 de cada). */
export const DRINK_STACK = 9;
export type DrinkBag = Record<DrinkId, number>;
export const emptyBag = (): DrinkBag => Object.fromEntries(DRINK_IDS.map((id) => [id, 0])) as DrinkBag;
export function parseBag(raw: unknown): DrinkBag {
  const bag = emptyBag();
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  for (const id of DRINK_IDS) bag[id] = Math.floor(num(r[id], DRINK_STACK));
  return bag;
}

/** Compra uma bebida para a mochila. Devolve a mensagem de erro, ou null se deu certo. */
export function buyDrink(player: PlayerState, id: DrinkId, now = Date.now()): string | null {
  const drink = drinkById(id);
  if (!drink) return 'Bebida desconhecida.';
  if (player.bebidas[id] >= DRINK_STACK) return `A mochila já tem ${DRINK_STACK} dessa.`;
  if (player.dinheiro < drink.price) return 'Saldo insuficiente.';
  player.dinheiro -= drink.price;
  player.bebidas[id] += 1;
  trackMission(player, 'compra', 1, now);
  return null;
}

/** Bebe uma bebida da mochila. Devolve a mensagem de erro, ou null se deu certo. */
export function drink(player: PlayerState, id: DrinkId, now = Date.now()): string | null {
  const d = drinkById(id);
  if (!d || player.bebidas[id] <= 0) return 'Você não tem essa bebida na mochila.';
  if (player.stats.energia >= STAT_MAX && !d.extra) return 'A energia já está cheia.';
  player.bebidas[id] -= 1;
  addEnergy(player, d.energia);
  if (d.extra) player.stats[d.extra.stat] = Math.min(STAT_MAX, player.stats[d.extra.stat] + d.extra.value);
  trackMission(player, 'bebida', 1, now);
  return null;
}
