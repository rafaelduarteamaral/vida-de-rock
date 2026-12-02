// Quarto inicial — medidas em pixels do cenário 1600×900, portadas do protótipo v0.1.
import type { HouseRoomId } from './house';

export const STAGE_WIDTH = 1600;
export const STAGE_HEIGHT = 900;

export type RoomObjectId = 'porta' | 'guitarra' | 'cama' | 'abajur' | 'fogao' | 'horta' | 'computador';

export interface RoomObject {
  id: RoomObjectId;
  name: string;
  /** Posição X em que o personagem interage com o objeto. */
  x: number;
  /** Área clicável: [x, y, largura, altura]. */
  box: readonly [number, number, number, number];
  /** Ação contextual exibida no menu em arco. */
  action: string;
  msg: string;
  availability?: string;
  previewOptions?: readonly string[];
}

export const ROOM = {
  background: 'room/quarto.png',
  spawnX: 605,
  minX: 80,
  maxX: 1520,
  /** Topo do sprite do personagem e linha do chão (sombra). */
  spriteTop: 480,
  floorY: 720,
  /** Tamanho em que o sprite é desenhado no cenário (64 px × 4). */
  spriteDrawSize: 256,
  walkSpeed: 235,
  /**
   * Câmera: a janela mostra sempre `viewHeight` pixels do cenário na vertical (zoom ≈ 900 / viewHeight),
   * centrados em `centerY`, e acompanha o personagem na horizontal.
   */
  camera: { viewHeight: 660, centerY: 550, followSpeed: 6 },
  interactRange: 125,
  /**
   * Animação quadro a quadro de deitar na cama. Cada quadro é um recorte do cenário (cama, lençol e
   * personagem juntos) desenhado por cima do fundo em `region`.
   */
  bedAnimation: {
    /** Uma folha por personagem: `m` ou `f`. */
    sheet: { m: 'room/bed_sleep_m.png', f: 'room/bed_sleep_f.png' },
    /** Tamanho de cada quadro na folha, em pixels. */
    cell: 512,
    /** Área do cenário coberta por um quadro: [x, y, largura, altura]. */
    region: [1008, 372, 384, 384],
    /** Posição X em que o personagem fica de pé antes de deitar (igual ao primeiro quadro). */
    entryX: 1138,
    /** Quadros de deitar, na ordem; os dois de `sleep` se alternam enquanto ele dorme (respiração). */
    frames: 10,
    sleep: [9, 10],
    frameTime: 0.16,
    breathTime: 1.5,
  },
  /** Animação quadro a quadro de esticar o braço até o abajur (mesmo esquema da cama). */
  lampAnimation: {
    sheet: { m: 'room/lamp_switch_m.png', f: 'room/lamp_switch_f.png' },
    cell: 512,
    region: [1216, 372, 384, 384],
    entryX: 1452,
    /** Ordem dos quadros: levanta o braço, aperta o interruptor e volta. */
    sequence: [0, 1, 2, 3, 3, 2, 4, 0],
    /** Posição em `sequence` em que a luz muda (o clique). */
    clickAt: 3,
    frameTime: 0.11,
  },
  objects: [
    {
      id: 'porta', name: 'Porta', x: 120, box: [26, 310, 187, 294], action: 'Sair',
      msg: 'A porta leva do quarto à cidade.',
    },
    {
      id: 'guitarra', name: 'Guitarra', x: 760, box: [727, 450, 65, 200], action: 'Praticar',
      msg: 'Durante a prática, clique nas orbes ou ligue a coleta automática. Elas podem dar XP, energia, criatividade, fama, carisma ou dinheiro. Cada orbe tem 1% de chance de trazer uma moeda especial. Praticar também aumenta a afinidade com o instrumento.',
    },
    {
      id: 'cama', name: 'Cama', x: 1200, box: [1033, 440, 337, 218], action: 'Dormir',
      msg: 'Dormir na cama recupera a energia do personagem.',
    },
    {
      id: 'abajur', name: 'Abajur', x: 1480, box: [1452, 450, 71, 90], action: 'Apagar a luz',
      msg: 'Apague o abajur para escurecer o quarto. Você pode acendê-lo de novo quando quiser.',
    },
  ] satisfies RoomObject[] as readonly RoomObject[],
} as const;

/**
 * O que cada cômodo comprado traz: objetos de interação e o vidro da janela (onde aparece o céu da
 * hora do dia). Medidas locais ao cômodo; a cena soma o X em que o cômodo começa na faixa da casa.
 */
export const HOUSE_ROOM_EXTRAS: Partial<Record<HouseRoomId, { objects: readonly RoomObject[]; window?: readonly [number, number, number, number] }>> = {
  // O jardim é a céu aberto: a "janela" é a cena inteira, que escurece e clareia com a hora.
  jardim: {
    objects: [
      {
        id: 'horta', name: 'Horta', x: 797, box: [612, 400, 370, 205], action: 'Cuidar da horta',
        msg: 'Regar, podar e colher dá trabalho: gasta um pouco de energia. Em troca, mexer na terra limpa a cabeça e traz criatividade.',
      },
    ],
    window: [0, 0, 1600, 900],
  },
  cozinha: {
    objects: [
      {
        id: 'fogao', name: 'Fogão', x: 805, box: [722, 395, 165, 250], action: 'Cozinhar',
        msg: 'Uma refeição feita em casa repõe parte da energia sem precisar dormir e ainda dá um pouco de criatividade. Os ingredientes custam dinheiro.',
      },
    ],
    window: [966, 158, 228, 130],
  },
};

export const ANIMATIONS = { idle: { frames: 4, fps: 4 }, walk: { frames: 6, fps: 8 } } as const;
export type AnimationName = keyof typeof ANIMATIONS;

/** Opções fixas do menu em arco (GDD seção 08). "Praticar" e a ação do objeto próximo são contextuais. */
export const ARC_MENU = ['Lojas', 'Baú', 'Música', 'Shows', 'Agentes', 'Praticar', 'Personalização', 'Missões'] as const;
export type ArcOption = (typeof ARC_MENU)[number];
