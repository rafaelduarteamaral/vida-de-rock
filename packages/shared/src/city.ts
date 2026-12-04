// Cidade grande inspirada em São Paulo, vista de cima.
// A malha é uma grade de quadras separadas por ruas. Quadras de lotes livres recebem as casas dos
// jogadores; quando os lotes acabam, o servidor gera uma quadra nova na borda direita do mapa.
// Tudo aqui é determinístico: cliente e servidor montam a mesma cidade a partir do número de expansões.
import type { HouseRoomId } from './house';

/** Lado de uma quadra em pixels do mapa (a arte de cada quadra tem 512×512). */
export const BLOCK = 512;
/** Largura de uma rua (duas faixas de 88 px: cabem o carro de lado e a moto com o piloto). */
export const ROAD = 176;
/** Distância entre o início de uma rua e o da seguinte. */
export const PITCH = BLOCK + ROAD;
/** Velocidade padrão na rua, em pixels do mapa por segundo (cada veículo tem a sua: ver vehicleSpeed). */
export const CAR_SPEED = 150;
/** Distância do centro da rua até o centro da faixa. */
export const LANE_OFFSET = ROAD / 4;
export const CITY_ROWS = 7;
const BASE_COLS = 9;
/**
 * Medidas da cidade original (ruas de 128). Os números das casas são calculados com elas, para os
 * endereços não mudarem quando as ruas foram alargadas.
 */
const ADDRESS_ROAD = 128;
const ADDRESS_PITCH = BLOCK + ADDRESS_ROAD;

export type VenueKind = 'decoracao' | 'instrumentos' | 'roupas' | 'agencia' | 'estudio' | 'veiculos' | 'bicicletas' | 'pets';
export type PlaceKind = VenueKind | 'lanchonete' | 'academia' | 'skate' | 'show';

export type BlockKind =
  | 'casas1' | 'casas2' | 'misto' | 'predios1' | 'predios2' | 'lotes'
  | 'lanchonete' | 'academia' | 'skate' | 'palco_p' | 'palco_m' | 'palco_g' | 'concessionaria' | 'bicicletaria' | 'petshop';

/** Célula de cada tipo de quadra nas folhas de arte (folha, índice da célula 0–5). */
export const BLOCK_ART: Record<BlockKind, readonly [sheet: 'blocks' | 'venues' | 'dealer' | 'bikeshop' | 'petshop', cell: number]> = {
  casas1: ['blocks', 0], casas2: ['blocks', 1], misto: ['blocks', 2],
  predios1: ['blocks', 3], predios2: ['blocks', 4], lotes: ['blocks', 5],
  lanchonete: ['venues', 0], academia: ['venues', 1], skate: ['venues', 2],
  palco_p: ['venues', 3], palco_m: ['venues', 4], palco_g: ['venues', 5],
  concessionaria: ['dealer', 0], bicicletaria: ['bikeshop', 0], petshop: ['petshop', 0],
};

export interface Point { x: number; y: number }

export interface Block { col: number; row: number; kind: BlockKind }

export interface Place {
  id: string;
  kind: PlaceKind;
  name: string;
  /** Detalhe curto mostrado na lista (ex.: tamanho do palco). */
  detail: string;
  col: number;
  row: number;
  street: string;
  number: number;
}

export interface Lot {
  id: string;
  col: number;
  row: number;
  /** 0–5: três colunas por duas linhas. */
  index: number;
  street: string;
  number: number;
  /** Retângulo do lote no mapa. */
  x: number; y: number; w: number; h: number;
}

// Mapa inicial (colunas da esquerda para a direita, linhas de cima para baixo), como na referência:
// centro com prédios e locais, bairros residenciais e lotes livres. As 6 primeiras colunas e 5 primeiras
// linhas são a cidade original e nunca mudam de lugar (as casas e os endereços dos jogadores dependem
// disso); a cidade cresceu com 3 colunas à direita e 2 linhas embaixo.
const BASE_GRID: readonly (readonly BlockKind[])[] = [
  ['predios1', 'academia', 'palco_g', 'predios2', 'misto', 'lotes', 'casas1', 'predios2', 'lotes'],
  ['casas1', 'lanchonete', 'skate', 'predios2', 'lotes', 'lotes', 'misto', 'lanchonete', 'lotes'],
  ['petshop', 'misto', 'concessionaria', 'palco_p', 'bicicletaria', 'lotes', 'predios1', 'casas2', 'lotes'],
  ['casas1', 'casas2', 'lanchonete', 'predios1', 'academia', 'lotes', 'skate', 'predios2', 'lotes'],
  ['predios1', 'skate', 'casas1', 'palco_m', 'casas2', 'lotes', 'academia', 'predios2', 'lotes'],
  ['lotes', 'casas1', 'predios2', 'misto', 'lanchonete', 'casas2', 'palco_p', 'misto', 'lotes'],
  ['lotes', 'lotes', 'casas2', 'academia', 'casas1', 'predios1', 'misto', 'predios1', 'lotes'],
];

interface PlaceDef { kind: PlaceKind; name: string; detail: string }
const PLACE_DEFS: Record<string, PlaceDef> = {
  '0,0': { kind: 'decoracao', name: 'Casa Folha', detail: 'Decoração' },
  '3,0': { kind: 'instrumentos', name: 'Voltagem', detail: 'Instrumentos' },
  '4,0': { kind: 'roupas', name: 'Linha de Rua', detail: 'Roupas' },
  '1,2': { kind: 'agencia', name: 'Agência Panorama', detail: 'Agência' },
  '3,3': { kind: 'estudio', name: 'Estúdio Órbita', detail: 'Estúdio' },
  '2,2': { kind: 'veiculos', name: 'Garagem Paulista', detail: 'Carros e motos' },
  '0,2': { kind: 'pets', name: 'Pet Shop Bicho Brasileiro', detail: 'Pets, comida e móveis' },
  '4,2': { kind: 'bicicletas', name: 'Bicicletaria Pedal Livre', detail: 'Bicicletas' },
  '1,0': { kind: 'academia', name: 'Academia Força Paulista', detail: 'Academia' },
  '2,0': { kind: 'show', name: 'Palco da Praça da Sé', detail: 'Palco grande' },
  '1,1': { kind: 'lanchonete', name: 'Lanchonete Bauru de Ouro', detail: 'Lanchonete' },
  '2,1': { kind: 'skate', name: 'Pista da Roosevelt', detail: 'Pista de skate' },
  '3,2': { kind: 'show', name: 'Coreto da Vila Madalena', detail: 'Palco pequeno' },
  '2,3': { kind: 'lanchonete', name: 'Lanchonete Esquina do X-Tudo', detail: 'Lanchonete' },
  '4,3': { kind: 'academia', name: 'Academia Ritmo Fit', detail: 'Academia' },
  '1,4': { kind: 'skate', name: 'Pista do Vale', detail: 'Pista de skate' },
  '3,4': { kind: 'show', name: 'Palco da Benedito Calixto', detail: 'Palco médio' },
  // Bairros novos.
  '7,1': { kind: 'lanchonete', name: 'Pastelaria da Feira', detail: 'Lanchonete' },
  '6,3': { kind: 'skate', name: 'Pista do Ibirapuera', detail: 'Pista de skate' },
  '6,4': { kind: 'academia', name: 'Academia Vila Olímpia', detail: 'Academia' },
  '4,5': { kind: 'lanchonete', name: 'Lanchonete Coxinha Dourada', detail: 'Lanchonete' },
  '6,5': { kind: 'show', name: 'Palco do Largo do Arouche', detail: 'Palco pequeno' },
  '3,6': { kind: 'academia', name: 'Academia Mooca Forte', detail: 'Academia' },
};

export const PLACE_KIND_LABEL: Record<PlaceKind, string> = {
  decoracao: 'Decoração',
  instrumentos: 'Instrumentos',
  roupas: 'Roupas',
  agencia: 'Agência',
  estudio: 'Estúdio',
  veiculos: 'Carros e motos',
  bicicletas: 'Bicicletas',
  pets: 'Pet shop',
  lanchonete: 'Lanchonetes', academia: 'Academias', skate: 'Pistas de skate', show: 'Shows',
};

/** Ruas horizontais (de cima para baixo) e verticais (da esquerda para a direita). */
const H_STREETS = [
  'Rua Augusta', 'Avenida Paulista', 'Rua das Palmeiras', 'Rua da Consolação', 'Rua dos Ipês', 'Rua Haddock Lobo',
  'Rua Bela Cintra', 'Alameda Santos',
];
const V_STREETS = [
  'Rua Teodoro Sampaio', 'Rua Oscar Freire', 'Avenida Rebouças', 'Rua dos Pinheiros', 'Rua Cardeal Arcoverde',
  'Rua Girassol', 'Rua Harmonia', 'Rua Aspicuelta', 'Rua Fradique Coutinho', 'Rua Wisard', 'Rua Mourato Coelho',
  'Rua Purpurina', 'Rua Simão Álvares', 'Rua Inácio Pereira da Rocha', 'Rua Medeiros de Albuquerque',
];

export const hStreetName = (j: number): string => H_STREETS[j] ?? `Rua ${j + 1}`;
export const vStreetName = (i: number): string => V_STREETS[i] ?? `Rua Nova ${i - V_STREETS.length + 1}`;

/** Lotes dentro da quadra de lotes livres: frações da quadra (x, y, largura, altura) medidas na arte. */
export const LOT_RECTS: readonly (readonly [number, number, number, number])[] = [
  [0.074, 0.074, 0.252, 0.403], [0.381, 0.074, 0.252, 0.403], [0.682, 0.074, 0.25, 0.403],
  [0.074, 0.533, 0.252, 0.38], [0.381, 0.533, 0.252, 0.38], [0.682, 0.533, 0.25, 0.38],
];

export interface City {
  expansions: number;
  cols: number;
  rows: number;
  blocks: Block[];
  places: Place[];
  lots: Lot[];
  width: number;
  height: number;
}

export const blockOrigin = (col: number, row: number): Point => ({ x: col * PITCH + ROAD, y: row * PITCH + ROAD });

/** Número do imóvel: cresce ao longo da rua; lado de cima/esquerda par, de baixo/direita ímpar. */
const houseNumber = (along: number, odd: boolean): number => 2 * Math.round(along / 40) + (odd ? 1 : 2);
/** Início da quadra na medida original da cidade, só para numerar os imóveis (ver ADDRESS_PITCH). */
const addressX = (col: number): number => col * ADDRESS_PITCH + ADDRESS_ROAD;

function lotsOf(col: number, row: number): Lot[] {
  const o = blockOrigin(col, row);
  return LOT_RECTS.map(([fx, fy, fw, fh], index) => {
    const top = index < 3;
    const x = o.x + fx * BLOCK;
    const w = fw * BLOCK;
    return {
      id: `${col}.${row}.${index}`, col, row, index,
      street: hStreetName(top ? row : row + 1),
      number: houseNumber(addressX(col) + fx * BLOCK + w / 2, !top),
      x, y: o.y + fy * BLOCK, w, h: fh * BLOCK,
    };
  });
}

/** Posição da quadra criada na expansão `k` (0 = primeira): colunas novas à direita, de cima para baixo. */
export const expansionCell = (k: number): { col: number; row: number } =>
  ({ col: BASE_COLS + Math.floor(k / CITY_ROWS), row: k % CITY_ROWS });

export function buildCity(expansions: number): City {
  const blocks: Block[] = [];
  BASE_GRID.forEach((line, row) => line.forEach((kind, col) => blocks.push({ col, row, kind })));
  for (let k = 0; k < expansions; k++) blocks.push({ ...expansionCell(k), kind: 'lotes' });
  const cols = expansions ? Math.max(BASE_COLS, expansionCell(expansions - 1).col + 1) : BASE_COLS;
  const places: Place[] = [];
  const lots: Lot[] = [];
  for (const b of blocks) {
    const def = PLACE_DEFS[`${b.col},${b.row}`];
    if (def) {
      places.push({ id: `${b.col}.${b.row}`, ...def, col: b.col, row: b.row, street: hStreetName(b.row + 1), number: houseNumber(addressX(b.col) + BLOCK / 2, true) });
    }
    if (b.kind === 'lotes') lots.push(...lotsOf(b.col, b.row));
  }
  return { expansions, cols, rows: CITY_ROWS, blocks, places, lots, width: cols * PITCH + ROAD, height: CITY_ROWS * PITCH + ROAD };
}

export const formatAddress = (a: { street: string; number: number }): string => `${a.street}, ${a.number}`;

// ---------------------------------------------------------------- busca de endereço

export const normalizeText = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\bav\.?\s/g, 'avenida ').replace(/\br\.?\s/g, 'rua ').replace(/\bn[oº°]\.?\s*/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

const stripPrefix = (s: string): string => s.replace(/^(rua|avenida|alameda|travessa) /, '');

/** Lê "Rua das Palmeiras, 42" → rua normalizada e número. Devolve null se não houver número. */
export function parseAddress(query: string): { street: string; number: number } | null {
  const m = normalizeText(query).match(/^(.*?)\s*(\d+)$/);
  if (!m || !m[1]) return null;
  return { street: stripPrefix(m[1].trim()), number: Number(m[2]) };
}

export const sameStreet = (name: string, parsed: string): boolean => stripPrefix(normalizeText(name)) === parsed;

/** Lote cujo endereço bate com a busca (só a geometria; quem mora lá é decidido pelo servidor). */
export function matchesAddress(target: { street: string; number: number }, query: string): boolean {
  const a = parseAddress(query);
  return Boolean(a && target.number === a.number && sameStreet(target.street, a.street));
}

export const findLotByAddress = (city: City, query: string): Lot | undefined => city.lots.find((l) => matchesAddress(l, query));
export const findPlaceByAddress = (city: City, query: string): Place | undefined => city.places.find((p) => matchesAddress(p, query));

export function searchPlaces(city: City, query: string): Place[] {
  const q = normalizeText(query);
  if (!q) return city.places;
  return city.places.filter((p) => normalizeText(`${p.name} ${p.detail} ${formatAddress(p)}`).includes(q));
}

// ---------------------------------------------------------------- malha viária e rotas

const vx = (i: number): number => i * PITCH + ROAD / 2;
const hy = (j: number): number => j * PITCH + ROAD / 2;

/** Conjunto de quadras existentes, para saber quais trechos de rua existem. */
function blockSet(city: City): Set<string> {
  return new Set(city.blocks.map((b) => `${b.col},${b.row}`));
}

/** Um trecho de rua existe quando encosta em pelo menos uma quadra. */
export function roadSegments(city: City): { h: [number, number][]; v: [number, number][] } {
  const has = blockSet(city);
  const h: [number, number][] = [];
  const v: [number, number][] = [];
  for (let j = 0; j <= city.rows; j++) for (let i = 0; i < city.cols; i++) {
    if (has.has(`${i},${j - 1}`) || has.has(`${i},${j}`)) h.push([i, j]);
  }
  for (let i = 0; i <= city.cols; i++) for (let j = 0; j < city.rows; j++) {
    if (has.has(`${i - 1},${j}`) || has.has(`${i},${j}`)) v.push([i, j]);
  }
  return { h, v };
}

interface Anchor {
  /** Ponto na calçada (saída da garagem ou vaga). */
  curb: Point;
  /** Ponto no centro da rua horizontal j. */
  road: Point;
  j: number;
  /** Cruzamentos à esquerda e à direita, na rua j. */
  left: number;
  right: number;
}

function anchorFor(x: number, j: number, fromAbove: boolean): Anchor {
  const left = Math.floor((x - ROAD / 2) / PITCH);
  const curbY = fromAbove ? hy(j) - ROAD / 2 - 6 : hy(j) + ROAD / 2 + 6;
  return { curb: { x, y: curbY }, road: { x, y: hy(j) }, j, left, right: left + 1 };
}

export const lotAnchor = (lot: Lot): Anchor => {
  const top = lot.index < 3;
  return anchorFor(lot.x + lot.w / 2, top ? lot.row : lot.row + 1, !top);
};
export const placeAnchor = (p: Place): Anchor => anchorFor(blockOrigin(p.col, p.row).x + BLOCK / 2, p.row + 1, true);

/** Menor caminho entre cruzamentos (Dijkstra simples na grade). */
function shortestPath(city: City, from: [number, number], to: [number, number]): [number, number][] | null {
  const segs = roadSegments(city);
  const adj = new Map<string, [string, number][]>();
  const link = (a: string, b: string, w: number): void => {
    (adj.get(a) ?? adj.set(a, []).get(a)!).push([b, w]);
    (adj.get(b) ?? adj.set(b, []).get(b)!).push([a, w]);
  };
  for (const [i, j] of segs.h) link(`${i},${j}`, `${i + 1},${j}`, PITCH);
  for (const [i, j] of segs.v) link(`${i},${j}`, `${i},${j + 1}`, PITCH);
  const start = `${from[0]},${from[1]}`;
  const goal = `${to[0]},${to[1]}`;
  const dist = new Map<string, number>([[start, 0]]);
  const prev = new Map<string, string>();
  const open = new Set<string>([start]);
  while (open.size) {
    let cur = '';
    let best = Infinity;
    for (const n of open) { const d = dist.get(n)!; if (d < best) { best = d; cur = n; } }
    open.delete(cur);
    if (cur === goal) break;
    for (const [n, w] of adj.get(cur) ?? []) {
      const nd = best + w;
      if (nd < (dist.get(n) ?? Infinity)) { dist.set(n, nd); prev.set(n, cur); open.add(n); }
    }
  }
  if (!dist.has(goal)) return null;
  const path: [number, number][] = [];
  for (let n: string | undefined = goal; n; n = prev.get(n)) {
    const [i, j] = n.split(',').map(Number) as [number, number];
    path.unshift([i, j]);
    if (n === start) break;
  }
  return path;
}

const pathLength = (pts: Point[]): number =>
  pts.slice(1).reduce((sum, p, k) => sum + Math.hypot(p.x - pts[k]!.x, p.y - pts[k]!.y), 0);

/** Desloca um trajeto pelas linhas centrais para a faixa da direita (mão brasileira). */
function toRightLane(center: Point[]): Point[] {
  // Origem e destino no mesmo ponto da rua: não há direção, o carro fica onde está.
  if (center.length < 2) return center.map((p) => ({ ...p }));
  const dirs = center.slice(1).map((p, k) => {
    const a = center[k]!;
    const len = Math.hypot(p.x - a.x, p.y - a.y) || 1;
    return { x: (p.x - a.x) / len, y: (p.y - a.y) / len };
  });
  // Normal à direita de (dx, dy) em coordenadas de tela (y para baixo): (-dy, dx).
  const normal = (d: Point): Point => ({ x: -d.y * LANE_OFFSET, y: d.x * LANE_OFFSET });
  return center.map((p, k) => {
    const din = dirs[k - 1];
    const dout = dirs[k];
    if (!din) { const n = normal(dout!); return { x: p.x + n.x, y: p.y + n.y }; }
    if (!dout) { const n = normal(din); return { x: p.x + n.x, y: p.y + n.y }; }
    const a = normal(din);
    const b = normal(dout);
    // Esquinas em ângulo reto: soma as duas normais; trechos retos: usa uma só.
    const straight = Math.abs(din.x * dout.y - din.y * dout.x) < 1e-6;
    return straight ? { x: p.x + a.x, y: p.y + a.y } : { x: p.x + a.x + b.x, y: p.y + a.y + b.y };
  });
}

/** Trajeto completo, da calçada de origem até a vaga no destino, já na faixa da direita. */
export function planRoute(city: City, from: Anchor, to: Anchor): Point[] {
  let best: Point[] | null = null;
  let bestLen = Infinity;
  const fromSame = from.j === to.j && from.left === to.left;
  if (fromSame) best = [from.road, to.road];
  else for (const si of [from.left, from.right]) for (const ei of [to.left, to.right]) {
    const path = shortestPath(city, [si, from.j], [ei, to.j]);
    if (!path) continue;
    const center = [from.road, ...path.map(([i, j]) => ({ x: vx(i), y: hy(j) })), to.road];
    const len = pathLength(center);
    if (len < bestLen) { bestLen = len; best = center; }
  }
  const center = dedupe(best ?? [from.road, to.road]);
  const lane = toRightLane(center);
  return dedupe([from.curb, lane[0]!, ...lane.slice(1, -1), lane[lane.length - 1]!, to.curb]);
}

function dedupe(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 0.5) out.push({ x: Math.round(p.x), y: Math.round(p.y) });
  }
  // Remove pontos colineares (voltas inúteis viram uma linha só).
  return out.filter((p, k) => {
    const a = out[k - 1];
    const b = out[k + 1];
    if (!a || !b) return true;
    return (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x) !== 0 || (p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y) < 0;
  });
}

export const routeDurationMs = (route: Point[], speed = CAR_SPEED): number => Math.round((pathLength(route) / speed) * 1000);

/** Posição e direção do carro `elapsed` ms depois da partida. */
export function positionOnRoute(route: Point[], elapsedMs: number, speed = CAR_SPEED): { x: number; y: number; angle: number; done: boolean } {
  let left = Math.max(0, (elapsedMs / 1000) * speed);
  for (let k = 1; k < route.length; k++) {
    const a = route[k - 1]!;
    const b = route[k]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    if (left <= len || k === route.length - 1) {
      const t = len ? Math.min(1, left / len) : 1;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, angle, done: left > len && k === route.length - 1 };
    }
    left -= len;
  }
  const p = route[0] ?? { x: 0, y: 0 };
  return { ...p, angle: 0, done: true };
}

// ---------------------------------------------------------------- contrato com o servidor

export type Destination = { kind: 'place'; id: string } | { kind: 'house'; lotId: string };

/** Uma viagem em andamento. Viagens de outros jogadores chegam sem nome nem destino. */
export interface Trip {
  id: string;
  car: number;
  route: Point[];
  /** Horário de partida em ms (relógio do servidor). */
  startAt: number;
  durationMs: number;
  mine?: boolean;
  destination?: Destination;
  /** Nome e endereço do destino (só nas viagens do próprio jogador). */
  label?: { name: string; address: string };
  /** Volta para casa. */
  home?: boolean;
}

export interface FriendHouse { playerId: string; name: string; lotId: string; street: string; number: number }
export interface FriendRequest { playerId: string; name: string }

export interface Me {
  id: string;
  name: string;
  friendCode: string;
  car: number;
  house: { lotId: string; street: string; number: number };
}

export interface CityState {
  expansions: number;
  /** Lotes ocupados (sem dono, para não revelar quem mora em cada casa). */
  houses: string[];
  /** Cômodos comprados de cada lote ampliado: é o que muda a casa vista da rua. Lote ausente = casa inicial. */
  upgrades: Record<string, HouseRoomId[]>;
  trips: Trip[];
  serverTime: number;
}

export const CAR_COUNT = 6;
