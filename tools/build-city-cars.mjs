// Monta os carros da cidade a partir das folhas do Codex em tools/art-src/city/cars2
// (side.png = indo para a direita, down.png = de frente, up.png = de costas; 3×2 células de 512 em fundo #00FF00).
// Recorta o verde (com despill, zerando os pixels transparentes), reduz com filtro de área e grava um atlas
// de 6 colunas (carros) × 4 linhas (direita, baixo, esquerda = espelho, cima) em apps/web/public/assets/city.
// A pasta cars3 traz os veículos da concessionária (três motos com piloto e três carros), que entram
// como colunas novas, depois dos seis carros iniciais.
// A pasta cars4 traz as seis bicicletas da bicicletaria (a primeira é a de quem começa o jogo).
// Uso: node tools/build-city-cars.mjs
import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';

const SETS = ['tools/art-src/city/cars2', 'tools/art-src/city/cars3', 'tools/art-src/city/cars4'];
const OUT = 'apps/web/public/assets/city';
const CELL = 512;
/** Redução da arte: a folha vem com "pixels" de ~3 px; metade do tamanho ainda sobra para o zoom do mapa. */
const SHRINK = 2;

const read = (dir, f) => {
  const src = PNG.sync.read(fs.readFileSync(path.join(dir, f)));
  if (src.width !== CELL * 3 || src.height !== CELL * 2) throw new Error(`${f}: esperava 1536×1024, veio ${src.width}×${src.height}`);
  return src;
};

/** Quanto o pixel é "verde de fundo": 0 = carro, 1 = fundo puro. */
const keyness = (r, g, b) => Math.max(0, Math.min(1, (g - Math.max(r, b) - 40) / 80));

/** Tira o fundo verde: alfa pelo excesso de verde, despill no que sobra, e só o que está ligado à borda da célula. */
function cutGreen(png, trapped = false) {
  const { width: W, height: H, data } = png;
  const bg = new Uint8Array(W * H);
  // Nas motos o verde aparece preso entre os raios das rodas: ali o verde puro também é fundo.
  if (trapped) for (let i = 0; i < W * H; i++) if (keyness(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) >= 0.7) bg[i] = 1;
  // Fundo = verde ligado à borda de cada célula (verde "preso" dentro do carro não existe: o prompt proíbe).
  for (let c = 0; c < 6; c++) {
    const ox = (c % 3) * CELL;
    const oy = Math.floor(c / 3) * CELL;
    const stack = [];
    const push = (x, y) => {
      const i = y * W + x;
      if (bg[i]) return;
      if (keyness(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) < 0.5) return;
      bg[i] = 1;
      stack.push(x, y);
    };
    for (let k = 0; k < CELL; k++) { push(ox + k, oy); push(ox + k, oy + CELL - 1); push(ox, oy + k); push(ox + CELL - 1, oy + k); }
    while (stack.length) {
      const y = stack.pop();
      const x = stack.pop();
      if (x > ox) push(x - 1, y);
      if (x < ox + CELL - 1) push(x + 1, y);
      if (y > oy) push(x, y - 1);
      if (y < oy + CELL - 1) push(x, y + 1);
    }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const p = i * 4;
    if (bg[i]) { data[p] = data[p + 1] = data[p + 2] = data[p + 3] = 0; continue; }
    const nearBg = (x > 0 && bg[i - 1]) || (x < W - 1 && bg[i + 1]) || (y > 0 && bg[i - W]) || (y < H - 1 && bg[i + W]);
    const k = keyness(data[p], data[p + 1], data[p + 2]);
    if (nearBg && k > 0) {
      // Borda misturada com o fundo: vira o contorno escuro, semitransparente na proporção do verde.
      data[p + 3] = Math.round(255 * (1 - k));
      data[p] = 0x2a; data[p + 1] = 0x1d; data[p + 2] = 0x22;
      if (!data[p + 3]) data[p] = data[p + 1] = data[p + 2] = 0;
    } else {
      // Despill: o verde nunca passa da média de vermelho e azul mais uma folga.
      const cap = Math.max(data[p], data[p + 2]) + 8;
      if (data[p + 1] > cap && k > 0) data[p + 1] = cap;
    }
  }
  return png;
}

function toRgba(src) {
  const out = new PNG({ width: src.width, height: src.height });
  src.data.copy(out.data);
  return out;
}

/** Caixa do carro dentro da célula c (ignora sujeira solta com menos de 3 px na linha/coluna). */
function bbox(png, c) {
  const ox = (c % 3) * CELL;
  const oy = Math.floor(c / 3) * CELL;
  const cols = new Uint16Array(CELL);
  const rows = new Uint16Array(CELL);
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    if (png.data[((oy + y) * png.width + ox + x) * 4 + 3] > 128) { cols[x]++; rows[y]++; }
  }
  const first = (a) => a.findIndex((n) => n >= 3);
  const last = (a) => a.length - 1 - [...a].reverse().findIndex((n) => n >= 3);
  const x0 = first(cols), x1 = last(cols), y0 = first(rows), y1 = last(rows);
  if (x0 < 0 || y0 < 0) throw new Error(`célula ${c + 1} vazia`);
  return { x: ox + x0, y: oy + y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Copia a caixa b reduzida SHRINK× (média ponderada pelo alfa) para out, centrada no quadro (fx, fy, fw, fh). */
function blitShrunk(png, b, out, fx, fy, fw, fh, mirror) {
  const w = Math.ceil(b.w / SHRINK);
  const h = Math.ceil(b.h / SHRINK);
  const dx0 = fx + Math.floor((fw - w) / 2);
  const dy0 = fy + Math.floor((fh - h) / 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, bl = 0, a = 0;
    for (let sy = 0; sy < SHRINK; sy++) for (let sx = 0; sx < SHRINK; sx++) {
      const px = b.x + x * SHRINK + sx;
      const py = b.y + y * SHRINK + sy;
      if (px >= b.x + b.w || py >= b.y + b.h) continue;
      const p = (py * png.width + px) * 4;
      const al = png.data[p + 3];
      r += png.data[p] * al; g += png.data[p + 1] * al; bl += png.data[p + 2] * al; a += al;
    }
    const alpha = Math.round(a / (SHRINK * SHRINK));
    if (alpha < 8) continue; // pixel transparente fica zerado
    const ox = mirror ? w - 1 - x : x;
    const o = ((dy0 + y) * out.width + dx0 + ox) * 4;
    out.data[o] = Math.round(r / a); out.data[o + 1] = Math.round(g / a); out.data[o + 2] = Math.round(bl / a); out.data[o + 3] = alpha;
  }
}

// Linhas do atlas, na ordem dos quartos de volta do ângulo: 0 = direita, 1 = baixo, 2 = esquerda, 3 = cima.
const rowsDef = [['side', false], ['down', false], ['side', true], ['up', false]];
const sets = SETS.filter((dir) => ['side', 'down', 'up'].every((k) => fs.existsSync(path.join(dir, `${k}.png`)))).map((dir, n) => {
  const sheets = Object.fromEntries(['side', 'down', 'up'].map((k) => [k, cutGreen(toRgba(read(dir, `${k}.png`)), n > 0)]));
  const boxes = Object.fromEntries(Object.entries(sheets).map(([k, png]) => [k, Array.from({ length: 6 }, (_, c) => bbox(png, c))]));
  return { sheets, boxes };
});
const all = sets.flatMap((s) => Object.values(s.boxes).flat());
const count = sets.length * 6;
const fw = Math.ceil(Math.max(...all.map((b) => b.w)) / SHRINK) + 2;
const fh = Math.ceil(Math.max(...all.map((b) => b.h)) / SHRINK) + 2;
const out = new PNG({ width: fw * count, height: fh * 4 });
sets.forEach(({ sheets, boxes }, n) => rowsDef.forEach(([k, mirror], row) =>
  boxes[k].forEach((b, c) => blitShrunk(sheets[k], b, out, (n * 6 + c) * fw, row * fh, fw, fh, mirror))));
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'cars.png'), PNG.sync.write(out));
// A escala no mapa vem dos seis carros iniciais; os outros veículos ficam proporcionais a eles.
const sideLen = Math.round(sets[0].boxes.side.reduce((s, b) => s + b.w, 0) / 6 / SHRINK);
fs.writeFileSync(path.join(OUT, 'cars.json'), JSON.stringify({ frameWidth: fw, frameHeight: fh, count, directions: 4, length: sideLen }) + '\n');
console.log(`cars.png: ${count} veículos × 4 direções, quadros de ${fw}×${fh}, comprimento médio ${sideLen}px`);
