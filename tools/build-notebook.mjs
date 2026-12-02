// Gera a arte do notebook do quarto (apps/web/public/assets/house/notebook.png) em pixel art,
// no mesmo traço das peças do quarto: contorno escuro grosso, luz vindo de cima e sombra embaixo.
// Ele fica no tampo do criado-mudo, à direita do abajur, com o RockOS aceso na tela.
// Uso: node tools/build-notebook.mjs
import { PNG } from 'pngjs';
import { writeFileSync } from 'node:fs';

const S = 2; // cada pixel do desenho vira 2×2, como as outras peças
const W = 29, H = 20;
const png = new PNG({ width: W * S, height: H * S });
const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16), c.length > 7 ? parseInt(c.slice(7, 9), 16) : 255];
function px(x, y, c) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const [r, g, b, a] = hex(c);
  for (let dy = 0; dy < S; dy++) for (let dx = 0; dx < S; dx++) {
    const i = ((y * S + dy) * W * S + (x * S + dx)) * 4;
    png.data[i] = r; png.data[i + 1] = g; png.data[i + 2] = b; png.data[i + 3] = a;
  }
}
const rect = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, c); };

const OUT = '#231820';
const LID = '#4b4f5e', LID_L = '#7a7f92', LID_D = '#33363f';
const BASE = '#9ea3b3', BASE_L = '#c9cdd8', BASE_D = '#6b6f7f';

// Sombra no tampo da mesinha (meio transparente).
rect(2, 19, 26, 1, '#00000055');
// Tampa (tela) levemente inclinada: contorno, aro e tela.
rect(4, 0, 21, 15, OUT);
rect(5, 1, 19, 13, LID);
rect(5, 1, 19, 1, LID_L);
rect(23, 1, 1, 13, LID_D);
px(14, 1, '#1a1a22'); // câmera
// Tela do RockOS: papel de parede, barra, anel de nível e blocos coloridos.
rect(6, 2, 17, 11, '#1a1530');
rect(6, 2, 17, 1, '#2a2252');
px(7, 2, '#ff4fa8'); px(21, 2, '#e9e4ff');
rect(6, 3, 2, 10, '#262043'); // dock
px(6, 4, '#4f8cff'); px(6, 6, '#ff4fa8'); px(6, 8, '#f2a33a'); px(6, 10, '#2fbf71');
rect(9, 4, 9, 3, '#3a2f6b'); rect(9, 4, 6, 1, '#ffffff'); rect(9, 5, 4, 1, '#9fd0ff'); // destaque
px(19, 4, '#5ddafa'); px(20, 4, '#5ddafa'); px(21, 5, '#5ddafa'); px(19, 6, '#5ddafa'); px(20, 6, '#ffffff33'); // anel
rect(9, 8, 3, 2, '#a9db62'); rect(13, 8, 3, 2, '#ffdc63'); rect(17, 8, 2, 2, '#fff279'); rect(20, 8, 2, 2, '#ff7771');
rect(9, 11, 6, 1, '#ff9adb'); rect(16, 11, 6, 1, '#7ee07e');
// Reflexo na tela.
px(18, 3, '#ffffff22'); px(19, 3, '#ffffff22');
// Brilho da tela no aro de baixo.
rect(6, 13, 17, 1, '#3d3a5c');
// Dobradiça.
rect(4, 15, 21, 1, OUT);
// Base com teclado em perspectiva (mais larga na frente).
rect(2, 16, 25, 1, OUT); rect(3, 16, 23, 1, BASE_L);
rect(1, 17, 27, 1, OUT); rect(2, 17, 25, 1, BASE);
for (let i = 0; i < 12; i++) px(4 + i * 2, 17, '#454959');
rect(0, 18, 29, 1, OUT); rect(1, 18, 27, 1, BASE_D);
rect(12, 18, 5, 1, '#8a8e9e'); // touchpad
// Adesivo de palheta na base.
px(24, 17, '#ffd27f');

writeFileSync(new URL('../apps/web/public/assets/house/notebook.png', import.meta.url), PNG.sync.write(png));
console.log('notebook.png', W * S, 'x', H * S);
