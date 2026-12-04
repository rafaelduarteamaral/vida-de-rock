// Casa customizável (GDD: "Moradia e inventário inicial" e "Lojas de móveis e roupas").
// Nada fica pintado no fundo: cada móvel é uma peça com posição salva por jogador, que pode ser
// movida, guardada no baú ou comprada na loja. As regras marcadas "a validar" no GDD (encaixe,
// capacidade, preços) ficam todas aqui.
import { FURNITURE_ART } from './furniture-art';
import { GARDEN_ART } from './garden-art';
import type { InstrumentId } from './instruments';
import { PET_ITEM_IDS, type PetItemId, type PetItems, type PetState } from './pets';

/** Onde a peça encaixa: parede (livre nos dois eixos), tapete (pelo piso) ou chão (desliza de lado). */
export type FurnitureSlot = 'wall' | 'rug' | 'floor';
/** Peças com função no jogo, além de decorar. */
export type FurnitureRole = 'cama' | 'abajur' | 'instrumento' | 'amplificador' | 'horta' | 'computador';

interface FurnitureBase {
  name: string;
  slot: FurnitureSlot;
  role?: FurnitureRole;
  /** Peça essencial: pode ser movida, mas não vai para o baú. */
  fixed?: boolean;
  /** Peça que vem com um cômodo comprado (as outras vêm com o quarto ou da loja). */
  home?: 'jardim';
  /** Móvel de pet: vendido no pet shop (não na loja de móveis) e usado pelos bichos. */
  pet?: true;
  /** Quanto a peça de chão é desenhada abaixo da altura da própria arte (fica à frente dos móveis). */
  drop?: number;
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
  // Computador do quarto: bicos, loja online, shows e banco (ui/computer). Todo mundo tem um.
  // Peça de chão: é desenhada na frente da mesinha (as de parede ficam atrás dos móveis).
  notebook: { name: 'Notebook', slot: 'floor', role: 'computador', fixed: true },
  // Loja de móveis — catálogo inicial e preços a validar.
  poster_banda: { name: 'Pôster de banda', slot: 'wall', price: 40, about: 'Um show lotado para olhar toda manhã.' },
  planta_grande: { name: 'Planta grande', slot: 'floor', price: 60, about: 'Uma palmeira de interior num cesto de palha.' },
  tapete_redondo: { name: 'Tapete redondo', slot: 'rug', price: 90, about: 'Anéis coloridos para aquecer o piso.' },
  puff: { name: 'Puff', slot: 'floor', price: 110, about: 'Assento macio para os amigos que vierem ouvir.' },
  luminaria: { name: 'Luminária de chão', slot: 'floor', price: 120, about: 'Luz quente para compor de madrugada.' },
  mesa_centro: { name: 'Mesa de centro', slot: 'floor', price: 150, about: 'Madeira baixa, com revistas de música.' },
  suporte_cds: { name: 'Suporte de CDs', slot: 'floor', price: 180, about: 'Uma torre para exibir a coleção.' },
  sofa: { name: 'Sofá de dois lugares', slot: 'floor', price: 380, about: 'O lugar mais disputado da casa.' },
  // Móveis de pet (shared/pets): comprados no pet shop, vão para o baú como qualquer peça.
  // Ficam um pouco mais à frente que a mobília do quarto, como os bichos.
  comedouro: { name: 'Comedouro', slot: 'floor', pet: true, drop: 30 },
  brinquedos: { name: 'Cesto de brinquedos', slot: 'floor', pet: true, drop: 30 },
  caminha: { name: 'Caminha', slot: 'floor', pet: true, drop: 30 },
  poleiro: { name: 'Poleiro', slot: 'floor', pet: true, drop: 30 },
  arranhador: { name: 'Arranhador', slot: 'floor', pet: true, drop: 30 },
  casinha: { name: 'Casinha de cachorro', slot: 'floor', pet: true, drop: 30 },
  // Jardim: vêm com o cômodo, na ordem de desenho da arte original (as flores ficam na frente).
  varal_luzes: { name: 'Varal de luzes', slot: 'wall', home: 'jardim' },
  rede: { name: 'Rede', slot: 'floor', home: 'jardim' },
  horta: { name: 'Horta', slot: 'floor', role: 'horta', fixed: true, home: 'jardim' },
  laranjeira: { name: 'Laranjeira', slot: 'floor', home: 'jardim' },
  mesa_jardim: { name: 'Mesa com banquinhos', slot: 'floor', home: 'jardim' },
  churrasqueira: { name: 'Churrasqueira', slot: 'floor', home: 'jardim' },
  vaso_flores: { name: 'Vaso de flores', slot: 'floor', home: 'jardim' },
  flores_rede: { name: 'Canteiro de flores', slot: 'floor', home: 'jardim' },
  flores_poste: { name: 'Flores amarelas', slot: 'floor', home: 'jardim' },
  flores_mesa: { name: 'Flores cor-de-rosa', slot: 'floor', home: 'jardim' },
  flores_canto: { name: 'Flores do canto', slot: 'floor', home: 'jardim' },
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

/** Notebook (tools/build-notebook.mjs): começa no tampo do criado-mudo, à direita do abajur. */
const NOTEBOOK_ART = [1505, 500, 58, 40] as const;
/** Onde o notebook começava em versões anteriores (em cima da prateleira e do amplificador). */
const NOTEBOOK_OLD_SPOTS: readonly (readonly [number, number])[] = [[1437, 191], [830, 449], [830, 455], [1509, 504]];

/** Dados de uma peça. O instrumento muda de arte conforme o que o personagem toca. */
export function furnitureDef(id: FurnitureId, instrument: InstrumentId): FurnitureDef {
  const base: FurnitureBase = CATALOG[id];
  if (id === 'instrumento') {
    const key = `instrumento_${instrument}` as const;
    return { ...base, id, art: `house/${key}.png`, rect: FURNITURE_ART[key], originX: FURNITURE_ART.instrumento_guitarra[0] };
  }
  const rect = id === 'notebook' ? NOTEBOOK_ART
    : Object.hasOwn(GARDEN_ART, id) ? GARDEN_ART[id as keyof typeof GARDEN_ART] : FURNITURE_ART[id as keyof typeof FURNITURE_ART];
  return { ...base, id, art: `house/${id}.png`, rect, originX: rect[0] };
}

/** Itens à venda na loja de móveis, do mais barato ao mais caro. */
export const SHOP_FURNITURE: readonly FurnitureId[] = FURNITURE_IDS
  .filter((id) => (CATALOG[id] as FurnitureBase).price !== undefined)
  .sort((a, b) => (CATALOG[a] as FurnitureBase).price! - (CATALOG[b] as FurnitureBase).price!);

// ------------------------------------------------------------------ cômodos
// A casa cresce: cada cômodo comprado é mais um trecho de cenário, na mesma perspectiva do quarto,
// emendado à direita do anterior. O personagem atravessa de um para o outro andando.

interface HouseRoomBase {
  name: string;
  /** Fundo do cômodo, relativo à pasta de arte. */
  background: string;
  /** Largura do cômodo em pixels do cenário (a altura é sempre a do quarto). */
  width: number;
  /** Quanto o rodapé deste cômodo fica abaixo do rodapé do quarto: os móveis de chão descem junto. */
  floorDy?: number;
  /** Preço em moeda padrão. Sem preço, o cômodo já vem com a casa. */
  price?: number;
  about?: string;
}

const ROOMS = {
  quarto: { name: 'Quarto', background: 'room/quarto.png', width: 1600 },
  cozinha: {
    name: 'Cozinha', background: 'house/rooms/cozinha.png', width: 1600, floorDy: 37, price: 1500,
    about: 'Fogão, geladeira e mesa. Uma refeição feita em casa repõe a energia sem precisar dormir.',
  },
  jardim: {
    name: 'Jardim', background: 'house/rooms/jardim.png', width: 1600, price: 2000,
    about: 'Quintal com gramado, rede e horta. Cuidar das plantas cansa um pouco, mas enche a cabeça de ideias — e o gramado aparece no seu lote, lá na cidade.',
  },
} satisfies Record<string, HouseRoomBase>;

export type HouseRoomId = keyof typeof ROOMS;
/** Ordem dos cômodos do térreo, da porta da frente para os fundos. */
export const HOUSE_ROOM_IDS = Object.keys(ROOMS) as HouseRoomId[];
export const isHouseRoom = (value: unknown): value is HouseRoomId => typeof value === 'string' && Object.hasOwn(ROOMS, value);
export interface HouseRoomDef extends HouseRoomBase { id: HouseRoomId }
export const houseRoom = (id: HouseRoomId): HouseRoomDef => ({ ...(ROOMS[id] as HouseRoomBase), id });

/** Cômodos à venda que a casa ainda não tem, do mais barato ao mais caro. */
export const roomsForSale = (owned: readonly HouseRoomId[]): HouseRoomDef[] =>
  HOUSE_ROOM_IDS.filter((id) => !owned.includes(id)).map(houseRoom)
    .filter((room) => room.price !== undefined).sort((a, b) => a.price! - b.price!);

export interface HouseLayout {
  /** Cômodos da esquerda para a direita, com o X em que cada um começa na faixa da casa. */
  rooms: (HouseRoomDef & { x: number })[];
  /** Largura total da faixa. */
  width: number;
}

/** Monta a faixa da casa: os cômodos comprados, um ao lado do outro, na ordem fixa da planta. */
export function houseLayout(owned: readonly HouseRoomId[]): HouseLayout {
  let width = 0;
  const rooms = HOUSE_ROOM_IDS.filter((id) => id === 'quarto' || owned.includes(id)).map((id) => {
    const room = { ...houseRoom(id), x: width };
    width += room.width;
    return room;
  });
  return { rooms, width };
}

/** Refeição feita na cozinha (valores a validar no GDD). */
export const COOKING = { price: 10, energia: 35, criatividade: 5, time: 2.4 } as const;

/** Cuidar da horta do jardim: troca um pouco de energia por criatividade (valores a validar no GDD). */
export const GARDENING = { energia: 10, criatividade: 12, time: 2.4 } as const;

export interface PlacedFurniture {
  item: FurnitureId;
  /** Cômodo em que a peça está; sem o campo, é o quarto. As posições são locais ao cômodo. */
  room?: HouseRoomId;
  /** Canto superior esquerdo no cenário 1600×900 (para o instrumento, ver `FurnitureDef.originX`). */
  x: number;
  y: number;
}

export interface HouseState {
  /** Peças no quarto. A ordem é a de desenho dentro de cada camada: a última movida fica na frente. */
  placed: PlacedFurniture[];
  /** Peças guardadas no baú. */
  chest: FurnitureId[];
  /** Cômodos da casa. O quarto vem sempre; os outros são comprados. */
  rooms: HouseRoomId[];
}

/** Casa de um amigo vista por dentro, na visita (o baú não vem: é só do dono). */
export interface FriendVisit {
  playerId: string;
  /** Nome do dono da casa. */
  name: string;
  lotId: string;
  address: string;
  /** Instrumento do dono: é ele que fica no lugar do instrumento do quarto. */
  instrument: InstrumentId;
  /** Acabamentos comprados pelo dono (parede, piso, cama...), para a casa aparecer como ele a vê. */
  equipped: Record<string, string>;
  house: HouseState;
  /** Bichos do dono (para andarem pela casa na visita; quem visita só olha). */
  pets?: PetState;
}

/** Limites do cenário para cada encaixe. Posicionamento livre e capacidade: a validar no GDD. */
export const HOUSE = {
  wall: { minX: 24, maxX: 1576, minY: 44, maxY: 560 },
  rug: { minX: 4, maxX: 1596, minY: 692, maxY: 896 },
  floor: { minX: 24, maxX: 1576 },
  maxPlaced: 80,
  maxChest: 200,
} as const;

/** Rodapé do quarto fica este tanto abaixo do pé da cerca do jardim, onde as peças do jardim foram desenhadas. */
const GARDEN_LIFT = 52;

/**
 * Quanto um móvel de chão desce em relação à altura da própria arte, conforme o cômodo em que está:
 * acompanha o rodapé do cômodo, e peça do jardim levada para dentro de casa desce até o piso.
 */
export function floorOffset(def: FurnitureDef, room: HouseRoomId): number {
  if (def.slot !== 'floor') return 0;
  if (def.home === 'jardim') return room === 'jardim' ? 0 : GARDEN_LIFT + (houseRoom(room).floorDy ?? 0);
  return (houseRoom(room).floorDy ?? 0) + (def.drop ?? 0);
}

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

/** Lugar de cada peça na arte original do cômodo dela. */
const homeOf = (id: FurnitureId): PlacedFurniture => {
  const def = furnitureDef(id, 'guitarra');
  return { item: id, x: def.rect[0], y: def.rect[1], ...(def.home ? { room: def.home } : {}) };
};

/** Peças que vêm com o jardim, na ordem de desenho da arte original. */
export const GARDEN_FURNITURE = FURNITURE_IDS.filter((id) => (CATALOG[id] as FurnitureBase).home === 'jardim');

const STARTING: readonly FurnitureId[] = ['janela', 'prateleira', 'quadro', 'tapete', 'estante', 'planta', 'cama', 'criado', 'amplificador', 'instrumento', 'notebook'];

/** Quarto inicial: os móveis da arte original, cada um no lugar de sempre, e o baú vazio. */
export const initialHouse = (): HouseState => ({ placed: STARTING.map(homeOf), chest: [], rooms: ['quarto'] });

/** Valida uma casa salva: itens desconhecidos saem, posições voltam para dentro do quarto. */
export function parseHouse(raw: unknown): HouseState {
  if (typeof raw !== 'object' || raw === null) return initialHouse();
  const r = raw as { placed?: unknown; chest?: unknown; rooms?: unknown };
  // Casas salvas antes dos cômodos têm só o quarto.
  const owned = Array.isArray(r.rooms) ? r.rooms : [];
  const house: HouseState = { placed: [], chest: [], rooms: HOUSE_ROOM_IDS.filter((id) => id === 'quarto' || owned.includes(id)) };
  for (const entry of Array.isArray(r.placed) ? r.placed.slice(0, HOUSE.maxPlaced) : []) {
    const p = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>;
    if (!isFurniture(p.item) || typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const def = furnitureDef(p.item, 'guitarra');
    // Peça essencial existe uma vez só.
    if (def.fixed && house.placed.some((other) => other.item === p.item)) continue;
    // A horta é do jardim: sem jardim ela não existe, e com jardim não sai de lá.
    if (def.fixed && def.home && !house.rooms.includes(def.home)) continue;
    // Peça num cômodo que a casa não tem volta para o quarto.
    const room = def.fixed && def.home ? { room: def.home }
      : isHouseRoom(p.room) && p.room !== 'quarto' && house.rooms.includes(p.room) ? { room: p.room } : {};
    // O notebook que ficou no lugar antigo (sem apoio) vai para a mesinha do abajur.
    const moved = p.item === 'notebook' && NOTEBOOK_OLD_SPOTS.some(([ox, oy]) => ox === p.x && oy === p.y) ? { x: def.rect[0], y: def.rect[1] } : { x: p.x, y: p.y };
    house.placed.push({ item: p.item, ...clampPlacement(def, moved.x, moved.y), ...room });
  }
  for (const id of Array.isArray(r.chest) ? r.chest.slice(0, HOUSE.maxChest) : []) {
    if (isFurniture(id) && !furnitureDef(id, 'guitarra').fixed) house.chest.push(id);
  }
  // Jardim recém-comprado (ou de antes de os objetos virarem peças) chega mobiliado. A horta nunca
  // sai de lá, então é ela que diz se as peças já foram entregues.
  if (house.rooms.includes('jardim') && !house.placed.some((p) => p.item === 'horta')) {
    house.placed.push(...GARDEN_FURNITURE.map(homeOf));
  }
  // Cama, instrumento e horta nunca somem: sem eles não há como dormir, praticar nem cuidar das plantas.
  for (const id of FURNITURE_IDS) {
    const def = furnitureDef(id, 'guitarra');
    if (!def.fixed || (def.home && !house.rooms.includes(def.home))) continue;
    if (!house.placed.some((p) => p.item === id)) house.placed.push(homeOf(id));
  }
  return house;
}

/** A casa já tem esta peça, posta em algum cômodo ou guardada no baú. */
export const ownsFurniture = (house: HouseState, id: FurnitureId): boolean =>
  house.placed.some((p) => p.item === id) || house.chest.includes(id);

/** Móveis de pet postos neste cômodo (os bichos usam os do quarto). */
export const petItemsIn = (house: HouseState, room: HouseRoomId = 'quarto'): PetItems =>
  house.placed.filter((p) => (p.room ?? 'quarto') === room).map((p) => p.item)
    .filter((id): id is PetItemId => (PET_ITEM_IDS as readonly string[]).includes(id));

/**
 * Leva para a casa os móveis de pet de saves antigos, que ficavam fora dela (PlayerState.pets.items):
 * cada um entra no quarto, no lugar em que estava, se a casa ainda não tiver um. Devolve true se mudou algo.
 */
export function movePetItemsHome(house: HouseState, legacy: readonly { id: PetItemId; x: number }[]): boolean {
  let changed = false;
  for (const { id, x } of legacy) {
    if (ownsFurniture(house, id)) continue;
    const def = furnitureDef(id, 'guitarra');
    if (house.placed.length < HOUSE.maxPlaced) house.placed.push({ item: id, ...clampPlacement(def, x, def.rect[1]) });
    else if (house.chest.length < HOUSE.maxChest) house.chest.push(id);
    else continue;
    changed = true;
  }
  return changed;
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
