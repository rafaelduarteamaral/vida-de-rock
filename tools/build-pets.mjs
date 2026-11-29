// Monta a arte dos pets a partir das folhas do Codex em tools/art-src/pets (fundo #FF00FF):
//   <pet>.png → assets/pets/<pet>.png: seis quadros lado a lado (parado, parado 2, passo A, passo B,
//               comendo, dormindo), todos com o pé na base do quadro e o bicho centrado
//   emo/<pet>.png → assets/pets/<pet>_emo.png: seis poses de emoção, no mesmo esquema
//   food.png  → assets/pets/food.png: seis ícones de comida de 128×128
// A folha vem em células de 512, no dobro do tamanho do quarto (como o personagem): reduz pela metade.
// Uso: node tools/build-pets.mjs
import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';

const SRC = 'tools/art-src/pets';
const OUT = 'apps/web/public/assets/pets';
const CELL = 512;
const PETS = ['caramelo', 'gato', 'papagaio', 'arara', 'tucano', 'capivara', 'mico', 'jabuti'];
fs.mkdirSync(OUT, { recursive: true });

function read(f) {
  const src = PNG.sync.read(fs.readFileSync(path.join(SRC, f)));
  if (src.width !== CELL * 3 || src.height !== CELL * 2) throw new Error(`${f}: esperava 1536×1024, veio ${src.width}×${src.height}`);
  const out = new PNG({ width: src.width, height: src.height });
  src.data.copy(out.data);
  return out;
}

/** Quanto o pixel é "magenta de fundo": 0 = desenho, 1 = fundo puro. */
const keyness = (r, g, b) => Math.max(0, Math.min(1, (Math.min(r, b) - g - 60) / 100));

/** Tira o magenta (o ligado à borda e o puro preso dentro do desenho); a borda misturada vira contorno escuro. */
function cutMagenta(png) {
  const { width: W, height: H, data } = png;
  const bg = new Uint8Array(W * H);
  const stack = [];
  const push = (x, y) => {
    const i = y * W + x;
    if (bg[i] || keyness(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) < 0.5) return;
    bg[i] = 1;
    stack.push(x, y);
  };
  for (let x = 0; x < W; x++) { push(x, 0); push(x, H - 1); }
  for (let y = 0; y < H; y++) { push(0, y); push(W - 1, y); }
  while (stack.length) {
    const y = stack.pop(), x = stack.pop();
    if (x > 0) push(x - 1, y);
    if (x < W - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < H - 1) push(x, y + 1);
  }
  for (let i = 0; i < W * H; i++) if (keyness(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) >= 0.6) bg[i] = 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, p = i * 4;
    if (bg[i]) { data[p] = data[p + 1] = data[p + 2] = data[p + 3] = 0; continue; }
    const nearBg = (x > 0 && bg[i - 1]) || (x < W - 1 && bg[i + 1]) || (y > 0 && bg[i - W]) || (y < H - 1 && bg[i + W]);
    const k = keyness(data[p], data[p + 1], data[p + 2]);
    if (nearBg && k > 0.15) {
      data[p + 3] = Math.round(255 * (1 - k));
      data[p] = 0x2a; data[p + 1] = 0x1d; data[p + 2] = 0x22;
    }
  }
  return png;
}

/** Caixa do desenho na célula c (ignora sujeira solta com menos de 3 px na linha/coluna). */
function bbox(png, c) {
  const ox = (c % 3) * CELL, oy = Math.floor(c / 3) * CELL;
  const cols = new Uint16Array(CELL), rows = new Uint16Array(CELL);
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    if (png.data[((oy + y) * png.width + ox + x) * 4 + 3] > 128) { cols[x]++; rows[y]++; }
  }
  const first = (a) => a.findIndex((n) => n >= 3);
  const last = (a) => a.length - 1 - [...a].reverse().findIndex((n) => n >= 3);
  const x0 = first(cols), x1 = last(cols), y0 = first(rows), y1 = last(rows);
  if (x0 < 0 || y0 < 0) throw new Error(`célula ${c + 1} vazia`);
  return { x: ox + x0, y: oy + y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Copia a caixa b reduzida `shrink`× (média ponderada pelo alfa) para out, com o canto em (dx0, dy0). */
function blit(png, b, out, dx0, dy0, shrink) {
  const w = Math.ceil(b.w / shrink), h = Math.ceil(b.h / shrink);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, bl = 0, a = 0;
    for (let sy = 0; sy < shrink; sy++) for (let sx = 0; sx < shrink; sx++) {
      const px = b.x + x * shrink + sx, py = b.y + y * shrink + sy;
      if (px >= b.x + b.w || py >= b.y + b.h) continue;
      const p = (py * png.width + px) * 4;
      const al = png.data[p + 3];
      r += png.data[p] * al; g += png.data[p + 1] * al; bl += png.data[p + 2] * al; a += al;
    }
    const alpha = Math.round(a / (shrink * shrink));
    if (alpha < 8) continue;
    const o = ((dy0 + y) * out.width + dx0 + x) * 4;
    out.data[o] = Math.round(r / a); out.data[o + 1] = Math.round(g / a); out.data[o + 2] = Math.round(bl / a); out.data[o + 3] = alpha;
  }
}

const sizes = {};
for (const pet of PETS) {
  if (!fs.existsSync(path.join(SRC, `${pet}.png`))) { console.warn(`pulando ${pet}`); continue; }
  const png = cutMagenta(read(`${pet}.png`));
  const boxes = Array.from({ length: 6 }, (_, c) => bbox(png, c));
  const fw = Math.ceil(Math.max(...boxes.map((b) => b.w)) / 2) + 2;
  const fh = Math.ceil(Math.max(...boxes.map((b) => b.h)) / 2) + 1;
  const out = new PNG({ width: fw * 6, height: fh });
  boxes.forEach((b, c) => {
    const w = Math.ceil(b.w / 2), h = Math.ceil(b.h / 2);
    blit(png, b, out, c * fw + Math.floor((fw - w) / 2), fh - h, 2);
  });
  fs.writeFileSync(path.join(OUT, `${pet}.png`), PNG.sync.write(out));
  sizes[pet] = { w: fw, h: fh };
  console.log(`${pet}: quadros de ${fw}×${fh}`);
}
// Poses de emoção (tools/art-src/pets/emo): carinho A, carinho B, pulo, triste, chorando, pedindo.
for (const pet of PETS) {
  if (!fs.existsSync(path.join(SRC, 'emo', `${pet}.png`))) { console.warn(`sem emoções: ${pet}`); continue; }
  const png = cutMagenta(read(path.join('emo', `${pet}.png`)));
  const boxes = Array.from({ length: 6 }, (_, c) => bbox(png, c));
  const fw = Math.ceil(Math.max(...boxes.map((b) => b.w)) / 2) + 2;
  const fh = Math.ceil(Math.max(...boxes.map((b) => b.h)) / 2) + 1;
  const out = new PNG({ width: fw * 6, height: fh });
  boxes.forEach((b, c) => {
    const w = Math.ceil(b.w / 2), h = Math.ceil(b.h / 2);
    blit(png, b, out, c * fw + Math.floor((fw - w) / 2), fh - h, 2);
  });
  fs.writeFileSync(path.join(OUT, `${pet}_emo.png`), PNG.sync.write(out));
  sizes[`${pet}_emo`] = { w: fw, h: fh };
}
fs.writeFileSync(path.join(OUT, 'pets.json'), JSON.stringify(sizes) + '\n');

if (fs.existsSync(path.join(SRC, 'food.png'))) {
  const png = cutMagenta(read('food.png'));
  const ICON = 128, SHRINK = 3;
  const out = new PNG({ width: ICON * 6, height: ICON });
  for (let c = 0; c < 6; c++) {
    const b = bbox(png, c);
    const w = Math.ceil(b.w / SHRINK), h = Math.ceil(b.h / SHRINK);
    if (w > ICON || h > ICON) throw new Error(`comida ${c + 1} grande demais: ${w}×${h}`);
    blit(png, b, out, c * ICON + Math.floor((ICON - w) / 2), Math.floor((ICON - h) / 2), SHRINK);
  }
  fs.writeFileSync(path.join(OUT, 'food.png'), PNG.sync.write(out));
  console.log('food.png: 6 ícones de 128×128');
}
