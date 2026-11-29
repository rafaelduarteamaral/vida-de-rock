// Gera os mapas de regiões (pele, cabelo, jaqueta, camiseta, calça, calçado) dos quadros detalhados
// do personagem. O jogo usa esses mapas para recolorir a arte conforme as escolhas do criador.
// Uso: node tools/build-color-maps.mjs [--debug <pasta>]
import { PNG } from 'pngjs';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildKeyboard } from './build-keyboard.mjs';
import { buildVocal } from './build-vocal.mjs';
import { originalVocal } from './practice-art.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'apps/web/public/assets');
const debugDir = process.argv.includes('--debug') ? process.argv[process.argv.indexOf('--debug') + 1] : null;

export const NONE = 0, SKIN = 1, HAIR = 2, JACKET = 3, SHIRT = 4, PANTS = 5, SHOES = 6;
/** Pixel de borda (cor misturada com o contorno): a região é decidida depois, pelos vizinhos. */
const EDGE = 7;
const DEBUG_COLORS = [[0, 0, 0], [255, 170, 120], [150, 80, 40], [230, 60, 60], [250, 250, 90], [60, 110, 240], [60, 220, 120]];

function hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = (mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  }
  return [h, s, l];
}

/**
 * Classifica um pixel do personagem pela cor. `yn` é a altura normalizada no corpo em pé:
 * 0 = topo do sprite 512, 1 = base. Em poses deitadas não há altura confiável (yn = null).
 */
export function classify(sex, r, g, b, yn, scene = false) {
  const [h, s, l] = hsl(r, g, b);
  if (l < .14) return NONE; // contorno
  // Em quadros com cenário, descarta o verde do cobertor e os marrons saturados da madeira.
  if (scene && ((h >= 55 && h <= 180 && s >= .1) || (l < .5 && s > .3 && !(h >= 185 && h <= 240)))) return NONE;
  // Sombras bege do travesseiro e do colchão: claras e pouco saturadas (a pele é bem mais saturada).
  if (scene && h >= 12 && h <= 45 && l >= .66 && l < .8 && s < .56) return NONE;
  const skinHue = scene ? 23 : 6;
  // Creme sombreado da camiseta parece pele clara: os vizinhos decidem.
  if (h >= 12 && h <= 42 && l >= .77 && l < .8 && s < .8) return EDGE;
  const warm = h <= 45 || h >= 325;
  if (h >= 185 && h <= 240 && s >= .1 && l < .75) return PANTS;
  const lowBody = yn !== null && yn > .745;
  // Tons quentes e saturados porém escuros são bordas de pele/roupa clara, não cabelo.
  if (h >= 12 && h <= 42 && s >= .3 && l < .42) return lowBody ? SHOES : EDGE;
  if (l >= .8 || (s < .3 && l >= .58)) return lowBody ? SHOES : SHIRT;
  if (sex === 'f') {
    // Pele e jaqueta bege têm o mesmo matiz: a saturação decide, e a faixa do meio fica para os vizinhos.
    if (h >= (scene ? 25 : 6) && h <= 42 && l >= .42) return s >= .85 ? SKIN : s <= .62 ? JACKET : EDGE;
    if (warm && l < .45) return lowBody ? SHOES : HAIR;
  } else {
    if (h >= skinHue && h <= 42 && s >= .4 && l >= .42) return SKIN;
    if (l < .45) {
      if (lowBody) return SHOES;
      const hairTone = (h <= 30 || h >= 358) && s >= .125;
      if (yn !== null && !scene) return yn < .37 ? HAIR : JACKET;
      if (yn !== null) return yn < .37 && hairTone ? HAIR : JACKET;
      return hairTone ? HAIR : JACKET;
    }
  }
  return NONE;
}

/**
 * Limpa o mapa: remove pontos isolados com rótulo diferente dos vizinhos e resolve os pixels de
 * borda (e, se `fill`, os sem rótulo marcados em `fillable`) pelo rótulo mais comum em volta.
 */
function refine(labels, width, height, fillable) {
  const vote = (p, radius, self) => {
    const x0 = p % width, y0 = Math.floor(p / width);
    const counts = new Uint16Array(8);
    let total = 0;
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
      const x = x0 + dx, y = y0 + dy;
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const l = labels[y * width + x];
      if (l === NONE || l === EDGE) continue;
      counts[l]++; total++;
    }
    let best = NONE;
    for (let l = 1; l < 7; l++) if (counts[l] > counts[best] || best === NONE && counts[l] > 0) best = l;
    return { best, share: total ? counts[best] / total : 0, own: self ? counts[self] / (total || 1) : 0 };
  };
  // 1) Pontos isolados: troca quando quase todos os vizinhos são de outra região.
  for (let pass = 0; pass < 2; pass++) {
    const next = labels.slice();
    for (let p = 0; p < labels.length; p++) {
      const l = labels[p];
      if (l === NONE || l === EDGE) continue;
      const v = vote(p, 5, l);
      if (v.best !== l && v.share >= .62 && v.own < .2) next[p] = v.best;
    }
    labels.set(next);
  }
  // 2) Bordas e pixels sem rótulo: assumem a região vizinha mais comum.
  for (let pass = 0; pass < 3; pass++) {
    const next = labels.slice();
    for (let p = 0; p < labels.length; p++) {
      if (labels[p] !== EDGE && !(labels[p] === NONE && fillable && fillable[p])) continue;
      const v = vote(p, 2);
      if (v.best !== NONE) next[p] = v.best;
    }
    labels.set(next);
  }
  for (let p = 0; p < labels.length; p++) if (labels[p] === EDGE) labels[p] = NONE;
  absorbSmallHair(labels, width, height);
}

/** Boca, sobrancelhas e pontinhos escuros marcados como cabelo no meio de outra região passam a ser dela. */
function absorbSmallHair(labels, width, height) {
  const seen = new Uint8Array(labels.length);
  for (let start = 0; start < labels.length; start++) {
    if (labels[start] !== HAIR || seen[start]) continue;
    const comp = [start];
    seen[start] = 1;
    for (let i = 0; i < comp.length; i++) {
      const p = comp[i], x = p % width;
      for (const q of [p - 1, p + 1, p - width, p + width]) {
        if (q < 0 || q >= labels.length || (q === p - 1 && x === 0) || (q === p + 1 && x === width - 1)) continue;
        if (labels[q] === HAIR && !seen[q]) { seen[q] = 1; comp.push(q); }
      }
    }
    if (comp.length >= 350) continue;
    const counts = new Uint32Array(8);
    let total = 0;
    for (const p of comp) {
      const x0 = p % width, y0 = Math.floor(p / width);
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const x = x0 + dx, y = y0 + dy;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const l = labels[y * width + x];
        if (l === NONE || l === HAIR) continue;
        counts[l]++; total++;
      }
    }
    let best = NONE;
    for (let l = 1; l < 7; l++) if (counts[l] > counts[best]) best = l;
    if (best !== NONE && counts[best] / total >= .6) for (const p of comp) labels[p] = best;
  }
}

function writeMap(file, width, height, labels) {
  const png = new PNG({ width, height, colorType: 0, inputColorType: 0, bitDepth: 8, inputHasAlpha: false });
  png.data = Buffer.from(labels);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, PNG.sync.write(png, { colorType: 0, inputColorType: 0, inputHasAlpha: false }));
}

function writeDebug(name, width, height, labels) {
  if (!debugDir) return;
  const png = new PNG({ width, height });
  for (let i = 0; i < labels.length; i++) {
    const c = DEBUG_COLORS[labels[i]];
    png.data.set([c[0], c[1], c[2], labels[i] ? 255 : 60], i * 4);
  }
  mkdirSync(debugDir, { recursive: true });
  writeFileSync(join(debugDir, name), PNG.sync.write(png));
}

let count = 0;
// Quadros soltos (fundo transparente): parado e caminhando.
for (const [set, sex] of [['m', 'm'], ['f', 'f']]) {
  // 'care' = agachando para fazer carinho num bicho (tools/build-care-frames.mjs).
  for (const [anim, n] of [['idle', 4], ['walk', 6], ['care', 6]]) {
    for (let i = 0; i < n; i++) {
      const file = join(assets, `character/${set}/${anim}_${i}.png`);
      const png = PNG.sync.read(readFileSync(file));
      const labels = new Uint8Array(png.width * png.height);
      const fillable = new Uint8Array(labels.length);
      for (let p = 0; p < labels.length; p++) {
        if (png.data[p * 4 + 3] < 128) continue;
        const [r, g, b] = [png.data[p * 4], png.data[p * 4 + 1], png.data[p * 4 + 2]];
        const y = Math.floor(p / png.width);
        labels[p] = classify(sex, r, g, b, y / png.height);
        // Meio-tons entre a cor e o contorno também entram na região vizinha.
        if (labels[p] === NONE && hsl(r, g, b)[2] >= .16) fillable[p] = 1;
      }
      refine(labels, png.width, png.height, fillable);
      writeMap(file.replace(/\.png$/, '.map.png'), png.width, png.height, labels);
      writeDebug(`${set}_${anim}_${i}.png`, png.width, png.height, labels);
      count++;
    }
  }
}

// Folhas de ação (cama e abajur): cada quadro é um recorte do cenário com o personagem desenhado
// por cima. O personagem é isolado comparando o quadro com o cenário vazio.
const room = PNG.sync.read(readFileSync(join(assets, 'room/quarto.png')));
const CELL = 512, REGION = 384;
const isWhite = (r, g, b) => { const [, s, l] = hsl(r, g, b); return l >= .8 || (s < .3 && l >= .58); };

const bin = (r, g, b) => ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
const instruments = PNG.sync.read(readFileSync(join(assets, 'room/instruments.png')));
// As demais folhas foram pintadas sobre a estação antiga; preserve essa referência de fundo.
PNG.bitblt(originalVocal(), instruments, 0, 0, CELL, CELL, 5 * CELL, 0);
const characterColors = {};
const exactCharacterColors = {};
for (const sex of ['m', 'f']) {
  const set = new Set();
  const exact = new Set();
  for (const anim of ['idle_0', 'walk_1', 'walk_4']) {
    const png = PNG.sync.read(readFileSync(join(assets, `character/${sex}/${anim}.png`)));
    for (let i = 0; i < png.data.length; i += 4) {
      if (png.data[i + 3] < 128) continue;
      // Inclui os tons vizinhos: o personagem redesenhado varia um pouco de sombra.
      const [r, g, b] = [png.data[i] >> 4, png.data[i + 1] >> 4, png.data[i + 2] >> 4];
      exact.add((r << 8) | (g << 4) | b);
      for (let dr = -1; dr <= 1; dr++) for (let dg = -1; dg <= 1; dg++) for (let db = -1; db <= 1; db++) {
        const [rr, gg, bb] = [r + dr, g + dg, b + db];
        if (rr >= 0 && gg >= 0 && bb >= 0 && rr < 16 && gg < 16 && bb < 16) set.add((rr << 8) | (gg << 4) | bb);
      }
    }
  }
  characterColors[sex] = set;
  exactCharacterColors[sex] = exact;
}

/**
 * Canto do quarto sem instrumento nenhum (a imagem do quarto já vem com a guitarra pintada):
 * para cada pixel, a cor em que mais quadros de instrumento concordam.
 */
const emptyCorner = Buffer.alloc(CELL * CELL * 3);
for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
  const colors = [];
  for (let i = 0; i < 6; i++) {
    const p = (y * instruments.width + i * CELL + x) * 4;
    colors.push([instruments.data[p], instruments.data[p + 1], instruments.data[p + 2]]);
  }
  let best = colors[5], votes = 0;
  for (const c of colors) {
    const n = colors.filter((o) => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) + Math.abs(o[2] - c[2]) <= 45).length;
    if (n > votes) { votes = n; best = c; }
  }
  // Onde três instrumentos ocupam o mesmo lugar não há maioria: o cenário ali é feito de faixas
  // horizontais (parede, rodapé, piso), então vale a cor da mesma linha numa coluna sempre livre.
  if (votes < 3) {
    const p = (y * instruments.width + 5 * CELL + 328) * 4;
    best = [instruments.data[p], instruments.data[p + 1], instruments.data[p + 2]];
  }
  emptyCorner.set(best, (y * CELL + x) * 3);
}

/** Cores que aparecem no instrumento parado e não fazem parte do personagem. */
function instrumentColors(index, sex) {
  const colors = new Set();
  for (let y = 0; y < CELL; y++) for (let cx = 0; cx < CELL; cx++) {
    const p = (y * instruments.width + index * CELL + cx) * 4, q = (y * CELL + cx) * 3;
    const [r, g, b] = [instruments.data[p], instruments.data[p + 1], instruments.data[p + 2]];
    if (Math.abs(r - emptyCorner[q]) + Math.abs(g - emptyCorner[q + 1]) + Math.abs(b - emptyCorner[q + 2]) <= 45) continue;
    const key = bin(r, g, b);
    if (!characterColors[sex].has(key)) colors.add(key);
  }
  return colors;
}

function buildSheet(name, sex, originX, originY, standing, instrument = -1) {
  const file = join(assets, `room/${name}.png`);
  const png = PNG.sync.read(readFileSync(file));
  const { width, height, data } = png;
  const labels = new Uint8Array(width * height);
  // Quadros de tocar: o fundo de comparação é o quarto já com o instrumento parado, e as cores
  // próprias do instrumento (que não existem no personagem) nunca viram roupa nem pele.
  const base = instrument >= 0 ? instruments : null;
  const foreign = instrument >= 0 ? instrumentColors(instrument, sex) : null;
  const white = new Uint8Array(width * height); // 1 = branco do personagem/roupa de cama alterada, 2 = branco intacto do cenário
  const woodLike = new Uint8Array(width * height); // pixel alterado, descartado por ter cor de madeira (pode ser cabelo)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const cx = x % CELL;
      const sx = originX + Math.floor((cx + .5) * REGION / CELL);
      const sy = originY + Math.floor((y + .5) * REGION / CELL);
      const q = (sy * room.width + sx) * 4;
      const [r, g, b] = [data[p * 4], data[p * 4 + 1], data[p * 4 + 2]];
      const t = base ? (y * base.width + instrument * CELL + cx) * 4 : -1;
      const ref = base ? [base.data[t], base.data[t + 1], base.data[t + 2]] : [room.data[q], room.data[q + 1], room.data[q + 2]];
      const diff = Math.abs(r - ref[0]) + Math.abs(g - ref[1]) + Math.abs(b - ref[2]);
      const woody = () => { const [h, s, l] = hsl(r, g, b); return (h <= 45 || h >= 325) && s > .2 && l >= .14 && l < .5; };
      if (diff <= 45) {
        if (isWhite(r, g, b)) white[p] = 2;
        // Mecha de cabelo da mesma cor da cabeceira atrás: só o crescimento do cabelo decide.
        if (!standing && woody()) woodLike[p] = 1;
        continue;
      }
      // Altura no corpo em pé: só vale quando o personagem está de pé no quadro (abajur).
      const yn = standing ? (((y * REGION / CELL) + originY) - 480) / 256 : null;
      if (foreign && foreign.has(bin(r, g, b))) continue;
      const label = classify(sex, r, g, b, yn, true);
      labels[p] = label;
      if (label === NONE && woody()) woodLike[p] = 1;
      if (!standing && label === SHIRT) white[p] = 1;
      if (!standing && label === EDGE) labels[p] = EDGE;
    }
  }
  if (!standing) resolveBedFrames(labels, white, width, height, sex, data);
  growHair(labels, woodLike, width, height);
  refine(labels, width, height, null);
  keepMainBody(labels, width, height);
  if (!standing) dropThinStrokes(labels, width, height);
  writeMap(file.replace(/\.png$/, '.map.png'), width, height, labels);
  writeDebug(`${name}.png`, width, height, labels);
  count++;
}

/**
 * Mechas castanho-avermelhadas têm a cor da madeira da cama e são descartadas na classificação.
 * Recupera as que estão coladas no cabelo; o contorno preto do cabelo impede de vazar para a cabeceira.
 */
function growHair(labels, candidates, width, height) {
  for (let pass = 0; pass < 10; pass++) {
    const grow = [];
    for (let p = 0; p < labels.length; p++) {
      if (!candidates[p] || labels[p] !== NONE) continue;
      const x = p % width, y = Math.floor(p / width);
      let hair = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const qx = x + dx, qy = y + dy;
        if (qx < 0 || qy < 0 || qx >= width || qy >= height || Math.floor(qx / CELL) !== Math.floor(x / CELL)) continue;
        if (labels[qy * width + qx] === HAIR) hair++;
      }
      if (hair >= 2) grow.push(p);
    }
    if (!grow.length) break;
    for (const p of grow) labels[p] = HAIR;
  }
}

/**
 * Bordas do colchão e do travesseiro às vezes têm a cor da roupa ou da pele: viram traços finos
 * (um pixel da arte) no mapa. Some o pedaço que é fino do começo ao fim, sem parte grossa ligada.
 */
function dropThinStrokes(labels, width, height) {
  const radius = { [SKIN]: 3, [JACKET]: 3, [SHIRT]: 3, [PANTS]: 3, [SHOES]: 3, [HAIR]: 2 };
  const inCell = (x, x0) => Math.floor(x / CELL) === Math.floor(x0 / CELL);
  const eroded = new Uint8Array(labels.length);
  for (let p = 0; p < labels.length; p++) {
    const l = labels[p], r = radius[l];
    if (!r) continue;
    const x0 = p % width, y0 = Math.floor(p / width);
    let ok = true;
    for (let dy = -r; dy <= r && ok; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = x0 + dx, y = y0 + dy;
      if (x < 0 || y < 0 || x >= width || y >= height || !inCell(x, x0) || labels[y * width + x] !== l) { ok = false; break; }
    }
    if (ok) eroded[p] = 1;
  }
  // Reconstrução: mantém a região inteira (com seus detalhes finos) a partir das partes grossas.
  const keep = new Uint8Array(labels.length);
  const stack = [];
  for (let p = 0; p < labels.length; p++) if (eroded[p]) { keep[p] = 1; stack.push(p); }
  while (stack.length) {
    const p = stack.pop(), l = labels[p], x0 = p % width, y0 = Math.floor(p / width);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = x0 + dx, y = y0 + dy;
      if (x < 0 || y < 0 || x >= width || y >= height || !inCell(x, x0)) continue;
      const q = y * width + x;
      if (!keep[q] && labels[q] === l) { keep[q] = 1; stack.push(q); }
    }
  }
  for (let p = 0; p < labels.length; p++) if (labels[p] !== NONE && !keep[p]) labels[p] = NONE;
}


/**
 * Quadros do personagem tocando. O fundo é tudo que parece o quarto (vazio ou com o instrumento
 * parado) e está ligado à borda do quadro; o resto é personagem ou instrumento na mão. O rosto,
 * que tem cor parecida com a parede, fica dentro do contorno e por isso não vira fundo.
 */
function buildPlaySheet(name, sex, index, origin = null) {
  const file = join(assets, `room/${name}.png`);
  const png = PNG.sync.read(readFileSync(file));
  const { width, height, data } = png;
  const labels = new Uint8Array(width * height);
  const white = new Uint8Array(width * height);
  const foreignMask = new Uint8Array(width * height);
  const background = new Uint8Array(width * height); // 1 = parece fundo, 2 = fundo confirmado
  // Com `origin`, o quadro é um recorte simples do quarto (abajur): compara com o próprio cenário.
  const foreign = origin ? new Set() : instrumentColors(index, sex);
  const near3 = (a, b, i, j, limit) => Math.abs(a[i] - b[j]) + Math.abs(a[i + 1] - b[j + 1]) + Math.abs(a[i + 2] - b[j + 2]) <= limit;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = y * width + x, cx = x % CELL;
    // A parede redesenhada onde o instrumento estava muda um pouco de tom: tolerância maior contra o canto vazio.
    if (origin) {
      const sx = origin[0] + Math.floor((cx + .5) * REGION / CELL), sy = origin[1] + Math.floor((y + .5) * REGION / CELL);
      if (near3(data, room.data, p * 4, (sy * room.width + sx) * 4, 45)) background[p] = 1;
    } else if (near3(data, emptyCorner, p * 4, (y * CELL + cx) * 3, 90)
      || near3(data, instruments.data, p * 4, (y * instruments.width + index * CELL + cx) * 4, 45)) background[p] = 1;
  }
  // O preenchimento só passa por áreas largas de fundo (janela 9×9 toda de fundo), para não
  // vazar para dentro do rosto por falhas de um pixel no contorno; depois a borda é recuperada.
  const GAP = 4; // falhas no contorno mais estreitas que 2×GAP+1 pixels não deixam o fundo entrar
  const wide = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const cx = x % CELL;
    let ok = 1;
    for (let dy = -GAP; dy <= GAP && ok; dy++) for (let dx = -GAP; dx <= GAP; dx++) {
      const xx = cx + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= CELL || yy >= height) continue;
      if (!background[yy * width + x + dx]) { ok = 0; break; }
    }
    wide[y * width + x] = ok;
  }
  for (let cell = 0; cell * CELL < width; cell++) {
    const x0 = cell * CELL, x1 = x0 + CELL - 1, stack = [];
    const push = (x, y) => { const p = y * width + x; if (wide[p] === 1) { wide[p] = 2; stack.push(p); } };
    for (let x = x0; x <= x1; x++) { push(x, 0); push(x, height - 1); }
    for (let y = 0; y < height; y++) { push(x0, y); push(x1, y); }
    while (stack.length) {
      const p = stack.pop(), x = p % width, y = Math.floor(p / width);
      if (x > x0) push(x - 1, y);
      if (x < x1) push(x + 1, y);
      if (y > 0) push(x, y - 1);
      if (y < height - 1) push(x, y + 1);
    }
    for (let y = 0; y < height; y++) for (let x = x0; x <= x1; x++) {
      if (wide[y * width + x] !== 2) continue;
      for (let dy = -GAP; dy <= GAP; dy++) for (let dx = -GAP; dx <= GAP; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < x0 || xx > x1 || yy < 0 || yy >= height) continue;
        if (background[yy * width + xx]) background[yy * width + xx] = 2;
      }
    }
  }
  for (let p = 0; p < labels.length; p++) {
    if (background[p] === 2) continue;
    const [r, g, b] = [data[p * 4], data[p * 4 + 1], data[p * 4 + 2]];
    if (foreign.has(bin(r, g, b))) { foreignMask[p] = 1; continue; }
    // No recorte do quarto o personagem está de pé: a altura no corpo ajuda a separar as regiões.
    const yn = origin ? (((Math.floor(p / width) * REGION / CELL) + origin[1]) - 480) / 256 : null;
    labels[p] = classify(sex, r, g, b, yn, true);
    if (!origin && labels[p] === SHIRT) white[p] = 1;
  }
  if (!origin) {
    resolveBedFrames(labels, white, width, height, sex, data, true);
    dropInstrumentParts(labels, foreignMask, width, height);
  }
  refine(labels, width, height, null);
  if (!origin) filterByAnchors(labels, data, width, height, sex, index <= 2);
  keepMainBody(labels, width, height);
  writeMap(file.replace(/\.png$/, '.map.png'), width, height, labels);
  writeDebug(`${name}.png`, width, height, labels);
  count++;
}

/**
 * Quadros de tocar: separa personagem de instrumento região por região. Cada região fechada pelo
 * contorno tem uma cor média; ela só continua sendo pele, cabelo ou roupa se essa cor bater com a
 * da região "âncora" do próprio quadro (rosto, tronco, pernas...). Madeira do violão, corpo do
 * baixo, escudo e suporte têm tons diferentes e ficam de fora.
 */
function filterByAnchors(labels, data, width, height, sex, heldInstrument) {
  let lastShirt = null;
  let lastHair = null;
  // Cores-âncora do primeiro quadro em que cada região foi reconhecida: os seguintes precisam concordar.
  const known = {};
  const LIMIT = { [SKIN]: 24, [HAIR]: 30, [JACKET]: 38, [PANTS]: 26, [SHIRT]: 18 };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (let cell = 0; cell * CELL < width; cell++) {
    const x0 = cell * CELL;
    const seen = new Uint8Array(CELL * height);
    const comps = [];
    for (let y = 0; y < height; y++) for (let x = 0; x < CELL; x++) {
      const start = y * width + x0 + x;
      if (!labels[start] || seen[y * CELL + x]) continue;
      const label = labels[start], pixels = [start];
      seen[y * CELL + x] = 1;
      let r = 0, g = 0, b = 0, sx = 0, sy = 0;
      for (let i = 0; i < pixels.length; i++) {
        const p = pixels[i], px = p % width - x0, py = Math.floor(p / width);
        r += data[p * 4]; g += data[p * 4 + 1]; b += data[p * 4 + 2]; sx += px; sy += py;
        for (const [nx, ny] of [[px - 1, py], [px + 1, py], [px, py - 1], [px, py + 1]]) {
          if (nx < 0 || ny < 0 || nx >= CELL || ny >= height || seen[ny * CELL + nx]) continue;
          const q = ny * width + x0 + nx;
          if (labels[q] === label) { seen[ny * CELL + nx] = 1; pixels.push(q); }
        }
      }
      const n = pixels.length;
      comps.push({ label, pixels, color: [r / n, g / n, b / n], x: sx / n, y: sy / n, n });
    }
    const of = (label) => comps.filter((c) => c.label === label);
    const largest = (list) => list.reduce((best, c) => (!best || c.n > best.n ? c : best), null);
    // Rosto: a maior área de pele na parte de cima do corpo.
    const skins = of(SKIN);
    if (!skins.length) { for (const c of comps) for (const p of c.pixels) labels[p] = NONE; continue; }
    const top = Math.min(...skins.filter((c) => c.n >= 300).map((c) => c.y), Infinity);
    let face = largest(skins.filter((c) => c.y <= top + 45)) ?? largest(skins);
    if (known[SKIN] && dist(face.color, known[SKIN]) > LIMIT[SKIN]) {
      // O rosto escolhido não tem a cor de pele dos outros quadros: pega a maior região que tem.
      const same = skins.filter((c) => dist(c.color, known[SKIN]) <= LIMIT[SKIN]);
      const sameTop = Math.min(...same.filter((c) => c.n >= 150).map((c) => c.y), Infinity);
      face = largest(same.filter((c) => c.y <= sameTop + 45)) ?? largest(same) ?? face;
    }
    const near = (c, dx, dy) => Math.hypot(c.x - (face.x + dx), c.y - (face.y + dy));
    const whites = comps.filter((c) => c.label === SHIRT || c.label === SHOES);
    const chest = whites.filter((c) => near(c, 0, 75) < 85).sort((a, b) => near(a, 0, 75) - near(b, 0, 75))[0] ?? null;
    const anchors = {
      [SKIN]: face,
      // Sem cabelo reconhecido no quadro (masculino: cabelo e casaco escuros), vale o do quadro anterior.
      [HAIR]: largest(of(HAIR).filter((c) => near(c, 0, 0) < 95)) ?? lastHair,
      [JACKET]: largest(of(JACKET)),
      // As pernas ficam bem abaixo do rosto; o corpo azul do baixo fica na altura da cintura.
      [PANTS]: largest(of(PANTS).filter((c) => c.y > face.y + 160)) ?? largest(of(PANTS)),
      // Com a camiseta escondida atrás do instrumento, vale a cor dela vista em outro quadro.
      [SHIRT]: chest ?? lastShirt,
    };
    if (chest) lastShirt = chest;
    if (anchors[HAIR]) lastHair = anchors[HAIR];
    // O casaco é a maior região escura que não é cabelo.
    if (sex === 'm') anchors[JACKET] = largest(of(JACKET).filter((c) => !(near(c, 0, 0) < 80 && c.y < face.y + 25))) ?? anchors[JACKET];
    for (const label of [SKIN, HAIR, JACKET, PANTS, SHIRT]) {
      const anchor = anchors[label];
      if (!known[label]) { if (anchor) known[label] = anchor.color; continue; }
      if (anchor && dist(anchor.color, known[label]) <= LIMIT[label]) continue;
      // Âncora ausente ou de cor estranha neste quadro: usa a região que combina com os quadros anteriores.
      const same = of(label).filter((c) => dist(c.color, known[label]) <= LIMIT[label]);
      anchors[label] = largest(same) ?? { color: known[label], x: face.x, y: face.y, n: 0 };
    }
    const fits = (c, label) => anchors[label] && dist(c.color, anchors[label].color) <= LIMIT[label];
    for (const c of comps) {
      // Masculino: cabelo escuro marcado como casaco, em volta e acima do rosto.
      if (sex === 'm' && c.label === JACKET && near(c, 0, 0) < 80 && c.y < face.y + 25 && anchors[HAIR] && fits(c, HAIR)) {
        for (const p of c.pixels) labels[p] = HAIR;
        continue;
      }
      // Suporte vazio do instrumento: fica parado ao lado, sempre no mesmo lugar do quadro.
      if (heldInstrument && (c.label === JACKET || c.label === HAIR) && c.x > 205 && c.x < 315 && c.y > 285) {
        for (const p of c.pixels) labels[p] = NONE;
        continue;
      }
      // Parede redesenhada no lugar onde o braço do instrumento ficava (acima do suporte): tem cor de pele.
      if (heldInstrument && c !== face && c.label === SKIN && c.x > 225 && c.x < 305 && c.y < 255) {
        for (const p of c.pixels) labels[p] = NONE;
        continue;
      }
      let label = NONE;
      if (c.label === SHIRT || c.label === SHOES) {
        if (fits(c, SHIRT) && c.y < face.y + 150) label = SHIRT;
        else if (c.y > face.y + 170) label = SHOES; // os pés ficam sempre embaixo
      } else if (fits(c, c.label)) label = c.label;
      // Região com rótulo errado mas cor de pele (ex.: mão marcada como cabelo).
      else if (c.label !== PANTS && fits(c, SKIN)) label = SKIN;
      if (label === SHOES && c.label !== SHOES && c.y <= face.y + 170) label = NONE;
      if (label !== c.label) for (const p of c.pixels) labels[p] = label;
    }
  }
}

/** Mantém só o personagem: apaga manchas soltas (pedaços de parede ou de móveis redesenhados) longe do corpo. */
function keepMainBody(labels, width, height) {
  const R = 4;
  for (let cell = 0; cell * CELL < width; cell++) {
    const x0 = cell * CELL;
    const mask = new Uint8Array(CELL * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < CELL; x++) {
      if (!labels[y * width + x0 + x]) continue;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < CELL && yy < height) mask[yy * CELL + xx] = 1;
      }
    }
    const comp = new Int32Array(CELL * height);
    const sizes = [0];
    for (let start = 0; start < mask.length; start++) {
      if (!mask[start] || comp[start]) continue;
      const id = sizes.length, stack = [start];
      comp[start] = id;
      let size = 0;
      while (stack.length) {
        const p = stack.pop(), x = p % CELL, y = Math.floor(p / CELL);
        if (labels[y * width + x0 + x]) size++;
        for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
          if (nx < 0 || ny < 0 || nx >= CELL || ny >= height) continue;
          const q = ny * CELL + nx;
          if (mask[q] && !comp[q]) { comp[q] = id; stack.push(q); }
        }
      }
      sizes.push(size);
    }
    const limit = Math.max(...sizes) * .08;
    for (let y = 0; y < height; y++) for (let x = 0; x < CELL; x++) {
      if (sizes[comp[y * CELL + x]] < limit) labels[y * width + x0 + x] = NONE;
    }
  }
}

/** Partes claras ou azuis do instrumento (escudo, braço, teclas) ficam coladas nas cores próprias dele: não são roupa. */
function dropInstrumentParts(labels, foreignMask, width, height) {
  const seen = new Uint8Array(labels.length);
  for (let start = 0; start < labels.length; start++) {
    const label = labels[start];
    if (seen[start] || (label !== SHIRT && label !== SHOES && label !== PANTS && label !== SKIN)) continue;
    const comp = [start];
    seen[start] = 1;
    for (let i = 0; i < comp.length; i++) {
      const p = comp[i], x = p % width;
      for (const q of [p - 1, p + 1, p - width, p + width]) {
        if (q < 0 || q >= labels.length || (q === p - 1 && x === 0) || (q === p + 1 && x === width - 1)) continue;
        if (labels[q] === label && !seen[q]) { seen[q] = 1; comp.push(q); }
      }
    }
    let own = 0, other = 0;
    for (const p of comp) {
      const x0 = p % width, y0 = Math.floor(p / width);
      for (let dy = -4; dy <= 4; dy += 2) for (let dx = -4; dx <= 4; dx += 2) {
        const x = x0 + dx, y = y0 + dy;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const q = y * width + x;
        if (foreignMask[q]) other++;
        else if (labels[q] !== NONE && labels[q] !== label) own++;
      }
    }
    if (other > own * 1.2 && other > comp.length * .15) for (const p of comp) labels[p] = NONE;
  }
}

/** Nos quadros da cama não há altura confiável: decide por vizinhança o que é camiseta, tênis ou roupa de cama. */
function resolveBedFrames(labels, white, width, height, sex, data, upright = false) {
  const seen = new Uint8Array(width * height);
  const near = (p, radius, test) => {
    const x0 = p % width, y0 = Math.floor(p / width);
    let n = 0;
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
      const x = x0 + dx, y = y0 + dy;
      if (x < 0 || y < 0 || x >= width || y >= height || Math.floor(x / CELL) !== Math.floor(x0 / CELL)) continue;
      if (test(labels[y * width + x])) n++;
    }
    return n;
  };
  for (let start = 0; start < labels.length; start++) {
    if (white[start] !== 1 || seen[start]) continue;
    const comp = [start];
    seen[start] = 1;
    let touchesBedding = false;
    for (let i = 0; i < comp.length; i++) {
      const p = comp[i], x = p % width;
      for (const q of [p - 1, p + 1, p - width, p + width]) {
        if (q < 0 || q >= labels.length) continue;
        if ((q === p - 1 && x === 0) || (q === p + 1 && x === width - 1)) continue;
        if (white[q] === 2) touchesBedding = true;
        if (white[q] === 1 && !seen[q]) { seen[q] = 1; comp.push(q); }
      }
    }
    let label = SHIRT;
    if (touchesBedding || comp.length > 1500) label = NONE;
    else {
      // A camiseta fica cercada pelo casaco (muitos pixels); o tênis só encosta na calça.
      let x0 = width, y0 = height, x1 = 0, y1 = 0;
      for (const p of comp) {
        const x = p % width, y = Math.floor(p / width);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      const cellStart = Math.floor(x0 / CELL) * CELL;
      let jacket = 0, pants = 0;
      for (let y = Math.max(0, y0 - 14); y <= Math.min(height - 1, y1 + 14); y++) {
        for (let x = Math.max(cellStart, x0 - 14); x <= Math.min(cellStart + CELL - 1, x1 + 14); x++) {
          const l = labels[y * width + x];
          if (l === JACKET) jacket++;
          else if (l === PANTS) pants++;
        }
      }
      if (jacket < 300) label = pants > 0 ? SHOES : NONE;
    }
    for (const p of comp) labels[p] = label;
  }
  // Partes escuras do tênis: escuras, coladas no tênis e longe de pele e camiseta.
  const shoeParts = [];
  for (let p = 0; p < labels.length; p++) {
    if (labels[p] !== JACKET && labels[p] !== HAIR) continue;
    if (near(p, 7, (l) => l === SHOES) > 0 && near(p, 12, (l) => l === SKIN || l === SHIRT) === 0) shoeParts.push(p);
  }
  for (const p of shoeParts) labels[p] = SHOES;
  // Rosto: entre as áreas de pele mais densas, a mais alta (mãos e instrumentos ficam abaixo).
  const findFace = (cell) => {
    const spots = [];
    let best = 0;
    for (let y = 0; y < height; y += 2) for (let x = cell * CELL; x < (cell + 1) * CELL; x += 2) {
      if (labels[y * width + x] !== SKIN) continue;
      const density = near(y * width + x, 14, (l) => l === SKIN);
      spots.push([x, y, density]);
      if (density > best) best = density;
    }
    let face = null;
    for (const spot of spots) if (spot[2] >= best * .6 && (!face || spot[1] < face[1] - 30 || (Math.abs(spot[1] - face[1]) <= 30 && spot[2] > face[2]))) face = spot;
    return face;
  };
  for (let cell = 0; cell * CELL < width; cell++) {
    const face = findFace(cell);
    if (!face) continue;
    const [fx, fy] = face;
    if (upright) {
      // Corpo de violão e outras áreas grandes cor de pele bem abaixo do rosto são instrumento.
      const seen = new Set();
      for (let y = 0; y < height; y++) for (let x = cell * CELL; x < (cell + 1) * CELL; x++) {
        const start = y * width + x;
        if (labels[start] !== SKIN || seen.has(start)) continue;
        const comp = [start];
        seen.add(start);
        let sumY = 0;
        for (let i = 0; i < comp.length; i++) {
          const p = comp[i], px = p % width;
          sumY += Math.floor(p / width);
          for (const q of [p - 1, p + 1, p - width, p + width]) {
            if (q < 0 || q >= labels.length || (q === p - 1 && px === 0) || (q === p + 1 && px === width - 1)) continue;
            if (labels[q] === SKIN && !seen.has(q)) { seen.add(q); comp.push(q); }
          }
        }
        if (comp.length > 1300 && sumY / comp.length - fy > 70) for (const p of comp) labels[p] = NONE;
      }
    }
    for (let y = 0; y < height; y++) for (let x = cell * CELL; x < (cell + 1) * CELL; x++) {
      const p = y * width + x;
      if (labels[p] !== HAIR && labels[p] !== JACKET) continue;
      const distance = Math.hypot(x - fx, y - fy);
      if (sex === 'm') {
        // Cabelo e casaco são escuros: de pé, o cabelo fica em volta e acima do rosto e a gola abaixo.
        if (upright) labels[p] = distance <= 88 && y - fy < 30 ? HAIR : JACKET;
        else if (distance > 62) labels[p] = JACKET;
      } else if (upright && labels[p] === HAIR && distance > 105) {
        // Tons escuros longe da cabeça são suporte ou instrumento, não cabelo.
        labels[p] = NONE;
      }
    }
  }
}

for (const [set, sex] of [['m', 'm'], ['f', 'f']]) {
  buildSheet(`bed_sleep_${set}`, sex, 1008, 372, false);
  buildPlaySheet(`lamp_switch_${set}`, sex, -1, [1216, 372]);
  ['guitarra', 'violao', 'baixo', 'bateria'].forEach((name, index) => {
    if (existsSync(join(assets, `room/play_${set}_${name}.png`))) buildPlaySheet(`play_${set}_${name}`, sex, index);
  });
}
buildKeyboard(true, debugDir ? writeDebug : undefined);
buildVocal(true, debugDir ? writeDebug : undefined);
count += 8;
console.log(`${count} mapas gerados`);
