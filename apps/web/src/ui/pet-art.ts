// Arte dos pets: folhas de seis quadros por bicho, ícones de comida e imagens dos móveis de pet.
import { FOOD_IDS, type FoodId, type PetItemId, type PetKind } from '@vida-musical/shared';
import { assetUrl, loadImage } from '../core/assets';
import { h } from '../core/dom';

/** Quadros de cada folha, na ordem em que foram desenhados. */
export const PET_FRAME = { idle: 0, blink: 1, stepA: 2, stepB: 3, eat: 4, sleep: 5 } as const;
/** Quadros da folha de emoções (pets/<bicho>_emo.png). */
export const PET_EMO = { petA: 0, petB: 1, hop: 2, sad: 3, cry: 4, beg: 5 } as const;
export const FOOD_ICON = 128;

export type PetSizes = Record<PetKind, { w: number; h: number }> & Partial<Record<`${PetKind}_emo`, { w: number; h: number }>>;
let sizes: Promise<PetSizes> | null = null;
export function loadPetSizes(): Promise<PetSizes> {
  sizes ??= fetch(assetUrl('pets/pets.json')).then((r) => r.json() as Promise<PetSizes>);
  return sizes;
}
export const loadPetSheet = (kind: PetKind): Promise<HTMLImageElement> => loadImage(`pets/${kind}.png`);
export const loadPetEmoSheet = (kind: PetKind): Promise<HTMLImageElement> => loadImage(`pets/${kind}_emo.png`);
export const petItemUrl = (id: PetItemId): string => assetUrl(`house/${id}.png`);

/** Miniatura do bicho parado. */
export function petThumb(kind: PetKind): HTMLCanvasElement {
  const canvas = h('canvas', { class: 'pet-thumb', width: 1, height: 1, 'aria-hidden': true });
  void Promise.all([loadPetSheet(kind), loadPetSizes()]).then(([img, all]) => {
    const { w, h: fh } = all[kind];
    canvas.width = w;
    canvas.height = fh;
    canvas.getContext('2d')!.drawImage(img, 0, 0, w, fh, 0, 0, w, fh);
  }).catch(() => { /* sem a arte, fica só o nome */ });
  return canvas;
}

/** Ícone de uma comida. */
export function foodIcon(id: FoodId): HTMLCanvasElement {
  const canvas = h('canvas', { class: 'pet-thumb food-icon', width: FOOD_ICON, height: FOOD_ICON, 'aria-hidden': true });
  void loadImage('pets/food.png').then((img) => {
    canvas.getContext('2d')!.drawImage(img, FOOD_IDS.indexOf(id) * FOOD_ICON, 0, FOOD_ICON, FOOD_ICON, 0, 0, FOOD_ICON, FOOD_ICON);
  }).catch(() => {});
  return canvas;
}
