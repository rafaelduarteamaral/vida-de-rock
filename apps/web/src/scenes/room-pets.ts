// Pets no quarto: cada bicho anda sozinho, dorme, come e recebe carinho. Os móveis de pet aparecem
// no chão e mudam o que eles fazem (comedouro, caminha, poleiro, casinha). O que é salvo (fome,
// humor, nome, estoque de comida, lugar dos móveis) fica em PlayerState.pets; o resto é só animação.
import {
  FURNITURE_ART, PET_FOODS, PET_ITEM_RANGE, PET_NAME_MAX, canEat, cleanPetName, cuddlePet, feedPet, petDef, petItemDef, petStatus,
  type FoodId, type OwnedPet, type PetDef, type PlacedPetItem, type PlayerState,
} from '@vida-musical/shared';
import { loadImage } from '../core/assets';
import { h } from '../core/dom';
import { PET_FRAME, foodIcon, loadPetSheet, loadPetSizes, type PetSizes } from '../ui/pet-art';

/** Os móveis de pet ficam um pouco à frente da mobília do quarto; os bichos, mais à frente ainda. */
const ITEM_DROP = 30;
const PET_FLOOR = 702;
const WALK_MIN = 110;
const WALK_MAX = 1490;

type Mode = 'idle' | 'walk' | 'eat' | 'sleep' | 'perch';
interface Actor {
  pet: OwnedPet;
  def: PetDef;
  img: HTMLImageElement | null;
  x: number;
  /** Altura dos pés; muda quando o bicho sobe no poleiro. */
  y: number;
  dir: 1 | -1;
  mode: Mode;
  /** Segundos que faltam no que ele está fazendo. */
  timer: number;
  targetX: number;
  /** O que fazer ao chegar em `targetX`. */
  then: Mode;
  clock: number;
  lane: number;
}

export interface RoomPets {
  dialog: HTMLDialogElement;
  /** Móveis de pet: desenhar antes do personagem. */
  drawItems(ctx: CanvasRenderingContext2D): void;
  /** Bichos: atualizar e desenhar depois do personagem. */
  draw(ctx: CanvasRenderingContext2D, dt: number, playerX: number): void;
  /** Bicho ou móvel de pet nesse ponto do cenário: onde o personagem deve ir e como abrir a janela dele. */
  pick(px: number, py: number): { x: number; box: [number, number, number, number]; name: string; open(): void } | null;
}

export function createRoomPets(player: PlayerState, save: () => void): RoomPets {
  const state = player.pets;
  let sizes: PetSizes | null = null;
  const itemArt = new Map<string, HTMLImageElement>();
  const actors: Actor[] = state.owned.map((pet, i) => ({
    pet, def: petDef(pet.kind), img: null, x: 300 + ((i * 263) % 1000), y: PET_FLOOR + (i % 4) * 6, dir: i % 2 ? -1 : 1,
    mode: 'idle', timer: 1 + i * 0.7, targetX: 0, then: 'idle', clock: i * 1.3, lane: PET_FLOOR + (i % 4) * 6,
  }));
  void loadPetSizes().then((s) => { sizes = s; }).catch(() => {});
  for (const actor of actors) void loadPetSheet(actor.pet.kind).then((img) => { actor.img = img; }).catch(() => {});
  for (const item of state.items) void loadImage(`house/${item.id}.png`).then((img) => itemArt.set(item.id, img)).catch(() => {});

  const itemRect = (item: PlacedPetItem): [number, number, number, number] => {
    const [, y, w, hgt] = FURNITURE_ART[item.id];
    return [item.x, y + ITEM_DROP, w, hgt];
  };
  const itemAt = (id: PlacedPetItem['id']): PlacedPetItem | undefined => state.items.find((i) => i.id === id);
  const busyWith = (mode: Mode, me: Actor): boolean => actors.some((a) => a !== me && (a.mode === mode || (a.mode === 'walk' && a.then === mode)));

  function goTo(actor: Actor, x: number, then: Mode): void {
    actor.targetX = Math.max(WALK_MIN, Math.min(WALK_MAX, x));
    actor.then = then;
    actor.mode = 'walk';
    actor.y = actor.lane;
  }

  /** Escolhe o que o bicho faz depois de ficar parado. */
  function decide(actor: Actor, playerX: number): void {
    const roll = Math.random();
    const perch = actor.def.bird ? itemAt('poleiro') : undefined;
    if (perch && roll < 0.45 && !busyWith('perch', actor)) return goTo(actor, perch.x + 46, 'perch');
    if (roll < 0.18) {
      // Soneca: na caminha (ou na casinha, se for o caramelo), se estiver livre; senão, onde está.
      const bed = (actor.pet.kind === 'caramelo' ? itemAt('casinha') : undefined) ?? itemAt('caminha');
      if (bed && !busyWith('sleep', actor)) return goTo(actor, bed.x + FURNITURE_ART[bed.id][2] / 2, 'sleep');
      actor.mode = 'sleep';
      actor.timer = 8 + Math.random() * 8;
      return;
    }
    // Passeio: às vezes atrás do dono, às vezes para um canto qualquer.
    const near = roll > 0.7;
    goTo(actor, near ? playerX + (Math.random() - 0.5) * 220 : WALK_MIN + Math.random() * (WALK_MAX - WALK_MIN), 'idle');
  }

  function arrive(actor: Actor): void {
    actor.mode = actor.then;
    actor.then = 'idle';
    if (actor.mode === 'idle') actor.timer = 2 + Math.random() * 4;
    else if (actor.mode === 'eat') actor.timer = 3.2;
    else if (actor.mode === 'sleep') actor.timer = 10 + Math.random() * 10;
    else if (actor.mode === 'perch') {
      const perch = itemAt('poleiro');
      actor.timer = 12 + Math.random() * 14;
      // No poleiro o pássaro fica em cima da trave.
      if (perch) actor.y = itemRect(perch)[1] + 40;
    }
  }

  function update(actor: Actor, dt: number, playerX: number): void {
    actor.clock += dt;
    if (actor.mode === 'walk') {
      const d = actor.targetX - actor.x;
      const step = actor.def.speed * dt;
      if (Math.abs(d) <= step) { actor.x = actor.targetX; arrive(actor); return; }
      actor.dir = d > 0 ? 1 : -1;
      actor.x += actor.dir * step;
      return;
    }
    actor.timer -= dt;
    if (actor.timer > 0) return;
    if (actor.mode !== 'idle') { actor.mode = 'idle'; actor.y = actor.lane; actor.timer = 1.5 + Math.random() * 3; return; }
    decide(actor, playerX);
  }

  function frameOf(actor: Actor): number {
    switch (actor.mode) {
      case 'walk': return [PET_FRAME.stepA, PET_FRAME.idle, PET_FRAME.stepB, PET_FRAME.idle][Math.floor(actor.clock * (actor.def.speed > 90 ? 8 : 5)) % 4]!;
      case 'eat': return Math.floor(actor.clock * 3) % 2 ? PET_FRAME.eat : PET_FRAME.idle;
      case 'sleep': return PET_FRAME.sleep;
      default: return actor.clock % 3.4 < 0.25 ? PET_FRAME.blink : PET_FRAME.idle;
    }
  }

  /** Balãozinho em pixel art acima do bicho: "z" dormindo, "!" com fome. */
  function bubble(ctx: CanvasRenderingContext2D, x: number, y: number, kind: 'sleep' | 'hungry', clock: number): void {
    ctx.save();
    if (kind === 'sleep') {
      const rise = (clock % 2) / 2;
      ctx.globalAlpha = 1 - rise;
      ctx.fillStyle = '#2b1a1c';
      ctx.fillRect(x + 6, y - 10 - rise * 18, 14, 14);
      ctx.fillStyle = '#fff1c8';
      for (const [dx, dy, w] of [[2, 2, 10], [8, 5, 3], [5, 7, 3], [2, 9, 10]] as const) ctx.fillRect(x + 6 + dx, y - 10 - rise * 18 + dy, w, 3);
    } else if (Math.floor(clock * 2) % 2) {
      ctx.fillStyle = '#2b1a1c';
      ctx.fillRect(x - 7, y - 26, 14, 24);
      ctx.fillStyle = '#ffd35a';
      ctx.fillRect(x - 3, y - 22, 6, 10);
      ctx.fillRect(x - 3, y - 9, 6, 4);
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- janela do bicho e do móvel
  const title = h('h2', { id: 'pet-title' });
  const text = h('p', { id: 'pet-text' });
  const content = h('div', { class: 'pet-content' });
  const status = h('p', { class: 'notice', role: 'status', 'aria-live': 'polite', hidden: true });
  const close = h('button', { type: 'button', text: 'Voltar' });
  const dialog = h('dialog', { class: 'room-info pet-dialog', 'aria-labelledby': title.id, 'aria-describedby': text.id },
    title, text, content, status, h('div', { class: 'room-info-actions' }, close));
  close.onclick = () => dialog.close();
  const say = (message: string): void => { status.textContent = message; status.hidden = !message; };
  const button = (label: string, onClick: () => void, primary = false): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: primary ? 'room-info-confirm' : undefined, text: label });
    b.onclick = onClick;
    return b;
  };
  const bar = (label: string, value: number, color: string): HTMLElement => {
    const fill = h('b');
    fill.style.setProperty('--p', `${Math.round(value)}%`);
    fill.style.setProperty('--c', color);
    return h('div', { class: 'pet-bar' }, h('span', { text: label }), h('i', {}, fill), h('span', { text: `${Math.round(value)}%` }));
  };

  function showPet(actor: Actor, message = ''): void {
    const { pet, def } = actor;
    const now = Date.now();
    const { fome, humor } = petStatus(state, pet, now);
    title.textContent = pet.name;
    text.textContent = `${def.species}. ${fome < 25 ? 'Está com fome!' : humor < 30 ? 'Está tristinho, quer atenção.' : 'Está bem.'}`;
    const name = h('input', { class: 'pet-name', value: pet.name, maxlength: PET_NAME_MAX, 'aria-label': 'Nome do bicho' });
    name.onchange = () => { pet.name = cleanPetName(name.value, def.defaultName); save(); showPet(actor, `Agora ele se chama ${pet.name}.`); };
    const foods = h('div', { class: 'pet-foods' });
    for (const food of PET_FOODS.filter((f) => canEat(pet.kind, f.id))) {
      const b = h('button', { type: 'button' }, foodIcon(food.id), h('span', { text: `${food.name} ×${state.food[food.id]}` }));
      b.disabled = state.food[food.id] < 1;
      b.onclick = () => feed(actor, food.id);
      foods.append(b);
    }
    const hasFood = PET_FOODS.some((f) => canEat(pet.kind, f.id) && state.food[f.id] > 0);
    content.replaceChildren(
      h('div', { class: 'pet-bars' }, bar('Saciedade', fome, '#ffb23e'), bar('Humor', humor, '#ff7fb8')),
      name, foods,
      ...(hasFood ? [] : [h('p', { text: 'Sem comida para ele na despensa. Compre no pet shop.' })]),
      h('div', { class: 'room-info-actions' }, button('Fazer carinho', () => {
        const done = cuddlePet(state, pet, Date.now());
        if (done) save();
        showPet(actor, done ? `${pet.name} adorou o carinho.` : `${pet.name} acabou de ganhar carinho. Espere um pouquinho.`);
      })),
    );
    say(message);
  }

  function feed(actor: Actor, food: FoodId): void {
    const { pet } = actor;
    if (!feedPet(state, pet, food, Date.now())) return showPet(actor, `${pet.name} está de barriga cheia.`);
    save();
    // Com comedouro no quarto, ele vai até lá para comer; sem, come onde está.
    const bowl = itemAt('comedouro');
    if (bowl) goTo(actor, bowl.x - 14, 'eat');
    else { actor.mode = 'eat'; actor.timer = 3.2; actor.y = actor.lane; }
    if (bowl) actor.dir = 1;
    showPet(actor, `${pet.name} está comendo.`);
  }

  function showItem(item: PlacedPetItem, message = ''): void {
    const def = petItemDef(item.id);
    title.textContent = def.name;
    text.textContent = def.about;
    const move = (dx: number): void => {
      const max = PET_ITEM_RANGE.maxX - FURNITURE_ART[item.id][2];
      item.x = Math.max(PET_ITEM_RANGE.minX, Math.min(max, item.x + dx * PET_ITEM_RANGE.step));
      save();
    };
    content.replaceChildren(h('div', { class: 'room-info-actions' },
      button('◀ Para a esquerda', () => move(-1)), button('Para a direita ▶', () => move(1))));
    say(message || 'Use os botões para mudar a peça de lugar.');
  }

  return {
    dialog,
    drawItems(ctx) {
      for (const item of state.items) {
        const img = itemArt.get(item.id);
        if (!img) continue;
        const [x, y, w, hgt] = itemRect(item);
        ctx.drawImage(img, x, y, w, hgt);
      }
    },
    draw(ctx, dt, playerX) {
      if (!sizes) return;
      const now = Date.now();
      for (const actor of [...actors].sort((a, b) => a.y - b.y)) {
        update(actor, dt, playerX);
        if (!actor.img) continue;
        const { w, h: fh } = sizes[actor.pet.kind];
        const x = Math.round(actor.x), y = Math.round(actor.y);
        if (actor.mode !== 'perch') {
          ctx.fillStyle = '#38251f45';
          ctx.beginPath();
          ctx.ellipse(x, y, w * 0.32, 5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.save();
        ctx.translate(x, y - fh + 2);
        ctx.scale(actor.dir, 1);
        ctx.drawImage(actor.img, frameOf(actor) * w, 0, w, fh, -w / 2, 0, w, fh);
        ctx.restore();
        if (actor.mode === 'sleep') bubble(ctx, x, y - fh, 'sleep', actor.clock);
        else if (petStatus(state, actor.pet, now).fome < 25) bubble(ctx, x, y - fh, 'hungry', actor.clock);
      }
    },
    pick(px, py) {
      if (sizes) {
        for (const actor of [...actors].sort((a, b) => b.y - a.y)) {
          const { w, h: fh } = sizes[actor.pet.kind];
          const box: [number, number, number, number] = [actor.x - w / 2, actor.y - fh, w, fh];
          if (Math.abs(px - actor.x) <= w / 2 + 6 && py >= actor.y - fh - 6 && py <= actor.y + 8) {
            return { x: actor.x, box, name: actor.pet.name, open: () => { showPet(actor); dialog.showModal(); close.focus({ preventScroll: true }); } };
          }
        }
      }
      for (const item of [...state.items].reverse()) {
        const box = itemRect(item);
        const [x, y, w, hgt] = box;
        if (px >= x && px <= x + w && py >= y && py <= y + hgt) {
          return { x: x + w / 2, box, name: petItemDef(item.id).name, open: () => { showItem(item); dialog.showModal(); } };
        }
      }
      return null;
    },
  };
}
