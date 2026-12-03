// Limpa manchas que sobraram nas folhas de animação do quarto (apps/web/public/assets/room): restos de
// pele, parede ou cabelo fora do corpo, que a troca de cores pinta como pele. Cada mancha tem um
// retângulo (por quadro de 512 px) e um modo:
//   solto  apaga, dentro do retângulo, os pedaços claros que encostam direto no vazio (arte limpa
//          sempre tem contorno escuro na borda; a mancha não tem);
//   fora   apaga tudo o que, dentro do retângulo, é transparente no quadro careca (.bald): a mancha
//          só existe nos cortes de roupa.
// `cortes: true` = só nas variantes geradas (careca e cortes), não no quadro clássico.
//
// As regatas (.tank/.tankshort) passam por tools/clean-cut-seams.mjs, que contorna de tinta a pele
// encostada no vazio; por isso aqui elas partem da versão antes desse contorno (commit BASE) e o
// clean-cut-seams roda de novo no fim.
// Uso: node tools/clean-smears.mjs && node tools/clean-cut-seams.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = 'apps/web/public/assets/room';
const BASE = 'c81865b~1';
const VARIANTS = ['', '.bald', '.tee', '.tank', '.jshort', '.teeshort', '.tankshort'];

const SMEARS = [
  { sheet: 'bed_sleep_m', frames: [4, 5], rect: [185, 175, 340, 201], mode: 'solto' },
  { sheet: 'bed_sleep_f', frames: [4], rect: [190, 175, 280, 201], mode: 'solto' },
  { sheet: 'lamp_switch_m', frames: [2], rect: [320, 160, 362, 195], mode: 'solto', cortes: true },
  { sheet: 'play_m_guitarra', frames: [0], rect: [195, 240, 252, 295], mode: 'fora', cortes: true },
  { sheet: 'play_m_baixo', frames: [1], rect: [195, 230, 252, 292], mode: 'fora', cortes: true },
  { sheet: 'play_f_violao', frames: [0], rect: [225, 228, 285, 257], mode: 'solto' },
  { sheet: 'play_f_bateria', frames: [0], rect: [165, 118, 190, 145], mode: 'solto' },
];

const MAP_FIX = [
  { sheet: 'play_f_violao', frame: 0, pts: [[251, 256]] },
  { sheet: 'play_m_guitarra', frame: 0, pts: [[204, 273]] },
];

const read = (rel) => {
  // Regatas: a versão antes do contorno do clean-cut-seams.
  if (/\.tank(short)?\.(map\.)?png$/.test(rel)) {
    return PNG.sync.read(execFileSync('git', ['show', `${BASE}:${rel}`], { cwd: ROOT, maxBuffer: 1 << 28 }));
  }
  return PNG.sync.read(fs.readFileSync(path.join(ROOT, rel)));
};
function write(rel, png) {
  for (let attempt = 0; ; attempt++) {
    try { fs.writeFileSync(path.join(ROOT, rel), PNG.sync.write(png)); return; } catch (err) {
      if (attempt >= 20) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150);
    }
  }
}

const bySheet = new Map();
for (const s of SMEARS) bySheet.set(s.sheet, [...(bySheet.get(s.sheet) ?? []), s]);

for (const [sheet, smears] of bySheet) {
  const bald = read(`${DIR}/${sheet}.bald.png`);
  for (const v of VARIANTS) {
    const rel = `${DIR}/${sheet}${v}.png`;
    const mapRel = `${DIR}/${sheet}${v}.map.png`;
    if (!fs.existsSync(path.join(ROOT, rel))) continue;
    const img = read(rel), map = read(mapRel);
    const { width: W, data } = img;
    const H = img.height;
    const op = (k) => data[k * 4 + 3] > 0;
    const dark = (k) => op(k) && data[k * 4] + data[k * 4 + 1] + data[k * 4 + 2] < 120;
    const clear = (k) => { data.fill(0, k * 4, k * 4 + 4); map.data[k * 4] = map.data[k * 4 + 1] = map.data[k * 4 + 2] = 0; };
    let n = 0;
    for (const s of smears) {
      if (s.cortes && v === '') continue;
      for (const fr of s.frames) {
        const [x0, y0, x1, y1] = [s.rect[0] + fr * 512, s.rect[1], s.rect[2] + fr * 512, s.rect[3]];
        const inside = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
        if (s.mode === 'fora') {
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const k = y * W + x;
            if (op(k) && !bald.data[k * 4 + 3]) { clear(k); n++; }
          }
          continue;
        }
        // solto: pedaços claros (dentro do retângulo) que encostam no vazio.
        const seen = new Uint8Array(W * H);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const s0 = y * W + x;
          if (seen[s0] || !op(s0) || dark(s0)) continue;
          const part = [s0]; seen[s0] = 1; let touches = false;
          for (let j = 0; j < part.length; j++) {
            const k = part[j], kx = k % W, ky = (k / W) | 0;
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const xx = kx + dx, yy = ky + dy;
              if (!inside(xx, yy)) continue;
              const kk = yy * W + xx;
              if (!op(kk)) touches = true;
              else if (!seen[kk] && !dark(kk)) { seen[kk] = 1; part.push(kk); }
            }
          }
          if (touches) { part.forEach(clear); n += part.length; }
        }
      }
    }
    // Migalhas em volta (15 px além de cada retângulo): pedacinhos de até 12 px soltos no vazio, ou
    // claros e encostados no vazio, que sobram na borda da mancha.
    for (const s of smears) {
      if (s.cortes && v === '') continue;
      for (const fr of s.frames) {
        const [x0, y0, x1, y1] = [s.rect[0] - 15 + fr * 512, s.rect[1] - 15, s.rect[2] + 15 + fr * 512, s.rect[3] + 15];
        // Cada busca marca os pixels com o seu número; esbarrar num pixel do mesmo tipo já visto por
        // outra busca quer dizer que o pedaço é grande (aquela busca parou no limite).
        const seen = new Int32Array(W * H);
        let id = 0;
        for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) for (let x = Math.max(fr * 512, x0); x <= Math.min(fr * 512 + 511, x1); x++) {
          const s0 = y * W + x;
          if (seen[s0] || !op(s0)) continue;
          const light = !dark(s0);
          // Pedaço do mesmo tipo (claro ou escuro), no quadro inteiro, parando em 13 px.
          id++;
          const part = [s0]; seen[s0] = id; let touches = false, alone = true, big = false;
          for (let j = 0; j < part.length && part.length <= 12 && !big; j++) {
            const k = part[j], kx = k % W, ky = (k / W) | 0;
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const xx = kx + dx, yy = ky + dy;
              if (xx < fr * 512 || yy < 0 || xx > fr * 512 + 511 || yy >= H) continue;
              const kk = yy * W + xx;
              if (!op(kk)) { touches = true; continue; }
              if (!dark(kk) === light) {
                if (!seen[kk]) { seen[kk] = id; part.push(kk); } else if (seen[kk] !== id) big = true;
              } else alone = false;
            }
          }
          if (big || part.length > 12) continue;
          if (alone || (light && touches)) { part.forEach(clear); n += part.length; }
        }
      }
    }
    // Pixels soltos marcados como pele no mapa (a cor fica; só deixa de ser recolorida).
    for (const f of MAP_FIX) {
      if (f.sheet !== sheet || (f.variants && !f.variants.includes(v))) continue;
      for (const [x, y] of f.pts) {
        const k = y * W + f.frame * 512 + x;
        if (map.data[k * 4] === 1) { map.data[k * 4] = map.data[k * 4 + 1] = map.data[k * 4 + 2] = 0; n++; }
      }
    }
    if (!n) continue;
    write(rel, img);
    write(mapRel, map);
    console.log(`${sheet}${v}: ${n} px`);
  }
}
