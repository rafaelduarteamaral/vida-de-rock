// Casa customizável (GDD: "Moradia e inventário inicial" e "Lojas de móveis e roupas").
// Nada fica pintado no fundo: cada móvel é uma peça com posição salva por jogador, que pode ser
// movida, guardada no baú ou comprada na loja. As regras marcadas "a validar" no GDD (encaixe,
// capacidade, preços) ficam todas aqui.
import { FURNITURE_ART } from './furniture-art';
import type { InstrumentId } from './instruments';

/** Onde a peça encaixa: parede (livre nos dois eixos), tapete (pelo piso) ou chão (desliza de lado). */
export type FurnitureSlot = 'wall' | 'rug' | 'floor';
/** Peças com função no jogo, além de decorar. */
export type FurnitureRole = 'cama' | 'abajur' | 'instrumento' | 'amplificador';

interface FurnitureBase {
  name: string;
  slot: FurnitureSlot;
  role?: FurnitureRole;
  /** Peça essencial: pode ser movida, mas não vai para o baú. */
  fixed?: boolean;
  /** Preço na loja de móveis, em moeda padrão. Sem preço, a peça não está à venda. */
  price?: number;
  about?: string;
}

const CATALOG = {
  janela: { name: 'Janela', slot: 'wall' },
  prateleira: { name: 'Prateleira', slot: 'wall' },
  quadro: { name: 'Quadro do guitarrista', slot: 'wall' },
  tapete: { name: 'Tapete', slot: 'rug' },
  estante: { name: 'Estante', slot: 'floor' },
  planta: { name: 'Planta', slot: 'floor' },
  cama: { name: 'Cama', slot: 'floor', role: 'cama', fixed: true },
  criado: { name: 'Criado-mudo com abajur', slot: 'floor', role: 'abajur' },
  amplificador: { name: 'Amplificador', slot: 'floor', role: 'amplificador' },
  instrumento: { name: 'Instrumento', slot: 'floor', role: 'instrumento', fixed: true },
  // Loja de móveis — catálogo inicial e preços a validar.
  poster_banda: { name: 'Pôster de banda', slot: 'wall', price: 40, about: 'Um show lotado para olhar toda manhã.' },
  planta_grande: { name: 'Planta grande', slot: 'floor', price: 60, about: 'Uma palmeira de interior num cesto de palha.' },
  tapete_redondo: { name: 'Tapete redondo', slot: 'rug', price: 90, about: 'Anéis coloridos para aquecer o piso.' },
  puff: { name: 'Puff', slot: 'floor', price: 110, about: 'Assento macio para os amigos que vierem ouvir.' },
  luminaria: { name: 'Luminária de chão', slot: 'floor', price: 120, about: 'Luz quente para compor de madrugada.' },
  mesa_centro: { name: 'Mesa de centro', slot: 'floor', price: 150, about: 'Madeira baixa, com revistas de música.' },
  suporte_cds: { name: 'Suporte de CDs', slot: 'floor', price: 180, about: 'Uma torre para exibir a coleção.' },
  sofa: { name: 'Sofá de dois lugares', slot: 'floor', price: 380, about: 'O lugar mais disputado da casa.' },
} satisfies Record<string, FurnitureBase>;

export type FurnitureId = keyof typeof CATALOG;
export const FURNITURE_IDS = Object.keys(CATALOG) as FurnitureId[];
export const isFurniture = (value: unknown): value is FurnitureId => typeof value === 'string' && Object.hasOwn(CATALOG, value);

export interface FurnitureDef extends FurnitureBase {
  id: FurnitureId;
  /** Imagem da peça, relativa à pasta de arte. */
  art: string;
  /** Lugar e tamanho na arte original: [x, y, largura, altura]. */
  rect: readonly [number, number, number, number];
  /**
   * X de referência da posição salva. Só difere de `rect[0]` no instrumento: a posição guardada
   * vale para qualquer instrumento, e cada um é desenhado deslocado conforme a sua arte.
   */
  originX: number;
}

/** Dados de uma peça. O instrumento muda de arte conforme o que o personagem toca. */
export function furnitureDef(id: FurnitureId, instrument: InstrumentId): FurnitureDef {
  const base: FurnitureBase = CATALOG[id];
  if (id === 'instrumento') {
    const key = `instrumento_${instrument}` as const;
    return { ...base, id, art: `house/${key}.png`, rect: FURNITURE_ART[key], originX: FURNITURE_ART.instrumento_guitarra[0] };
  }
  const rect = FURNITURE_ART[id];
  return { ...base, id, art: `house/${id}.png`, rect, originX: rect[0] };
}

/** Itens à venda na loja de móveis, do mais barato ao mais caro. */
export const SHOP_FURNITURE: readonly FurnitureId[] = FURNITURE_IDS
  .filter((id) => (CATALOG[id] as FurnitureBase).price !== undefined)
  .sort((a, b) => (CATALOG[a] as FurnitureBase).price! - (CATALOG[b] as FurnitureBase).price!);

export interface PlacedFurniture {
  item: FurnitureId;
  /** Canto superior esquerdo no cenário 1600×900 (para o instrumento, ver `FurnitureDef.originX`). */
  x: number;
  y: number;
}

export interface HouseState {
  /** Peças no quarto. A ordem é a de desenho dentro de cada camada: a última movida fica na frente. */
  placed: PlacedFurniture[];
  /** Peças guardadas no baú. */
  chest: FurnitureId[];
}

/** Limites do cenário para cada encaixe. Posicionamento livre e capacidade: a validar no GDD. */
export const HOUSE = {
  wall: { minX: 24, maxX: 1576, minY: 44, maxY: 560 },
  rug: { minX: 4, maxX: 1596, minY: 692, maxY: 896 },
  floor: { minX: 24, maxX: 1576 },
  maxPlaced: 40,
  maxChest: 200,
} as const;

const LAYERS: Record<FurnitureSlot, number> = { wall: 0, rug: 1, floor: 2 };

/** Peças na ordem de desenho: parede, tapetes e por fim os móveis de chão. */
export const drawOrder = (placed: readonly PlacedFurniture[]): PlacedFurniture[] =>
  placed.map((p, i) => [p, i] as const)
    .sort(([a, i], [b, j]) => LAYERS[(CATALOG[a.item] as FurnitureBase).slot] - LAYERS[(CATALOG[b.item] as FurnitureBase).slot] || i - j)
    .map(([p]) => p);

/** Retângulo em que a peça é desenhada no cenário: [x, y, largura, altura]. */
export const placedRect = (def: FurnitureDef, p: { x: number; y: number }): [number, number, number, number] =>
  // Móvel de chão fica sempre na altura da própria arte (o instrumento muda de altura conforme o tipo).
  [p.x + def.rect[0] - def.originX, def.slot === 'floor' ? def.rect[1] : p.y, def.rect[2], def.rect[3]];

/** Leva a posição para dentro do encaixe da peça (móvel de chão não sai do rodapé). */
export function clampPlacement(def: FurnitureDef, x: number, y: number): { x: number; y: number } {
  const [, , w, h] = def.rect;
  const shift = def.rect[0] - def.originX;
  const clamp = (v: number, min: number, max: number): number => Math.round(Math.max(min, Math.min(Math.max(min, max), v)));
  const area = HOUSE[def.slot];
  return {
    x: clamp(x + shift, area.minX, area.maxX - w) - shift,
    y: def.slot === 'floor' ? def.rect[1] : clamp(y, HOUSE[def.slot].minY, HOUSE[def.slot].maxY - h),
  };
}

/** Lugar de cada peça na arte original do quarto. */
const homeOf = (id: FurnitureId): PlacedFurniture => {
  const def = furnitureDef(id, 'guitarra');
  return { item: id, x: def.rect[0], y: def.rect[1] };
};

const STARTING: readonly FurnitureId[] = ['janela', 'prateleira', 'quadro', 'tapete', 'estante', 'planta', 'cama', 'criado', 'amplificador', 'instrumento'];

/** Quarto inicial: os móveis da arte original, cada um no lugar de sempre, e o baú vazio. */
export const initialHouse = (): HouseState => ({ placed: STARTING.map(homeOf), chest: [] });

/** Valida uma casa salva: itens desconhecidos saem, posições voltam para dentro do quarto. */
export function parseHouse(raw: unknown): HouseState {
  if (typeof raw !== 'object' || raw === null) return initialHouse();
  const r = raw as { placed?: unknown; chest?: unknown };
  const house: HouseState = { placed: [], chest: [] };
  for (const entry of Array.isArray(r.placed) ? r.placed.slice(0, HOUSE.maxPlaced) : []) {
    const p = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>;
    if (!isFurniture(p.item) || typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const def = furnitureDef(p.item, 'guitarra');
    // Peça essencial existe uma vez só.
    if (def.fixed && house.placed.some((other) => other.item === p.item)) continue;
    house.placed.push({ item: p.item, ...clampPlacement(def, p.x, p.y) });
  }
  for (const id of Array.isArray(r.chest) ? r.chest.slice(0, HOUSE.maxChest) : []) {
    if (isFurniture(id) && !furnitureDef(id, 'guitarra').fixed) house.chest.push(id);
  }
  // Cama e instrumento nunca somem: sem eles não há como dormir nem praticar.
  for (const id of FURNITURE_IDS) {
    if (furnitureDef(id, 'guitarra').fixed && !house.placed.some((p) => p.item === id)) house.placed.push(homeOf(id));
  }
  return house;
}

/**
 * Loja de móveis vista por dentro (GDD: estabelecimento explorável, na mesma perspectiva e escala
 * do quarto). O fundo é a loja vazia; os produtos são as próprias peças, expostas em `display`.
 */
export const FURNITURE_SHOP = {
  name: 'Loja de móveis',
  background: 'places/loja_moveis.png',
  spawnX: 300,
  minX: 80,
  maxX: 1520,
  exit: { name: 'Porta', x: 140, box: [26, 286, 234, 316] },
  /** Canto superior esquerdo de cada produto exposto; móveis de chão usam a altura da própria peça. */
  display: {
    tapete_redondo: [300, 735],
    planta_grande: [270, 0],
    luminaria: [425, 0],
    sofa: [525, 0],
    suporte_cds: [860, 0],
    puff: [980, 0],
    mesa_centro: [1110, 0],
    poster_banda: [1100, 335],
  },
} as const satisfies {
  name: string; background: string; spawnX: number; minX: number; maxX: number;
  exit: { name: string; x: number; box: readonly [number, number, number, number] };
  display: Partial<Record<FurnitureId, readonly [number, number]>>;
};
