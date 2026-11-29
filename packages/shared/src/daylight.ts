// Hora do dia no jogo = hora de Brasília. A luz das cenas acompanha o céu de verdade.

export const GAME_TIME_ZONE = 'America/Sao_Paulo';

const parts = new Intl.DateTimeFormat('en-US', {
  timeZone: GAME_TIME_ZONE, hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23',
});

/** Hora de Brasília com fração (ex.: 18,5 = 18h30) para um instante em ms. */
export function brasiliaHour(ms: number): number {
  let h = 0, m = 0, s = 0;
  for (const p of parts.formatToParts(new Date(ms))) {
    if (p.type === 'hour') h = Number(p.value) % 24;
    else if (p.type === 'minute') m = Number(p.value);
    else if (p.type === 'second') s = Number(p.value);
  }
  return h + m / 60 + s / 3600;
}

export type DayPeriod = 'madrugada' | 'manhã' | 'tarde' | 'noite';

export function dayPeriod(hour: number): DayPeriod {
  if (hour < 5) return 'madrugada';
  if (hour < 12) return 'manhã';
  if (hour < 18) return 'tarde';
  return 'noite';
}

/** "08:05" a partir da hora com fração. */
export function formatClock(hour: number): string {
  const total = Math.floor(hour * 60);
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Cor e força do filtro de luz (aplicado em "multiply" por cima da cena). a = 0: luz cheia do dia. */
export interface Tint { r: number; g: number; b: number; a: number }

// Quadros-chave do céu ao longo do dia (hora → filtro). Entre eles a cor é interpolada.
const SKY: readonly (readonly [hour: number, tint: Tint])[] = [
  [0, { r: 42, g: 52, b: 118, a: 0.62 }],
  [4.6, { r: 42, g: 52, b: 118, a: 0.62 }],
  [5.5, { r: 118, g: 84, b: 150, a: 0.45 }], // aurora arroxeada
  [6.3, { r: 255, g: 168, b: 118, a: 0.26 }], // nascer do sol
  [7.5, { r: 255, g: 255, b: 255, a: 0 }],
  [16.5, { r: 255, g: 255, b: 255, a: 0 }],
  [17.4, { r: 255, g: 186, b: 112, a: 0.22 }], // fim de tarde dourado
  [18.2, { r: 214, g: 104, b: 122, a: 0.36 }], // pôr do sol
  [19.2, { r: 42, g: 52, b: 118, a: 0.58 }],
  [24, { r: 42, g: 52, b: 118, a: 0.62 }],
];

const mix = (x: number, y: number, k: number): number => x + (y - x) * k;

/** Filtro do céu na hora dada. */
export function skyTint(hour: number): Tint {
  const h = ((hour % 24) + 24) % 24;
  for (let i = 1; i < SKY.length; i++) {
    const [h1, b] = SKY[i]!;
    if (h > h1) continue;
    const [h0, a] = SKY[i - 1]!;
    const k = h1 === h0 ? 0 : (h - h0) / (h1 - h0);
    return { r: mix(a.r, b.r, k), g: mix(a.g, b.g, k), b: mix(a.b, b.b, k), a: mix(a.a, b.a, k) };
  }
  return SKY[SKY.length - 1]![1];
}

/** Quanto de luz do sol entra por uma janela: 1 ao meio-dia, 0 à noite. */
export function sunlight(hour: number): number {
  return 1 - Math.min(1, skyTint(hour).a / 0.58);
}
