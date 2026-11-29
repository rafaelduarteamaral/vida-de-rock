import type { DrinkId } from '@vida-musical/shared';
import { ctx2d, h } from '../core/dom';

// Ícones das bebidas da lanchonete, no mesmo estilo dos ícones do menu (pixel art com contorno escuro).
const inks: Record<string, string> = {
  k: '#39252b', w: '#ffe8b9', y: '#f6bd61', o: '#c07948', b: '#834938', c: '#5a3326',
  r: '#de6654', v: '#97473d', p: '#7a3f8f', l: '#b06ad0', a: '#80c2c2', t: '#44878b', n: '#48536b', g: '#6fa858', G: '#3f7a3a',
};

const sprites: Record<DrinkId, string[]> = {
  cafe: [
    '   w  w', '    w  w', '   w  w', '', ' wwwwwwww', ' wcccccw ww', ' wccccccw  w', ' wccccccw  w', ' wccccccwww', '  wccccw', ' oooooooooo',
  ],
  agua_coco: [
    '       ww', '      ww', '     ww', '   GGGwGG', '  GGgggggG', ' GggggggggG', ' GgggggggggG', ' GggggggggG', '  GgggggggG', '   GGGGGG',
  ],
  acai: [
    '    yy   w', '   yyy  ww', '  llpppllpl', ' lppplppppll', 'wwwwwwwwwwwww', ' wooooooooow', '  wooooooow', '   wwwwwww',
  ],
  energetico: [
    '   nnnnn', '  nwwwwwn', '  naaaaan', '  nkkkkkn', '  nyyyyyn', '  nyrrryn', '  nyyryyn', '  nyrrryn', '  nyyyyyn', '  nkkkkkn', '  naaaaan', '   nnnnn',
  ],
};

export function drinkIcon(id: DrinkId): HTMLCanvasElement {
  const rows = sprites[id];
  const size = 18;
  const icon = h('canvas', { class: 'arc-icon drink-icon', width: size, height: size, 'aria-hidden': 'true' });
  const ctx = ctx2d(icon);
  const left = Math.floor((size - Math.max(...rows.map((r) => r.length))) / 2);
  const top = Math.floor((size - rows.length) / 2);
  for (const pass of [0, 1]) {
    rows.forEach((row, y) => Array.from(row).forEach((ink, x) => {
      if (ink === ' ') return;
      ctx.fillStyle = pass ? inks[ink]! : '#2a1820';
      if (pass) ctx.fillRect(left + x, top + y, 1, 1);
      else { ctx.fillRect(left + x - 1, top + y, 3, 1); ctx.fillRect(left + x, top + y - 1, 1, 3); }
    }));
  }
  return icon;
}
