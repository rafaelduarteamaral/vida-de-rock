// Iluminação noturna da cidade: postes nas esquinas, janelas acesas nas casas e nos locais e faróis
// nos veículos. Os postes ficam de pé o dia todo; as luzes acendem com o pôr do sol de Brasília.
import { BLOCK, blockOrigin, sunlight, type City, type Point } from '@vida-musical/shared';
import type { View } from './render';

/** 0 de dia, 1 de noite fechada; sobe e desce junto com o céu. */
export const nightLevel = (hour: number): number => Math.max(0, Math.min(1, (1 - sunlight(hour) - 0.2) / 0.8)) ** 1.5;

/** Distância do poste até a borda da quadra (fica na calçada, encostado na rua). */
const INSET = 12;

/** Postes: um em cada canto de quadra e um no meio de cada lado, todos na calçada. */
function lampPoints(city: City): Point[] {
  const pts: Point[] = [];
  for (const b of city.blocks) {
    const o = blockOrigin(b.col, b.row);
    const a = o.x + INSET, z = o.x + BLOCK - INSET, t = o.y + INSET, d = o.y + BLOCK - INSET;
    pts.push({ x: a, y: t }, { x: z, y: t }, { x: a, y: d }, { x: z, y: d });
    pts.push({ x: o.x + BLOCK / 2, y: t }, { x: a, y: o.y + BLOCK / 2 }, { x: z, y: o.y + BLOCK / 2 });
  }
  return pts;
}

let cached: { city: City; pts: Point[] } | null = null;
const lamps = (city: City): Point[] => {
  if (cached?.city !== city) cached = { city, pts: lampPoints(city) };
  return cached.pts;
};

const inView = (v: View, p: Point, pad: number): boolean =>
  p.x > v.x - pad && p.y > v.y - pad && p.x < v.x + v.w / v.scale + pad && p.y < v.y + v.h / v.scale + pad;

/** Os postes em si (de dia e de noite). Vão por cima das quadras e por baixo dos carros. */
export function drawLampPosts(ctx: CanvasRenderingContext2D, city: City, v: View, night: number): void {
  if (v.scale < 0.18) return;
  ctx.save();
  ctx.setTransform(v.scale, 0, 0, v.scale, -v.x * v.scale, -v.y * v.scale);
  for (const p of lamps(city)) {
    if (!inView(v, p, 40)) continue;
    const x = Math.round(p.x), y = Math.round(p.y);
    // Sombra, base, haste e luminária, em pixel art de cima (um pouco de perspectiva).
    ctx.fillStyle = '#00000040';
    ctx.fillRect(x - 5, y + 2, 12, 5);
    ctx.fillStyle = '#2b2328';
    ctx.fillRect(x - 4, y - 2, 8, 6);
    ctx.fillRect(x - 2, y - 30, 4, 30);
    ctx.fillStyle = '#4b4048';
    ctx.fillRect(x - 1, y - 30, 1, 28);
    ctx.fillStyle = '#2b2328';
    ctx.fillRect(x - 7, y - 36, 14, 7);
    ctx.fillStyle = night > 0.05 ? `rgb(255, ${200 + 40 * night}, ${120 + 80 * night})` : '#8d8a7e';
    ctx.fillRect(x - 5, y - 31, 10, 3);
  }
  ctx.restore();
}

/**
 * Luzes por cima do filtro da noite (somadas à cena): poça de luz dos postes, janelas acesas e faróis.
 * `cars` traz a posição e o ângulo de cada veículo na rua.
 */
export function drawNightLights(
  ctx: CanvasRenderingContext2D, city: City, houses: ReadonlySet<string>, v: View,
  cars: readonly { x: number; y: number; dir: number; along: number; across: number }[], night: number, time: number,
): void {
  if (night <= 0.01) return;
  ctx.save();
  ctx.setTransform(v.scale, 0, 0, v.scale, -v.x * v.scale, -v.y * v.scale);
  ctx.globalCompositeOperation = 'lighter';

  const glow = (x: number, y: number, r: number, color: string, a: number): void => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${color}, ${a})`);
    g.addColorStop(0.45, `rgba(${color}, ${a * 0.4})`);
    g.addColorStop(1, `rgba(${color}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  };

  // 1) Locais e casas: janelas acesas (brilho quente que oscila de leve, como luz de dentro).
  for (const place of city.places) {
    const o = blockOrigin(place.col, place.row);
    const c = { x: o.x + BLOCK / 2, y: o.y + BLOCK / 2 };
    if (!inView(v, c, BLOCK)) continue;
    const flick = 0.9 + 0.1 * Math.sin(time * 1.7 + place.col * 3 + place.row);
    glow(c.x, c.y - 30, 240, '255, 170, 90', 0.28 * night * flick);
  }
  for (const lot of city.lots) {
    if (!houses.has(lot.id)) continue;
    const c = { x: lot.x + lot.w / 2, y: lot.y + lot.h * 0.45 };
    if (!inView(v, c, 120)) continue;
    // Nem toda casa está com a luz acesa: cada uma tem seu horário, que muda a cada poucos minutos.
    const seed = [...lot.id].reduce((s, ch) => (s * 31 + ch.charCodeAt(0)) >>> 0, 7);
    if (((seed + Math.floor(time / 240)) % 5) === 0) continue;
    glow(c.x, c.y, 85, '255, 196, 110', 0.28 * night);
  }

  // 2) Postes: poça de luz no chão e um halo pequeno na lâmpada.
  for (const p of lamps(city)) {
    if (!inView(v, p, 160)) continue;
    glow(p.x, p.y + 6, 150, '255, 214, 140', 0.42 * night);
    glow(p.x, p.y - 30, 26, '255, 240, 200', 0.7 * night);
  }

  // 3) Faróis: facho e duas luzes encostadas na frente da lataria, lanternas vermelhas na traseira.
  for (const car of cars) {
    if (!inView(v, car, 200)) continue;
    const ang = (car.dir * Math.PI) / 2;
    const dx = Math.round(Math.cos(ang)), dy = Math.round(Math.sin(ang));
    const nx = -dy, ny = dx;
    // De frente/de costas os dois faróis aparecem lado a lado; de lado, um só (o do lado da câmera).
    const spread = car.dir % 2 ? car.across * 0.55 : 0;
    // De lado, os faróis ficam na metade de baixo do desenho (a altura do para-choque).
    const low = car.dir % 2 ? 0 : car.across * 0.3;
    const fx = car.x + dx * (car.along - 3), fy = car.y + dy * (car.along - 3) + low;
    const beamLen = 90 + car.along;
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(ang);
    const beam = ctx.createLinearGradient(0, 0, beamLen, 0);
    beam.addColorStop(0, `rgba(255, 244, 200, ${0.42 * night})`);
    beam.addColorStop(1, 'rgba(255, 244, 200, 0)');
    ctx.fillStyle = beam;
    const w0 = Math.max(6, spread + 5);
    ctx.beginPath();
    ctx.moveTo(0, -w0);
    ctx.lineTo(beamLen, -w0 - 26);
    ctx.lineTo(beamLen, w0 + 26);
    ctx.lineTo(0, w0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    const r = Math.max(7, Math.min(13, car.across * 0.35));
    const bx = car.x - dx * (car.along - 3), by = car.y - dy * (car.along - 3) + low;
    for (const s of spread ? [-1, 1] : [0]) {
      glow(fx + nx * spread * s, fy + ny * spread * s, r, '255, 250, 220', 0.8 * night);
      glow(bx + nx * spread * s, by + ny * spread * s, r, '255, 40, 30', 0.55 * night);
    }
  }
  ctx.restore();
}
