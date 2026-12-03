// Miniaturas dos produtos das lojas (laptop, Loja ✦ e lojas da cidade), em pixel art desenhada na
// hora: roupa na cor da peça, amostra de parede ou piso com o tom vendido, instrumento e amplificador.
import {
  FLOOR_TINTS, INSTRUMENTS, INSTRUMENT_ART, PIECE_COLORS, RARE_ITEMS, STAGE_JACKETS, WALL_TINTS, instrumentStation, isInstrument, type Product,
} from '@vida-musical/shared';
import { loadImage } from '../core/assets';
import { h } from '../core/dom';
import { interactionIcon } from './interaction-icon';

type RGB = readonly [number, number, number];
const SIZE = 16;
const css = ([r, g, b]: RGB, k = 1): string => `rgb(${Math.round(Math.min(255, r * k))},${Math.round(Math.min(255, g * k))},${Math.round(Math.min(255, b * k))})`;
const hexRgb = (hex: string): RGB => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

/** Desenhos 16×16: c = cor da peça, d = sombra, l = luz, k = contorno, w = branco, z = zíper/detalhe. */
const SPRITES: Record<'jacket' | 'shirt' | 'pants' | 'shoe', readonly string[]> = {
  jacket: [
    '                ', '    kkk  kkk    ', '   kcclkklcck   ', '  kcccclzlcccck ', ' kcccccczccccck ',
    ' kcckcccczcckcck', ' kcckcccczcckcck', ' kcckcccczcckcck', ' kddkcccczcckddk', ' kddkcccczcckddk',
    '  kk kcccczcck k', '     kcccczcck  ', '     kdddzdddk  ', '     kkkkkkkkk  ', '                ', '                ',
  ],
  shirt: [
    '                ', '    kkk  kkk    ', '  kkcclkklcckk  ', ' kcccccllcccccck', ' kccccccccccccck',
    ' kkkkcccccckkkk ', '    kccccccck   ', '    kccccccck   ', '    kccccccck   ', '    kccccccck   ',
    '    kddddddddk  ', '    kkkkkkkkkk  ', '                ', '                ', '                ', '                ',
  ],
  pants: [
    '                ', '   kkkkkkkkkk   ', '   kzzzzzzzzk   ', '   kccccccccck  ', '   kcccckcccck  ',
    '   kcccckcccck  ', '   kccck kccck  ', '   kccck kccck  ', '   kccck kccck  ', '   kccck kccck  ',
    '   kccck kccck  ', '   kddck kcddk  ', '   kkkkk kkkkk  ', '                ', '                ', '                ',
  ],
  shoe: [
    '                ', '                ', '                ', '                ', '      kkkk      ',
    '     kcccck     ', '     kcllck     ', '    kccccckk    ', '   kcccccccckk  ', '  kcccccccccccck',
    '  kwwwwwwwwwwwwk', '  kkkkkkkkkkkkkk', '                ', '                ', '                ', '                ',
  ],
};

function sprite(rows: readonly string[], color: RGB): HTMLCanvasElement {
  const c = h('canvas', { class: 'item-thumb-art', width: SIZE, height: SIZE, 'aria-hidden': true });
  const g = c.getContext('2d')!;
  const ink: Record<string, string> = { c: css(color), d: css(color, 0.7), l: css(color, 1.3), k: '#2a1c21', w: '#f3e8d9', z: '#c9c0a8' };
  rows.forEach((row, y) => [...row].forEach((ch, x) => { const v = ink[ch]; if (v) { g.fillStyle = v; g.fillRect(x, y, 1, 1); } }));
  return c;
}

/** Amostra de parede (papel de parede com friso e rodapé) ou de piso (tábuas). */
function swatch(kind: 'parede' | 'piso', tint: readonly [number, number, number]): HTMLCanvasElement {
  const c = h('canvas', { class: 'item-thumb-art', width: SIZE, height: SIZE, 'aria-hidden': true });
  const g = c.getContext('2d')!;
  if (kind === 'parede') {
    const base = 187; // tom da parede original (o recolorido usa o verde do pixel)
    const col: RGB = [base * tint[0], base * tint[1], base * tint[2]];
    g.fillStyle = css(col); g.fillRect(0, 0, SIZE, SIZE);
    g.fillStyle = css(col, 0.9); for (let x = 1; x < SIZE; x += 4) g.fillRect(x, 0, 1, 12);
    g.fillStyle = css(col, 1.12); g.fillRect(0, 0, SIZE, 1);
    g.fillStyle = '#6b4130'; g.fillRect(0, 12, SIZE, 4);
    g.fillStyle = '#8a5a40'; g.fillRect(0, 12, SIZE, 1);
    // Quadrinho na parede, para parecer um cômodo.
    g.fillStyle = '#2a1c21'; g.fillRect(5, 3, 6, 5);
    g.fillStyle = '#ffd27f'; g.fillRect(6, 4, 4, 3);
  } else {
    const wood: RGB = [168, 98, 58];
    const col: RGB = [wood[0] * tint[0], wood[1] * tint[1], wood[2] * tint[2]];
    for (let y = 0; y < SIZE; y += 4) {
      g.fillStyle = css(col, y % 8 ? 1 : 0.92); g.fillRect(0, y, SIZE, 4);
      g.fillStyle = css(col, 0.72); g.fillRect(0, y + 3, SIZE, 1);
      g.fillRect((y * 5) % SIZE, y, 1, 3);
    }
  }
  return c;
}

// A mesma folha de instrumentos da criação de personagem; carrega uma vez e as miniaturas se desenham ao chegar.
let sheet: Promise<HTMLImageElement> | null = null;
function instrumentArt(value: string): HTMLCanvasElement {
  const id = value === 'guitarra-rubi' ? 'guitarra' : value;
  if (!isInstrument(id)) return interactionIcon('Praticar');
  const c = h('canvas', { class: 'item-thumb-art', width: 66, height: 60, 'aria-hidden': true });
  sheet ??= loadImage(INSTRUMENT_ART.sheet);
  void sheet.then((img) => {
    const g = c.getContext('2d')!;
    const index = INSTRUMENTS.findIndex(([i]) => i === id);
    const thumb = instrumentStation(id)?.thumb ?? INSTRUMENT_ART.thumb;
    g.drawImage(img, index * INSTRUMENT_ART.cell + thumb[0], thumb[1], thumb[2], thumb[3], 0, 0, 66, 60);
    // A guitarra rubi é a mesma guitarra puxada para o vermelho.
    if (value === 'guitarra-rubi') { g.globalCompositeOperation = 'source-atop'; g.fillStyle = '#d0203f66'; g.fillRect(0, 0, 66, 60); }
  }).catch(() => undefined);
  return c;
}

/** Miniatura do produto, num quadradinho com fundo. */
export function productThumb(item: Product): HTMLElement {
  let art: HTMLCanvasElement;
  if (item.slot === 'parede' || item.slot === 'piso') {
    const tint = item.slot === 'parede' ? WALL_TINTS[item.value] : FLOOR_TINTS[item.value];
    art = swatch(item.slot, tint ?? [1, 1, 1]);
  } else if (item.slot === 'outer' || item.slot === 'top' || item.slot === 'bottom' || item.slot === 'shoes') {
    const jacket = STAGE_JACKETS[item.value];
    const hex = PIECE_COLORS.feminina[item.slot]?.[item.value] ?? PIECE_COLORS.masculina[item.slot]?.[item.value];
    const color: RGB = jacket ?? (hex ? hexRgb(hex) : [150, 120, 110]);
    art = sprite(SPRITES[item.slot === 'outer' ? 'jacket' : item.slot === 'top' ? 'shirt' : item.slot === 'bottom' ? 'pants' : 'shoe'], color);
  } else if (item.slot === 'instrumento') {
    art = instrumentArt(item.value);
  } else if (item.slot === 'amp') {
    art = interactionIcon('instrumentos');
  } else {
    art = interactionIcon('decoracao');
  }
  art.classList.add('item-thumb-art');
  const rare = item.shop === 'mercado' ? RARE_ITEMS.find((r) => r.slot === item.slot && r.value === item.value) : undefined;
  return h('span', { class: 'item-thumb' + (item.especial ? ' exclusive' : '') + (rare ? ` rare-${rare.rarity}` : '') }, art);
}
