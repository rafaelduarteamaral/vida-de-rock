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
