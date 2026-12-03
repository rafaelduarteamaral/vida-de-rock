// Tira a costura azulada dos cortes de regata (.tank e .tankshort, gerados por tools/room-clothes):
// o desenho do Codex deixou uma linha de 1 px cinza-azulada entre o contorno escuro e a pele/regata.
// Como o mapa de cores marca esses pixels como pele ou camiseta, a troca de cores os pinta de um tom
// estranho e o braço e o tronco ficam serrilhados no jogo. Aqui eles viram contorno (tinta escura e
// região "nenhuma" no mapa), como no quadro clássico. Pele e camiseta nunca são azuladas na arte base.
//
// Uso: node tools/clean-cut-seams.mjs   (idempotente: rodar de novo não muda nada)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIRS = ['apps/web/public/assets/character/m', 'apps/web/public/assets/character/f', 'apps/web/public/assets/room'];
const CUTS = /\.(tank|tankshort)\.png$/;
const SKIN = 1, SHIRT = 4;

/** Grava com nova tentativa: no Windows o servidor de desenvolvimento às vezes segura o arquivo um instante. */
function write(file, png) {
  for (let attempt = 0; ; attempt++) {
    try { fs.writeFileSync(file, PNG.sync.write(png)); return; } catch (err) {
      if (attempt >= 20) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150);
    }
  }
}

let files = 0, total = 0;
for (const dir of DIRS) {
  for (const name of fs.readdirSync(path.join(ROOT, dir))) {
    if (!CUTS.test(name)) continue;
    const file = path.join(ROOT, dir, name);
    const mapFile = file.replace(/\.png$/, '.map.png');
    if (!fs.existsSync(mapFile)) continue;
    const img = PNG.sync.read(fs.readFileSync(file));
    const map = PNG.sync.read(fs.readFileSync(mapFile));
    const { width: W, height: H, data } = img;
    const N = W * H;
    const label = (k) => map.data[k * 4];
    const dark = (k) => data[k * 4 + 3] > 0 && data[k * 4] + data[k * 4 + 1] + data[k * 4 + 2] < 120;
    // Tinta do contorno desta arte: a cor escura mais comum.
    const inks = new Map();
    for (let k = 0; k < N; k++) if (dark(k) && data[k * 4 + 3] === 255) {
      const key = (data[k * 4] << 16) | (data[k * 4 + 1] << 8) | data[k * 4 + 2];
      inks.set(key, (inks.get(key) ?? 0) + 1);
    }
    const ink = [...inks].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0x130e0b;
    let n = 0;
    for (let k = 0; k < N; k++) {
      const i = k * 4;
      if (!data[i + 3]) continue;
      const L = label(k);
      if (L !== SKIN && L !== SHIRT) continue;
      const [r, , b] = [data[i], data[i + 1], data[i + 2]];
      if (b <= r + 8) continue;
      // Só a costura: encostada no contorno ou na borda (vizinho escuro ou vazio).
      const x = k % W, y = (k / W) | 0;
      let edge = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) { edge = true; break; }
        const kk = yy * W + xx;
        if (!data[kk * 4 + 3] || dark(kk)) { edge = true; break; }
      }
      if (!edge) continue;
      data[i] = ink >> 16; data[i + 1] = (ink >> 8) & 255; data[i + 2] = ink & 255; data[i + 3] = 255;
      map.data[i] = map.data[i + 1] = map.data[i + 2] = 0;
      n++;
    }
    // Contorno falhado: pele ou regata encostando direto no vazio (no quadro clássico a borda é sempre
    // tinta). Pixel quase transparente some; o resto vira tinta.
    for (let k = 0; k < N; k++) {
      const i = k * 4;
      if (!data[i + 3] || dark(k)) continue;
      const L = label(k);
      if (L !== SKIN && L !== SHIRT) continue;
      const x = k % W, y = (k / W) | 0;
      let border = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H || !data[(yy * W + xx) * 4 + 3]) { border = true; break; }
      }
      if (!border) continue;
      if (data[i + 3] < 128) data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0;
      else { data[i] = ink >> 16; data[i + 1] = (ink >> 8) & 255; data[i + 2] = ink & 255; data[i + 3] = 255; }
      map.data[i] = map.data[i + 1] = map.data[i + 2] = 0;
      n++;
    }
    if (!n) continue;
    write(file, img);
    write(mapFile, map);
    files++; total += n;
    console.log(`${dir.split('/').pop()}/${name}: ${n} px`);
  }
}
console.log(`${files} arquivos, ${total} pixels de costura viraram contorno.`);
