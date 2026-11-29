// Quadros do personagem agachando para fazer carinho num bicho, a partir das folhas do Codex em
// tools/art-src/character_pet/{m,f}.png (3×2 células de 512 em fundo #FF00FF; a célula 1 é o idle_0).
// Grava apps/web/public/assets/character/{m,f}/care_{0..5}.png, no mesmo enquadramento dos quadros
// parado/andando, e os moldes em fundo verde para tirar o cabelo (tools/room-hair/src/{m,f}_care_tpl.png).
// Depois: mapas de cor (tools/build-color-maps.mjs), carecas e poses de cabeça (tools/room-hair, com
// care_frames.json). Uso: node tools/build-care-frames.mjs
import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';

const SRC = 'tools/art-src/character_pet';
const OUT = 'apps/web/public/assets/character';
const HAIR_SRC = 'tools/room-hair/src';
const CELL = 512;

/** Quanto o pixel é "magenta de fundo": 0 = desenho, 1 = fundo puro. */
const keyness = (r, g, b) => Math.max(0, Math.min(1, (Math.min(r, b) - g - 60) / 100));

const meta = {};
for (const s of ['m', 'f']) {
  const src = PNG.sync.read(fs.readFileSync(path.join(SRC, `${s}.png`)));
  if (src.width !== CELL * 3 || src.height !== CELL * 2) throw new Error(`${s}.png: esperava 1536×1024`);
  const { width: W, height: H, data } = src;
  // Fundo: o magenta ligado à borda e o magenta puro preso entre braço e corpo.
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

  const tpl = new PNG({ width: W, height: H });
  const cells = [];
  for (let c = 0; c < 6; c++) {
    const ox = (c % 3) * CELL, oy = Math.floor(c / 3) * CELL;
    const frame = new PNG({ width: CELL, height: CELL });
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      const i = (oy + y) * W + ox + x, p = i * 4, o = (y * CELL + x) * 4;
      let [r, g, b, a] = [data[p], data[p + 1], data[p + 2], 255];
      if (bg[i]) a = 0;
      else {
        const X = ox + x, Y = oy + y;
        const nearBg = (X > 0 && bg[i - 1]) || (X < W - 1 && bg[i + 1]) || (Y > 0 && bg[i - W]) || (Y < H - 1 && bg[i + W]);
        // Borda misturada com o fundo vira contorno escuro.
        if (nearBg && keyness(r, g, b) > 0.15) [r, g, b] = [0x2a, 0x1d, 0x22];
        // Resto arroxeado do fundo no contorno (escuro, com vermelho e azul bem acima do verde) também.
        else if (r - g > 30 && b - g > 30 && r < 150 && b < 150) [r, g, b] = [0x2a, 0x1d, 0x22];
      }
      frame.data.set(a ? [r, g, b, a] : [0, 0, 0, 0], o);
      tpl.data.set(a ? [r, g, b, 255] : [0, 255, 0, 255], p);
    }
    fs.writeFileSync(path.join(OUT, s, `care_${c}.png`), PNG.sync.write(frame));
    cells.push({ file: `character/${s}/care_${c}.png`, cell: 0, crop: [0, 0, CELL], zoom: 1 });
  }
  fs.writeFileSync(path.join(HAIR_SRC, `${s}_care_tpl.png`), PNG.sync.write(tpl));
  meta[s] = [{ name: `${s}_care`, cells }];
}
fs.writeFileSync(path.join(HAIR_SRC, 'care_frames.json'), JSON.stringify(meta, null, 1) + '\n');
console.log('quadros de carinho gravados; moldes para tirar o cabelo em tools/room-hair/src');
