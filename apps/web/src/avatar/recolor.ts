import { HAIR_COLORS, PIECE_COLORS, SKINS, classicLook, type CharacterLook, type Sex } from '@vida-musical/shared';
import { loadImage } from '../core/assets';
import { ctx2d } from '../core/dom';

// Recolore a arte detalhada do personagem conforme as escolhas do criador. Cada imagem tem um
// "mapa" (arquivo .map.png, gerado por tools/build-color-maps.mjs) que diz a que região cada pixel
// pertence; aqui a cor da região é trocada mantendo o sombreado original.

type RGB = readonly [number, number, number];
/** Regiões do mapa, na ordem dos valores gravados: 1 pele, 2 cabelo, 3 jaqueta, 4 camiseta, 5 calça, 6 calçado. */
export type Palette = readonly (RGB | null)[];

/** Tom principal de cada região na arte original; o sombreado é medido em relação a ele. */
const REFERENCE: Record<Sex, readonly RGB[]> = {
  masculina: [[0, 0, 0], [244, 185, 134], [87, 68, 64], [84, 70, 72], [248, 228, 205], [94, 116, 135], [248, 232, 214]],
  feminina: [[0, 0, 0], [252, 194, 136], [89, 64, 60], [218, 171, 115], [249, 236, 219], [89, 119, 153], [249, 236, 219]],
};

const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const luma = (c: RGB): number => c[0] * .299 + c[1] * .587 + c[2] * .114;

/** Cores de destino para o visual escolhido; `null` mantém a região como na arte original. */
export function lookPalette(look: CharacterLook, stageJacket?: string): Palette {
  const classic = classicLook(look.sex);
  const pieces = PIECE_COLORS[look.sex];
  const swatch = (list: typeof SKINS, id: string): RGB | null => {
    const found = id === 'original' ? undefined : list.find(([key]) => key === id);
    return found ? hex(found[1]) : null;
  };
  const piece = (cat: 'top' | 'outer' | 'bottom' | 'shoes', id: string): RGB | null => {
    const color = id === classic[cat] ? undefined : pieces[cat][id];
    return color ? hex(color) : null;
  };
  const skin = swatch(SKINS, look.skin);
  const shirt = piece('top', look.top);
  return [
    null,
    skin,
    swatch(HAIR_COLORS, look.hairColor),
    // Sem jaqueta: as mangas ficam da cor da camiseta, já que a arte tem sempre o casaco.
    stageJacket === 'jaqueta-vinho' ? [146, 49, 73] : stageJacket === 'jaqueta-petroleo' ? [45, 110, 112]
      : look.outer === 'nenhuma' ? shirt ?? REFERENCE[look.sex][4]! : piece('outer', look.outer),
    shirt,
    piece('bottom', look.bottom),
    // Descalço: os pés ficam da cor da pele.
    look.shoes === 'nenhum' ? skin ?? REFERENCE[look.sex][1]! : piece('shoes', look.shoes),
  ];
}

export const isOriginal = (palette: Palette): boolean => palette.every((color) => color === null);

type RecoloredImage = HTMLImageElement | HTMLCanvasElement;
const cache = new Map<string, Promise<RecoloredImage>>();

/** Carrega uma imagem do personagem já recolorida. Sem alterações de cor, devolve a própria imagem. */
export function loadRecolored(path: string, sex: Sex, palette: Palette): Promise<RecoloredImage> {
  if (isOriginal(palette)) return loadImage(path);
  const key = `${path}|${sex}|${palette.map((c) => (c ? c.join(',') : '-')).join('|')}`;
  let result = cache.get(key);
  if (!result) {
    result = Promise.all([loadImage(path), loadImage(path.replace(/\.png$/, '.map.png'))])
      .then(([image, map]) => recolor(image, map, sex, palette));
    cache.set(key, result);
  }
  return result;
}

function pixels(image: HTMLImageElement): { canvas: HTMLCanvasElement; data: ImageData } {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D indisponível');
  ctx.drawImage(image, 0, 0);
  return { canvas, data: ctx.getImageData(0, 0, canvas.width, canvas.height) };
}

function recolor(image: HTMLImageElement, map: HTMLImageElement, sex: Sex, palette: Palette): HTMLCanvasElement {
  const { canvas, data } = pixels(image);
  const labels = pixels(map).data.data;
  const reference = REFERENCE[sex].map(luma);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    const target = palette[labels[i]!];
    if (!target) continue;
    // Mantém o sombreado: mais claro ou mais escuro que o tom principal na mesma proporção.
    const shade = Math.min(1.45, luma([px[i]!, px[i + 1]!, px[i + 2]!]) / reference[labels[i]!]!);
    px[i] = Math.min(255, target[0] * shade);
    px[i + 1] = Math.min(255, target[1] * shade);
    px[i + 2] = Math.min(255, target[2] * shade);
  }
  ctx2d(canvas).putImageData(data, 0, 0);
  return canvas;
}
