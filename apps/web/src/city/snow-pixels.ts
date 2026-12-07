// Conta da arte "nevada" (pixel a pixel), separada para rodar tanto no worker (sem travar a cidade)
// quanto no próprio jogo, se o navegador não tiver worker com OffscreenCanvas.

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

/** Cobre de neve os pixels (RGBA) no lugar. */
export function snowPixels(px: Uint8ClampedArray): void {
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
}
