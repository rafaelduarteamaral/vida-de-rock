// Moldes para o Codex desenhar os gestos entre jogadores (acenar, abraçar, dançar) a partir da arte
// original: folha 1536×1024 (3×2 células de 512) em magenta puro, com o idle_0 do personagem na
// célula 1, igual a tools/art-src/character_pet. Uso: node tools/art-src/character_gestures/make-templates.mjs
import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'tools/art-src/character_gestures';
const CELL = 512;
for (const s of ['m', 'f']) {
  const idle = PNG.sync.read(fs.readFileSync(`apps/web/public/assets/character/${s}/idle_0.png`));
  if (idle.width !== CELL || idle.height !== CELL) throw new Error(`${s}/idle_0.png: esperava 512×512`);
  const sheet = new PNG({ width: CELL * 3, height: CELL * 2 });
  for (let i = 0; i < sheet.width * sheet.height; i++) sheet.data.set([255, 0, 255, 255], i * 4);
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    const p = (y * CELL + x) * 4, o = (y * sheet.width + x) * 4;
    const a = idle.data[p + 3] / 255;
    if (!a) continue;
    // Bordas semitransparentes misturadas no magenta (o recorte depois trata como contorno).
    for (let c = 0; c < 3; c++) sheet.data[o + c] = Math.round(idle.data[p + c] * a + sheet.data[o + c] * (1 - a));
  }
  fs.writeFileSync(path.join(DIR, `${s}_tpl.png`), PNG.sync.write(sheet));
  console.log(`${s}_tpl.png`);
}
