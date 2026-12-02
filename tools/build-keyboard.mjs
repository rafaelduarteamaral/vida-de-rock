// Monta a estação de teclado e a animação a partir do mesmo instrumento e do idle do quarto.
// Uso: node tools/build-keyboard.mjs
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { MAGENTA, keyBackdrop, keyed, layerMode, layerSleeve, practiceVariants, avatar, blank, cell, hasJacket, offset, originalVocal, practiceBackdrop, practiceIdle, read, save } from './practice-art.mjs';

// A região de 512 px representa 384 px do quarto. Os pés do idle continuam em (700, 720).
const keyboard = { x: 72, y: 300, zoom: 2 };

// Cada par escolhe a posição lateral da mão e a altura dos dedos acima da tecla, em pixels
// do avatar de 128 px. As mãos trocam de nota no ar e voltam à posição inicial no último tempo.
const phrase = [
  [[64, 0], [87, 2]], [[64, 1], [87, 0]], [[66, 3], [87, 1]], [[69, 0], [89, 3]],
  [[69, 1], [91, 0]], [[67, 3], [91, 1]], [[64, 0], [89, 3]], [[64, 2], [87, 0]],
];

function stampKeyboard(frame, labels, sprite, cutout = false) {
  for (let y = 0; y < sprite.height * keyboard.zoom; y++) for (let x = 0; x < sprite.width * keyboard.zoom; x++) {
    const source = offset(sprite, Math.floor(x / keyboard.zoom), Math.floor(y / keyboard.zoom));
    if (!sprite.data[source + 3]) continue;
    const dest = offset(frame, keyboard.x + x, keyboard.y + y);
    // Numa camada de roupa o teclado só recorta o que ele tapa.
    if (cutout) frame.data.set(MAGENTA, dest); else sprite.data.copy(frame.data, dest, source, source + 4);
    if (labels) labels.data.fill(0, dest, dest + 3);
  }
}

function drawBody(frame, labels, idle, map, male, nod) {
  for (let y = Math.ceil(avatar.y - .5); y + .5 < avatar.y + avatar.size; y++) {
    const v = (y + .5 - avatar.y) / avatar.size;
    const lean = Math.max(0, Math.min(1, (.53 - v) / .22)) * nod;
    for (let x = Math.ceil(avatar.x - .5); x + .5 < avatar.x + avatar.size; x++) {
      const sx = Math.floor((x + .5 - avatar.x) * idle.width / avatar.size - lean * 5);
      const sy = Math.floor(v * idle.height - lean * 5);
      if (sx < 0 || sy < 0) continue;
      const source = offset(idle, sx, sy);
      if (idle.data[source + 3] < 128) continue;
      // Guarda ombros, tronco e pernas do desenho original. Só os antebraços pendentes saem.
      const row = sy / 8, col = sx / 8;
      if (row >= 32 && row < (male ? 44.8 : 43.9)
        && (col < (row < 40 ? 28 : 28.5) || col >= (male ? 38 : 39))) continue;
      const dest = offset(frame, x, y);
      idle.data.copy(frame.data, dest, source, source + 3);
      labels.data.fill(map.data[source], dest, dest + 3);
    }
  }
}

const palm = ['  ######   ', ' ##hhhh##  ', '##hhhhhh## ', '#sshhhhhhs#'];
const fingertips = {
  pressed: [' ##sshs#hs#', '   ##hs##s#', '     ##  # '],
  lifted:  [' ##sshs#ss#', '   ##s#### ', '     ##    '],
};

function keyContact(frame, tipX, tipY) {
  const cx = Math.round(avatar.x + (tipX + 1) * avatar.size / 128);
  const cy = Math.round(avatar.y + tipY * avatar.size / 128);
  for (let y = cy - 3; y < cy + 4; y++) for (let x = cx - 2; x <= cx + 3; x++) {
    const i = offset(frame, x, y);
    // Sombreia somente o marfim logo abaixo da ponta do dedo.
    if (frame.data[i] > 190 && frame.data[i + 1] > 155) {
      frame.data[i] -= 40; frame.data[i + 1] -= 42; frame.data[i + 2] -= 35;
    }
  }
}

function arms(male, notes, frame, jacket = true, layer = null) {
  const art = blank(128, 128), map = blank(128, 128);
  const ink = [36, 24, 25], skin = male ? [244, 185, 134] : [252, 194, 136];
  const skinShadow = male ? [197, 131, 92] : [212, 145, 99];
  // Sem jaqueta o braço inteiro é pele (a manga curta da camiseta termina acima do cotovelo).
  const sleeve = !jacket ? skin : male ? [83, 69, 73] : [214, 168, 115];
  const fold = male ? [58, 48, 53] : [170, 124, 83];
  const covered = male && jacket, cuff = jacket ? 3 : 1;
  function pixel(x, y, rgb, label) {
    const i = offset(art, x, y);
    art.data.set([...rgb, 255], i);
    map.data[i] = label;
  }
  function stroke(x0, y0, x1, y1, radius, rgb, label) {
    const dx = x1 - x0, dy = y1 - y0;
    for (let y = Math.min(y0, y1) - radius; y <= Math.max(y0, y1) + radius; y++) {
      for (let x = Math.min(x0, x1) - radius; x <= Math.max(x0, x1) + radius; x++) {
        const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)));
        if (Math.hypot(x - x0 - t * dx, y - y0 - t * dy) <= radius) pixel(x, y, rgb, label);
      }
    }
  }
  // As pontas dos dedos seguem a inclinação real da fileira de teclas.
  for (const side of [1, 0]) {
    const [tipX, lift] = notes[side];
    const keyY = Math.round(74 - (tipX - 64) * .20);
    const tipY = keyY - lift;
    const ex = side ? (male ? 77 : 79) : 50;
    const ey = side ? 63 : 65;
    const wx = tipX - 7, wy = tipY - 4;
    if (layer) {
      // Camada de casaco: só a manga (o braço e a mão já estão no corte de baixo), sem tapar a mão.
      stroke(ex, ey - 3, ex, ey, 4, ink, 0);
      if (layer.long) {
        stroke(ex, ey, wx, wy, 4, ink, 0);
        stroke(ex, ey, wx, wy, 3, layer.fold, layer.label);
        stroke(ex, ey - 1, wx, wy - 1, 2, layer.tone, layer.label);
      }
      stroke(ex, ey - 4, ex, ey - 1, 3, layer.tone, layer.label);
      if (layer.long) stroke(wx - 1, wy - 2, wx - 2, wy + 2, 1, ink, 0);
      const shape = palm.concat(lift === 0 ? fingertips.pressed : fingertips.lifted);
      for (const [y, row] of shape.entries()) for (const [x, shade] of [...row].entries()) {
        if (shade === ' ') continue;
        const i = offset(art, tipX - 8 + x, tipY - 6 + y);
        art.data.fill(0, i, i + 4);
        map.data.fill(0, i, i + 4);
      }
      continue;
    }
    stroke(ex, ey - 3, ex, ey, 4, ink, 0);
    stroke(ex, ey, wx, wy, 4, ink, 0);
    stroke(ex, ey, wx, wy, 3, covered ? fold : skinShadow, covered ? 3 : 1);
    stroke(ex, ey - 1, wx, wy - 1, 2, covered ? sleeve : skin, covered ? 3 : 1);
    stroke(ex, ey - 4, ex, ey - 1, 3, sleeve, cuff);
    if (covered) stroke(wx - 1, wy - 2, wx - 2, wy + 2, 1, ink, 0);
    if (lift === 0) keyContact(frame, tipX, tipY);
    const hand = palm.concat(lift === 0 ? fingertips.pressed : fingertips.lifted);
    for (const [y, row] of hand.entries()) for (const [x, shade] of [...row].entries()) {
      if (shade === ' ') continue;
      pixel(tipX - 8 + x, tipY - 6 + y, shade === '#' ? ink : shade === 'h' ? skin : skinShadow, shade === '#' ? 0 : 1);
    }
  }
  return { art, map };
}

function stampArms(frame, labels, layer) {
  // A mesma amostragem do corpo mantém a espessura do contorno e o mapa em registro.
  for (let y = 56; y < 78; y++) for (let x = 44; x < 98; x++) {
    const source = offset(layer.art, x, y);
    if (!layer.art.data[source + 3]) continue;
    const edge = (origin, p) => Math.ceil(origin + p * avatar.size / 128 - .5);
    for (let dy = edge(avatar.y, y); dy < edge(avatar.y, y + 1); dy++) {
      for (let dx = edge(avatar.x, x); dx < edge(avatar.x, x + 1); dx++) {
        const dest = offset(frame, dx, dy);
        layer.art.data.copy(frame.data, dest, source, source + 4);
        labels.data.fill(layer.map.data[source], dest, dest + 3);
      }
    }
  }
}

export function buildKeyboard(mapsOnly = false, debugMap) {
  const atlas = read('room/instruments.png'), sprite = read('room/teclado.png');
  const room = keyBackdrop(practiceBackdrop(atlas, originalVocal()));
  if (!mapsOnly && !keyed) {
    const rest = blank(cell, cell);
    room.data.copy(rest.data);
    stampKeyboard(rest, null, sprite);
    PNG.bitblt(rest, atlas, 0, 0, cell, cell, 4 * cell, 0);
    save('room/instruments.png', atlas);
  }
  for (const sex of ['m', 'f']) for (const variant of practiceVariants()) {
    const { idle, map } = practiceIdle(sex, variant);
    const name = `play_${sex}_teclado${variant}`;
    const sheet = blank(phrase.length * cell, cell), maps = blank(sheet.width, cell);
    for (const [index, notes] of phrase.entries()) {
      const pose = blank(cell, cell), labels = blank(cell, cell);
      room.data.copy(pose.data);
      for (let i = 3; i < labels.data.length; i += 4) labels.data[i] = 255;
      const nod = (1 - Math.cos(2 * Math.PI * index / phrase.length)) / 2;
      drawBody(pose, labels, idle, map, sex === 'm', nod);
      stampKeyboard(pose, labels, sprite, layerMode);
      const sleeve = layerMode ? layerSleeve(variant, sex) : null;
      if (!layerMode || sleeve) stampArms(pose, labels, arms(sex === 'm', notes, pose, hasJacket(variant), sleeve));
      PNG.bitblt(pose, sheet, 0, 0, cell, cell, index * cell, 0);
      PNG.bitblt(labels, maps, 0, 0, cell, cell, index * cell, 0);
    }
    if (!mapsOnly) save(`room/${name}.png`, sheet);
    if (!layerMode || variant === '.l-jacket') save(`room/${name}.map.png`, maps, 0);
    if (debugMap) debugMap(`${name}.png`, maps.width, maps.height, maps.data.filter((_, i) => i % 4 === 0));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buildKeyboard();
