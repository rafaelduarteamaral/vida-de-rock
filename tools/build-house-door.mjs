// Porta entre os cômodos da casa, a partir da folha do Codex em tools/art-src/house/door:
// door_tpl.png = seis células iguais do encontro de dois cômodos (384 px do cenário ampliados para 512);
// door.png = as mesmas células com a parede divisória e a porta abrindo (fechada, 30°, 60°, aberta).
// O que mudou em relação ao molde é a porta: vira uma tira de 4 quadros com fundo transparente.
// Grava apps/web/public/assets/house/door.png e door.json (posição em relação à divisa).
// Uso: node tools/build-house-door.mjs
import { PNG } from 'pngjs';
import fs from 'node:fs';

const SRC = 'tools/art-src/house/door';
const OUT = 'apps/web/public/assets/house';
const CELL = 512, REGION = 384, FRAMES = 4;
/** Topo do recorte no cenário (o mesmo das outras folhas do quarto). */
const REGION_Y = 372;

const read = (f) => PNG.sync.read(fs.readFileSync(`${SRC}/${f}`));
const art = read('door.png'), mold = read('door_tpl.png');
const at = (png, x, y) => (y * png.width + x) * 4;

// Máscara do que mudou em cada quadro, já na escala do cenário (vizinho mais próximo).
const masks = [];
let x0 = REGION, x1 = 0, y0 = REGION, y1 = 0;
for (let f = 0; f < FRAMES; f++) {
  const ox = (f % 3) * CELL, oy = Math.floor(f / 3) * CELL;
  const mask = new Uint8Array(REGION * REGION);
  for (let y = 0; y < REGION; y++) for (let x = 0; x < REGION; x++) {
    const sx = ox + Math.floor((x + 0.5) * CELL / REGION), sy = oy + Math.floor((y + 0.5) * CELL / REGION);
    const a = at(art, sx, sy), m = at(mold, sx, sy);
    const diff = Math.max(Math.abs(art.data[a] - mold.data[m]), Math.abs(art.data[a + 1] - mold.data[m + 1]), Math.abs(art.data[a + 2] - mold.data[m + 2]));
    if (diff > 26) mask[y * REGION + x] = 1;
  }
  // Tira pixels isolados (ruído da geração) e fecha furinhos de um pixel dentro da porta.
  const clean = new Uint8Array(mask);
  for (let y = 1; y < REGION - 1; y++) for (let x = 1; x < REGION - 1; x++) {
    const i = y * REGION + x;
    const n = mask[i - 1] + mask[i + 1] + mask[i - REGION] + mask[i + REGION];
    if (mask[i] && n === 0) clean[i] = 0;
    if (!mask[i] && n >= 3) clean[i] = 1;
  }
  // A porta tem a cor do rodapé em alguns trechos, e ali a diferença some: cada linha é preenchida
  // de ponta a ponta, e linhas sem diferença herdam a largura das vizinhas.
  const span = [];
  for (let y = 0; y < REGION; y++) {
    let a = -1, b = -1;
    for (let x = 0; x < REGION; x++) if (clean[y * REGION + x]) { if (a < 0) a = x; b = x; }
    span.push(a < 0 ? null : [a, b]);
  }
  const first = span.findIndex(Boolean), last = span.length - 1 - [...span].reverse().findIndex(Boolean);
  const solid = new Uint8Array(REGION * REGION);
  for (let y = first; y <= last; y++) {
    let a = REGION, b = -1;
    // Olha algumas linhas para cima e para baixo: cobre os trechos em que a diferença sumiu.
    for (let k = -14; k <= 14; k++) {
      const sp = span[y + k];
      if (sp && (Math.abs(k) <= 2 || sp[1] - sp[0] > 6)) { a = Math.min(a, sp[0]); b = Math.max(b, sp[1]); }
    }
    for (let x = a; x <= b; x++) solid[y * REGION + x] = 1;
  }
  for (let y = 0; y < REGION; y++) for (let x = 0; x < REGION; x++) if (solid[y * REGION + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  masks.push(solid);
}
const w = x1 - x0 + 1, h = y1 - y0 + 1;
const out = new PNG({ width: w * FRAMES, height: h });
masks.forEach((mask, f) => {
  const ox = (f % 3) * CELL, oy = Math.floor(f / 3) * CELL;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!mask[(y0 + y) * REGION + x0 + x]) continue;
    const a = at(art, ox + Math.floor((x0 + x + 0.5) * CELL / REGION), oy + Math.floor((y0 + y + 0.5) * CELL / REGION));
    const o = at(out, f * w + x, y);
    out.data[o] = art.data[a]; out.data[o + 1] = art.data[a + 1]; out.data[o + 2] = art.data[a + 2]; out.data[o + 3] = 255;
  }
});
fs.writeFileSync(`${OUT}/door.png`, PNG.sync.write(out));
// dx = X do canto esquerdo em relação à divisa entre os cômodos; y = no cenário.
const meta = { dx: x0 - REGION / 2, y: REGION_Y + y0, w, h, frames: FRAMES };
fs.writeFileSync(`${OUT}/door.json`, JSON.stringify(meta) + '\n');
console.log('door.png', meta);
