// Brilho redondo (poça de luz, halo de lâmpada, estrela) pronto: um degradê desenhado uma vez por
// cor e reaproveitado. Criar um createRadialGradient por lâmpada em todo quadro pesava na cidade.

const sprites = new Map<string, HTMLCanvasElement>();
const SIZE = 128;

function sprite(rgb: string): HTMLCanvasElement {
  let c = sprites.get(rgb);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  const r = SIZE / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, `rgba(${rgb}, 1)`);
  grad.addColorStop(0.45, `rgba(${rgb}, 0.4)`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, SIZE, SIZE);
  sprites.set(rgb, c);
  return c;
}

/**
 * Brilho de raio `r` em (x, y), cor "r, g, b" e intensidade `a` (a mesma curva do degradê de antes:
 * cheio no meio, 40% na metade do raio, some na borda). Respeita a operação de mistura atual.
 */
export function drawGlow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, a: number): void {
  if (a <= 0.003 || r <= 0) return;
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = prev * Math.min(1, a);
  ctx.drawImage(sprite(rgb), x - r, y - r, 2 * r, 2 * r);
  ctx.globalAlpha = prev;
}
