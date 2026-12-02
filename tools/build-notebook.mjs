// Gera a arte do notebook do quarto (apps/web/public/assets/house/notebook.png) em pixel art,
// no mesmo traço das peças do quarto: contorno escuro grosso e luz vindo de cima.
// Uso: node tools/build-notebook.mjs
import { PNG } from 'pngjs';
import { writeFileSync } from 'node:fs';

const S = 2; // cada pixel do desenho vira 2×2
const W = 58, H = 38;
const png = new PNG({ width: W * S, height: H * S });
const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
function px(x, y, c) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const [r, g, b] = hex(c);
  for (let dy = 0; dy < S; dy++) for (let dx = 0; dx < S; dx++) {
    const i = ((y * S + dy) * W * S + (x * S + dx)) * 4;
    png.data[i] = r; png.data[i + 1] = g; png.data[i + 2] = b; png.data[i + 3] = 255;
  }
}
const rect = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, c); };

const OUT = '#2a1c21', BODY = '#8b8f9e', BODY_L = '#b9bdc9', BODY_D = '#5f6372';
// Tampa (tela)
rect(9, 0, 40, 28, OUT);
rect(10, 1, 38, 26, BODY_D);
rect(10, 1, 38, 1, BODY_L);
rect(12, 3, 34, 21, '#12122a');
// Conteúdo da tela: "RockOS" com janelas coloridas e brilho
rect(12, 3, 34, 3, '#3a2f6b');
for (const [x, c] of [[13, '#ff6b6b'], [15, '#ffd27f'], [17, '#7ee07e']]) px(x, 4, c);
rect(14, 8, 12, 7, '#2d6fd0'); rect(14, 8, 12, 2, '#5ea4ff');
rect(28, 8, 16, 4, '#d33c9d'); rect(28, 13, 16, 2, '#7a3fbf');
rect(14, 17, 30, 2, '#ffd27f'); rect(14, 20, 20, 2, '#7ee07e');
for (let i = 0; i < 6; i++) px(40 + (i % 3), 18 + Math.floor(i / 3) * 2, '#ffffff');
// reflexo diagonal
for (let i = 0; i < 8; i++) px(36 + i, 3 + i, '#2a2a48');
px(28, 25, '#7ee07e'); // led da webcam embaixo
// Dobradiça
rect(8, 28, 42, 2, OUT);
// Base com teclado (trapézio em perspectiva)
for (let j = 0; j < 7; j++) {
  const inset = 6 - j;
  rect(2 + inset, 30 + j, 54 - inset * 2, 1, OUT);
  rect(3 + inset, 30 + j, 52 - inset * 2, 1, j < 5 ? BODY : BODY_D);
}
rect(1, 37, 56, 1, OUT);
// Teclas
for (let j = 0; j < 3; j++) for (let i = 0; i < 18; i++) px(11 + i * 2 - j, 31 + j, '#3d4150');
rect(24, 35, 10, 1, '#6d7180'); // touchpad
rect(3, 30, 52, 1, BODY_L);
// Adesivo de guitarra na tampa (canto) — charme do RockVita
px(44, 26, '#ffd27f'); px(45, 25, '#ffd27f');

writeFileSync(new URL('../apps/web/public/assets/house/notebook.png', import.meta.url), PNG.sync.write(png));
console.log('notebook.png', W * S, 'x', H * S);
