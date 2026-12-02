// Checa os mapas de regiões (.map.png) que o jogo usa para recolorir o personagem.
// Para cada folha gera uma imagem de "teste de estresse": a arte original em cima e, embaixo,
// a mesma arte com cada região pintada de uma cor berrante. Qualquer coisa que não seja o
// personagem (instrumento, móvel, parede) e aparecer colorida está com a cor bugada.
// Também conta os pontinhos soltos (manchas de poucos pixels), que viram sujeira na tela.
// Uso: node tools/check-color-maps.mjs <pasta de saída> [filtro no nome do arquivo]
import { PNG } from 'pngjs';
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'apps/web/public/assets');
const [outDir, filter = ''] = process.argv.slice(2);
if (!outDir) { console.error('Uso: node tools/check-color-maps.mjs <pasta de saída> [filtro]'); process.exit(1); }
mkdirSync(outDir, { recursive: true });

const NAMES = ['', 'pele', 'cabelo', 'jaqueta', 'camiseta', 'calça', 'calçado'];
// Cores berrantes, bem diferentes de qualquer cor da arte.
const STRESS = [null, [255, 0, 255], [0, 255, 255], [255, 40, 40], [255, 255, 0], [0, 90, 255], [0, 255, 0]];
const SPECK = 12; // manchas com menos pixels que isso contam como pontinho solto

function* maps(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* maps(path);
    else if (entry.name.endsWith('.map.png') && path.includes(filter)) yield path;
  }
}

/** Manchas pequenas: componentes conexos (4 vizinhos) de uma mesma região com menos de SPECK pixels. */
function specks(labels, w, h) {
  const seen = new Uint8Array(labels.length);
  const found = [];
  const stack = [];
  for (let i = 0; i < labels.length; i++) {
    if (!labels[i] || seen[i]) continue;
    const label = labels[i], pixels = [];
    stack.push(i); seen[i] = 1;
    while (stack.length) {
      const p = stack.pop(); pixels.push(p);
      const x = p % w, y = (p - x) / w;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && !seen[q] && labels[q] === label) { seen[q] = 1; stack.push(q); }
      }
    }
    if (pixels.length < SPECK) found.push({ label, pixels });
  }
  return found;
}

let total = 0;
for (const mapPath of maps(assets)) {
  const artPath = mapPath.replace(/\.map\.png$/, '.png');
  if (!existsSync(artPath)) continue;
  const art = PNG.sync.read(readFileSync(artPath));
  const map = PNG.sync.read(readFileSync(mapPath));
  const { width: w, height: h } = art;
  if (map.width !== w || map.height !== h) {
    console.log(`ERRO ${relative(assets, mapPath)}: mapa ${map.width}x${map.height}, arte ${w}x${h}`);
    total++;
    continue;
  }
  const labels = new Uint8Array(w * h);
  for (let i = 0; i < labels.length; i++) labels[i] = map.data[i * 4];

  const out = new PNG({ width: w, height: h * 2 });
  const counts = new Array(7).fill(0);
  for (let i = 0; i < labels.length; i++) {
    const [r, g, b, a] = art.data.subarray(i * 4, i * 4 + 4);
    out.data.set([r, g, b, a], i * 4);
    const label = labels[i];
    counts[label]++;
    const c = STRESS[label];
    if (c && a) {
      const shade = Math.min(1.25, (r * .299 + g * .587 + b * .114) / 170);
      out.data.set([Math.min(255, c[0] * shade), Math.min(255, c[1] * shade), Math.min(255, c[2] * shade), 255], (labels.length + i) * 4);
    } else {
      // Fora das regiões: arte em cinza, para a cor berrante saltar aos olhos.
      const l = (r * .299 + g * .587 + b * .114) * .55;
      out.data.set([l, l, l, a], (labels.length + i) * 4);
    }
  }
  const dots = specks(labels, w, h);
  // Marca os pontinhos soltos com um quadrado branco em volta, na metade de baixo.
  for (const { pixels } of dots) {
    const xs = pixels.map((p) => p % w), ys = pixels.map((p) => Math.floor(p / w));
    const [x0, x1, y0, y1] = [Math.min(...xs) - 3, Math.max(...xs) + 3, Math.min(...ys) - 3, Math.max(...ys) + 3];
    for (let x = x0; x <= x1; x++) for (const y of [y0, y1]) if (x >= 0 && x < w && y >= 0 && y < h) out.data.set([255, 255, 255, 255], ((h + y) * w + x) * 4);
    for (let y = y0; y <= y1; y++) for (const x of [x0, x1]) if (x >= 0 && x < w && y >= 0 && y < h) out.data.set([255, 255, 255, 255], ((h + y) * w + x) * 4);
  }
  // Separadores de pasta viram "__" (no Windows o separador é "\").
  const name = relative(assets, artPath).replace(/[\\/]/g, '__');
  writeFileSync(join(outDir, name), PNG.sync.write(out));
  const regions = counts.map((n, i) => (i && n ? `${NAMES[i]} ${n}` : '')).filter(Boolean).join(', ');
  console.log(`${dots.length ? 'ATENÇÃO' : 'ok'} ${relative(assets, mapPath)}: ${dots.length} pontinhos soltos | ${regions} -> ${join(outDir, name)}`);
  total += dots.length;
}
console.log(total ? `\n${total} problemas encontrados.` : '\nNenhum pontinho solto. Ainda confira as imagens: cor berrante fora do personagem é bug.');
