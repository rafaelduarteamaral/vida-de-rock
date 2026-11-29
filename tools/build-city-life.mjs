// Monta a "vida" da cidade a partir das folhas do Codex em tools/art-src/city/life (fundo #FF00FF):
//   nature.png  → nature.png + nature.json: cada planta vira um recorte (árvores primeiro, depois as pequenas)
//   walkers.png → walkers.png (6 colunas × 3 linhas: baixo, direita, cima; 2 pessoas × 3 passos) e birds.png (6 quadros)
// Tira o magenta ligado à borda, reduz com filtro de área e alinha os quadros pelo pé.
// Uso: node tools/build-city-life.mjs
import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';

const SRC = 'tools/art-src/city/life';
const OUT = 'apps/web/public/assets/city';
const SHRINK = 2;

function read(f) {
  const src = PNG.sync.read(fs.readFileSync(path.join(SRC, f)));
  const out = new PNG({ width: src.width, height: src.height });
  src.data.copy(out.data);
  return out;
}

/** Quanto o pixel é "magenta de fundo": 0 = desenho, 1 = fundo puro. */
const keyness = (r, g, b) => Math.max(0, Math.min(1, (Math.min(r, b) - g - 60) / 100));

/** Tira o fundo: só o magenta ligado à borda da imagem; a borda misturada vira contorno escuro. */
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
  // Magenta puro preso dentro do desenho (entre os galhos, atrás da mochila) também é fundo.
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

/** Caixas dos desenhos soltos (componentes conexos com 8 vizinhos), ignorando sujeira pequena. */
function components(png, minArea = 400) {
  const { width: W, height: H, data } = png;
  const seen = new Uint8Array(W * H);
  const boxes = [];
  for (let s = 0; s < W * H; s++) {
    if (seen[s] || data[s * 4 + 3] < 128) continue;
    let x0 = W, x1 = 0, y0 = H, y1 = 0, area = 0;
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop();
      const x = i % W, y = (i - x) / W;
      area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (!seen[j] && data[j * 4 + 3] >= 128) { seen[j] = 1; stack.push(j); }
      }
    }
    if (area >= minArea) boxes.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  return boxes;
}

/** Caixa do desenho dentro de um retângulo da folha. */
function bboxIn(png, rx, ry, rw, rh) {
  let x0 = rw, x1 = -1, y0 = rh, y1 = -1;
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    if (png.data[((ry + y) * png.width + rx + x) * 4 + 3] > 128) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) throw new Error(`célula vazia em ${rx},${ry}`);
  return { x: rx + x0, y: ry + y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Copia a caixa b reduzida SHRINK× (média ponderada pelo alfa) para out, com o canto em (dx0, dy0). */
function blit(png, b, out, dx0, dy0) {
  const w = Math.ceil(b.w / SHRINK), h = Math.ceil(b.h / SHRINK);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, bl = 0, a = 0;
    for (let sy = 0; sy < SHRINK; sy++) for (let sx = 0; sx < SHRINK; sx++) {
      const px = b.x + x * SHRINK + sx, py = b.y + y * SHRINK + sy;
      if (px >= b.x + b.w || py >= b.y + b.h) continue;
      const p = (py * png.width + px) * 4;
      const al = png.data[p + 3];
      r += png.data[p] * al; g += png.data[p + 1] * al; bl += png.data[p + 2] * al; a += al;
    }
    const alpha = Math.round(a / (SHRINK * SHRINK));
    if (alpha < 8) continue;
    const o = ((dy0 + y) * out.width + dx0 + x) * 4;
    out.data[o] = Math.round(r / a); out.data[o + 1] = Math.round(g / a); out.data[o + 2] = Math.round(bl / a); out.data[o + 3] = alpha;
  }
  return { w, h };
}

const save = (png, f) => fs.writeFileSync(path.join(OUT, f), PNG.sync.write(png));

// ---------------------------------------------------------------- plantas
{
  const png = cutMagenta(read('nature.png'));
  // Ordem de leitura: linha de cima (árvores), depois as de baixo; dentro da linha, da esquerda para a direita.
  const boxes = components(png).sort((a, b) => (Math.floor((a.y + a.h) / 256) - Math.floor((b.y + b.h) / 256)) || a.x - b.x);
  const PAD = 2;
  const widths = boxes.map((b) => Math.ceil(b.w / SHRINK) + PAD);
  const out = new PNG({ width: widths.reduce((s, w) => s + w, 0), height: Math.max(...boxes.map((b) => Math.ceil(b.h / SHRINK))) });
  let x = 0;
  const sprites = boxes.map((b, i) => {
    const { w, h } = blit(png, b, out, x, 0);
    const rect = { x, y: 0, w, h, big: b.h > 200 };
    x += widths[i];
    return rect;
  });
  save(out, 'nature.png');
  fs.writeFileSync(path.join(OUT, 'nature.json'), JSON.stringify({ sprites }) + '\n');
  console.log(`nature.png: ${sprites.length} plantas (${sprites.filter((s) => s.big).length} árvores)`);
}

// ---------------------------------------------------------------- pedestres e pássaros
{
  const png = cutMagenta(read('walkers.png'));
  const CELL = 256;
  const cells = (row) => Array.from({ length: 6 }, (_, c) => bboxIn(png, c * CELL, row * CELL, CELL, CELL));
  const people = [0, 1, 2].map(cells);
  const all = people.flat();
  const fw = Math.ceil(Math.max(...all.map((b) => b.w)) / SHRINK) + 2;
  const fh = Math.ceil(Math.max(...all.map((b) => b.h)) / SHRINK) + 2;
  const out = new PNG({ width: fw * 6, height: fh * 3 });
  // Cada quadro fica centrado na largura e com o pé encostado na base.
  people.forEach((row, r) => row.forEach((b, c) => {
    const w = Math.ceil(b.w / SHRINK), h = Math.ceil(b.h / SHRINK);
    blit(png, b, out, c * fw + Math.floor((fw - w) / 2), r * fh + fh - 1 - h);
  }));
  save(out, 'walkers.png');

  const birds = cells(3);
  const bw = Math.ceil(Math.max(...birds.map((b) => b.w)) / SHRINK) + 2;
  const bh = Math.ceil(Math.max(...birds.map((b) => b.h)) / SHRINK) + 2;
  const bout = new PNG({ width: bw * 6, height: bh });
  // O corpo do pássaro fica na mesma altura em todos os quadros: alinha pelo centro da célula, não pela asa.
  birds.forEach((b, c) => {
    const cy = CELL * 3 + CELL / 2 + 16;
    const top = Math.round(bh / 2 - (cy - b.y) / SHRINK);
    blit(png, b, bout, c * bw + Math.floor((bw - Math.ceil(b.w / SHRINK)) / 2), Math.max(0, Math.min(bh - Math.ceil(b.h / SHRINK), top)));
  });
  save(bout, 'birds.png');
  fs.writeFileSync(path.join(OUT, 'life.json'), JSON.stringify({ walker: { w: fw, h: fh }, bird: { w: bw, h: bh } }) + '\n');
  console.log(`walkers.png: quadros de ${fw}×${fh}; birds.png: quadros de ${bw}×${bh}`);
}
