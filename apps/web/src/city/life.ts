// Vida da cidade: a mata em volta do mapa, pedestres nas calçadas, pássaros, notas saindo dos palcos e
// a fumaça dos carros. Tudo é calculado a partir do tempo, sem guardar estado entre quadros, então a
// cidade aparece igual para todo mundo. A arte vem do Codex (tools/build-city-life.mjs).
import { BLOCK, PITCH, ROAD, blockOrigin, positionOnRoute, vehicleAt, vehicleSpeed, type BlockKind, type City, type Trip } from '@vida-musical/shared';
import { assetUrl, loadImage } from '../core/assets';
import type { View } from './render';
import { drawSnowOver } from './snow';

interface Rect { x: number; y: number; w: number; h: number }
interface Plant extends Rect { big: boolean }

export interface LifeArt {
  nature: HTMLImageElement;
  trees: Plant[];
  small: Plant[];
  walkers: HTMLImageElement;
  walker: { w: number; h: number };
  birds: HTMLImageElement;
  bird: { w: number; h: number };
}

let lifePromise: Promise<LifeArt> | null = null;
export function loadLifeArt(): Promise<LifeArt> {
  lifePromise ??= (async () => {
    const json = <T>(file: string): Promise<T> => fetch(assetUrl(file)).then((r) => r.json() as Promise<T>);
    const [nature, walkers, birds, plants, meta] = await Promise.all([
      loadImage('city/nature.png'), loadImage('city/walkers.png'), loadImage('city/birds.png'),
      json<{ sprites: Plant[] }>('city/nature.json'),
      json<{ walker: { w: number; h: number }; bird: { w: number; h: number } }>('city/life.json'),
    ]);
    return {
      nature, walkers, birds, walker: meta.walker, bird: meta.bird,
      trees: plants.sprites.filter((s) => s.big), small: plants.sprites.filter((s) => !s.big),
    };
  })();
  return lifePromise;
}

/** Número pseudoaleatório estável (0..1) a partir de dois inteiros e um sal. */
function rnd(a: number, b: number, salt: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(salt, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function worldTransform(ctx: CanvasRenderingContext2D, v: View): void {
  ctx.setTransform(v.scale, 0, 0, v.scale, -v.x * v.scale, -v.y * v.scale);
  ctx.imageSmoothingEnabled = v.scale < 0.6;
}

// ---------------------------------------------------------------- mata em volta da cidade

/** Distância entre as plantas da mata. */
const GRID = 78;
/** As plantas são desenhadas um pouco menores que na folha, para bater com as árvores das quadras. */
const PLANT_SCALE = 0.86;
/** Folga entre a mata e o meio-fio das ruas da borda. */
const CURB = 10;

/** O retângulo encosta em alguma quadra ou rua da cidade? */
function touchesCity(blocks: ReadonlySet<string>, x0: number, y0: number, x1: number, y1: number): boolean {
  const c0 = Math.floor((x0 - ROAD - CURB) / PITCH), c1 = Math.floor((x1 + CURB) / PITCH);
  const r0 = Math.floor((y0 - ROAD - CURB) / PITCH), r1 = Math.floor((y1 + CURB) / PITCH);
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) if (blocks.has(`${c},${r}`)) return true;
  return false;
}

const blockKeys = new WeakMap<City, Set<string>>();
function keysOf(city: City): Set<string> {
  let k = blockKeys.get(city);
  if (!k) blockKeys.set(city, (k = new Set(city.blocks.map((b) => `${b.col},${b.row}`))));
  return k;
}

/** Mata fechada em volta do mapa: árvores, palmeiras, arbustos e flores, com algumas clareiras. */
export function drawForest(ctx: CanvasRenderingContext2D, art: LifeArt, city: City, v: View, snow = 0): void {
  const blocks = keysOf(city);
  ctx.save();
  worldTransform(ctx, v);
  const gx0 = Math.floor(v.x / GRID) - 1, gx1 = Math.floor((v.x + v.w / v.scale) / GRID) + 1;
  const gy0 = Math.floor(v.y / GRID) - 1, gy1 = Math.floor((v.y + v.h / v.scale) / GRID) + 3;
  const row: { p: Plant; x: number; y: number }[] = [];
  for (let gy = gy0; gy <= gy1; gy++) {
    row.length = 0;
    for (let gx = gx0; gx <= gx1; gx++) {
      // Clareiras: pedaços largos da mata só com arbustos e flores.
      const clearing = rnd(gx >> 2, gy >> 2, 5) < 0.2;
      if (rnd(gx, gy, 1) > (clearing ? 0.45 : 0.93)) continue;
      const x = gx * GRID + rnd(gx, gy, 2) * GRID * 0.7;
      const y = gy * GRID + rnd(gx, gy, 3) * GRID * 0.45;
      // Jacarandá e ipê são raros; o resto da mata é verde.
      const pick = rnd(gx, gy, 4);
      let p = clearing || pick > 0.8
        ? art.small[Math.floor(rnd(gx, gy, 6) * art.small.length)]!
        : art.trees[pick < 0.07 ? 4 % art.trees.length : pick < 0.12 ? art.trees.length - 1 : Math.floor(rnd(gx, gy, 7) * 4) % art.trees.length]!;
      const fits = (q: Plant): boolean => !touchesCity(blocks, x - q.w * PLANT_SCALE / 2, y - q.h * PLANT_SCALE, x + q.w * PLANT_SCALE / 2, y);
      // Perto da rua, onde a árvore não cabe, entra um arbusto.
      if (!fits(p)) {
        p = art.small[Math.floor(rnd(gx, gy, 6) * art.small.length)]!;
        if (!fits(p)) continue;
      }
      row.push({ p, x, y });
    }
    row.sort((a, b) => a.y - b.y);
    for (const { p, x, y } of row) {
      const w = p.w * PLANT_SCALE, h = p.h * PLANT_SCALE;
      ctx.drawImage(art.nature, p.x, p.y, p.w, p.h, Math.round(x - w / 2), Math.round(y - h), w, h);
      drawSnowOver(ctx, art.nature, snow, p.x, p.y, p.w, p.h, Math.round(x - w / 2), Math.round(y - h), w, h);
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- pedestres

/** Uma coisa desenhada por ordem de altura no mapa (quem está mais embaixo cobre quem está atrás). */
export interface Sprite { y: number; draw: () => void }

const WALK_SPEED = 26; // pixels do mapa por segundo
const WALKER_H = 40; // altura do pedestre no mapa
/** Quantos pedestres dão a volta em cada tipo de quadra. */
const WALKERS: Partial<Record<BlockKind, number>> = { lotes: 1, palco_g: 4, palco_m: 4, palco_p: 3, lanchonete: 3, academia: 3, skate: 3 };
/** Passos do ciclo de caminhada: pé esquerdo, meio, pé direito, meio. */
const STEP = [0, 1, 2, 1] as const;

/** Pedestres andando nas calçadas, dando a volta nas quadras. `time` em segundos. */
export function walkerSprites(ctx: CanvasRenderingContext2D, art: LifeArt, city: City, v: View, time: number): Sprite[] {
  const out: Sprite[] = [];
  const k = WALKER_H / art.walker.h;
  const w = art.walker.w * k;
  const side = BLOCK - 22; // o caminho fica no meio da calçada, 11 px para dentro da quadra
  const perimeter = side * 4;
  for (const b of city.blocks) {
    const o = blockOrigin(b.col, b.row);
    if (o.x + BLOCK + 60 < v.x || o.y + BLOCK + 60 < v.y || o.x - 60 > v.x + v.w / v.scale || o.y - 60 > v.y + v.h / v.scale) continue;
    const n = WALKERS[b.kind] ?? 2;
    for (let i = 0; i < n; i++) {
      const clockwise = rnd(b.col * 31 + i, b.row, 11) < 0.5;
      const speed = WALK_SPEED * (0.8 + rnd(b.col * 31 + i, b.row, 12) * 0.5);
      let s = (rnd(b.col * 31 + i, b.row, 13) * perimeter + time * speed) % perimeter;
      if (!clockwise) s = perimeter - s;
      const edge = Math.floor(s / side) % 4;
      const d = s - edge * side;
      // Sentido horário: lado de cima (→), direita (↓), de baixo (←), esquerda (↑).
      const x = o.x + 11 + (edge === 0 ? d : edge === 1 ? side : edge === 2 ? side - d : 0);
      const y = o.y + 13 + (edge === 0 ? 0 : edge === 1 ? d : edge === 2 ? side - 4 : side - 4 - d);
      const heading = clockwise ? edge : (edge + 2) % 4; // 0 direita, 1 baixo, 2 esquerda, 3 cima
      const sheetRow = heading === 1 ? 0 : heading === 3 ? 2 : 1;
      const person = rnd(b.col * 31 + i, b.row, 14) < 0.5 ? 0 : 1;
      const frame = STEP[Math.floor(time * 6 + i * 1.7 + b.col) % 4]!;
      out.push({
        y,
        draw: () => {
          ctx.save();
          ctx.setTransform(v.scale * (heading === 2 ? -1 : 1), 0, 0, v.scale, (x - v.x) * v.scale, (y - v.y) * v.scale);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(art.walkers, (person * 3 + frame) * art.walker.w, sheetRow * art.walker.h, art.walker.w, art.walker.h, -w / 2, -WALKER_H, w, WALKER_H);
          ctx.restore();
        },
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- pássaros

const BIRD_W = 34;
const FLOCKS = 4;

/** Bandos de periquitos cruzando o céu, com a sombra no chão. */
export function drawBirds(ctx: CanvasRenderingContext2D, art: LifeArt, city: City, v: View, time: number): void {
  const k = BIRD_W / art.bird.w;
  const bh = art.bird.h * k;
  const span = city.width + 1600;
  ctx.save();
  for (let f = 0; f < FLOCKS; f++) {
    const speed = 130 + f * 18;
    const period = span / speed + 9 + f * 7; // voo e uma pausa antes do próximo
    const cycle = Math.floor((time + f * 13) / period);
    const t = (time + f * 13) % period;
    const left = rnd(f, cycle, 21) < 0.5; // metade dos bandos voa para a esquerda
    const along = t * speed - 800;
    const baseY = rnd(f, cycle, 22) * (city.height + 400) - 200;
    const count = 3 + Math.floor(rnd(f, cycle, 23) * 3);
    for (let i = 0; i < count; i++) {
      // Formação em V: cada pássaro um pouco atrás e ao lado do líder.
      const rank = Math.ceil(i / 2), wing = i % 2 ? 1 : -1;
      const ax = along - rank * 42;
      const x = left ? city.width - ax : ax;
      const y = baseY + rank * 30 * wing + Math.sin(time * 2 + i) * 4;
      if (x < v.x - 80 || x > v.x + v.w / v.scale + 80 || y < v.y - 120 || y > v.y + v.h / v.scale + 80) continue;
      const frame = Math.floor(time * 11 + i * 2) % 6;
      // Sombra no chão, abaixo do pássaro.
      ctx.setTransform(v.scale, 0, 0, v.scale, (x - v.x) * v.scale, (y - v.y) * v.scale);
      ctx.fillStyle = 'rgba(30, 20, 25, 0.22)';
      ctx.fillRect(-9, 62, 18, 6);
      ctx.fillRect(-5, 60, 10, 10);
      ctx.setTransform(v.scale * (left ? -1 : 1), 0, 0, v.scale, (x - v.x) * v.scale, (y - v.y) * v.scale);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(art.birds, frame * art.bird.w, 0, art.bird.w, art.bird.h, -BIRD_W / 2, -bh / 2, BIRD_W, bh);
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- notas dos palcos

// Notas em pixel art (X = pixel cheio), as mesmas do amplificador do quarto.
const NOTE_SHAPES = [
  ['...XX.', '...X.X', '...X..', '...X..', '.XXX..', 'XXXX..', 'XXXX..', '.XX...'],
  ['..XXXXXX', '..XXXXXX', '..X....X', '..X....X', '.XX...XX', 'XXX..XXX', 'XXX..XXX', '.X....X.'],
];
const NOTE_COLORS = ['#fff1c8', '#ffd35a', '#ff9ec4', '#9de8ff'];
const NOTE_OUTLINE = '#2b1a1c';
const NOTE_PIXEL = 3;
const NOTE_LIFE = 2.6;
/** Boca de cada palco dentro da quadra (x, y do topo, largura) e intervalo entre as notas, em segundos. */
const STAGES: Partial<Record<BlockKind, readonly [x: number, y: number, w: number, every: number]>> = {
  palco_p: [185, 205, 150, 0.9], palco_m: [170, 150, 190, 0.6], palco_g: [180, 100, 230, 0.4],
};

/** Notas musicais subindo dos palcos onde tem show. */
export function drawStageNotes(ctx: CanvasRenderingContext2D, city: City, v: View, time: number): void {
  ctx.save();
  worldTransform(ctx, v);
  for (const b of city.blocks) {
    const stage = STAGES[b.kind];
    if (!stage) continue;
    const o = blockOrigin(b.col, b.row);
    if (o.x + BLOCK < v.x || o.y + BLOCK < v.y || o.x > v.x + v.w / v.scale || o.y - 160 > v.y + v.h / v.scale) continue;
    const [sx, sy, sw, every] = stage;
    const first = Math.max(0, Math.ceil((time - NOTE_LIFE) / every));
    for (let i = first; i * every <= time; i++) {
      const age = time - i * every;
      const life = age / NOTE_LIFE;
      if (life >= 1) continue;
      const x = o.x + sx + rnd(i, b.col, 31) * sw + Math.sin(age * 3 + i) * 6;
      const y = o.y + sy - life * (70 + rnd(i, b.row, 32) * 50);
      const shape = NOTE_SHAPES[Math.floor(rnd(i, b.col, 33) * NOTE_SHAPES.length)]!;
      ctx.globalAlpha = Math.min(1, age / 0.25) * (1 - life * life);
      for (const pass of [0, 1]) {
        ctx.fillStyle = pass ? NOTE_COLORS[Math.floor(rnd(i, b.row, 34) * NOTE_COLORS.length)]! : NOTE_OUTLINE;
        for (const [dx, dy] of pass ? [[0, 0]] : [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          shape.forEach((line, r) => [...line].forEach((ch, c) => {
            if (ch === 'X') ctx.fillRect(Math.round(x) + (c + dx!) * NOTE_PIXEL, Math.round(y) + (r + dy!) * NOTE_PIXEL, NOTE_PIXEL, NOTE_PIXEL);
          }));
        }
      }
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- fumaça do escapamento

const PUFF_EVERY = 220; // ms entre uma fumacinha e outra
const PUFF_LIFE = 900; // ms que cada uma dura

/** Fumaça saindo de trás de um carro em movimento. `elapsed` é o tempo de viagem em ms. */
export function drawExhaust(ctx: CanvasRenderingContext2D, v: View, trip: Trip, elapsed: number): void {
  // Bicicleta não solta fumaça.
  if (elapsed < 0 || elapsed > trip.durationMs || vehicleAt(trip.car).kind === 'bike') return;
  ctx.save();
  worldTransform(ctx, v);
  // A moto é mais curta que o carro: o escapamento fica mais perto do meio.
  const tail = vehicleAt(trip.car).kind === 'moto' ? 38 : 66;
  const first = Math.max(0, Math.ceil((elapsed - PUFF_LIFE) / PUFF_EVERY));
  for (let i = first; i * PUFF_EVERY <= elapsed; i++) {
    const age = elapsed - i * PUFF_EVERY;
    const life = age / PUFF_LIFE;
    const at = positionOnRoute(trip.route, i * PUFF_EVERY, vehicleSpeed(trip.car));
    // O escapamento fica atrás do carro; a fumaça sobe e cresce enquanto some.
    const x = at.x - Math.cos(at.angle) * tail + (rnd(i, 0, 41) - 0.5) * 10;
    const y = at.y - Math.sin(at.angle) * tail * 0.9 + 14 - life * 22;
    const size = 6 + Math.round(life * 3) * 3;
    ctx.globalAlpha = 0.55 * (1 - life);
    ctx.fillStyle = '#efe6dc';
    ctx.fillRect(Math.round(x - size / 2), Math.round(y - size / 2), size, size);
    ctx.fillStyle = '#cfc3bb';
    ctx.fillRect(Math.round(x - size / 2), Math.round(y + size / 2) - 3, size, 3);
  }
  ctx.restore();
}
