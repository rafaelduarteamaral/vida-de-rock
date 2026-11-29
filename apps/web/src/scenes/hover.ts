// Destaque de "dá para clicar": cantoneiras douradas em volta do item sob o mouse, e a caminhada
// automática até um item clicado de longe.

export type Box = readonly [x: number, y: number, w: number, h: number];

/** Lugar para onde o personagem está indo sozinho e o que fazer ao chegar. */
export interface WalkTarget { x: number; then: () => void }

export const inBox = ([x, y, w, h]: Box, px: number, py: number): boolean => px >= x && px <= x + w && py >= y && py <= y + h;

/** Cantoneiras em pixel art em volta de `box`, pulsando de leve. `time` em segundos. */
export function drawHoverBox(ctx: CanvasRenderingContext2D, [x, y, w, h]: Box, time: number): void {
  const pad = 6 + Math.round(Math.sin(time * 5) * 2);
  const x0 = Math.round(x - pad), y0 = Math.round(y - pad), x1 = Math.round(x + w + pad), y1 = Math.round(y + h + pad);
  const arm = Math.max(10, Math.min(26, Math.round(Math.min(w, h) / 3)));
  ctx.save();
  // Retângulo entre dois pontos, em qualquer ordem.
  const fill = (ax: number, ay: number, bx: number, by: number): void =>
    ctx.fillRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
  // Primeiro o contorno escuro (mais grosso), depois o dourado por cima.
  for (const [color, t, o] of [['#2b1a1c', 8, 2], ['#ffd35a', 4, 0]] as const) {
    ctx.fillStyle = color;
    for (const [cx, sx] of [[x0, 1], [x1, -1]] as const) for (const [cy, sy] of [[y0, 1], [y1, -1]] as const) {
      // Cada canto é um "L": um braço horizontal e um vertical, abrindo para dentro da caixa.
      fill(cx - sx * o, cy - sy * o, cx + sx * (arm + o), cy + sy * (t - o));
      fill(cx - sx * o, cy - sy * o, cx + sx * (t - o), cy + sy * (arm + o));
    }
  }
  ctx.restore();
}

/**
 * Velocidade para andar sozinho até `target`: anda no passo normal e freia para parar em cima.
 * Devolve 0 quando já chegou.
 */
export function autoWalkSpeed(x: number, target: number, walkSpeed: number, braking: number): number {
  const d = target - x;
  if (Math.abs(d) < 2) return 0;
  return Math.sign(d) * Math.min(walkSpeed, Math.sqrt(2 * braking * Math.abs(d)) + 20);
}
