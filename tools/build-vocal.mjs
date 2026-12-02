// Reconstrói o microfone e as folhas de canto. Uso: node tools/build-vocal.mjs
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { MAGENTA, keyBackdrop, keyed, layerMode, layerSleeve, practiceVariants, hasJacket, hasSleeve, avatar, blank, cell, offset, originalVocal, practiceBackdrop, practiceIdle, read, save } from './practice-art.mjs';

const scale = avatar.size / 512;
const ink = 0x251b20;
const syllables = ['breath', 'eh', 'ah', 'ah', 'oh', 'hum', 'eh', 'ah', 'oh', 'oh', 'eh', 'hum'];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function pixel(scene, x, y, color, label = 0) {
  const p = offset(scene.art, x, y);
  scene.art.data.writeUInt32BE(color * 256 + 255, p);
  if (scene.mask) scene.mask.data.fill(label, p, p + 3);
}

function rect(scene, x, y, w, h, color, label = 0) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) pixel(scene, i, j, color, label);
}

// Pincel sobre a malha de 2 px do cenário, para que curvas e diagonais mantenham os degraus da arte.
function stroke(scene, points, radius, color, label = 0) {
  for (let n = 1; n < points.length; n++) {
    const [ax, ay] = points[n - 1], [bx, by] = points[n];
    const dx = bx - ax, dy = by - ay;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 1.5));
    for (let i = 0; i <= steps; i++) {
      const x = 2 * Math.round((ax + dx * i / steps) / 2);
      const y = 2 * Math.round((ay + dy * i / steps) / 2);
      for (let v = -radius; v <= radius; v++) for (let u = -radius; u <= radius; u++) {
        if (u * u + v * v <= radius * radius) rect(scene, x + u * 2, y + v * 2, 2, 2, color, label);
      }
    }
  }
}

function cable(scene, start, segments, shadow = false) {
  const line = [start];
  for (const [a, b, end] of segments) {
    const from = line.at(-1);
    for (let step = 1; step <= 24; step++) {
      const t = step / 24, s = 1 - t;
      line.push([0, 1].map(k => s ** 3 * from[k] + 3 * s * s * t * a[k] + 3 * s * t * t * b[k] + t ** 3 * end[k]));
    }
  }
  if (shadow) stroke(scene, line.map(([x, y]) => [x + 2, y + 3]), 1, 0x975e43);
  stroke(scene, line, 1, 0x302328);
  stroke(scene, line, 0, 0x514148);
}

function wallConnection(scene) {
  cable(scene, [39, 239], [
    [[40, 256], [36, 292], [41, 312]],
    [[46, 333], [66, 342], [90, 350]],
    [[136, 365], [154, 391], [198, 405]],
    [[233, 417], [275, 421], [300, 437]],
    [[333, 455], [342, 435], [309, 432]],
  ], true);
  // Espelho creme aparafusado à parede, conector metálico e alívio de tensão do plugue.
  rect(scene, 27, 213, 22, 28, 0x79513d);
  rect(scene, 26, 211, 21, 28, 0x423137);
  rect(scene, 28, 213, 17, 24, 0xd6ad83);
  rect(scene, 28, 213, 15, 2, 0xf3d9ae);
  for (const y of [216, 233]) rect(scene, 35, y, 3, 2, 0x765b51);
  rect(scene, 32, 220, 10, 9, 0x795e57);
  rect(scene, 34, 222, 8, 8, ink);
  rect(scene, 36, 223, 4, 3, 0xb0a19c);
  rect(scene, 36, 226, 7, 12, 0x322831);
  rect(scene, 37, 228, 2, 6, 0x776770);
  rect(scene, 37, 237, 5, 5, ink);
}

// Recorte do objeto original. A coordenada de leitura em X é invertida; a grade, o aro e a
// base conservam os pixels do desenho. A seção reta do tubo telescópico ganha 18 px.
function mirroredStand(source) {
  const sprite = blank(64, 219);
  for (let y = 0; y < sprite.height; y++) for (let x = 0; x < sprite.width; x++) {
    const sx = 235 - x, sy = 178 + y - clamp(y - 140, 0, 18);
    let row = sy;
    if (sy < 235) {
      if (sx < (sy < 222 ? 175 : 192)) continue;
      const i = offset(source, sx, sy), j = offset(source, 270, sy);
      if (Math.abs(source.data[i] - source.data[j]) + Math.abs(source.data[i + 1] - source.data[j + 1]) < 28) continue;
    } else if (sy < 358) {
      const collar = sy >= 290 && sy <= 305;
      if (sx < (collar ? 192 : 195) || sx > 207) continue;
      row = collar ? 292 + Math.min(sy - 290, 10) : 245;
    } else {
      const inset = sy < 363 ? 2 * (363 - sy) : Math.max(0, sy - 371);
      if (sx < 172 + inset || sx > 231 - inset || sy > 375) continue;
    }
    const p = offset(source, sx, row);
    source.data.copy(sprite.data, offset(sprite, x, y), p, p + 4);
  }
  return sprite;
}

const poleX = (y, tilt) => 246 + Math.round(tilt * clamp((438 - y) / 198, 0, 1));

function drawStand(scene, sprite, tilt, cutout = false) {
  for (let y = 0; y < sprite.height; y++) {
    const start = poleX(240 + y, tilt) - 35;
    for (let x = 0; x < sprite.width; x++) {
      const p = offset(sprite, x, y);
      if (!sprite.data[p + 3]) continue;
      const dest = offset(scene.art, start + x, 240 + y);
      // Numa camada de roupa o pedestal só recorta o que ele tapa.
      if (cutout) scene.art.data.set(MAGENTA, dest); else sprite.data.copy(scene.art.data, dest, p, p + 4);
      if (scene.mask) scene.mask.data.fill(0, dest, dest + 3);
    }
  }
}

function hangingCable(scene, tilt) {
  const plug = poleX(282, tilt) + 24;
  // A alça responde ao pedestal no alto. O primeiro contato com o piso permanece fixo.
  cable(scene, [plug, 281], [
    [[plug + 17, 286], [282 + tilt * .55, 317], [279 + tilt * .4, 344]],
    [[272 + tilt * .2, 389], [276, 426], [309, 432]],
  ]);
}

// A abertura e a língua vêm da pose de canto pintada para cada personagem.
const mouthSizes = { hum: [22, 5], eh: [30, 14], ah: [30, 23], oh: [21, 21] };

function singingFace(idle, map, original, sex, shape, eyelid) {
  const art = blank(512, 512), mask = blank(512, 512);
  idle.data.copy(art.data); map.data.copy(mask.data);
  if (shape === 'breath') return { art, mask };
  const cx = sex === 'm' ? 285 : 292, cy = sex === 'm' ? 166 : 163;
  for (let y = cy - 5; y <= cy + 5; y++) for (let x = cx - 14; x <= cx + 13; x++) {
    const p = offset(art, x, y), sample = offset(idle, x, cy - 8);
    idle.data.copy(art.data, p, sample, sample + 4);
    map.data.copy(mask.data, p, sample, sample + 4);
  }
  const [width, height] = mouthSizes[shape];
  const male = sex === 'm', sourceX = male ? 175 : 172, sourceY = male ? 236 : 238;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const u = Math.floor(18 * x / width), v = Math.floor(15 * y / height);
    const p = offset(original, 512 + sourceX + u, sourceY + v);
    const red = original.data[p], green = original.data[p + 1];
    // Separa a língua e o interior escuro da pele antisserrilhada da pose-fonte.
    // O canto inferior direito da referência contém um pixel do queixo.
    const tongue = v >= 6 && v <= 13 && green < red * .55;
    if ((red >= 94 && !tongue) || (v >= 12 && u >= 15)) continue;
    const dest = offset(art, cx - Math.floor(width / 2) + x, cy - Math.floor(height * .48) + y);
    original.data.copy(art.data, dest, p, p + 4);
    mask.data.fill(0, dest, dest + 3);
  }
  if (eyelid) {
    for (const [left, right] of male ? [[263, 274], [297, 309]] : [[264, 277], [305, 315]]) {
      const top = male ? 131 : 129, bottom = male ? 151 : 147;
      for (let y = top; y < bottom; y++) for (let x = left; x <= right; x++) {
        if (y >= bottom - Math.max(3, Math.round((bottom - top) * (1 - eyelid)))) continue;
        const dest = offset(art, x, y), sample = offset(idle, x, bottom + 2);
        idle.data.copy(art.data, dest, sample, sample + 4);
        map.data.copy(mask.data, dest, sample, sample + 4);
      }
    }
  }
  return { art, mask };
}

// O peso muda primeiro no quadril. Ombros e cabeça acompanham com um pequeno atraso.
// A sola tem deslocamento zero em todos os quadros.
function movement(v, phase) {
  const upper = clamp((.80 - v) / .44, 0, 1);
  const hips = Math.max(0, 1 - Math.abs(v - .64) / .20);
  return [
    upper * (5 + 8 * Math.sin(phase - .22)) + hips * 3 * Math.sin(phase + .52),
    upper * (1.5 - 2.1 * Math.cos(phase * 2 - .3)),
  ];
}

function singer(scene, face, sex, phase) {
  for (let y = 146; y < 479; y++) {
    const v = (y + .5 - avatar.y) / avatar.size, [dx, dy] = movement(v, phase);
    const sy = Math.floor((y + .5 - avatar.y - dy) / scale);
    if (sy < 0 || sy >= 512) continue;
    for (let x = 91; x < 258; x++) {
      const bx = (x + .5 - avatar.x - dx) / scale;
      const freeArm = clamp((248 - bx) / 26, 0, 1) * clamp((sy - 209) / 112, 0, 1) * clamp((369 - sy) / 26, 0, 1);
      const sx = Math.floor(bx - 7 * Math.sin(phase - .85) * freeArm);
      const p = offset(face.art, sx, sy);
      if (face.art.data[p + 3] < 128) continue;
      // A manga distante passa a dobrar no cotovelo. O braço livre acompanha o tronco.
      if (sy >= 238 && sy < (sex === 'm' ? 359 : 352) && sx >= (sex === 'm' ? 303 : 311)) continue;
      const dest = offset(scene.art, x, y);
      face.art.data.copy(scene.art.data, dest, p, p + 4);
      scene.mask.data.fill(face.mask.data[p], dest, dest + 3);
    }
  }
}

function singingArm(scene, sex, phase, grip, variant = '') {
  const male = sex === 'm';
  const jacket = male ? 0x53464b : 0xd5a873, fold = male ? 0x3c3238 : 0xa67c59;
  const skin = male ? 0xf4b986 : 0xfcc288, shade = male ? 0xc4835d : 0xd49163;
  const [dx, dy] = movement(.43, phase);
  const shoulder = [Math.round((male ? 203 : 208) + dx), Math.round(287 + dy)];
  const elbow = [Math.round(211 + dx * .7 + 3 * Math.sin(phase + .4)), Math.round(322 + dy)];
  const wrist = [grip[0] - 4, grip[1] + 2];
  const cuff = elbow.map((n, i) => Math.round(n + (wrist[i] - n) * (male ? .85 : .30)));
  const sleeve = layerSleeve(variant, sex);
  if (layerMode) {
    // Camada de casaco: só a manga do braço que segura o microfone.
    if (!sleeve) return;
    const rgb = ([r, g, b]) => (r << 16) | (g << 8) | b;
    const end = sleeve.long ? elbow.map((n, i) => Math.round(n + (wrist[i] - n) * .85)) : cuff;
    stroke(scene, [shoulder, elbow, end], 4, ink);
    stroke(scene, [shoulder, elbow, end], 3, rgb(sleeve.fold), sleeve.label);
    stroke(scene, [[shoulder[0] - 1, shoulder[1]], [elbow[0], elbow[1] - 2], end], 2, rgb(sleeve.tone), sleeve.label);
    stroke(scene, [[end[0] - 2, end[1] - 4], [end[0] + 2, end[1] + 2]], 1, rgb(sleeve.fold), sleeve.label);
    return;
  }
  stroke(scene, [shoulder, elbow, wrist], 4, ink);
  stroke(scene, [elbow, wrist], 3, shade, 1);
  stroke(scene, [elbow, [wrist[0], wrist[1] - 2]], 2, skin, 1);
  if (!hasJacket(variant)) {
    // Braço nu: pele do ombro ao punho; a camiseta cobre só o começo do braço.
    stroke(scene, [shoulder, elbow], 3, shade, 1);
    stroke(scene, [[shoulder[0] - 1, shoulder[1]], [elbow[0], elbow[1] - 2]], 2, skin, 1);
    if (hasSleeve(variant)) {
      const hem = shoulder.map((n, i) => Math.round(n + (elbow[i] - n) * .45));
      stroke(scene, [shoulder, hem], 3, 0xd9c7b0, 4);
      stroke(scene, [[shoulder[0] - 1, shoulder[1]], [hem[0], hem[1] - 2]], 2, 0xf8ecdb, 4);
    }
    return;
  }
  stroke(scene, [shoulder, elbow, cuff], 3, fold, 3);
  stroke(scene, [[shoulder[0] - 1, shoulder[1]], [elbow[0], elbow[1] - 2], cuff], 2, jacket, 3);
  stroke(scene, [[cuff[0] - 2, cuff[1] - 4], [cuff[0] + 2, cuff[1] + 2]], 1, fold, 3);
}

function holdingHand(scene, sex, [gx, gy], cutout = false) {
  const key = cutout ? 0xff00ff : null;
  const colors = { '#': ink, h: sex === 'm' ? 0xf4b986 : 0xfcc288, s: sex === 'm' ? 0xc4835d : 0xd49163 };
  const fingers = ['   ######  ', '  #sshhhh# ', ' #hhhhhhhh#', ' #hhhssshh#', '##hhhhhhhh#', '#shhhhhhhs#',
    '#ssshhhsss#', ' #hhhhhhss#', ' #shhhhss# ', '  #sssss#  ', '   #####   '];
  fingers.forEach((row, y) => [...row].forEach((tone, x) => {
    if (tone !== ' ') rect(scene, gx - 10 + x * 2, gy - 10 + y * 2, 2, 2, key ?? colors[tone], key || tone === '#' ? 0 : 1);
  }));
}

export function buildVocal(mapsOnly = false, debugMap) {
  const atlas = read('room/instruments.png'), original = originalVocal();
  const stand = mirroredStand(original), room = keyBackdrop(practiceBackdrop(atlas, original));
  if (!layerMode) wallConnection({ art: room });
  if (!mapsOnly && !keyed) {
    const rest = { art: blank(cell, cell) };
    room.data.copy(rest.art.data);
    hangingCable(rest, 0);
    drawStand(rest, stand, 0);
    PNG.bitblt(rest.art, atlas, 0, 0, cell, cell, 5 * cell, 0);
    save('room/instruments.png', atlas);
  }
  for (const sex of ['m', 'f']) for (const variant of practiceVariants()) {
    const { idle, map } = practiceIdle(sex, variant);
    const name = `play_${sex}_vocal${variant}`;
    const source = PNG.sync.read(readFileSync(new URL(`art-src/play_${sex}_vocal.png`, import.meta.url)));
    const sheet = blank(syllables.length * cell, cell), masks = blank(sheet.width, cell);
    for (const [i, shape] of syllables.entries()) {
      const scene = { art: blank(cell, cell), mask: blank(cell, cell) };
      room.data.copy(scene.art.data);
      for (let p = 3; p < scene.mask.data.length; p += 4) scene.mask.data[p] = 255;
      const phase = i * 2 * Math.PI / syllables.length, tilt = 6 * Math.sin(phase);
      const gy = Math.round(302 - 2 * Math.sin(phase - .2));
      const grip = [poleX(gy, tilt), gy];
      if (!layerMode) hangingCable(scene, tilt);
      singingArm(scene, sex, phase, grip, variant);
      const eyelid = i === 9 ? 1 : i === 8 || i === 10 ? .45 : 0;
      // Numa camada não há rosto: a boca e as pálpebras ficam no corte de baixo.
      singer(scene, singingFace(idle, map, source, sex, layerMode ? 'breath' : shape, layerMode ? 0 : eyelid), sex, phase);
      drawStand(scene, stand, tilt, layerMode);
      holdingHand(scene, sex, grip, layerMode);
      PNG.bitblt(scene.art, sheet, 0, 0, cell, cell, i * cell, 0);
      PNG.bitblt(scene.mask, masks, 0, 0, cell, cell, i * cell, 0);
    }
    if (!mapsOnly) save(`room/${name}.png`, sheet);
    if (!layerMode || variant === '.l-jacket') save(`room/${name}.map.png`, masks, 0);
    if (debugMap) debugMap(`${name}.png`, masks.width, masks.height, masks.data.filter((_, i) => i % 4 === 0));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buildVocal();
