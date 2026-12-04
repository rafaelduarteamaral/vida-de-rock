import {
  EMPTY_PART, HAIR_COLORS, PARTS, SEXES, SKINS, classicLook,
  type CharacterLook, type Sex,
} from '@vida-musical/shared';
import { loadImage } from '../core/assets';
import { ctx2d } from '../core/dom';

// Avatar do criador: camadas 512×512 desenhadas no mesmo estilo do boneco do jogo
// (geradas em tools/art-src/creator e recortadas por tools/extract-creator-layers.py).

/** Lado, em pixels, das camadas e dos quadros do personagem. */
export const LAYER_SIZE = 512;

type TintMode = 'skin' | 'hair';
type RGB = readonly [number, number, number];

const images = new Map<string, HTMLImageElement>();
const tinted = new Map<string, HTMLCanvasElement>();
const classicImages = new Map<Sex, HTMLImageElement>();

export function hasClassicHead(look: CharacterLook): boolean {
  return look.hair === 'original' && look.hairColor === 'original' && look.skin === 'original' && look.face === 'original';
}

export function hasClassicBody(look: CharacterLook): boolean {
  const classic = classicLook(look.sex);
  return look.skin === classic.skin && look.top === classic.top && look.outer === classic.outer
    && look.bottom === classic.bottom && look.shoes === classic.shoes;
}

export function classicSprite(sex: Sex): HTMLImageElement | undefined {
  return classicImages.get(sex);
}

async function loadClassicSprite(sex: Sex): Promise<void> {
  if (classicImages.has(sex)) return;
  const sprite = await loadImage(`character/${sex === 'masculina' ? 'm' : 'f'}/idle_0.png`);
  classicImages.set(sex, sprite);
}

/** Peças sem imagem: o rosto original já faz parte do corpo base. */
const hasLayer = (cat: string, id: string): boolean =>
  !(cat === 'face' && id === 'original') && id !== EMPTY_PART.outer && id !== EMPTY_PART.shoes;

function layerKeys(): string[] {
  const keys = ['base/corpo'];
  for (const cat of ['hair', 'face', 'top', 'outer', 'bottom', 'shoes'] as const)
    for (const [id] of PARTS[cat]) if (hasLayer(cat, id)) keys.push(`${cat}/${id}`);
  return keys;
}

/** Carrega todas as camadas dos dois sexos e o boneco original do jogo. */
export async function loadAvatarLayers(): Promise<void> {
  const keys = layerKeys();
  await Promise.all(SEXES.flatMap((sex) => [loadLayers(sex, keys), loadClassicSprite(sex)]));
}

/** No quarto o personagem usa os quadros detalhados do jogo; basta o boneco original. */
export async function loadEquippedAvatar(look: CharacterLook): Promise<void> {
  await loadClassicSprite(look.sex);
}

/** Cabelo e rosto escolhidos, para desenhar por cima dos quadros carecas do quarto. */
export async function loadHeadLayers(look: CharacterLook): Promise<void> {
  const keys = [`hair/${look.hair}`];
  if (hasLayer('face', look.face)) keys.push(`face/${look.face}`);
  await loadLayers(look.sex, keys);
}

export function headLayers(look: CharacterLook): { hair: CanvasImageSource | null; face: CanvasImageSource | null } {
  return {
    hair: layerImage(look, `hair/${look.hair}`, 'hair'),
    face: hasLayer('face', look.face) ? layerImage(look, `face/${look.face}`, 'skin') : null,
  };
}

async function loadLayers(sex: Sex, keys: readonly string[]): Promise<void> {
  await Promise.all(keys.map(async (key) => {
    const id = `${sex}/${key}`;
    if (!images.has(id)) images.set(id, await loadImage(`avatar/${id}.png`));
  }));
}

/** Camadas na ordem de desenho, de trás para a frente. */
export function avatarLayers(look: CharacterLook): (CanvasImageSource | null)[] {
  const part = (cat: string, id: string, mode?: TintMode) => hasLayer(cat, id) ? layerImage(look, `${cat}/${id}`, mode) : null;
  return [
    layerImage(look, 'base/corpo', 'skin'),
    part('bottom', look.bottom),
    part('shoes', look.shoes),
    part('top', look.top),
    part('outer', look.outer),
    part('face', look.face, 'skin'),
    part('hair', look.hair, 'hair'),
  ];
}

const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const clamp = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));

/** Tom médio da pele e do cabelo na arte original; o sombreado é proporcional a ele. */
const ORIGIN: Record<TintMode, Record<Sex, RGB>> = {
  skin: { masculina: [244, 185, 134], feminina: [252, 194, 136] },
  hair: { masculina: [87, 68, 64], feminina: [89, 64, 60] },
};

/** Pele: tons alaranjados claros (exclui contorno, olhos, boca e roupa íntima). */
function isSkin(r: number, g: number, b: number): boolean {
  return r >= 150 && r > g && g > b && r - b >= 50 && r - g >= 25 && r - g <= 110;
}

function layerImage(look: CharacterLook, key: string, mode?: TintMode): CanvasImageSource | null {
  const source = images.get(`${look.sex}/${key}`);
  if (!source) return null;
  const variant = mode === 'skin' ? look.skin : mode === 'hair' ? look.hairColor : 'original';
  // O moicano traz a lateral raspada (pele) desenhada na camada do cabelo: ela segue a cor da pele.
  const skinVariant = mode === 'hair' ? look.skin : 'original';
  if (!mode || (variant === 'original' && skinVariant === 'original')) return source;

  const cacheKey = `${look.sex}/${key}/${variant}/${skinVariant}`;
  const hit = tinted.get(cacheKey);
  if (hit) return hit;

  // 'original' em uma região = não pintar aquela região (a arte já está no tom certo).
  const swatch = variant === 'original' ? undefined : (mode === 'skin' ? SKINS : HAIR_COLORS).find(([id]) => id === variant);
  const skinSwatch = skinVariant === 'original' ? undefined : SKINS.find(([id]) => id === skinVariant);
  if (!swatch && !skinSwatch) return source;
  const target = swatch ? hex(swatch[1]) : null;
  const origin = ORIGIN[mode][look.sex];
  const skinTarget = skinSwatch ? hex(skinSwatch[1]) : null;
  const skinOrigin = ORIGIN.skin[look.sex];

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = LAYER_SIZE;
  const ctx = ctx2d(canvas);
  ctx.drawImage(source, 0, 0, LAYER_SIZE, LAYER_SIZE);
  const data = ctx.getImageData(0, 0, LAYER_SIZE, LAYER_SIZE);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue;
    const r = px[i]!, g = px[i + 1]!, b = px[i + 2]!;
    const skinPixel = isSkin(r, g, b);
    let to: RGB | null, from: RGB;
    if (mode === 'skin') {
      if (!skinPixel) continue;
      to = target; from = origin;
    } else if (skinPixel) {
      to = skinTarget; from = skinOrigin;
    } else {
      // Cabelo: preserva o contorno escuro.
      if (Math.max(r, g, b) < 42) continue;
      to = target; from = origin;
    }
    if (!to) continue;
    px[i] = clamp((to[0] * r) / from[0]);
    px[i + 1] = clamp((to[1] * g) / from[1]);
    px[i + 2] = clamp((to[2] * b) / from[2]);
  }
  ctx.putImageData(data, 0, 0);
  tinted.set(cacheKey, canvas);
  return canvas;
}

/** Desenha o avatar num canvas quadrado de qualquer tamanho. */
export function drawAvatar(canvas: HTMLCanvasElement, look: CharacterLook): void {
  const ctx = ctx2d(canvas);
  const size = canvas.width;
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.imageSmoothingEnabled = size < LAYER_SIZE;
  ctx.imageSmoothingQuality = 'high';
  if (look.mirror) {
    ctx.translate(size, 0);
    ctx.scale(-1, 1);
  }
  const original = hasClassicBody(look) && hasClassicHead(look) ? classicSprite(look.sex) : undefined;
  const layers = original ? [original] : avatarLayers(look);
  for (const img of layers) {
    if (img) ctx.drawImage(img, 0, 0, size, size);
  }
  ctx.restore();
}

export function avatarSprite(look: CharacterLook, size = LAYER_SIZE): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  drawAvatar(canvas, look);
  return canvas;
}
