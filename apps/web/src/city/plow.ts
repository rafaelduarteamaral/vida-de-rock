// Neve nas ruas e os dois caminhões limpa-neve. Enquanto neva, um caminhão percorre as ruas
// horizontais e outro as verticais, em zigue-zague pela cidade; por onde passam a rua fica limpa e a
// neve volta a cobrir aos poucos. A posição sai só do relógio do servidor: todos veem o mesmo.
import { BLOCK, PITCH, ROAD, roadSegments, type City, type Point } from '@vida-musical/shared';
import type { View } from './render';
import { snowPatterns } from './snow';

/** Velocidade dos caminhões (pixels do mapa por segundo). */
const SPEED = 170;
/** Segundos para a rua limpa ficar coberta de novo (menos que uma volta: dá para ver o rastro limpo). */
const REFILL_S = 3 * 60;
/** Cada trecho de quadra é dividido em pedaços, para a limpeza aparecer logo atrás do caminhão. */
const PIECES = 8;
/** Parado o caminhão (sem nevar), a rua fica com neve pisada, mais rala que a do resto. */
const PACKED = 0.45;
/** Distância das marcas de pneu até o meio da faixa. */
const TRACK = 15;

const vx = (i: number): number => i * PITCH + ROAD / 2;
const hy = (j: number): number => j * PITCH + ROAD / 2;

interface Cell {
  x: number; y: number; w: number; h: number;
  /** Trecho de quadra (com marcas de pneu) e em que sentido; cruzamentos não têm marca. */
  axis: 'h' | 'v' | null;
  /** Onde cada caminhão passa pelo meio do pedaço: [rota, distância ao longo da rota]. */
  passes: [number, number][];
}
interface Route { pts: Point[]; dist: number[]; length: number; phase: number }
interface Net { cells: Cell[]; routes: Route[] }

function makeRoute(pts: Point[], phase: number): Route {
  const dist = [0];
  for (let k = 1; k < pts.length; k++) dist.push(dist[k - 1]! + Math.abs(pts[k]!.x - pts[k - 1]!.x) + Math.abs(pts[k]!.y - pts[k - 1]!.y));
  return { pts, dist, length: dist[dist.length - 1]!, phase };
}

/** Colunas inteiras (todas as linhas com quadra), para os caminhões não saírem da malha. */
function fullCols(city: City): number {
  const has = new Set(city.blocks.map((b) => `${b.col},${b.row}`));
  let c = 0;
  while (Array.from({ length: city.rows }, (_, r) => has.has(`${c},${r}`)).every(Boolean)) c++;
  return c;
}

function buildNet(city: City): Net {
  const C = fullCols(city), R = city.rows;
  // Caminhão 1: ruas horizontais em zigue-zague, de cima para baixo, e volta pela lateral.
  const a: Point[] = [{ x: vx(0), y: hy(0) }];
  for (let j = 0; j <= R; j++) {
    const x = j % 2 ? vx(0) : vx(C);
    a.push({ x, y: hy(j) });
    if (j < R) a.push({ x, y: hy(j + 1) });
  }
  const ax = a[a.length - 1]!.x;
  a.push({ x: ax, y: hy(0) }, { x: vx(0), y: hy(0) });
  // Caminhão 2: ruas verticais em zigue-zague, da esquerda para a direita, e volta por cima ou por baixo.
  const b: Point[] = [{ x: vx(0), y: hy(0) }];
  for (let i = 0; i <= C; i++) {
    const y = i % 2 ? hy(0) : hy(R);
    b.push({ x: vx(i), y });
    if (i < C) b.push({ x: vx(i + 1), y });
  }
  const by = b[b.length - 1]!.y;
  b.push({ x: vx(0), y: by }, { x: vx(0), y: hy(0) });
  const routes = [makeRoute(a, 0), makeRoute(b, 0.37)];

  // Pedaços de rua: cruzamentos e trechos de quadra divididos em PIECES.
  const segs = roadSegments(city);
  const cells: Cell[] = [];
  const crossings = new Set<string>();
  const piece = BLOCK / PIECES;
  for (const [i, j] of segs.h) {
    crossings.add(`${i},${j}`).add(`${i + 1},${j}`);
    for (let k = 0; k < PIECES; k++) cells.push({ x: i * PITCH + ROAD + k * piece, y: j * PITCH, w: piece, h: ROAD, axis: 'h', passes: [] });
  }
  for (const [i, j] of segs.v) {
    crossings.add(`${i},${j}`).add(`${i},${j + 1}`);
    for (let k = 0; k < PIECES; k++) cells.push({ x: i * PITCH, y: j * PITCH + ROAD + k * piece, w: ROAD, h: piece, axis: 'v', passes: [] });
  }
  for (const key of crossings) {
    const [i, j] = key.split(',').map(Number) as [number, number];
    cells.push({ x: i * PITCH, y: j * PITCH, w: ROAD, h: ROAD, axis: null, passes: [] });
  }
  // Em que ponto de cada rota o caminhão passa pelo meio de cada pedaço.
  routes.forEach((r, ri) => {
    for (let k = 1; k < r.pts.length; k++) {
      const p = r.pts[k - 1]!, q = r.pts[k]!;
      for (const c of cells) {
        const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
        if (p.y === q.y && cy === p.y && cx >= Math.min(p.x, q.x) && cx <= Math.max(p.x, q.x)) c.passes.push([ri, r.dist[k - 1]! + Math.abs(cx - p.x)]);
        else if (p.x === q.x && cx === p.x && cy >= Math.min(p.y, q.y) && cy <= Math.max(p.y, q.y)) c.passes.push([ri, r.dist[k - 1]! + Math.abs(cy - p.y)]);
      }
    }
  });
  return { cells, routes };
}

let cached: { city: City; net: Net } | null = null;
const netOf = (city: City): Net => {
  if (cached?.city !== city) cached = { city, net: buildNet(city) };
  return cached.net;
};

/** Distância já percorrida na volta atual da rota (ms do servidor → pixels). */
const along = (r: Route, now: number): number => {
  const s = (now / 1000) * SPEED + r.phase * r.length;
  return ((s % r.length) + r.length) % r.length;
};

/**
 * Neve nas ruas. `cover`: quanto acumulou (0 a 1); `plowing`: está nevando e os caminhões estão na rua.
 * Cada pedaço tem a sua neve: limpo logo depois que o caminhão passa, cobrindo de novo aos poucos.
 */
export function drawRoadSnow(ctx: CanvasRenderingContext2D, city: City, v: View, cover: number, plowing: boolean, now: number): void {
  if (cover <= 0.01) return;
  const { cells, routes } = netOf(city);
  const pos = routes.map((r) => along(r, now));
  const tex = snowPatterns(ctx);
  const x0 = v.x, y0 = v.y, x1 = v.x + v.w / v.scale, y1 = v.y + v.h / v.scale;
  ctx.save();
  ctx.setTransform(v.scale, 0, 0, v.scale, -v.x * v.scale, -v.y * v.scale);
  for (const c of cells) {
    if (c.x + c.w < x0 || c.y + c.h < y0 || c.x > x1 || c.y > y1) continue;
    let level = cover;
    if (c.passes.length) {
      if (plowing) {
        let since = Infinity;
        for (const [ri, o] of c.passes) {
          const r = routes[ri]!;
          since = Math.min(since, ((((pos[ri]! - o) % r.length) + r.length) % r.length) / SPEED);
        }
        level = cover * Math.min(1, since / REFILL_S);
      } else level = cover * PACKED;
    }
    // Montes nas beiradas: a neve que o caminhão empurra fica ali mesmo com a rua limpa.
    const bank = c.axis ? (plowing ? cover : level) : 0;
    if (level <= 0.01 && bank <= 0.01) continue;
    if (level > 0.01) {
      ctx.globalAlpha = Math.min(1, 0.97 * level);
      ctx.fillStyle = tex.snow ?? '#e9eff9';
      ctx.fillRect(c.x, c.y, c.w, c.h);
      if (c.axis && level >= 0.15) {
        // Marcas de pneu (duas por faixa): neve suja e derretida, com a borda esfiapada.
        ctx.fillStyle = tex.slush ?? '#8f8a98';
        for (const lane of [ROAD / 4, (3 * ROAD) / 4]) {
          for (const d of [-TRACK, TRACK]) {
            for (const [half, a] of [[6, 0.3], [3, 0.8]] as const) {
              ctx.globalAlpha = a * level;
              if (c.axis === 'h') ctx.fillRect(c.x, c.y + lane + d - half, c.w, 2 * half);
              else ctx.fillRect(c.x + lane + d - half, c.y, 2 * half, c.h);
            }
          }
        }
      }
    }
    if (bank > 0.01 && c.axis) drawBanks(ctx, c, bank, tex.snow);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/** Largura do monte de neve encostado na guia. */
const BANK = 14;

/** Montes de neve nas duas beiradas do pedaço de rua: textura, topo claro e sombra para o lado da rua. */
function drawBanks(ctx: CanvasRenderingContext2D, c: Cell, a: number, snow: CanvasPattern | null): void {
  const h = c.axis === 'h';
  for (const side of [0, 1]) {
    const edge = h ? (side ? c.y + c.h - BANK : c.y) : (side ? c.x + c.w - BANK : c.x);
    const band = (off: number, w: number, fill: string | CanvasPattern, alpha: number): void => {
      ctx.globalAlpha = alpha * a;
      ctx.fillStyle = fill;
      if (h) ctx.fillRect(c.x, edge + off, c.w, w);
      else ctx.fillRect(edge + off, c.y, w, c.h);
    };
    band(0, BANK, snow ?? '#eef3fb', 1);
    // Luz no lado da calçada, sombra fria no lado da rua (o monte tem volume).
    band(side ? BANK - 4 : 0, 4, '#ffffff', 0.9);
    band(side ? 0 : BANK - 4, 4, '#c3d1e6', 0.9);
    // Sombra do monte caindo na rua.
    band(side ? -3 : BANK, 3, '#5d5866', 0.3);
  }
}

export interface PlowPose { x: number; y: number; dir: number }

/** Onde estão os caminhões agora (só enquanto neva). `dir`: 0 direita, 1 baixo, 2 esquerda, 3 cima. */
export function plowPoses(city: City, now: number): PlowPose[] {
  return netOf(city).routes.map((r) => {
    const s = along(r, now);
    let k = 1;
    while (k < r.dist.length - 1 && r.dist[k]! < s) k++;
    const p = r.pts[k - 1]!, q = r.pts[k]!;
    const t = (s - r.dist[k - 1]!) / Math.max(1, r.dist[k]! - r.dist[k - 1]!);
    const dir = q.x > p.x ? 0 : q.y > p.y ? 1 : q.x < p.x ? 2 : 3;
    return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, dir };
  });
}

/** Caminhão limpa-neve visto de cima: caçamba de sal, cabine, lâmina na frente, giroflex e neve voando. */
export function drawPlow(ctx: CanvasRenderingContext2D, v: View, p: PlowPose, now: number): void {
  ctx.save();
  ctx.setTransform(v.scale, 0, 0, v.scale, (p.x - v.x) * v.scale, (p.y - v.y) * v.scale);
  ctx.rotate((p.dir * Math.PI) / 2);
  const box = (x: number, y: number, w: number, h: number, c: string): void => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  // Sombra.
  box(-62, -26, 128, 62, '#00000035');
  // Rodas.
  for (const x of [-48, -22, 22]) { box(x, -32, 16, 8, '#1d1619'); box(x, 26, 16, 8, '#1d1619'); }
  // Caçamba (traseira) com sal grosso.
  box(-64, -30, 76, 60, '#2a1d22');
  box(-61, -27, 70, 54, '#d9741e');
  box(-56, -21, 60, 42, '#8f8a86');
  for (let k = 0; k < 14; k++) box(-54 + ((k * 23) % 56), -19 + ((k * 13) % 38), 3, 3, '#e6e1dc');
  box(-61, -27, 70, 4, '#f29a45');
  // Cabine.
  box(12, -27, 36, 54, '#2a1d22');
  box(14, -25, 32, 50, '#f2c230');
  box(14, -25, 32, 6, '#ffe07a');
  box(38, -21, 6, 42, '#2f4a6e');
  box(39, -19, 2, 14, '#8fb3d9');
  // Giroflex piscando.
  const on = Math.floor(now / 260) % 2 === 0;
  box(22, -6, 12, 12, '#2a1d22');
  box(24, -4, 8, 8, on ? '#ffb020' : '#8a5a10');
  if (on) { ctx.fillStyle = 'rgba(255, 190, 60, 0.35)'; ctx.beginPath(); ctx.arc(28, 0, 22, 0, Math.PI * 2); ctx.fill(); }
  // Lâmina (em diagonal, empurrando a neve para o lado).
  box(46, -8, 10, 16, '#2a1d22');
  box(46, -5, 10, 10, '#5c636b');
  ctx.fillStyle = '#2a1d22';
  ctx.beginPath(); ctx.moveTo(52, -46); ctx.lineTo(66, -46); ctx.lineTo(74, 46); ctx.lineTo(60, 46); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#b4bcc6';
  ctx.beginPath(); ctx.moveTo(55, -43); ctx.lineTo(63, -43); ctx.lineTo(71, 43); ctx.lineTo(63, 43); ctx.closePath(); ctx.fill();
  for (const y of [-36, -16, 4, 24]) box(57 + (y + 43) * 0.09, y, 6, 9, '#e8452c');
  // Neve voando da ponta da lâmina para a calçada.
  for (let k = 0; k < 10; k++) {
    const life = ((now / 700 + k / 10) % 1);
    const x = 70 + life * 20 + Math.sin(k * 3.1) * 6;
    const y = 46 + life * 40 + (k % 3) * 4;
    ctx.globalAlpha = 1 - life;
    box(Math.round(x), Math.round(y), 5, 5, '#ffffff');
  }
  ctx.restore();
}
