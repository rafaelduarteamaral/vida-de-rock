// Monta os fundos dos locais vistos por dentro a partir das imagens do Codex em tools/art-src/places.
// Cada imagem (1536×1024) é ampliada para 1600 de largura e recortada em 1600×900 de modo que a linha
// parede/chão caia em y = 600, a mesma do quarto — assim o personagem pisa no lugar certo.
// Uso: node tools/build-place-art.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const SRC = 'tools/art-src/places';
const OUT = 'apps/web/public/assets/places';
const WIDTH = 1600;
const HEIGHT = 900;
const FLOOR_LINE = 600;

/** Linha parede/chão medida em cada imagem de origem (pixels a partir do topo). */
const FLOOR_IN_SOURCE = { academia: 655, lanchonete: 695, skate: 690, show: 687, veiculos: 660, bicicletas: 655, pets: 656 };
/** Fundos que vêm de outra pasta de origem: nome -> [pasta, linha parede/chão, pasta de saída (opcional)]. */
const ELSEWHERE = {
  loja_moveis: ['tools/art-src/house', 672],
  // Cômodos da casa: ficam ao lado do quarto, então os pés dos móveis caem na mesma altura dos dele.
  cozinha: ['tools/art-src/house', 687, 'apps/web/public/assets/house/rooms'],
  jardim: ['tools/art-src/house', 695, 'apps/web/public/assets/house/rooms'],
};

fs.mkdirSync(OUT, { recursive: true });
const jobs = [...Object.entries(FLOOR_IN_SOURCE).map(([name, floor]) => [name, floor, SRC]), ...Object.entries(ELSEWHERE).map(([name, [dir, floor, out]]) => [name, floor, dir, out])];
for (const [name, floor, dir, out = OUT] of jobs) {
  fs.mkdirSync(out, { recursive: true });
  const src = `${dir}/${name}.png`;
  if (!floor || !fs.existsSync(src)) { console.warn(`pulando ${name}`); continue; }
  const [w, h] = execFileSync('magick', ['identify', '-format', '%w %h', src]).toString().split(' ').map(Number);
  const scaled = Math.round((h * WIDTH) / w);
  const top = Math.max(0, Math.min(scaled - HEIGHT, Math.round((floor * WIDTH) / w) - FLOOR_LINE));
  execFileSync('magick', [src, '-filter', 'point', '-resize', `${WIDTH}x${scaled}!`, '-crop', `${WIDTH}x${HEIGHT}+0+${top}`, '+repage', `${out}/${name}.png`]);
  console.log(`${name}: recorte a partir de y=${top}`);
}
