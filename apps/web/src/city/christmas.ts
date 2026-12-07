// Natal na cidade (1º de dezembro a 6 de janeiro): fios de luzinhas entre os postes, laço vermelho em
// cada poste, árvores de Natal enfeitadas nas esquinas e, de vez em quando, o trenó do Papai Noel
// cruzando o céu. Tudo anda pelo relógio do servidor, então todos os jogadores veem a mesma cena.
import { BLOCK, blockOrigin, type City, type Point } from '@vida-musical/shared';
import type { View } from './render';
import { drawGlow } from './glow';

/** Época de Natal pelo calendário do jogador. Em desenvolvimento, `?natal=0` ou `?natal=1` força. */
export function isChristmasSeason(date = new Date()): boolean {
  if (import.meta.env.DEV) {
    const force = new URLSearchParams(location.search).get('natal');
    if (force === '0') return false;
    if (force === '1') return true;
  }
  const m = date.getMonth(), d = date.getDate();
  return m === 11 || (m === 0 && d <= 6);
}

const INSET = 12;
/** Altura do topo do poste (onde o fio fica preso). */
const POST_TOP = 32;
const BULB_GAP = 20;
const BULBS = ['#ff4b4b', '#ffd24a', '#4bd36b', '#4ba8ff', '#ff8ad8'] as const;
const BULB_GLOW = ['255, 75, 75', '255, 210, 74', '75, 211, 107', '75, 168, 255', '255, 138, 216'] as const;

interface Garland { pts: Point[]; seed: number }
interface Tree { x: number; y: number; seed: number }
interface Decor { garlands: Garland[]; bows: Point[]; trees: Tree[] }

const hash = (n: number): number => {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

/** Fio entre dois postes: cai no meio (barriga) e tem uma lâmpada a cada BULB_GAP pixels. */
function span(a: Point, b: Point, sag: Point): Point[] {
  const n = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / BULB_GAP));
  return Array.from({ length: n + 1 }, (_, k) => {
    const s = k / n, bow = 4 * s * (1 - s);
    return { x: a.x + (b.x - a.x) * s + sag.x * bow, y: a.y + (b.y - a.y) * s + sag.y * bow };
  });
}

function buildDecor(city: City): Decor {
  const garlands: Garland[] = [];
  const bows: Point[] = [];
  const trees: Tree[] = [];
  for (const b of city.blocks) {
    const o = blockOrigin(b.col, b.row);
    const a = o.x + INSET, z = o.x + BLOCK - INSET, t = o.y + INSET - POST_TOP, d = o.y + BLOCK - INSET - POST_TOP;
    const mx = o.x + BLOCK / 2, my = o.y + BLOCK / 2 - POST_TOP;
    const seed = b.col * 31 + b.row * 17;
    // Em cima e nos lados há poste no meio; embaixo o fio vai de canto a canto.
    garlands.push(
      { pts: span({ x: a, y: t }, { x: mx, y: t }, { x: 0, y: 14 }), seed },
      { pts: span({ x: mx, y: t }, { x: z, y: t }, { x: 0, y: 14 }), seed: seed + 1 },
      { pts: span({ x: a, y: t }, { x: a, y: my }, { x: -8, y: 0 }), seed: seed + 2 },
      { pts: span({ x: a, y: my }, { x: a, y: d }, { x: -8, y: 0 }), seed: seed + 3 },
      { pts: span({ x: z, y: t }, { x: z, y: my }, { x: 8, y: 0 }), seed: seed + 4 },
      { pts: span({ x: z, y: my }, { x: z, y: d }, { x: 8, y: 0 }), seed: seed + 5 },
      { pts: span({ x: a, y: d }, { x: z, y: d }, { x: 0, y: 26 }), seed: seed + 6 },
    );
    bows.push({ x: a, y: t }, { x: z, y: t }, { x: a, y: d }, { x: z, y: d }, { x: mx, y: t }, { x: a, y: my }, { x: z, y: my });
    // Árvore enfeitada em toda quadra, num dos cantos de baixo (na calçada); metade ganha duas.
    const r = hash(seed);
    const left = { x: o.x + 46, y: o.y + BLOCK - 20 }, right = { x: o.x + BLOCK - 46, y: o.y + BLOCK - 20 };
    trees.push({ ...((r & 4) ? left : right), seed: r });
    if (r % 2 === 0) trees.push({ ...((r & 4) ? right : left), seed: r + 1 });
  }
  return { garlands, bows, trees };
}

let cached: { city: City; decor: Decor } | null = null;
const decorOf = (city: City): Decor => {
  if (cached?.city !== city) cached = { city, decor: buildDecor(city) };
  return cached.decor;
};

const inView = (v: View, p: Point, pad: number): boolean =>
  p.x > v.x - pad && p.y > v.y - pad && p.x < v.x + v.w / v.scale + pad && p.y < v.y + v.h / v.scale + pad;

/** Lâmpada acesa? As luzes correm em ondas, cada fio no seu ritmo. */
const lit = (g: Garland, k: number, time: number): boolean => (k + Math.floor(time * 2.5) + g.seed) % 3 !== 0;

/** Enfeites (de dia e de noite). Vão por cima dos postes e por baixo dos carros. */
/** `snowy`: está nevando (a neve acumula em cima das árvores). */
export function drawChristmasDecor(ctx: CanvasRenderingContext2D, city: City, v: View, time: number, snowy = false): void {
  if (v.scale < 0.18) return;
  const { garlands, bows, trees } = decorOf(city);
  ctx.save();
  ctx.setTransform(v.scale, 0, 0, v.scale, -v.x * v.scale, -v.y * v.scale);

  // De longe os detalhes de 2 px (soquete e brilho da lâmpada) nem aparecem: só o essencial.
  const detail = v.scale >= 0.45;
  for (const tree of trees) if (inView(v, tree, 90)) drawTree(ctx, tree, time, snowy);

  ctx.strokeStyle = '#1f3b22';
  ctx.lineWidth = 2;
  for (const g of garlands) {
    const mid = g.pts[g.pts.length >> 1]!;
    if (!inView(v, mid, 300)) continue;
    // Fio verde escuro ligando as lâmpadas.
    ctx.beginPath();
    g.pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
    for (let k = 1; k < g.pts.length - 1; k++) {
      const p = g.pts[k]!;
      const x = Math.round(p.x), y = Math.round(p.y);
      const on = lit(g, k, time);
      if (detail) { ctx.fillStyle = '#1f3b22'; ctx.fillRect(x - 2, y, 4, 2); }
      ctx.fillStyle = on ? BULBS[(k + g.seed) % BULBS.length]! : '#5b4f55';
      ctx.fillRect(x - 3, y + 2, 6, 6);
      if (detail && on) { ctx.fillStyle = '#ffffffa0'; ctx.fillRect(x - 2, y + 3, 2, 2); }
    }
  }

  // Laço vermelho no topo de cada poste (desenho pronto, sempre igual).
  const bow = bowSprite();
  for (const p of bows) {
    if (!inView(v, p, 30)) continue;
    ctx.drawImage(bow, Math.round(p.x) - 9, Math.round(p.y) + 4);
  }
  ctx.restore();
}

let bowArt: HTMLCanvasElement | null = null;
/** Laço do poste em pixel art (18×15), desenhado uma vez. */
function bowSprite(): HTMLCanvasElement {
  if (bowArt) return bowArt;
  const c = document.createElement('canvas');
  c.width = 18; c.height = 15;
  const g = c.getContext('2d')!;
  const r = (x: number, y: number, w: number, h: number, fill: string): void => { g.fillStyle = fill; g.fillRect(x + 9, y + 4, w, h); };
  r(-9, -4, 18, 9, '#5a0f14');
  r(-8, -3, 6, 7, '#d8232f'); r(2, -3, 6, 7, '#d8232f');
  r(-7, -2, 2, 2, '#ff5a5f'); r(3, -2, 2, 2, '#ff5a5f');
  r(-2, -2, 4, 5, '#a3151f');
  r(-4, 4, 3, 6, '#d8232f'); r(1, 4, 3, 6, '#d8232f');
  bowArt = c;
  return c;
}

/** Pinheiro sem as bolas (que piscam): desenhado uma vez, com e sem neve nos galhos. */
const treeArt = new Map<boolean, { canvas: HTMLCanvasElement; top: number }>();
const TREE_W = 76, TREE_H = 130, TREE_BASE = 122;
function treeSprite(snowy: boolean): { canvas: HTMLCanvasElement; top: number } {
  const hit = treeArt.get(snowy);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = TREE_W; c.height = TREE_H;
  const ctx = c.getContext('2d')!;
  const x = TREE_W / 2, y = TREE_BASE;
  ctx.fillStyle = '#00000040';
  ctx.fillRect(x - 26, y - 2, 52, 8);
  // Tronco e vaso.
  ctx.fillStyle = '#2a1d22';
  ctx.fillRect(x - 12, y - 16, 24, 16);
  ctx.fillStyle = '#c0392b';
  ctx.fillRect(x - 10, y - 14, 20, 12);
  ctx.fillStyle = '#e8c35a';
  ctx.fillRect(x - 10, y - 10, 20, 3);
  // Camadas de galhos, de baixo para cima (cada uma um degrau mais estreita).
  const layers = [[34, 22], [27, 20], [19, 18], [11, 14]] as const;
  let top = y - 14;
  for (const [half, height] of layers) {
    const y0 = top - height;
    for (let row = 0; row < height; row += 2) {
      const w = Math.round(half * ((row + 2) / height));
      ctx.fillStyle = '#163a1f';
      ctx.fillRect(x - w - 2, y0 + row, 2 * w + 4, 2);
      ctx.fillStyle = row < height / 2 ? '#2f8a3e' : '#25713a';
      ctx.fillRect(x - w, y0 + row, 2 * w, 2);
      ctx.fillStyle = '#48a957';
      ctx.fillRect(x - w, y0 + row, Math.max(2, Math.round(w * 0.5)), 2);
      // Neve acumulada no alto de cada camada de galhos.
      if (snowy && row < 6) { ctx.fillStyle = row < 2 ? '#ffffff' : '#e4eefc'; ctx.fillRect(x - w + 2, y0 + row, 2 * w - 4, 2); }
    }
    top = y0 + 8;
  }
  // Estrela.
  const sy = top - 14;
  ctx.fillStyle = '#7a5a10';
  ctx.fillRect(x - 6, sy - 2, 12, 8);
  ctx.fillRect(x - 2, sy - 6, 4, 16);
  ctx.fillStyle = '#ffd24a';
  ctx.fillRect(x - 5, sy - 1, 10, 6);
  ctx.fillRect(x - 1, sy - 5, 2, 14);
  ctx.fillStyle = '#fff6c2';
  ctx.fillRect(x - 1, sy + 1, 2, 2);
  const out = { canvas: c, top: sy };
  treeArt.set(snowy, out);
  return out;
}

const ORNAMENTS = ['#ff4b4b', '#ffd24a', '#4ba8ff', '#ff8ad8', '#ffffff'] as const;

/** Pinheiro em pixel art: três camadas de galhos, bolas coloridas, pisca-pisca e estrela no topo. */
function drawTree(ctx: CanvasRenderingContext2D, t: Tree, time: number, snowy: boolean): void {
  const x = Math.round(t.x), y = Math.round(t.y);
  ctx.drawImage(treeSprite(snowy).canvas, x - TREE_W / 2, y - TREE_BASE);
  // Bolas e luzinhas espalhadas (posição fixa por árvore, brilho que alterna).
  for (let k = 0; k < 12; k++) {
    const r = hash(t.seed + k * 7);
    const fy = (r % 1000) / 1000;
    const ly = Math.round(y - 22 - fy * 62);
    const maxW = Math.max(3, 30 * (1 - fy * 0.85) - 5);
    const lx = Math.round(x + (((r >>> 10) % 1000) / 1000 * 2 - 1) * maxW);
    const on = (k + Math.floor(time * 2)) % 4 !== 0;
    ctx.fillStyle = on ? ORNAMENTS[k % ORNAMENTS.length]! : '#3b5a40';
    ctx.fillRect(lx - 2, ly - 2, 4, 4);
  }
}

/** Cores das luzinhas à noite, prontas (o brilho da noite entra pelo globalAlpha). */
const GLOW_OUTER = BULB_GLOW.map((c) => `rgba(${c}, 0.16)`);
const GLOW_INNER = BULB_GLOW.map((c) => `rgba(${c}, 0.35)`);

/** Brilho das luzinhas e das estrelas à noite (somado por cima do filtro do céu). */
export function drawChristmasLights(ctx: CanvasRenderingContext2D, city: City, v: View, night: number, time: number): void {
  if (night <= 0.01 || v.scale < 0.18) return;
  const { garlands, trees } = decorOf(city);
  ctx.save();
  ctx.setTransform(v.scale, 0, 0, v.scale, -v.x * v.scale, -v.y * v.scale);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = night;
  const halo = v.scale >= 0.3;
  for (const g of garlands) {
    const mid = g.pts[g.pts.length >> 1]!;
    if (!inView(v, mid, 300)) continue;
    for (let k = 1; k < g.pts.length - 1; k++) {
      if (!lit(g, k, time)) continue;
      const p = g.pts[k]!;
      const c = (k + g.seed) % BULBS.length;
      const x = Math.round(p.x), y = Math.round(p.y) + 5;
      if (halo) { ctx.fillStyle = GLOW_OUTER[c]!; ctx.fillRect(x - 9, y - 9, 18, 18); }
      ctx.fillStyle = GLOW_INNER[c]!;
      ctx.fillRect(x - 5, y - 5, 10, 10);
      ctx.fillStyle = 'rgba(255, 255, 240, 0.6)';
      ctx.fillRect(x - 2, y - 2, 4, 4);
    }
  }
  ctx.globalAlpha = 1;
  for (const t of trees) {
    if (!inView(v, t, 120)) continue;
    // Estrela e luz da árvore: brilhos prontos (city/glow), sem degradê novo a cada quadro.
    drawGlow(ctx, t.x, t.y - 90, 40, '255, 220, 110', 0.7 * night);
    drawGlow(ctx, t.x, t.y - 45, 70, '255, 170, 120', 0.22 * night);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- Papai Noel

/** A cada janela de 20 minutos, 1 chance em 5 de o trenó passar (em média, uma vez a cada 1h40). */
const SLOT_MS = 20 * 60_000;
const CHANCE = 5;
const FLIGHT_MS = 16_000;

export interface SantaFlight { start: number; y: number; leftToRight: boolean }

/** Voo do Papai Noel acontecendo agora (pelo relógio do servidor), ou null. `?noel` em dev: a cada 30 s. */
export function santaFlight(now: number): SantaFlight | null {
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('noel')) {
    const start = Math.floor(now / 30_000) * 30_000;
    return now - start < FLIGHT_MS ? { start, y: 0.22, leftToRight: Math.floor(now / 30_000) % 2 === 0 } : null;
  }
  const slot = Math.floor(now / SLOT_MS);
  const r = hash(slot ^ 0x5a17a);
  if (r % CHANCE !== 0) return null;
  const start = slot * SLOT_MS + ((r >>> 8) % (SLOT_MS - FLIGHT_MS));
  if (now < start || now >= start + FLIGHT_MS) return null;
  return { start, y: 0.12 + ((r >>> 4) % 100) / 100 * 0.3, leftToRight: (r & 8) === 0 };
}

// Trenó, Papai Noel e duas renas, em pixel art (cada caractere é um pixel; espaço = transparente).
const SLEIGH = [
  '      WWW        ',
  '     RRRRW       ',
  '    RSSSSR       ',
  '    RSKKSR       ',
  '   WRRRRRRW      ',
  'RRRRRRRRRRRRR    ',
  'RGGGGGGGGGGGR    ',
  'RRRRRRRRRRRRRR   ',
  ' Y         Y     ',
  'YYYYYYYYYYYYYYY  ',
];
const DEER = [
  '        B B ',
  '         BB ',
  '        DDD ',
  '        DDDN',
  'DDDDDDDDDD  ',
  'DDDDDDDDD   ',
  ' D D  D D   ',
  ' D D  D D   ',
];
const PALETTE: Record<string, string> = {
  R: '#d8232f', W: '#ffffff', S: '#f2c29b', K: '#2a1d22', G: '#ffd24a', Y: '#c9a227',
  B: '#6b4a2b', D: '#8a5a33', N: '#ff3b3b',
};

function drawPixels(ctx: CanvasRenderingContext2D, rows: readonly string[], x: number, y: number, px: number, flip: boolean): void {
  const w = rows[0]!.length;
  rows.forEach((line, j) => {
    for (let i = 0; i < line.length; i++) {
      const c = PALETTE[line[i]!];
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(Math.round(x + (flip ? w - 1 - i : i) * px), Math.round(y + j * px), Math.ceil(px), Math.ceil(px));
    }
  });
}

/**
 * Trenó cruzando o céu, em pixels da tela (não segue a câmera: quem estiver na cidade vê). Desenhado
 * depois do céu, para não escurecer à noite. `dpr` é a densidade de pixels do canvas.
 */
export function drawSanta(ctx: CanvasRenderingContext2D, width: number, height: number, now: number, dpr: number): void {
  const f = santaFlight(now);
  if (!f) return;
  const s = (now - f.start) / FLIGHT_MS;
  const px = Math.max(3, Math.round(4 * dpr));
  const sleighW = 17 * px, deerW = 12 * px, gap = 3 * px;
  const total = sleighW + 2 * (deerW + gap);
  const travel = width + total + 80 * dpr;
  // A frente do trenó vai na direção do voo; ele sobe e desce de leve.
  const lead = -total - 40 * dpr + s * travel;
  const bob = Math.sin(now / 180) * 3 * dpr;
  const baseY = height * f.y;
  const flip = !f.leftToRight;
  const x0 = f.leftToRight ? lead : width - lead - total;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // Rastro de brilhos atrás do trenó.
  for (let k = 0; k < 14; k++) {
    const back = (k + 1) * 14 * dpr;
    const tx = f.leftToRight ? x0 - back : x0 + total + back;
    const ty = baseY + 6 * px + Math.sin(now / 120 + k) * 8 * dpr;
    ctx.globalAlpha = Math.max(0, 0.9 - k * 0.065) * (((k + Math.floor(now / 90)) % 3) ? 1 : 0.4);
    ctx.fillStyle = k % 2 ? '#fff6c2' : '#ffd24a';
    const size = Math.max(2, Math.round((5 - k * 0.3) * dpr));
    ctx.fillRect(Math.round(tx), Math.round(ty), size, size);
  }
  ctx.globalAlpha = 1;
  // Ordem da esquerda para a direita na tela: com o voo para a direita, renas na frente (à direita).
  const parts = f.leftToRight
    ? [[SLEIGH, 0, 0], [DEER, sleighW + gap, 2 * px], [DEER, sleighW + deerW + 2 * gap, 0]] as const
    : [[DEER, 0, 0], [DEER, deerW + gap, 2 * px], [SLEIGH, 2 * (deerW + gap), 0]] as const;
  // Rédeas douradas ligando trenó e renas.
  ctx.fillStyle = '#c9a227';
  ctx.fillRect(Math.round(x0 + 4 * px), Math.round(baseY + bob + 4 * px), Math.round(total - 8 * px), Math.max(1, Math.round(dpr)));
  for (const [rows, dx, dy] of parts) {
    const legs = rows === DEER ? Math.sin(now / 90 + dx) * px * 0.6 : 0;
    drawPixels(ctx, rows, x0 + dx, baseY + bob + dy + legs, px, flip);
  }
  // Balão "Ho ho ho!" sobre o Papai Noel, na primeira metade do voo.
  if (s > 0.15 && s < 0.6) {
    const sx = f.leftToRight ? x0 + 6 * px : x0 + total - 6 * px;
    ctx.font = `800 ${Math.round(15 * dpr)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const text = 'Ho ho ho! 🎅';
    const w = ctx.measureText(text).width + 18 * dpr;
    const by = baseY + bob - 14 * dpr;
    ctx.fillStyle = '#281a20';
    ctx.fillRect(Math.round(sx - w / 2) - 2 * dpr, by - 15 * dpr, w + 4 * dpr, 30 * dpr);
    ctx.fillStyle = '#fff6e6';
    ctx.fillRect(Math.round(sx - w / 2), by - 13 * dpr, w, 26 * dpr);
    ctx.fillStyle = '#c0392b';
    ctx.fillText(text, sx, by);
  }
  ctx.restore();
}
