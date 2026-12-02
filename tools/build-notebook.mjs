// Gera a arte do notebook do quarto (apps/web/public/assets/house/notebook.png) em pixel art,
// no mesmo traço das peças do quarto: contorno escuro grosso e luz vindo de cima. Ele fica em cima
// do criado-mudo, ao lado do abajur, por isso é pequeno (cabe no espaço livre do tampo).
// Uso: node tools/build-notebook.mjs
import { PNG } from 'pngjs';
import { writeFileSync } from 'node:fs';

const S = 2; // cada pixel do desenho vira 2×2, como as outras peças
const W = 25, H = 17;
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
rect(3, 0, 19, 13, OUT);
rect(4, 1, 17, 11, BODY_D);
rect(4, 1, 17, 1, BODY_L);
rect(5, 2, 15, 9, '#12122a');
// Tela do RockOS: barra roxa, janelas coloridas
rect(5, 2, 15, 1, '#3a2f6b');
px(6, 2, '#ff6b6b'); px(7, 2, '#ffd27f');
rect(6, 4, 5, 3, '#2d6fd0'); rect(6, 4, 5, 1, '#5ea4ff');
rect(12, 4, 7, 2, '#d33c9d');
rect(6, 8, 13, 1, '#ffd27f'); rect(6, 9, 8, 1, '#7ee07e');
px(18, 9, '#ffffff');
// Dobradiça e base com teclado (em perspectiva)
rect(2, 13, 21, 1, OUT);
rect(1, 14, 23, 1, OUT); rect(2, 14, 21, 1, BODY_L);
rect(0, 15, 25, 1, OUT); rect(1, 15, 23, 1, BODY);
for (let i = 0; i < 10; i++) px(3 + i * 2, 15, '#3d4150');
rect(0, 16, 25, 1, OUT);

writeFileSync(new URL('../apps/web/public/assets/house/notebook.png', import.meta.url), PNG.sync.write(png));
console.log('notebook.png', W * S, 'x', H * S);
