// Camadas da casa do jogador vista da rua (cidade de cima): o que muda no lote quando a casa cresce.
//   houses_garden.png — a mesma folha de houses.png com o chão de terra de cada lote trocado por jardim.
//     O jardim vem de tools/art-src/city/houses_jardim.png (Codex); as casas e as cercas ficam
//     idênticas às de houses.png, porque só os pixels de terra são substituídos.
//   houses.json — onde fica a chaminé (cozinha) em cada uma das 36 casas, em pixels da folha.
// Uso: node tools/build-city-house-layers.mjs [--debug]
import { PNG } from 'pngjs';
import fs from 'node:fs';

const SRC = 'tools/art-src/city';
const OUT = 'apps/web/public/assets/city';
const CELL = 512;
/** Lotes dentro da quadra, em frações (igual a LOT_RECTS em packages/shared/src/city.ts). */
const LOT_RECTS = [
  [0.074, 0.074, 0.252, 0.403], [0.381, 0.074, 0.252, 0.403], [0.682, 0.074, 0.25, 0.403],
  [0.074, 0.533, 0.252, 0.38], [0.381, 0.533, 0.252, 0.38], [0.682, 0.533, 0.25, 0.38],
];

const read = (f) => PNG.sync.read(fs.readFileSync(f));
const built = read(`${OUT}/houses.png`); // já com os cantos arredondados
const empty = read(`${SRC}/houses_tpl.png`);
const garden = fs.existsSync(`${SRC}/houses_jardim.png`) ? read(`${SRC}/houses_jardim.png`) : null;
const { width, height } = built;
const at = (png, x, y) => { const i = (y * png.width + x) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2]]; };
const isDirt = ([r, g, b]) => r > 215 && g >= 104 && g < 170 && b >= 30 && b < 100;
const isDark = ([r, g, b]) => r + g + b < 150;

/**
 * Terra do lote: pixels cor de terra ligados à borda de dentro da cerca sem atravessar contorno escuro.
 * O telhado também é laranja, mas fica fechado pelo contorno preto da casa.
 */
function dirtMask(lot) {
  const [lx, ly, lw, lh] = lot;
  const mask = new Uint8Array(lw * lh);
  const queue = [];
  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= lw || y >= lh || mask[y * lw + x]) return;
    if (!isDirt(at(built, lx + x, ly + y))) return;
    mask[y * lw + x] = 1;
    queue.push(x, y);
  };
  // Sementes: só a faixa junto à cerca, onde nunca há casa. Dali a terra se espalha até o contorno.
  const RING = 16;
  for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
    if (x < RING || y < RING || x >= lw - RING || y >= lh - RING) push(x, y);
  }
  while (queue.length) {
    const y = queue.pop(), x = queue.pop();
    push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1);
  }
  return mask;
}

const lots = [];
for (let cell = 0; cell < 6; cell++) for (const [fx, fy, fw, fh] of LOT_RECTS) {
  const lot = [(cell % 3) * CELL + Math.round(fx * CELL), Math.floor(cell / 3) * CELL + Math.round(fy * CELL), Math.round(fw * CELL), Math.round(fh * CELL)];
  lots.push({ lot, mask: dirtMask(lot) });
}

// ---------------------------------------------------------------- chaminés
// A casa é o que sobra no miolo do lote depois de tirar a terra e a cerca. A chaminé fica no telhado:
// a um terço da largura da casa a partir da direita, um pouco abaixo do topo naquela coluna.
const chimneys = lots.map(({ lot: [lx, ly, lw, lh], mask }) => {
  const margin = 12;
  const house = (x, y) => x >= margin && x < lw - margin && y >= margin && y < lh - margin && !mask[y * lw + x];
  let minX = lw, maxX = 0;
  const colCount = new Array(lw).fill(0);
  for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) if (house(x, y)) colCount[x]++;
  for (let x = 0; x < lw; x++) if (colCount[x] > 30) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
  const cx = Math.round(minX + (maxX - minX) * 0.7);
  let top = 0;
  // Primeiro trecho contínuo de casa naquela coluna (pula sujeira solta acima do telhado).
  for (let y = margin, run = 0; y < lh - margin; y++) { run = house(cx, y) ? run + 1 : 0; if (run >= 10) { top = y - 9; break; } }
  return [lx + cx, ly + top + 22];
});
fs.writeFileSync(`${OUT}/houses.json`, `${JSON.stringify({ chimneys })}\n`);
console.log('houses.json: 36 chaminés');

// ---------------------------------------------------------------- jardim
if (process.argv.includes('--debug')) {
  const dbg = new PNG({ width, height });
  built.data.copy(dbg.data);
  for (const { lot: [lx, ly, lw, lh], mask } of lots) for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
    if (!mask[y * lw + x]) continue;
    const i = ((ly + y) * width + lx + x) * 4;
    dbg.data[i] = 40; dbg.data[i + 1] = 200; dbg.data[i + 2] = 60;
  }
  for (const [x, y] of chimneys) for (let dy = -12; dy <= 0; dy++) for (let dx = -5; dx <= 5; dx++) {
    const i = ((y + dy) * width + x + dx) * 4;
    dbg.data[i] = 255; dbg.data[i + 1] = 0; dbg.data[i + 2] = 255;
  }
  fs.writeFileSync(`${SRC}/houses_layers_debug.png`, PNG.sync.write(dbg));
  console.log('houses_layers_debug.png');
}
if (!garden) {
  console.warn('sem houses_jardim.png: houses_garden.png não foi gerado');
} else {
  if (garden.width !== width || garden.height !== height) throw new Error('houses_jardim.png precisa ter o tamanho de houses.png');
  const out = new PNG({ width, height });
  built.data.copy(out.data);
  for (const { lot: [lx, ly, lw, lh], mask } of lots) for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
    if (!mask[y * lw + x]) continue;
    const i = ((ly + y) * width + lx + x) * 4;
    out.data[i] = garden.data[i]; out.data[i + 1] = garden.data[i + 1]; out.data[i + 2] = garden.data[i + 2];
  }
  fs.writeFileSync(`${OUT}/houses_garden.png`, PNG.sync.write(out));
  console.log('houses_garden.png');
}
