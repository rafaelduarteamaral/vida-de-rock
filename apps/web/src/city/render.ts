// Desenho da cidade vista de cima: gramado, ruas, quadras (arte do Codex), casas dos jogadores e carros.
import {
  BLOCK, BLOCK_ART, LOT_RECTS, PITCH, ROAD, blockOrigin, roadSegments, positionOnRoute, vehicleSpeed,
  type City, type CityState, type Point, type Trip,
} from '@vida-musical/shared';
import { assetUrl, loadImage } from '../core/assets';
import { drawSnowOver } from './snow';

export interface CityArt {
  blocks: HTMLImageElement;
  venues: HTMLImageElement;
  /** Segundo quadro dos locais: as mesmas quadras com as pessoas e as luzes do palco em outra pose. */
  venuesB: HTMLImageElement;
  /** Quadra da concessionária. */
  dealer: HTMLImageElement;
  /** Quadra da bicicletaria. */
  bikeshop: HTMLImageElement;
  /** Quadra do pet shop. */
  petshop: HTMLImageElement;
  houses: HTMLImageElement;
  /** As mesmas casas com o lote ajardinado (quem comprou o jardim). */
  housesGarden: HTMLImageElement;
  /** Chaminé de cada casa da folha (quem comprou a cozinha): [x, y] da base, em pixels da folha. */
  chimneys: readonly (readonly [number, number])[];
  cars: HTMLImageElement;
  carW: number;
  carH: number;
  /** Comprimento médio do carro de lado dentro do quadro da arte. */
  carLength: number;
  /** Quantos veículos a folha tem (uma coluna para cada). */
  carCount: number;
  /** Desenho de cada veículo dentro do quadro, por direção: [veículo][direção] = metade da altura e da largura. */
  carHalf: { h: number; w: number; cx: number; cy: number }[][];
  grass: CanvasPattern | null;
}

/** Comprimento do carro de lado no mapa, em pixels do mundo. */
const CAR_LENGTH = 148;
/** Metade da faixa, com 4 px de folga para as rodas não encostarem na guia nem na faixa do meio. */
const LANE_HALF = ROAD / 4 - 4;

/** Mede onde está o desenho (pixels não transparentes) de cada veículo em cada direção da folha. */
function measureCars(cars: HTMLImageElement, w: number, h: number, count: number): { h: number; w: number; cx: number; cy: number }[][] {
  const canvas = document.createElement('canvas');
  canvas.width = cars.naturalWidth;
  canvas.height = cars.naturalHeight;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return [];
  g.drawImage(cars, 0, 0);
  const data = g.getImageData(0, 0, canvas.width, canvas.height).data;
  return Array.from({ length: count }, (_, c) => Array.from({ length: 4 }, (_, d) => {
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (data[((d * h + y) * canvas.width + c * w + x) * 4 + 3]! > 40) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    // cx/cy: centro do desenho em relação ao centro do quadro.
    return { h: Math.max(0, y1 - y0) / 2, w: Math.max(0, x1 - x0) / 2, cx: (x0 + x1) / 2 - w / 2, cy: (y0 + y1) / 2 - h / 2 };
  }));
}

let artPromise: Promise<CityArt> | null = null;
export function loadCityArt(): Promise<CityArt> {
  artPromise ??= (async () => {
    const [blocks, venues, venuesB, dealer, bikeshop, petshop, houses, housesGarden, cars, meta, layers] = await Promise.all([
      loadImage('city/blocks.png'), loadImage('city/venues.png'), loadImage('city/venues_b.png'), loadImage('city/dealer.png'), loadImage('city/bikeshop.png'), loadImage('city/petshop.png'), loadImage('city/houses.png'), loadImage('city/houses_garden.png'), loadImage('city/cars.png'),
      fetch(assetUrl('city/cars.json')).then((r) => r.json() as Promise<{ frameWidth: number; frameHeight: number; length: number; count: number }>),
      fetch(assetUrl('city/houses.json')).then((r) => r.json() as Promise<{ chimneys: [number, number][] }>),
    ]);
    const carHalf = measureCars(cars, meta.frameWidth, meta.frameHeight, meta.count);
    return { blocks, venues, venuesB, dealer, bikeshop, petshop, houses, housesGarden, chimneys: layers.chimneys, cars, carW: meta.frameWidth, carH: meta.frameHeight, carLength: meta.length, carCount: meta.count, carHalf, grass: null };
  })();
  return artPromise;
}

// Paleta das ruas, tirada da referência e do contorno do quarto.
const ASPHALT = '#59535d';
const ASPHALT_DARK = '#4a4450';
const OUTLINE = '#2a1d22';
const LINE_YELLOW = '#f0bf45';
const CROSSWALK = '#ece2cf';
const GRASS = '#86b23c';
/** Faixa de pedestres: listras de 8 px a cada 16, centralizadas na largura da rua. */
const STRIPES = Math.floor((ROAD - 16) / 16);
const STRIPE_START = (ROAD - (STRIPES * 16 - 8)) / 2;
/** Segundos que cada quadro da animação dos locais fica na tela. */
const VENUE_FRAME = 0.42;

/** Textura de grama em pixel art (tufos claros e escuros num ladrilho 32×32, ampliado 4×). */
function grassPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 128;
  const g = tile.getContext('2d')!;
  g.fillStyle = GRASS;
  g.fillRect(0, 0, 128, 128);
  let seed = 7;
  const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 70; k++) {
    g.fillStyle = rnd() < 0.5 ? '#6f9a2e' : '#9cc64a';
    g.fillRect(Math.floor(rnd() * 32) * 4, Math.floor(rnd() * 32) * 4, 4, rnd() < 0.3 ? 8 : 4);
  }
  return ctx.createPattern(tile, 'repeat');
}

const hash = (s: string): number => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

export interface View { x: number; y: number; scale: number; w: number; h: number }

/** `snow`: quanto de neve acumulou (0 a 1): cobre gramado, ruas (com marcas de pneu), telhados e árvores. */
export function drawCity(ctx: CanvasRenderingContext2D, art: CityArt, city: City, houses: ReadonlySet<string>, upgrades: CityState['upgrades'], v: View, time = 0, snow = 0): void {
  art.grass ??= grassPattern(ctx);
  ctx.save();
  ctx.setTransform(v.scale, 0, 0, v.scale, -v.x * v.scale, -v.y * v.scale);
  ctx.imageSmoothingEnabled = v.scale < 0.6;
  // Gramado em volta e por baixo de tudo.
  ctx.fillStyle = art.grass ?? GRASS;
  ctx.fillRect(v.x - 8, v.y - 8, v.w / v.scale + 16, v.h / v.scale + 16);
  if (snow > 0.01) {
    ctx.fillStyle = `rgba(238, 243, 252, ${0.85 * snow})`;
    ctx.fillRect(v.x - 8, v.y - 8, v.w / v.scale + 16, v.h / v.scale + 16);
  }

  const visible = (x: number, y: number, w: number, h: number): boolean =>
    x + w > v.x && y + h > v.y && x < v.x + v.w / v.scale && y < v.y + v.h / v.scale;

  const segs = roadSegments(city);
  // 1) Asfalto com contorno escuro (desenhado mais largo antes, para virar borda).
  for (const pass of [0, 1]) {
    ctx.fillStyle = pass ? ASPHALT : OUTLINE;
    const pad = pass ? 0 : 4;
    for (const [i, j] of segs.h) {
      const x = i * PITCH - pad, y = j * PITCH - pad;
      if (visible(x, y, PITCH + ROAD + 2 * pad, ROAD + 2 * pad)) ctx.fillRect(x, y, PITCH + ROAD + 2 * pad, ROAD + 2 * pad);
    }
    for (const [i, j] of segs.v) {
      const x = i * PITCH - pad, y = j * PITCH - pad;
      if (visible(x, y, ROAD + 2 * pad, PITCH + ROAD + 2 * pad)) ctx.fillRect(x, y, ROAD + 2 * pad, PITCH + ROAD + 2 * pad);
    }
  }
  // 2) Faixas: tracejado amarelo no meio, faixas de pedestre perto dos cruzamentos.
  for (const [i, j] of segs.h) {
    const x0 = i * PITCH + ROAD, y = j * PITCH;
    if (!visible(x0, y, BLOCK, ROAD)) continue;
    ctx.fillStyle = ASPHALT_DARK;
    ctx.fillRect(x0, y + 8, BLOCK, 4);
    ctx.fillRect(x0, y + ROAD - 12, BLOCK, 4);
    ctx.fillStyle = LINE_YELLOW;
    for (let x = x0 + 44; x < x0 + BLOCK - 44; x += 40) ctx.fillRect(x, y + ROAD / 2 - 3, 24, 6);
    ctx.fillStyle = CROSSWALK;
    for (let k = 0; k < STRIPES; k++) {
      ctx.fillRect(x0 + 6, y + STRIPE_START + k * 16, 24, 8);
      ctx.fillRect(x0 + BLOCK - 30, y + STRIPE_START + k * 16, 24, 8);
    }
  }
  for (const [i, j] of segs.v) {
    const x = i * PITCH, y0 = j * PITCH + ROAD;
    if (!visible(x, y0, ROAD, BLOCK)) continue;
    ctx.fillStyle = ASPHALT_DARK;
    ctx.fillRect(x + 8, y0, 4, BLOCK);
    ctx.fillRect(x + ROAD - 12, y0, 4, BLOCK);
    ctx.fillStyle = LINE_YELLOW;
    for (let y = y0 + 44; y < y0 + BLOCK - 44; y += 40) ctx.fillRect(x + ROAD / 2 - 3, y, 6, 24);
    ctx.fillStyle = CROSSWALK;
    for (let k = 0; k < STRIPES; k++) {
      ctx.fillRect(x + STRIPE_START + k * 16, y0 + 6, 8, 24);
      ctx.fillRect(x + STRIPE_START + k * 16, y0 + BLOCK - 30, 8, 24);
    }
  }
  if (snow > 0.01) drawRoadSnow(ctx, segs, visible, snow);
  // 3) Quadras.
  for (const b of city.blocks) {
    const o = blockOrigin(b.col, b.row);
    if (!visible(o.x, o.y, BLOCK, BLOCK)) continue;
    const [sheet, cell] = BLOCK_ART[b.kind];
    // Os locais alternam entre dois quadros; cada quadra começa num instante diferente, para não piscarem juntas.
    const beat = Math.floor(time / VENUE_FRAME + b.col * 0.37 + b.row * 0.61) % 2;
    const img = sheet === 'blocks' ? art.blocks : sheet === 'dealer' ? art.dealer : sheet === 'bikeshop' ? art.bikeshop : sheet === 'petshop' ? art.petshop : beat ? art.venuesB : art.venues;
    ctx.drawImage(img, (cell % 3) * BLOCK, Math.floor(cell / 3) * BLOCK, BLOCK, BLOCK, o.x, o.y, BLOCK, BLOCK);
    drawSnowOver(ctx, img, snow, (cell % 3) * BLOCK, Math.floor(cell / 3) * BLOCK, BLOCK, BLOCK, o.x, o.y, BLOCK, BLOCK);
  }
  ctx.font = 'bold 24px system-ui';
  ctx.textAlign = 'center';
  for (const place of city.places) {
    const o = blockOrigin(place.col, place.row);
    if (!visible(o.x, o.y, BLOCK, BLOCK)) continue;
    const width = ctx.measureText(place.name).width + 22;
    const cx = o.x + BLOCK/2, cy = o.y + BLOCK - 32;
    ctx.fillStyle = '#402e31';
    ctx.fillRect(cx-width/2, cy-25, width, 33);
    ctx.fillStyle = '#ffdfa7';
    ctx.fillText(place.name, cx, cy);
  }
  // 4) Casas dos jogadores: o mesmo lote, recortado de uma das seis versões construídas da quadra.
  for (const lot of city.lots) {
    if (!houses.has(lot.id) || !visible(lot.x, lot.y, lot.w, lot.h)) continue;
    const cell = hash(lot.id) % 6;
    const [fx, fy, fw, fh] = LOT_RECTS[lot.index]!;
    const sx = (cell % 3) * BLOCK + fx * BLOCK;
    const sy = Math.floor(cell / 3) * BLOCK + fy * BLOCK;
    // A casa cresce por dentro e muda por fora: o jardim troca a terra do lote por gramado e canteiros,
    // e a cozinha ganha uma chaminé que solta fumaça.
    const rooms = upgrades[lot.id] ?? [];
    const sheet = rooms.includes('jardim') ? art.housesGarden : art.houses;
    ctx.drawImage(sheet, sx, sy, fw * BLOCK, fh * BLOCK, lot.x, lot.y, lot.w, lot.h);
    drawSnowOver(ctx, sheet, snow, sx, sy, fw * BLOCK, fh * BLOCK, lot.x, lot.y, lot.w, lot.h);
    const chimney = rooms.includes('cozinha') ? art.chimneys[cell * LOT_RECTS.length + lot.index] : undefined;
    if (chimney) drawChimney(ctx, Math.round(lot.x + chimney[0] - sx), Math.round(lot.y + chimney[1] - sy), time, hash(lot.id));
  }
  ctx.restore();
}

/** Distância das marcas de pneu até o meio da faixa. */
const TRACK = 15;

/** Neve nas ruas: camada branca e, em cada faixa, duas marcas escuras de pneu (neve derretida). */
function drawRoadSnow(
  ctx: CanvasRenderingContext2D, segs: { h: [number, number][]; v: [number, number][] },
  visible: (x: number, y: number, w: number, h: number) => boolean, snow: number,
): void {
  ctx.fillStyle = `rgba(236, 241, 250, ${0.8 * snow})`;
  for (const [i, j] of segs.h) if (visible(i * PITCH, j * PITCH, PITCH + ROAD, ROAD)) ctx.fillRect(i * PITCH, j * PITCH, PITCH + ROAD, ROAD);
  for (const [i, j] of segs.v) if (visible(i * PITCH, j * PITCH, ROAD, PITCH + ROAD)) ctx.fillRect(i * PITCH, j * PITCH, ROAD, PITCH + ROAD);
  ctx.fillStyle = `rgba(110, 104, 118, ${0.45 * snow})`;
  for (const lane of [ROAD / 4, (3 * ROAD) / 4]) {
    for (const [i, j] of segs.h) {
      if (!visible(i * PITCH, j * PITCH, PITCH + ROAD, ROAD)) continue;
      for (const d of [-TRACK, TRACK]) ctx.fillRect(i * PITCH, j * PITCH + lane + d - 3, PITCH + ROAD, 6);
    }
    for (const [i, j] of segs.v) {
      if (!visible(i * PITCH, j * PITCH, ROAD, PITCH + ROAD)) continue;
      for (const d of [-TRACK, TRACK]) ctx.fillRect(i * PITCH + lane + d - 3, j * PITCH, 6, PITCH + ROAD);
    }
  }
}

const SMOKE_EVERY = 0.9;
const SMOKE_LIFE = 3.2;

/** Chaminé de tijolo com a base em (x, y) e a fumaça da cozinha subindo. */
function drawChimney(ctx: CanvasRenderingContext2D, x: number, y: number, time: number, seed: number): void {
  ctx.fillStyle = '#2b1a17';
  ctx.fillRect(x - 7, y - 20, 14, 20);
  ctx.fillStyle = '#b5522f';
  ctx.fillRect(x - 5, y - 15, 10, 13);
  ctx.fillStyle = '#d97a4a';
  ctx.fillRect(x - 5, y - 15, 4, 13);
  ctx.fillStyle = '#7a3524';
  ctx.fillRect(x - 5, y - 9, 10, 2);
  // Aba do topo, mais larga que o corpo.
  ctx.fillStyle = '#2b1a17';
  ctx.fillRect(x - 9, y - 22, 18, 7);
  ctx.fillStyle = '#e6c9a8';
  ctx.fillRect(x - 7, y - 20, 14, 3);
  const t = time + (seed % 97) / 10;
  const first = Math.max(0, Math.ceil((t - SMOKE_LIFE) / SMOKE_EVERY));
  for (let i = first; i * SMOKE_EVERY <= t; i++) {
    const life = (t - i * SMOKE_EVERY) / SMOKE_LIFE;
    const size = 6 + Math.round(life * 3) * 3;
    const px = x + Math.sin(i * 2.4 + life * 3) * 5 + life * 10;
    const py = y - 24 - life * 46;
    ctx.globalAlpha = 0.75 * (1 - life);
    ctx.fillStyle = '#f4ece2';
    ctx.fillRect(Math.round(px - size / 2), Math.round(py - size / 2), size, size);
    ctx.fillStyle = '#cfc3bb';
    ctx.fillRect(Math.round(px - size / 2), Math.round(py + size / 2) - 3, size, 3);
  }
  ctx.globalAlpha = 1;
}

export function carPose(trip: Trip, now: number): { x: number; y: number; angle: number; done: boolean } {
  return positionOnRoute(trip.route, now - trip.startAt, vehicleSpeed(trip.car));
}

/**
 * Desenha um carro. A folha tem uma linha por direção (direita, baixo, esquerda, cima), já desenhada
 * pelo Codex na vista do mapa; o ângulo só escolhe a linha, sem girar a pixel art.
 */
/** Escala, direção e deslocamento do desenho do veículo no mapa (a mesma conta para desenhar e para os faróis). */
function carFit(art: CityArt, car: number, angle: number): { dir: number; k: number; lift: number; half: CityArt['carHalf'][number][number] | undefined } {
  const dir = ((Math.round(angle / (Math.PI / 2)) % 4) + 4) % 4;
  const half = art.carHalf[car % art.carCount]?.[dir];
  let k = CAR_LENGTH / art.carLength;
  // Indo para cima/baixo, o veículo é visto de frente: se for mais largo que a faixa, diminui um pouco.
  if (half && dir % 2 === 1 && half.w * k > LANE_HALF) k = LANE_HALF / half.w;
  // De lado, o que precisa ficar na faixa são as rodas (embaixo do desenho). Moto e bike com piloto são
  // mais altas que a faixa: o desenho sobe até as rodas caberem; só a cabeça passa do limite.
  const lift = half && dir % 2 === 0 ? Math.max(0, half.h * k - LANE_HALF) : 0;
  return { dir, k, lift, half };
}

/**
 * Caixa do desenho do veículo no mundo: centro, meio comprimento (no sentido em que anda) e meia
 * largura (de lado a lado). Serve para pôr os faróis e as lanternas encostados na lataria.
 */
export function carBox(art: CityArt, car: number, p: Point, angle: number): { x: number; y: number; dir: number; along: number; across: number } {
  const { dir, k, lift, half } = carFit(art, car, angle);
  const hw = (half?.w ?? art.carW / 4) * k, hh = (half?.h ?? art.carH / 4) * k;
  return {
    x: p.x + (half?.cx ?? 0) * k,
    y: p.y - lift + (half?.cy ?? 0) * k,
    dir,
    along: dir % 2 ? hh : hw,
    across: dir % 2 ? hw : hh,
  };
}

export function drawCar(ctx: CanvasRenderingContext2D, art: CityArt, v: View, car: number, p: Point, angle: number): void {
  const { dir, k, lift } = carFit(art, car, angle);
  const w = art.carW * k;
  const h = art.carH * k;
  ctx.save();
  ctx.setTransform(v.scale, 0, 0, v.scale, (p.x - v.x) * v.scale, (p.y - lift - v.y) * v.scale);
  // A arte é maior que o carro no mapa: suaviza só quando está reduzindo.
  ctx.imageSmoothingEnabled = v.scale * k < 1;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(art.cars, (car % art.carCount) * art.carW, dir * art.carH, art.carW, art.carH, -w / 2, -h / 2, w, h);
  ctx.restore();
}

/** Marcador dourado (seta) sobre um ponto do mapa, com rótulo opcional. Tamanho fixo na tela. */
export function drawMarker(ctx: CanvasRenderingContext2D, px: number, py: number, label: string, color = '#ffbd46', bob = 0, dpr = 1): void {
  const sx = Math.round(px);
  const sy = Math.round(py) - 30 - bob;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#281a20';
  ctx.beginPath();
  ctx.moveTo(sx - 11, sy - 14); ctx.lineTo(sx + 11, sy - 14); ctx.lineTo(sx, sy + 2); ctx.closePath();
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(sx - 7, sy - 11); ctx.lineTo(sx + 7, sy - 11); ctx.lineTo(sx, sy - 2); ctx.closePath();
  ctx.fill();
  if (label) {
    ctx.font = '800 13px system-ui, sans-serif';
    const w = ctx.measureText(label).width + 14;
    ctx.fillStyle = '#281a20';
    ctx.fillRect(Math.round(sx - w / 2) - 2, sy - 40, w + 4, 24);
    ctx.fillStyle = '#423038';
    ctx.fillRect(Math.round(sx - w / 2), sy - 38, w, 20);
    ctx.fillStyle = '#ffebbf';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, sx, sy - 27);
  }
  ctx.restore();
}
