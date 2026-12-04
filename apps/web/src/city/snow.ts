// Neve acumulada na cidade: versões "nevadas" das folhas de arte (telhados, copas e gramados
// cobertos de branco, contornos escuros preservados), misturadas por cima da arte normal conforme a
// neve acumula. As versões são feitas uma vez, no próprio navegador, uma folha por quadro.

type Sheet = HTMLImageElement | HTMLCanvasElement;

const snowy = new Map<Sheet, HTMLCanvasElement | null>();
let busy = false;

/** Cor da neve (um branco levemente azulado, como sombra fria). */
const SNOW: readonly [number, number, number] = [240, 245, 255];

/** Quanto de neve um pixel pega: muito em telhado de telha e na vegetação, pouco em paredes e chão. */
function amount(r: number, g: number, b: number): number {
  const lum = 0.3 * r + 0.59 * g + 0.11 * b;
  if (lum < 55) return 0; // contorno
  // Copas, gramados e arbustos.
  if (g >= r - 6 && g > b + 12) return 0.82;
  // Telhas alaranjadas/vermelhas (saturadas, com pouco azul).
  if (r > 140 && r - g > 40 && b < 95 && r - b > 80) return 0.88;
  // Lajes, calçadas, paredes: só um véu, mais nos tons claros (as paredes continuam com a cor delas).
  return 0.05 + 0.13 * (lum / 255);
}

function makeSnowy(img: Sheet): HTMLCanvasElement | null {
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
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue;
    const r = px[i]!, gg = px[i + 1]!, b = px[i + 2]!;
    let k = amount(r, gg, b);
    if (!k) continue;
    // Pontinhos sem neve (de um pixel a outro), para a cobertura não ficar chapada.
    const p = i >> 2;
    const n = ((Math.imul(p ^ (p >>> 7), 0x2c1b3c6d) >>> 24) & 255) / 255;
    if (n < 0.08) k *= 0.35;
    // O branco guarda um pouco do sombreado da arte por baixo.
    const shade = 0.82 + 0.18 * ((0.3 * r + 0.59 * gg + 0.11 * b) / 255);
    px[i] = Math.round(r + (SNOW[0] * shade - r) * k);
    px[i + 1] = Math.round(gg + (SNOW[1] * shade - gg) * k);
    px[i + 2] = Math.round(b + (SNOW[2] * shade - b) * k);
  }
  g.putImageData(data, 0, 0);
  return c;
}

/**
 * Versão nevada de uma folha de arte, ou null enquanto ainda não ficou pronta (é feita no próximo
 * momento livre, uma folha por vez, para a cidade não engasgar).
 */
export function snowySheet(img: Sheet): HTMLCanvasElement | null {
  const hit = snowy.get(img);
  if (hit !== undefined) return hit;
  if (!busy) {
    busy = true;
    requestAnimationFrame(() => {
      snowy.set(img, makeSnowy(img));
      busy = false;
    });
  }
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
