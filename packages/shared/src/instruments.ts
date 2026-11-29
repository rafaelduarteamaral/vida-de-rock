// Instrumentos do jogo (GDD seções 06 a 08): cada um terá afinidade própria de nível 1 a 5.

/** [id, rótulo] — a ordem é a mesma dos quadros na folha de arte. */
export const INSTRUMENTS = [
  ['guitarra', 'Guitarra'],
  ['violao', 'Violão'],
  ['baixo', 'Baixo'],
  ['bateria', 'Bateria'],
  ['teclado', 'Teclado'],
  ['vocal', 'Vocal'],
] as const;

export type InstrumentId = (typeof INSTRUMENTS)[number][0];
export const DEFAULT_INSTRUMENT: InstrumentId = 'guitarra';

export const instrumentLabel = (id: InstrumentId): string => INSTRUMENTS.find(([key]) => key === id)![1];
export const instrumentIndex = (id: InstrumentId): number => INSTRUMENTS.findIndex(([key]) => key === id);
export const isInstrument = (value: unknown): value is InstrumentId => INSTRUMENTS.some(([key]) => key === value);

/**
 * Arte dos instrumentos no quarto: uma folha com um quadro por instrumento. Cada quadro é o recorte
 * do cenário em `region` com o instrumento no lugar da guitarra, desenhado por cima do fundo.
 */
export const INSTRUMENT_ART = {
  sheet: 'room/instruments.png',
  cell: 512,
  /** Área do cenário coberta por um quadro: [x, y, largura, altura]. */
  region: [568, 372, 384, 384],
  /** Recorte do quadro usado como miniatura no criador: [x, y, largura, altura] em pixels da folha. */
  thumb: [35, 90, 310, 282],
  keyboard: {
    sprite: 'room/teclado.png',
    /** Instrumento no cenário e recorte correspondente na folha, incluindo os pés do suporte. */
    box: [622, 597, 168, 126],
    thumb: [43, 255, 282, 256],
  },
  vocal: {
    box: [715, 546, 65, 172],
    thumb: [13, 185, 310, 282],
  },
} as const;

/** Estações alinhadas à pose do personagem, com recorte e área de interação próprios. */
export const instrumentStation = (id: InstrumentId) => id === 'teclado' ? INSTRUMENT_ART.keyboard
  : id === 'vocal' ? INSTRUMENT_ART.vocal : undefined;
