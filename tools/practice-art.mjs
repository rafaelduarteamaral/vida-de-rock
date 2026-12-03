import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const assets = new URL('../apps/web/public/assets/', import.meta.url);
export const read = (name) => PNG.sync.read(readFileSync(new URL(name, assets)));
export const save = (name, image, colorType = 2) =>
  writeFileSync(new URL(name, assets), PNG.sync.write(image, { colorType, deflateStrategy: 0 }));
export const cell = 512;
export const blank = (width, height) => new PNG({ width, height });
export const offset = (image, x, y) => (y * image.width + x) * 4;
export const avatar = { x: (700 - 128 - 568) / .75, y: (480 - 372) / .75, size: 256 / .75 };

/** Variantes das folhas de tocar: clássica, careca e os cortes de roupa de tools/room-clothes. */
export const PRACTICE_VARIANTS = ['', '.bald', '.jshort', '.tee', '.teeshort', '.tank', '.tankshort'];
/**
 * `PRACTICE_KEY=1 node tools/build-keyboard.mjs` (e build-vocal) monta só os cortes de roupa, sobre
 * magenta puro no lugar do quarto; tools/room-clothes/key-practice.py troca o magenta por
 * transparência. As folhas clássica e careca saem com o quarto e são recortadas por build-room-pieces.
 */
/**
 * `PRACTICE_LAYERS=1`: em vez dos cortes, monta as camadas de roupa (tools/room-clothes/layers.py)
 * dessas duas estações — só a peça, com o instrumento, o pedestal e a mão recortando o que tapam.
 */
export const layerMode = process.env.PRACTICE_LAYERS === '1';
export const keyed = process.env.PRACTICE_KEY === '1' || layerMode;
export const PRACTICE_LAYERS = ['cargo', 'boots', 'bolt', 'jacket', 'hoodie', 'hoodie-preto'];
export const practiceVariants = () => (layerMode ? PRACTICE_LAYERS.map((l) => `.l-${l}`)
  : keyed ? PRACTICE_VARIANTS.slice(2) : PRACTICE_VARIANTS.slice(0, 2));
export const MAGENTA = [255, 0, 255, 255];
/** Mangas das camadas de casaco, para os braços desenhados por código: [cor, dobra, região do mapa]. */
export function layerSleeve(variant, sex) {
  if (variant === '.l-hoodie') return { tone: [128, 128, 128], fold: [96, 96, 96], label: 0, long: true };
  if (variant === '.l-hoodie-preto') return { tone: [60, 56, 62], fold: [40, 36, 44], label: 0, long: true };
  if (variant === '.l-jacket') return sex === 'm'
    ? { tone: [83, 69, 73], fold: [58, 48, 53], label: 3, long: true }
    : { tone: [214, 168, 115], fold: [170, 124, 83], label: 3, long: false };
  return null;
}
export function keyBackdrop(image) {
  if (keyed) for (let i = 0; i < image.data.length; i += 4) image.data.set([255, 0, 255, 255], i);
  return image;
}
/** O corte tem jaqueta? Sem ela, os braços desenhados por código ficam nus. */
export const hasJacket = (variant) => !/^\.(tee|tank)/.test(variant);
/** Camiseta de manga curta: só o começo do braço é coberto. */
export const hasSleeve = (variant) => variant.startsWith('.tee');

export function practiceIdle(sex, variant) {
  const path = `character/${sex}/idle_0`;
  // Os cortes de roupa já são quadros carecas completos.
  if (variant.startsWith('.l-')) {
    // Camada: só a jaqueta tem mapa (é a única recolorida).
    return { idle: read(`${path}${variant}.png`), map: variant === '.l-jacket' ? read(`${path}${variant}.map.png`) : blank(cell, cell) };
  }
  if (variant && variant !== '.bald') return { idle: read(`${path}${variant}.png`), map: read(`${path}${variant}.map.png`) };
  const idle = read(`${path}.png`), map = read(`${path}.map.png`);
  if (variant === '.bald') {
    // A troca de cabelo termina acima dos ombros nos dois idles de 512 px.
    // Abaixo do recorte, preserva também os pixels da mão e seus rótulos de cor.
    PNG.bitblt(read(`${path}.bald.png`), idle, 0, 0, cell, 224, 0, 0);
    PNG.bitblt(read(`${path}.bald.map.png`), map, 0, 0, cell, 224, 0, 0);
  }
  return { idle, map };
}

// A folha-fonte 3×2 é imutável. Assim uma estação pode ser reconstruída mesmo após editar outra.
export function originalVocal() {
  const source = PNG.sync.read(readFileSync(new URL('art-src/inst_sheet_v1.png', import.meta.url)));
  const mic = blank(cell, cell);
  PNG.bitblt(source, mic, 2 * cell, cell, cell, cell, 0, 0);
  return mic;
}

export function practiceBackdrop(atlas, mic) {
  const image = blank(cell, cell);
  PNG.bitblt(atlas, image, 0, 0, cell, cell, 0, 0);
  // Onde havia a guitarra, o quadro original do microfone fornece a parede e a mesma tábua.
  for (let y = 96; y < 384; y++) for (let x = 203; x < 307; x++) {
    const source = offset(mic, x < 240 ? x + 42 : x, y);
    mic.data.copy(image.data, offset(image, x, y), source, source + 4);
  }
  return image;
}
