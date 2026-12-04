// Estações e clima. Iguais para todos os jogadores, como o relógio: saem só do horário do servidor.
// Cada estação dura uma semana real (verão → outono → inverno → primavera) e o tempo muda a cada
// 2 horas, sorteado com as chances da estação. A troca é suave: o tempo novo entra em alguns minutos.

export type Season = 'verão' | 'outono' | 'inverno' | 'primavera';
export type Weather = 'sol' | 'nublado' | 'chuva' | 'tempestade' | 'vento' | 'neve';

export const SEASONS: readonly Season[] = ['verão', 'outono', 'inverno', 'primavera'];
export const WEATHERS: readonly Weather[] = ['sol', 'nublado', 'chuva', 'tempestade', 'vento', 'neve'];

const DAY = 86_400_000;
/** Brasília é UTC−3 o ano todo. */
const BRT = 3 * 3_600_000;
export const SEASON_DAYS = 7;
export const WEATHER_SLOT_MS = 2 * 3_600_000;
/** Quanto tempo o tempo novo leva para entrar por completo. */
export const WEATHER_FADE_MS = 6 * 60_000;
// Deslocamento para as estações virarem na segunda-feira e a semana de 30/11/2026 ser verão.
const SEASON_OFFSET = 17;

/** Chance de cada tempo em cada estação (somam 1). Neve só no inverno. */
export const WEATHER_ODDS: Record<Season, Record<Weather, number>> = {
  'verão': { sol: 0.42, nublado: 0.14, chuva: 0.2, tempestade: 0.16, vento: 0.08, neve: 0 },
  'outono': { sol: 0.3, nublado: 0.26, chuva: 0.2, tempestade: 0.06, vento: 0.18, neve: 0 },
  'inverno': { sol: 0.28, nublado: 0.24, chuva: 0.12, tempestade: 0.02, vento: 0.16, neve: 0.18 },
  'primavera': { sol: 0.44, nublado: 0.18, chuva: 0.22, tempestade: 0.06, vento: 0.1, neve: 0 },
};

const dayIndex = (now: number): number => Math.floor((now - BRT) / DAY);

export function seasonAt(now: number): Season {
  const week = Math.floor((dayIndex(now) + SEASON_OFFSET) / SEASON_DAYS);
  return SEASONS[((week % 4) + 4) % 4]!;
}

/** Dias que faltam para a próxima estação (1 = muda amanhã). */
export function daysToNextSeason(now: number): number {
  const d = dayIndex(now) + SEASON_OFFSET;
  return SEASON_DAYS - (((d % SEASON_DAYS) + SEASON_DAYS) % SEASON_DAYS);
}

const slotOf = (now: number): number => Math.floor((now - BRT) / WEATHER_SLOT_MS);

/** Sorteio fixo de cada faixa de 2 h (mesmo número para todo mundo). */
function slotRandom(slot: number): number {
  let t = (Math.imul(slot ^ 0x5bd1e995, 0x27d4eb2d) + 0x9e3779b9) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Natal (1º de dezembro a 6 de janeiro, pela data de Brasília). */
export function isChristmasTime(now: number): boolean {
  const d = new Date(now - BRT);
  const m = d.getUTCMonth(), day = d.getUTCDate();
  return m === 11 || (m === 0 && day <= 6);
}

/** No Natal neva três vezes por dia, em qualquer estação: 8h–10h, 14h–16h e 20h–22h de Brasília. */
export const CHRISTMAS_SNOW_HOURS: readonly number[] = [8, 14, 20];

function weatherOfSlot(slot: number): Weather {
  const start = slot * WEATHER_SLOT_MS + BRT;
  const hour = Math.floor((((slot * WEATHER_SLOT_MS) % DAY) + DAY) % DAY / 3_600_000);
  if (isChristmasTime(start) && CHRISTMAS_SNOW_HOURS.includes(hour)) return 'neve';
  const season = seasonAt(slot * WEATHER_SLOT_MS + BRT);
  const odds = WEATHER_ODDS[season];
  let r = slotRandom(slot);
  for (const w of WEATHERS) {
    r -= odds[w];
    if (r < 0) return w;
  }
  return 'sol';
}

export interface WeatherNow {
  season: Season;
  weather: Weather;
  /** Tempo da faixa anterior (ainda saindo durante a troca). */
  previous: Weather;
  /** 0 → 1 enquanto o tempo novo entra. */
  blend: number;
  /** Quando o tempo muda de novo (ms). */
  changesAt: number;
}

export function weatherAt(now: number): WeatherNow {
  const slot = slotOf(now);
  const start = slot * WEATHER_SLOT_MS + BRT;
  return {
    season: seasonAt(now),
    weather: weatherOfSlot(slot),
    previous: weatherOfSlot(slot - 1),
    blend: Math.min(1, (now - start) / WEATHER_FADE_MS),
    changesAt: start + WEATHER_SLOT_MS,
  };
}

/** Previsão das próximas `n` faixas de 2 h (começando pela seguinte). */
export function forecast(now: number, n = 3): { at: number; weather: Weather }[] {
  const slot = slotOf(now);
  return Array.from({ length: n }, (_, i) => ({ at: (slot + 1 + i) * WEATHER_SLOT_MS + BRT, weather: weatherOfSlot(slot + 1 + i) }));
}

export const WEATHER_LABEL: Record<Weather, string> = {
  sol: 'Sol', nublado: 'Nublado', chuva: 'Chuva', tempestade: 'Tempestade', vento: 'Ventania', neve: 'Neve',
};
export const SEASON_LABEL: Record<Season, string> = { 'verão': 'Verão', 'outono': 'Outono', 'inverno': 'Inverno', 'primavera': 'Primavera' };
