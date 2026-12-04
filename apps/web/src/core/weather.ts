// Clima nas cenas: chuva, tempestade (com relâmpagos), neve, ventania (folhas voando), sol e nuvens,
// mais um leve tom de cada estação. O tempo vem de weatherAt (shared), igual para todo mundo.
// Tudo é desenhado em coordenadas da tela, por cima da cena; no quarto, só dentro das janelas.
import { sunlight, weatherAt, type Season, type Weather, type WeatherNow } from '@vida-musical/shared';
import { gameHour } from './daylight';
import { serverNow } from './net';

/** Na prévia de desenvolvimento, `?clima=neve&estacao=inverno` fixa o tempo para testar. */
const forced = ((): { weather?: Weather; season?: Season } => {
  if (!import.meta.env.DEV) return {};
  const q = new URLSearchParams(location.search);
  const w = q.get('clima'), s = q.get('estacao');
  return {
    ...(w && ['sol', 'nublado', 'chuva', 'tempestade', 'vento', 'neve'].includes(w) ? { weather: w as Weather } : {}),
    ...(s && ['verão', 'outono', 'inverno', 'primavera'].includes(s) ? { season: s as Season } : {}),
  };
})();

// Prévia de desenvolvimento: `__clima('neve', 'inverno')` no console troca o tempo na hora.
if (import.meta.env.DEV) {
  (window as unknown as { __clima: (w?: Weather, s?: Season) => void }).__clima = (w, s) => {
    if (w) forced.weather = w; else delete forced.weather;
    if (s) forced.season = s; else delete forced.season;
  };
}

export function currentWeather(): WeatherNow {
  const w = weatherAt(serverNow());
  if (forced.weather) { w.weather = forced.weather; w.previous = forced.weather; w.blend = 1; }
  if (forced.season) w.season = forced.season;
  return w;
}

/** A neve leva 20 min para cobrir tudo e 1 h para derreter depois que para de nevar. */
const SNOW_GROW_MS = 20 * 60_000;
const SNOW_MELT_MS = 60 * 60_000;
let coverCache = { at: 0, value: 0 };

/**
 * Quanto a neve acumulou no chão, nos telhados e nas árvores (0 a 1). Sai da sequência do tempo das
 * últimas horas, então é igual para todo mundo. Com `?clima=neve` na prévia, fica coberto na hora.
 */
export function snowCover(): number {
  if (forced.weather) return forced.weather === 'neve' ? 1 : 0;
  const now = serverNow();
  if (Math.abs(now - coverCache.at) < 1000) return coverCache.value;
  let level = 0;
  for (let t = now - 6 * 3_600_000; t < now;) {
    const w = weatherAt(t);
    const end = Math.min(now, w.changesAt);
    level = w.weather === 'neve' ? Math.min(1, level + (end - t) / SNOW_GROW_MS) : Math.max(0, level - (end - t) / SNOW_MELT_MS);
    t = end;
  }
  coverCache = { at: now, value: level };
  return level;
}

/** Evento disparado no relâmpago (o som do trovão escuta). */
export const LIGHTNING = 'rockvita:relampago';

// Quanto de cada efeito um tempo tem (0 a 1).
interface Mix { rain: number; snow: number; wind: number; cloud: number; storm: number; sun: number }
const MIX: Record<Weather, Mix> = {
  sol: { rain: 0, snow: 0, wind: 0, cloud: 0, storm: 0, sun: 1 },
  nublado: { rain: 0, snow: 0, wind: 0.15, cloud: 0.7, storm: 0, sun: 0 },
  chuva: { rain: 0.55, snow: 0, wind: 0.2, cloud: 0.8, storm: 0, sun: 0 },
  tempestade: { rain: 1, snow: 0, wind: 0.6, cloud: 1, storm: 1, sun: 0 },
  vento: { rain: 0, snow: 0, wind: 1, cloud: 0.3, storm: 0, sun: 0.3 },
  neve: { rain: 0, snow: 1, wind: 0.25, cloud: 0.6, storm: 0, sun: 0 },
};
const blendMix = (w: WeatherNow): Mix => {
  const a = MIX[w.previous], b = MIX[w.weather], k = w.blend;
  const out = {} as Mix;
  for (const key of Object.keys(b) as (keyof Mix)[]) out[key] = a[key] + (b[key] - a[key]) * k;
  return out;
};

interface Drop { x: number; y: number; v: number; len: number }
interface Flake { x: number; y: number; v: number; r: number; phase: number }
interface Leaf { x: number; y: number; v: number; spin: number; a: number; size: number; color: string }

const LEAF_COLORS: Record<Season, string[]> = {
  'verão': ['#5f9a3c', '#7cb342', '#4e7d32'],
  'outono': ['#d9822b', '#c4502a', '#e8b13a', '#9c5a2b'],
  'inverno': ['#8a7a66', '#a89a84', '#6f6356'],
  'primavera': ['#f4a7c4', '#ffd1e0', '#7cb342', '#f7c8da'],
};

/** Tom leve de cada estação ao ar livre (multiply): outono dourado, inverno frio, primavera rosada. */
const SEASON_TINT: Record<Season, string | null> = {
  'verão': null,
  'outono': 'rgba(255, 196, 140, 0.10)',
  'inverno': 'rgba(176, 200, 255, 0.12)',
  'primavera': 'rgba(255, 214, 232, 0.06)',
};

export class WeatherLayer {
  private drops: Drop[] = [];
  private flakes: Flake[] = [];
  private leaves: Leaf[] = [];
  private last = 0;
  private flash = 0;
  private nextBolt = performance.now() + 4000 + Math.random() * 6000;

  /**
   * Desenha o clima. `outdoor` = cena ao ar livre (cidade); `clip` = só dentro destes retângulos
   * (janelas do quarto, nas coordenadas atuais do contexto). `strength` abaixa tudo em lugares fechados.
   */
  draw(ctx: CanvasRenderingContext2D, width: number, height: number, opts: { outdoor?: boolean; clip?: readonly (readonly [number, number, number, number])[]; strength?: number; particles?: boolean } = {}): void {
    const now = performance.now();
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    const w = currentWeather();
    const m = blendMix(w);
    // Lugar fechado: sem chuva/neve/folhas caindo dentro; só a luz do céu e o clarão do relâmpago.
    if (opts.particles === false) { m.rain = 0; m.snow = 0; m.wind = 0; }
    const strength = opts.strength ?? 1;
    const scale = Math.max(0.5, width / 1280);
    const clip = opts.clip;

    ctx.save();
    if (clip) {
      ctx.beginPath();
      for (const [x, y, cw, ch] of clip) ctx.rect(x, y, cw, ch);
      ctx.clip();
    } else ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Área onde caem as partículas: a tela toda, ou o retângulo que cobre as janelas.
    const area = clip?.length ? bounds(clip) : [0, 0, width, height] as const;
    const [ax, ay, aw, ah] = area;
    const wind = m.wind * 0.9 + m.storm * 0.3;

    // Nuvens: céu cinzento por cima (mais escuro na tempestade).
    const cloud = m.cloud * strength;
    if (cloud > 0.01) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgba(${m.storm > 0.5 ? '120,128,150' : '170,176,190'}, ${Math.min(0.7, cloud * (0.32 + m.storm * 0.33))})`;
      ctx.fillRect(ax, ay, aw, ah);
      ctx.globalCompositeOperation = 'source-over';
    }
    // Neve: névoa branca leve, o ar fica claro e frio.
    if (m.snow > 0.01) {
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = `rgba(220, 230, 255, ${0.14 * m.snow * strength})`;
      ctx.fillRect(ax, ay, aw, ah);
      ctx.globalCompositeOperation = 'source-over';
    }
    // Estação (só ao ar livre).
    const tint = opts.outdoor ? SEASON_TINT[w.season] : null;
    if (tint) { ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = tint; ctx.fillRect(ax, ay, aw, ah); ctx.globalCompositeOperation = 'source-over'; }
    // Sol: brilho quente vindo do alto, só de dia.
    const sun = m.sun * sunlight(gameHour()) * strength;
    if (sun > 0.05 && opts.outdoor) {
      const g = ctx.createRadialGradient(aw * 0.15, -ah * 0.1, 0, aw * 0.15, -ah * 0.1, Math.max(aw, ah) * 0.9);
      g.addColorStop(0, `rgba(255, 236, 170, ${0.22 * sun})`);
      g.addColorStop(1, 'rgba(255, 236, 170, 0)');
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = g;
      ctx.fillRect(ax, ay, aw, ah);
      ctx.globalCompositeOperation = 'source-over';
    }

    // Chuva
    const rainTarget = Math.round((aw * ah) / (2600 * scale * scale) * m.rain * (clip ? 0.6 : 1));
    fill(this.drops, rainTarget, () => ({ x: ax + Math.random() * (aw + ah * 0.5) - ah * 0.25, y: ay + Math.random() * ah, v: (900 + Math.random() * 500) * scale, len: (16 + Math.random() * 18) * scale }));
    if (this.drops.length) {
      const slant = 0.12 + wind * 0.35;
      ctx.strokeStyle = `rgba(200, 218, 245, ${(0.45 + m.storm * 0.15) * strength})`;
      ctx.lineWidth = Math.max(1.2, 1.7 * scale);
      ctx.beginPath();
      for (const d of this.drops) {
        d.y += d.v * dt; d.x += d.v * slant * dt;
        if (d.y > ay + ah) { d.y = ay - d.len - Math.random() * 40; d.x = ax + Math.random() * (aw + ah * 0.5) - ah * 0.5 * slant; }
        ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - d.len * slant, d.y - d.len);
      }
      ctx.stroke();
    }

    // Neve
    const snowTarget = Math.round((aw * ah) / (5200 * scale * scale) * m.snow * (clip ? 0.6 : 1));
    fill(this.flakes, snowTarget, () => ({ x: ax + Math.random() * aw, y: ay + Math.random() * ah, v: (35 + Math.random() * 55) * scale, r: (1 + Math.random() * 2.2) * scale, phase: Math.random() * 6.28 }));
    if (this.flakes.length) {
      ctx.fillStyle = `rgba(255, 255, 255, ${0.85 * strength})`;
      ctx.beginPath();
      for (const f of this.flakes) {
        f.phase += dt * 1.6;
        f.y += f.v * dt; f.x += (Math.sin(f.phase) * 18 + wind * 120) * scale * dt;
        if (f.y > ay + ah) { f.y = ay - 4; f.x = ax + Math.random() * aw; }
        if (f.x > ax + aw + 6) f.x = ax - 4;
        ctx.moveTo(f.x + f.r, f.y); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    // Ventania: folhas (ou pétalas na primavera) voando de lado, e riscos de vento.
    const leafTarget = Math.round((aw * ah) / (40000 * scale * scale) * Math.max(0, m.wind - 0.1) * (clip ? 0.5 : 1));
    const colors = LEAF_COLORS[w.season];
    fill(this.leaves, leafTarget, () => ({
      x: ax - Math.random() * aw * 0.5, y: ay + Math.random() * ah, v: (380 + Math.random() * 380) * scale,
      spin: Math.random() * 6.28, a: Math.random() * 6.28, size: Math.max(3, (5 + Math.random() * 4) * scale), color: colors[Math.floor(Math.random() * colors.length)]!,
    }));
    for (const l of this.leaves) {
      l.a += dt * (3 + l.spin);
      l.x += l.v * dt; l.y += Math.sin(l.a) * 60 * scale * dt + 20 * scale * dt;
      if (l.x > ax + aw + 10 || l.y > ay + ah + 10) { l.x = ax - 10 - Math.random() * 60; l.y = ay + Math.random() * ah * 0.9; }
      ctx.save();
      ctx.translate(l.x, l.y); ctx.rotate(l.a);
      ctx.globalAlpha = strength;
      ctx.fillStyle = l.color;
      ctx.beginPath(); ctx.ellipse(0, 0, l.size, l.size * 0.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    if (m.wind > 0.4 && !clip) {
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.08 * m.wind * strength})`;
      ctx.lineWidth = 1.5 * scale;
      ctx.beginPath();
      for (let i = 0; i < 7; i++) {
        const y = ((i * 137 + now * 0.02) % ah) + ay;
        const x = ((now * (0.9 + i * 0.13)) % (aw + 400)) - 200 + ax;
        ctx.moveTo(x, y); ctx.lineTo(x + 140 * scale, y + 6 * scale);
      }
      ctx.stroke();
    }

    // Relâmpago: clarão duplo de tempos em tempos.
    if (m.storm > 0.5 && now >= this.nextBolt) {
      this.flash = 1;
      this.nextBolt = now + 7000 + Math.random() * 12000;
      window.setTimeout(() => { this.flash = Math.max(this.flash, 0.7); }, 140);
      dispatchEvent(new CustomEvent(LIGHTNING, { detail: { distance: Math.random() } }));
    }
    if (this.flash > 0.01) {
      ctx.fillStyle = `rgba(235, 240, 255, ${0.55 * this.flash * strength})`;
      ctx.fillRect(ax, ay, aw, ah);
      this.flash *= Math.exp(-dt * 9);
    }
    ctx.restore();
  }
}

function fill<T>(list: T[], target: number, make: () => T): void {
  if (list.length > target) list.length = Math.max(target, list.length - 6); // somem aos poucos
  else for (let i = 0, n = Math.min(12, target - list.length); i < n; i++) list.push(make()); // entram aos poucos
}

function bounds(rects: readonly (readonly [number, number, number, number])[]): readonly [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y, w, h] of rects) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h); }
  return [x0, y0, x1 - x0, y1 - y0];
}
