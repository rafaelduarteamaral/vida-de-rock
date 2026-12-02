// Amplificador ligado enquanto o personagem toca: a luz vermelha acende, o alto-falante pulsa
// no ritmo e notas musicais saem dele subindo. O amplificador é uma peça solta do quarto
// (house/amplificador.png), então a posição da luz é medida na arte da própria peça — as folhas
// de "tocando" não trazem mais a caixa, e procurar nelas achava o vermelho do instrumento.

/** Retângulo da luz vermelha do amplificador, em pixels do cenário. */
export interface AmpLed { x: number; y: number; w: number; h: number }

/** Luz do amplificador no lugar original da peça, usada se a arte não deixar achar a luz. */
const ROOM_LED: AmpLed = { x: 854, y: 562, w: 5, h: 7 };

/** Acha a luz vermelha na arte do amplificador; `rect` é onde a peça fica no cenário, no lugar original. */
export function findAmpLed(art: HTMLImageElement | HTMLCanvasElement, rect: readonly [number, number, number, number]): AmpLed {
  try {
    const w = art.width, h = art.height;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    if (!c || !w || !h) return ROOM_LED;
    c.drawImage(art, 0, 0);
    // A luz fica no painel, na metade de cima da caixa.
    const rows = Math.ceil(h / 2);
    const { data } = c.getImageData(0, 0, w, rows);
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let y = 0; y < rows; y++) for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      if (data[p + 3]! > 200 && data[p]! > 170 && data[p + 1]! < 90 && data[p + 2]! < 80) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
    }
    // Uma mancha vermelha grande demais não é a luz (seria outra coisa da arte).
    if (!Number.isFinite(minX) || maxX - minX > 20 || maxY - minY > 24) return ROOM_LED;
    const kx = rect[2] / w, ky = rect[3] / h;
    return { x: rect[0] + minX * kx, y: rect[1] + minY * ky, w: (maxX - minX + 1) * kx, h: (maxY - minY + 1) * ky };
  } catch {
    return ROOM_LED;
  }
}

// Notas em pixel art (X = pixel cheio). Cada pixel vale NOTE_PIXEL pixels do cenário.
const NOTE_SHAPES = [
  ['...XX.', '...X.X', '...X..', '...X..', '.XXX..', 'XXXX..', 'XXXX..', '.XX...'],
  ['..XXXXXX', '..XXXXXX', '..X....X', '..X....X', '.XX...XX', 'XXX..XXX', 'XXX..XXX', '.X....X.'],
];
const NOTE_COLORS = ['#fff1c8', '#ffd35a', '#ff9ec4', '#9de8ff'];
const OUTLINE = '#2b1a1c';
const NOTE_PIXEL = 4;
const NOTE_EVERY = 0.5; // segundos entre uma nota e outra
const NOTE_LIFE = 2.4; // segundos que cada nota fica na tela
const BEAT = 0.34; // pulso do alto-falante, em segundos

/** Número pseudoaleatório estável (0..1) para a nota `i`, para não guardar estado entre quadros. */
function rand(i: number, k: number): number {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function drawNote(ctx: CanvasRenderingContext2D, shape: readonly string[], x: number, y: number, color: string, alpha: number): void {
  ctx.globalAlpha = alpha;
  const px = NOTE_PIXEL;
  // Contorno escuro: a forma deslocada um pixel para cada lado, por baixo.
  ctx.fillStyle = OUTLINE;
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
    shape.forEach((row, r) => [...row].forEach((ch, c) => {
      if (ch === 'X') ctx.fillRect(x + (c + dx) * px, y + (r + dy) * px, px, px);
    }));
  }
  ctx.fillStyle = color;
  shape.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === 'X') ctx.fillRect(x + c * px, y + r * px, px, px); }));
}

/**
 * Desenha o amplificador ligado. `time` é o tempo desde que o personagem começou a tocar, em
 * segundos. Chamar depois da iluminação do quarto, para a luz brilhar também no escuro.
 */
export function drawAmpEffect(ctx: CanvasRenderingContext2D, led: AmpLed, time: number): void {
  ctx.save();
  // Liga com um pequeno atraso e uma piscada, como um amplificador de verdade.
  const on = time < 0.12 ? 0 : time < 0.2 ? 1 : time < 0.28 ? 0.3 : 1;
  const beat = (time % BEAT) / BEAT;
  const punch = Math.pow(1 - beat, 3); // forte no começo de cada batida, apagando até a próxima

  if (on > 0) {
    const cx = led.x + led.w / 2, cy = led.y + led.h / 2;
    // Brilho em volta da luz.
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 20);
    glow.addColorStop(0, `rgba(255, 90, 50, ${0.75 * on})`);
    glow.addColorStop(0.35, `rgba(255, 60, 30, ${0.3 * on})`);
    glow.addColorStop(1, 'rgba(255, 40, 20, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - 20, cy - 20, 40, 40);
    ctx.globalCompositeOperation = 'source-over';
    // A luz acesa por cima da luz apagada da arte, com um reflexo claro no canto.
    ctx.globalAlpha = on;
    ctx.fillStyle = '#ff4a2e';
    ctx.fillRect(led.x, led.y, led.w, led.h);
    ctx.fillStyle = '#ffd0a8';
    ctx.fillRect(led.x + led.w * 0.2, led.y + led.h * 0.15, Math.max(1.5, led.w * 0.35), Math.max(1.5, led.h * 0.3));

    // Alto-falante: a tela clareia no ritmo, como se o cone estivesse empurrando o ar.
    const grille = { x: led.x - 6, y: led.y + 18, w: 100, h: 58 };
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.08 + 0.3 * punch;
    const cone = ctx.createRadialGradient(grille.x + grille.w / 2, grille.y + grille.h / 2, 4, grille.x + grille.w / 2, grille.y + grille.h / 2, grille.w / 2);
    cone.addColorStop(0, '#ffb070');
    cone.addColorStop(1, 'rgba(255, 140, 80, 0)');
    ctx.fillStyle = cone;
    ctx.fillRect(grille.x, grille.y, grille.w, grille.h);
    ctx.globalCompositeOperation = 'source-over';

    // Ondas de som nas laterais da caixa a cada batida, abrindo e sumindo.
    const amp = { left: led.x - 24, right: led.x + 98, mid: grille.y + grille.h / 2 };
    const wave = beat; // 0 no começo da batida, 1 no fim
    ctx.globalAlpha = (1 - wave) * 0.9;
    ctx.fillStyle = '#fff1c8';
    for (const side of [-1, 1]) {
      const baseX = side < 0 ? amp.left : amp.right;
      for (let ring = 0; ring < 2; ring++) {
        const r = 8 + ring * 9 + wave * 10;
        // Arco em pixels: só o pedaço voltado para fora da caixa.
        for (let a = -0.9; a <= 0.9; a += 0.12) {
          const px = Math.round((baseX + side * Math.cos(a) * r) / 3) * 3;
          const py = Math.round((amp.mid + Math.sin(a) * r * 1.2) / 3) * 3;
          ctx.fillRect(px, py, 3, 3);
        }
      }
    }

    // Notas saindo do topo da caixa e subindo, balançando de leve.
    const first = Math.max(0, Math.ceil((time - 0.3 - NOTE_LIFE) / NOTE_EVERY));
    for (let i = first; i * NOTE_EVERY + 0.3 <= time; i++) {
      const age = time - (i * NOTE_EVERY + 0.3);
      const life = age / NOTE_LIFE;
      if (life >= 1) continue;
      const startX = led.x - 16 + rand(i, 1) * 100;
      const drift = (rand(i, 2) - 0.35) * 40;
      const x = startX + drift * life + Math.sin(age * 3 + i) * 5;
      const y = led.y - 40 - life * (90 + rand(i, 3) * 40);
      const alpha = Math.min(1, age / 0.2) * (1 - Math.pow(life, 2)) * on;
      const shape = NOTE_SHAPES[Math.floor(rand(i, 4) * NOTE_SHAPES.length)]!;
      const color = NOTE_COLORS[Math.floor(rand(i, 5) * NOTE_COLORS.length)]!;
      drawNote(ctx, shape, Math.round(x), Math.round(y), color, alpha);
    }
  }
  ctx.restore();
}
