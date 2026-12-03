// Limpa os pontinhos soltos dos mapas de regiões (.map.png) do personagem.
// Um pontinho é uma mancha de poucos pixels de uma região cercada por outras (ex.: dois pixels de
// "cabelo" no meio do rosto). Recolorido, ele vira sujeira: um ponto azul no rosto, um bege no cabelo.
// Cada mancha passa para a região vizinha cuja cor (na arte original, ali perto) é a mais parecida com
// a cor da própria mancha — inclusive "nenhuma região", que mantém a cor original da arte.
// Uso: node tools/clean-color-maps.mjs [filtro no caminho]   (sem filtro: todos os mapas)
import { PNG } from 'pngjs';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'apps/web/public/assets');
const SPECK = 12; // mesmo limite de tools/check-color-maps.mjs
const NEAR = 6; // raio para medir a cor de cada região vizinha

function* maps(dir, filter) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* maps(path, filter);
    else if (entry.name.endsWith('.map.png') && path.includes(filter)) yield path;
  }
}

/** Componentes conexos (4 vizinhos) de uma mesma região. */
function components(labels, w, h) {
  const seen = new Uint8Array(labels.length);
  const out = [];
  for (let i = 0; i < labels.length; i++) {
    if (!labels[i] || seen[i]) continue;
    const label = labels[i], pixels = [i];
    seen[i] = 1;
    for (let k = 0; k < pixels.length; k++) {
      const p = pixels[k], x = p % w, y = (p - x) / w;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && !seen[q] && labels[q] === label) { seen[q] = 1; pixels.push(q); }
      }
    }
    out.push({ label, pixels });
  }
  return out;
}

const HAIR = 2;
/** Pedaços de "cabelo" menores que isso, com cor bem diferente do cabelo de verdade, são sombra ou gola. */
const SMALL_HAIR = 150;
const HAIR_COLOR_GAP = 30;
/**
 * Manchas médias (até isso): só mudam se estiverem quase todas cercadas por UMA outra região e a cor
 * combinar com ela tanto quanto com a própria (jaqueta bege e pele são quase da mesma cor na arte
 * feminina, por isso a cor sozinha não decide). Uma camiseta de verdade entre as lapelas fica.
 */
const MEDIUM = 150;
const ENCLOSED = 0.6;
const COLOR_SLACK = 25;
/** Mancha média mais longe que isso do corpo principal da própria região está fora do lugar. */
const FAR = 12;

const meanColor = (art, pixels) => {
  let r = 0, g = 0, b = 0;
  for (const p of pixels) { r += art[p * 4]; g += art[p * 4 + 1]; b += art[p * 4 + 2]; }
  return [r / pixels.length, g / pixels.length, b / pixels.length];
};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Cor média da região `label` em volta do ponto (cx, cy), fora da própria mancha. */
function localColor(art, labels, w, h, label, cx, cy, inside, radius) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
    const x = cx + dx, y = cy + dy;
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const q = y * w + x;
    if (inside.has(q) || labels[q] !== label || art[q * 4 + 3] < 128) continue;
    r += art[q * 4]; g += art[q * 4 + 1]; b += art[q * 4 + 2]; n++;
  }
  return n ? [r / n, g / n, b / n] : null;
}

export function cleanMap(art, labels, w, h) {
  let fixed = 0;
  // Algumas passadas: uma mancha absorvida pode deixar outra menor ainda solta.
  for (let pass = 0; pass < 5; pass++) {
    const comps = components(labels, w, h);
    // Cor média de cada região (só pedaços grandes).
    const regionColor = new Map();
    for (let l = 1; l <= 6; l++) {
      const px = comps.filter((c) => c.label === l && c.pixels.length >= MEDIUM).flatMap((c) => c.pixels);
      if (px.length) regionColor.set(l, meanColor(art, px));
    }
    const hairColor = regionColor.get(HAIR);
    // Onde estão os pedaços grandes de cada região (para saber se uma mancha está longe da sua).
    const bigOf = new Uint8Array(labels.length);
    for (const c of comps) if (c.pixels.length >= MEDIUM) for (const p of c.pixels) bigOf[p] = c.label;
    const farFromOwn = (label, pixels) => {
      if (!regionColor.has(label)) return false; // a região só existe em pedacinhos: não dá para julgar
      let x0 = w, x1 = 0, y0 = h, y1 = 0;
      for (const p of pixels) { const x = p % w, y = (p - x) / w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      for (let y = Math.max(0, y0 - FAR); y <= Math.min(h - 1, y1 + FAR); y++)
        for (let x = Math.max(0, x0 - FAR); x <= Math.min(w - 1, x1 + FAR); x++) if (bigOf[y * w + x] === label) return false;
      return true;
    };
    let changed = 0;
    for (const { label, pixels } of comps) {
      if (pixels.length >= MEDIUM) continue;
      const color = meanColor(art, pixels);
      const tiny = pixels.length < SPECK;
      const hairOff = label === HAIR && hairColor && dist(color, hairColor) > HAIR_COLOR_GAP;
      const inside = new Set(pixels);
      // Vizinhos: quantas vezes cada região encosta na mancha (0 = sem região, só pixel visível).
      const border = new Map();
      let cx = 0, cy = 0;
      for (const p of pixels) {
        const x = p % w, y = (p - x) / w;
        cx += x; cy += y;
        for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
          if (q < 0 || inside.has(q) || labels[q] === label) continue;
          if (labels[q] || art[q * 4 + 3] >= 128) border.set(labels[q], (border.get(labels[q]) ?? 0) + 1);
        }
      }
      if (!border.size) continue; // cercada só de transparência
      cx = Math.round(cx / pixels.length); cy = Math.round(cy / pixels.length);
      let target = -1;
      if (tiny || hairOff) {
        // Minúsculas (e cabelo de cor errada): vai para a vizinha de cor mais parecida.
        let bestDist = Infinity;
        for (const cand of border.keys()) {
          const c = localColor(art, labels, w, h, cand, cx, cy, inside, 6 + Math.ceil(Math.sqrt(pixels.length)));
          if (c && dist(color, c) < bestDist) { bestDist = dist(color, c); target = cand; }
        }
      } else if (farFromOwn(label, pixels)) {
        // Média e longe do corpo da própria região (camiseta no rosto, jaqueta no tênis): vai para a
        // vizinha colorida de cor mais parecida.
        let bestDist = Infinity;
        for (const cand of border.keys()) {
          if (!cand) continue;
          const c = localColor(art, labels, w, h, cand, cx, cy, inside, 10);
          if (c && dist(color, c) < bestDist) { bestDist = dist(color, c); target = cand; }
        }
        if (target < 0) target = 0;
      } else {
        // Médias: só se uma única região colorida cerca quase toda a mancha e a cor combina com ela.
        let total = 0, top = 0, topLabel = 0;
        for (const [l, n] of border) { if (!l) continue; total += n; if (n > top) { top = n; topLabel = l; } }
        if (!topLabel || top / total < ENCLOSED) continue;
        const own = regionColor.get(label);
        const near = localColor(art, labels, w, h, topLabel, cx, cy, inside, 10);
        if (!own || !near || dist(color, near) >= dist(color, own) + COLOR_SLACK) continue;
        target = topLabel;
      }
      if (target < 0 || target === label) continue;
      for (const p of pixels) labels[p] = target;
      changed++;
    }
    fixed += changed;
    if (!changed) break;
  }
  return fixed;
}

// Rodado direto: limpa os mapas no lugar.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const filter = process.argv[2] ?? '';
  let total = 0, files = 0;
  for (const mapPath of maps(assets, filter)) {
    const artPath = mapPath.replace(/\.map\.png$/, '.png');
    if (!existsSync(artPath)) continue;
    const art = PNG.sync.read(readFileSync(artPath));
    const map = PNG.sync.read(readFileSync(mapPath));
    if (map.width !== art.width || map.height !== art.height) continue;
    const { width: w, height: h } = art;
    const labels = new Uint8Array(w * h);
    for (let i = 0; i < labels.length; i++) labels[i] = map.data[i * 4];
    const fixed = cleanMap(art.data, labels, w, h);
    if (!fixed) continue;
    const png = new PNG({ width: w, height: h, colorType: 0, inputColorType: 0, bitDepth: 8, inputHasAlpha: false });
    png.data = Buffer.from(labels);
    writeFileSync(mapPath, PNG.sync.write(png, { colorType: 0, inputColorType: 0, inputHasAlpha: false }));
    console.log(`${relative(assets, mapPath)}: ${fixed} manchas corrigidas`);
    total += fixed; files++;
  }
  console.log(`\n${total} manchas corrigidas em ${files} mapas.`);
}
