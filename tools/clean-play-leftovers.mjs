// Tira as sobras de cenário das folhas de tocar (play_*.png) que o recorte de build-room-pieces.py deixou.
//
// O mapa de regiões marcou alguns pedaços de parede como pele (a pele tem quase a cor da parede), e o
// recorte confia no mapa: ficaram faixas de parede entre o queixo e a cabeça do instrumento, borda
// alaranjada colada no contorno do cabelo e pontinhos em volta do braço do instrumento.
//
// A pele do rosto também pode ter a cor exata da parede, então nada aqui "inunda" o desenho:
// - faixas: só dentro da área entre o queixo e a cabeça do instrumento (FAIXA), o que bate com o
//   quarto vazio e encosta no transparente;
// - borda: só os pixels com cor de parede que encostam no transparente E no contorno escuro (por fora
//   do contorno), em até 2 passadas;
// - pontinhos: ilhas soltas com menos de MIN_ISLAND px;
// - riscos de 1 px que sobram na FAIXA, colados no corpo.
// O .map.png perde os mesmos pixels.
//
// Uso: node tools/clean-play-leftovers.mjs [--preview <pasta>] [instrumento ...]
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const ROOM = 'apps/web/public/assets/room';
const REGION = [568, 372, 384, 384]; // INSTRUMENT_REGION de build-room-pieces.py
const CELL = 512;
const TOL = 14;
const MIN_ISLAND = 40;
/** Área (na célula de 512) entre o queixo e a cabeça do instrumento: x0, y0, x1, y1. */
const FAIXA = [200, 232, 262, 300];

let args = process.argv.slice(2);
let preview = null;
if (args[0] === '--preview') { preview = args[1]; args = args.slice(2); }
// Bateria, teclado e vocal ficam de fora: na bateria a regra pega a baqueta e a mão; no teclado e no
// vocal o cenário foi redesenhado e não bate com o quarto vazio.
const instruments = args.length ? args : ['guitarra', 'violao', 'baixo'];

const vazio = PNG.sync.read(fs.readFileSync(`${ROOM}/quarto_vazio.png`));
const empty = new Int16Array(CELL * CELL * 3);
for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
  const sx = REGION[0] + Math.floor((x * REGION[2]) / CELL), sy = REGION[1] + Math.floor((y * REGION[3]) / CELL);
  const si = (sy * vazio.width + sx) * 4;
  for (let c = 0; c < 3; c++) empty[(y * CELL + x) * 3 + c] = vazio.data[si + c];
}

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const N8 = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]];

function* components(mask, nb) {
  const seen = new Uint8Array(mask.length);
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p] || seen[p]) continue;
    seen[p] = 1;
    const comp = [p];
    for (let k = 0; k < comp.length; k++) {
      const c = comp[k], x = c % CELL, y = (c - x) / CELL;
      for (const [dx, dy] of nb) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= CELL || ny >= CELL) continue;
        const q = ny * CELL + nx;
        if (mask[q] && !seen[q]) { seen[q] = 1; comp.push(q); }
      }
    }
    yield comp;
  }
}

function cleanCell(png, c0) {
  const W = png.width, d = png.data;
  const idx = (p) => (((p / CELL) | 0) * W + c0 + (p % CELL)) * 4;
  const n = CELL * CELL;
  const opaque = new Uint8Array(n), same = new Uint8Array(n), dark = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    const i = idx(p);
    opaque[p] = d[i + 3] > 24 ? 1 : 0;
    if (!opaque[p]) continue;
    let diff = 0;
    for (let c = 0; c < 3; c++) diff = Math.max(diff, Math.abs(d[i + c] - empty[p * 3 + c]));
    same[p] = diff <= TOL ? 1 : 0;
    dark[p] = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2] < 60 ? 1 : 0;
  }
  const kill = new Uint8Array(n);
  const alive = (p) => opaque[p] === 1 && !kill[p];
  const touches = (p, test) => {
    const x = p % CELL, y = (p - x) / CELL;
    for (const [dx, dy] of N8) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= CELL || ny >= CELL) { if (test(-1)) return true; continue; }
      if (test(ny * CELL + nx)) return true;
    }
    return false;
  };
  const clear = (q) => q < 0 || !alive(q);
  const inFaixa = (x, y) => x >= FAIXA[0] && x < FAIXA[2] && y >= FAIXA[1] && y < FAIXA[3];
  // 1) Faixas de parede: só dentro da FAIXA (o crescimento não sai dela).
  const faixaMask = new Uint8Array(n);
  for (let p = 0; p < n; p++) { const x = p % CELL, y = (p - x) / CELL; faixaMask[p] = same[p] && inFaixa(x, y) ? 1 : 0; }
  for (const comp of components(faixaMask, N4)) if (comp.some((p) => touches(p, clear))) for (const p of comp) kill[p] = 1;
  // 2) Borda por fora do contorno: cor de parede, encosta no transparente e no contorno escuro.
  for (let pass = 0; pass < 2; pass++) {
    const now = [];
    for (let p = 0; p < n; p++) {
      if (alive(p) && same[p] && !dark[p] && touches(p, clear) && touches(p, (q) => q >= 0 && alive(q) && dark[q] === 1)) now.push(p);
    }
    for (const p of now) kill[p] = 1;
  }
  // 3) Ilhas soltas.
  const keep = new Uint8Array(n);
  for (let p = 0; p < n; p++) keep[p] = alive(p) ? 1 : 0;
  for (const comp of components(keep, N8)) if (comp.length < MIN_ISLAND) for (const p of comp) kill[p] = 1;
  // 4) Riscos horizontais de 1 px que sobraram na FAIXA (sem vizinho em cima nem embaixo).
  for (let pass = 0; pass < 3; pass++) {
    const now = [];
    for (let p = 0; p < n; p++) {
      const x = p % CELL, y = (p - x) / CELL;
      if (!alive(p) || !inFaixa(x, y)) continue;
      const up = y > 0 && alive(p - CELL), down = y < CELL - 1 && alive(p + CELL);
      if (!up && !down) now.push(p);
    }
    for (const p of now) kill[p] = 1;
  }
  return { kill, idx };
}

let total = 0;
for (const inst of instruments) for (const s of ['m', 'f']) for (const bald of ['', '.bald']) {
  const file = `${ROOM}/play_${s}_${inst}${bald}.png`;
  if (!fs.existsSync(file)) continue;
  const png = PNG.sync.read(fs.readFileSync(file));
  const mapFile = file.replace(/\.png$/, '.map.png');
  const map = fs.existsSync(mapFile) ? PNG.sync.read(fs.readFileSync(mapFile)) : null;
  let count = 0;
  for (let c0 = 0; c0 + CELL <= png.width; c0 += CELL) {
    const { kill, idx } = cleanCell(png, c0);
    for (let p = 0; p < kill.length; p++) {
      if (!kill[p]) continue;
      count++;
      const i = idx(p);
      if (preview) { png.data[i] = 255; png.data[i + 1] = 0; png.data[i + 2] = 255; png.data[i + 3] = 255; }
      else { png.data[i + 3] = 0; if (map && map.width === png.width) map.data.fill(0, i, i + 4); }
    }
  }
  total += count;
  if (preview) {
    fs.mkdirSync(preview, { recursive: true });
    fs.writeFileSync(path.join(preview, path.basename(file)), PNG.sync.write(png));
  } else {
    fs.writeFileSync(file, PNG.sync.write(png));
    if (map) fs.writeFileSync(mapFile, PNG.sync.write(map));
  }
  console.log(`${path.basename(file)}: ${count} pixels`);
}
console.log('total', total);
