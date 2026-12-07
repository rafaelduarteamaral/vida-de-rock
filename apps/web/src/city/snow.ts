// Neve acumulada na cidade: versões "nevadas" das folhas de arte (telhados, copas e gramados
// cobertos de branco, contornos escuros preservados), misturadas por cima da arte normal conforme a
// neve acumula. As versões são feitas uma vez, num worker (fora dos quadros da cidade); cada folha
// tem milhões de pixels e, feita no próprio quadro, travava a cidade por um instante.
import { snowPixels } from './snow-pixels';

type Sheet = HTMLImageElement | HTMLCanvasElement;
type Snowy = HTMLCanvasElement | ImageBitmap;

const snowy = new Map<Sheet, Snowy | null>();
const pending = new Set<Sheet>();

let worker: Worker | null | undefined;
const waiting = new Map<number, (bitmap: ImageBitmap | null) => void>();
let nextId = 1;
function snowWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    if (typeof OffscreenCanvas === 'undefined') throw new Error('sem OffscreenCanvas');
    worker = new Worker(new URL('./snow-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; bitmap: ImageBitmap | null }>) => {
      waiting.get(e.data.id)?.(e.data.bitmap);
      waiting.delete(e.data.id);
    };
  } catch {
    worker = null;
  }
  return worker;
}

/** Sem worker: faz no próprio jogo (trava um instante, só uma vez por folha). */
function makeSnowyHere(img: Sheet): HTMLCanvasElement | null {
  const w = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
  const h = img instanceof HTMLImageElement ? img.naturalHeight : img.height;
  if (!w || !h) return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, w, h);
  snowPixels(data.data);
  g.putImageData(data, 0, 0);
  return c;
}

/**
 * Versão nevada de uma folha de arte, ou null enquanto ainda não ficou pronta (o worker faz uma folha
 * por vez; enquanto isso a folha aparece sem neve).
 */
export function snowySheet(img: Sheet): Snowy | null {
  const hit = snowy.get(img);
  if (hit !== undefined) return hit;
  if (pending.has(img)) return null;
  pending.add(img);
  const w = snowWorker();
  if (!w) {
    requestAnimationFrame(() => { snowy.set(img, makeSnowyHere(img)); pending.delete(img); });
    return null;
  }
  createImageBitmap(img).then((bitmap) => {
    const id = nextId++;
    waiting.set(id, (out) => { snowy.set(img, out ?? makeSnowyHere(img)); pending.delete(img); });
    w.postMessage({ id, bitmap }, [bitmap]);
  }).catch(() => { snowy.set(img, null); pending.delete(img); });
  return null;
}

// ---------------------------------------------------------------- texturas

/** Gerador estável (sempre a mesma textura). */
function seeded(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function tile(size: number, paint: (g: CanvasRenderingContext2D, rnd: () => number) => void, seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  paint(g, seeded(seed));
  return c;
}

/**
 * Neve fofa em pixel art (ladrilho 128×128, em "pixels" de 4): branco azulado com montinhos
 * iluminados em cima e sombra fria embaixo, ondas de vento, brilhinhos e alguns pontinhos de sujeira.
 */
const snowTile = (): HTMLCanvasElement => tile(128, (g, rnd) => {
  const P = 4;
  g.fillStyle = '#e9eff9';
  g.fillRect(0, 0, 128, 128);
  // Variação de tom pixel a pixel.
  for (let y = 0; y < 128; y += P) for (let x = 0; x < 128; x += P) {
    const r = rnd();
    if (r < 0.22) { g.fillStyle = '#f3f7fd'; g.fillRect(x, y, P, P); }
    else if (r < 0.34) { g.fillStyle = '#dfe7f4'; g.fillRect(x, y, P, P); }
  }
  // Ondas de vento: faixas curtas de sombra azul com a borda de cima clara.
  for (let k = 0; k < 9; k++) {
    const x = Math.floor(rnd() * 32) * P, y = Math.floor(rnd() * 32) * P, w = (3 + Math.floor(rnd() * 6)) * P;
    for (let dx = 0; dx < w; dx += P) {
      const wx = (x + dx) % 128, wy = (y + Math.round(Math.sin(dx / 10) * 1) * P + 128) % 128;
      g.fillStyle = '#ffffff'; g.fillRect(wx, wy, P, P);
      g.fillStyle = '#cfdbec'; g.fillRect(wx, (wy + P) % 128, P, P);
    }
  }
  // Montinhos: topo claro, base sombreada.
  for (let k = 0; k < 7; k++) {
    const x = Math.floor(rnd() * 32) * P, y = Math.floor(rnd() * 32) * P;
    g.fillStyle = '#ffffff'; g.fillRect(x, y, 3 * P, P); g.fillRect(x - P, y + P, 5 * P, P);
    g.fillStyle = '#d3deee'; g.fillRect(x - P, y + 2 * P, 5 * P, P);
    g.fillStyle = '#c3d1e6'; g.fillRect(x, y + 3 * P, 3 * P, P);
  }
  // Brilhinhos e sujeira.
  for (let k = 0; k < 10; k++) { g.fillStyle = '#ffffff'; g.fillRect(Math.floor(rnd() * 64) * 2, Math.floor(rnd() * 64) * 2, 2, 2); }
  for (let k = 0; k < 4; k++) { g.fillStyle = '#b4bccb'; g.fillRect(Math.floor(rnd() * 64) * 2, Math.floor(rnd() * 64) * 2, 2, 2); }
}, 4242);

/** Neve suja e derretida (marcas de pneu): cinza molhado com poças escuras e restos de neve. */
const slushTile = (): HTMLCanvasElement => tile(64, (g, rnd) => {
  const P = 4;
  g.fillStyle = '#8f8a98';
  g.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += P) for (let x = 0; x < 64; x += P) {
    const r = rnd();
    if (r < 0.25) { g.fillStyle = '#77717f'; g.fillRect(x, y, P, P); }
    else if (r < 0.4) { g.fillStyle = '#a7a3b0'; g.fillRect(x, y, P, P); }
    else if (r < 0.46) { g.fillStyle = '#d8dfeb'; g.fillRect(x, y, P, P); }
  }
}, 777);

const patterns = new WeakMap<CanvasRenderingContext2D, { snow: CanvasPattern | null; slush: CanvasPattern | null }>();
let tiles: { snow: HTMLCanvasElement; slush: HTMLCanvasElement } | null = null;

/** Padrões de textura (presos ao mundo: acompanham o mapa ao arrastar). */
export function snowPatterns(ctx: CanvasRenderingContext2D): { snow: CanvasPattern | null; slush: CanvasPattern | null } {
  let p = patterns.get(ctx);
  if (!p) {
    tiles ??= { snow: snowTile(), slush: slushTile() };
    p = { snow: ctx.createPattern(tiles.snow, 'repeat'), slush: ctx.createPattern(tiles.slush, 'repeat') };
    patterns.set(ctx, p);
  }
  return p;
}

/** Desenha a versão nevada por cima do que acabou de ser desenhado com `img`, na mesma posição. */
export function drawSnowOver(
  ctx: CanvasRenderingContext2D, img: Sheet, cover: number,
  sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number,
): void {
  if (cover <= 0.01) return;
  const s = snowySheet(img);
  if (!s) return;
  const a = ctx.globalAlpha;
  ctx.globalAlpha = a * Math.min(1, cover);
  ctx.drawImage(s, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx.globalAlpha = a;
}
