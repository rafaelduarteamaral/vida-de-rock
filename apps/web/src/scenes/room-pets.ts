// Pets no quarto: cada bicho anda sozinho, dorme, come e recebe carinho. Os móveis de pet são peças
// da casa (vão para o baú e mudam de lugar pelo Baú, como qualquer móvel); os que estão no quarto
// mudam o que os bichos fazem (comedouro, caminha, poleiro, casinha). O que é salvo (fome, humor,
// nome, estoque de comida) fica em PlayerState.pets; o resto é só animação.
import {
  BOWL_CAPACITY, FOOD_IDS, PET_FOODS, PET_SEEKS_FOOD, bowlFoodFor, bowlPortions, catchUpBowl, eatFromBowl, foodDef, serveFood, PET_NAME_MAX, canEat, cheerPet, cleanPetName, cuddlePet, feedPet, petDef, petFeeling,
  floorOffset, furnitureDef, isPetItem, petItemDef, petItemsIn, petMoodLine, petStatus, placedRect,
  type FoodId, type HouseState, type OwnedPet, type PetDef, type PetFeeling, type PetItemId, type PlayerState,
} from '@vida-musical/shared';
import { loadImage } from '../core/assets';
import { h } from '../core/dom';
import { FOOD_ICON, PET_EMO, PET_FRAME, foodIcon, loadPetEmoSheet, loadPetSheet, loadPetSizes, type PetSizes } from '../ui/pet-art';

/** Os bichos ficam à frente da mobília do quarto (e dos móveis de pet). */
const PET_FLOOR = 702;
const WALK_MIN = 110;
const WALK_MAX = 1490;

/** Quanto dura o carinho, em segundos, e de quanto em quanto tempo sai um coraçãozinho. */
export const CUDDLE_TIME = 2.8;
/** Batida da dança dos bichos quando o dono toca (a mesma do amplificador). */
const BEAT = 0.34;

/**
 * O que o bicho está fazendo. Além do básico (parado, andando, comendo, dormindo, no poleiro), os
 * sentimentos têm poses próprias: pedindo (fome ou carência), amuado (triste), prostrado (faminto),
 * pulinho de alegria, dançando com a música, esperando o dono chegar e recebendo carinho.
 */
type Mode = 'idle' | 'walk' | 'eat' | 'sleep' | 'perch' | 'beg' | 'sad' | 'mope' | 'hop' | 'dance' | 'wait' | 'cuddle';

// Ícones em pixel art dos balões (X = cheio, o = contorno interno mais escuro).
const HEART = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];
const BROKEN = ['.XX.XX.', 'XXX.XXX', 'XX.XXXX', '.XX.XX.', '..X.X..', '...X...'];
const NOTE = ['...XX', '...XX', '...X.', '...X.', '.XXX.', 'XXXX.', '.XX..'];
const QUESTION = ['.XXX.', 'X...X', '...X.', '..X..', '.....', '..X..'];

interface Heart { x: number; y: number; age: number; big: boolean; drift: number }
interface Actor {
  pet: OwnedPet;
  def: PetDef;
  img: HTMLImageElement | null;
  /** Folha de poses de emoção (carinho, pulo, triste, chorando, pedindo); sem ela, usa as poses básicas. */
  emo: HTMLImageElement | null;
  feeling: PetFeeling;
  /** Segundos até conferir de novo o que ele sente, e até o próximo ganho de humor com a música. */
  feelIn: number;
  cheerIn: number;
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
  /** Já recebeu a comida na mão: ao chegar no comedouro só falta a animação de comer. */
  fed: boolean;
  clock: number;
  lane: number;
}

export interface RoomPets {
  dialog: HTMLDialogElement;
  /** Quanto há no comedouro (os móveis em si são desenhados com a casa): desenhar antes do personagem. */
  drawItems(ctx: CanvasRenderingContext2D): void;
  /** Bichos: atualizar e desenhar depois do personagem. `music` = o dono está tocando o instrumento. */
  draw(ctx: CanvasRenderingContext2D, dt: number, playerX: number, music: boolean): void;
  /** Tempo de carinho em andamento (0 a CUDDLE_TIME), ou null se ninguém está ganhando carinho. */
  cuddleTime(): number | null;
  /** Bicho ou móvel de pet nesse ponto do cenário: onde o personagem deve ir e como abrir a janela dele. */
  pick(px: number, py: number): { x: number; box: [number, number, number, number]; name: string; open(): void } | null;
}

export interface RoomPetsHooks {
  save(): void;
  /**
   * O jogador pediu para fazer carinho: o personagem deve ir até `x`, virar para `face` e chamar
   * `begin()` ao chegar. `cancel()` desiste (o bicho volta ao que estava fazendo).
   */
  cuddle(request: { x: number; face: 1 | -1; name: string; begin(): void; cancel(): void }): void;
  /** Recado para a dica do quarto (ex.: como o bicho reagiu ao carinho). */
  say(message: string): void;
  /** Onde fica o instrumento, para os bichos se juntarem quando o dono toca. */
  musicX: number;
  /** A casa: os móveis de pet postos no quarto são os que os bichos usam. */
  house: HouseState;
}

/** Móvel de pet posto no quarto, com o retângulo em que é desenhado. */
interface PetPiece { id: PetItemId; x: number; rect: [number, number, number, number] }

export function createRoomPets(player: PlayerState, hooks: RoomPetsHooks): RoomPets {
  const { save } = hooks;
  const state = player.pets;
  /** Móveis de pet do quarto agora (o jogador pode mudá-los de lugar ou guardá-los pelo Baú). */
  const pieces = (): PetPiece[] => hooks.house.placed.flatMap((p) => {
    if (p.room && p.room !== 'quarto') return [];
    const id = p.item;
    if (!isPetItem(id)) return [];
    const def = furnitureDef(id, 'guitarra');
    const [x, y, w, hgt] = placedRect(def, p);
    return [{ id, x, rect: [x, y + floorOffset(def, 'quarto'), w, hgt] }];
  });
  const items = (): readonly PetItemId[] => petItemsIn(hooks.house);
  let sizes: PetSizes | null = null;
  const actors: Actor[] = state.owned.map((pet, i) => ({
    pet, def: petDef(pet.kind), img: null, emo: null, feeling: petFeeling(items(), pet, Date.now()), feelIn: 0, cheerIn: 10, x: 300 + ((i * 263) % 1000), y: PET_FLOOR + (i % 4) * 6, dir: i % 2 ? -1 : 1,
    mode: 'idle', timer: 1 + i * 0.7, targetX: 0, then: 'idle', fed: false, clock: i * 1.3, lane: PET_FLOOR + (i % 4) * 6,
  }));
  void loadPetSizes().then((s) => { sizes = s; }).catch(() => {});
  for (const actor of actors) {
    void loadPetSheet(actor.pet.kind).then((img) => { actor.img = img; }).catch(() => {});
    void loadPetEmoSheet(actor.pet.kind).then((img) => { actor.emo = img; }).catch(() => {});
  }
  let foodSheet: HTMLImageElement | null = null;
  void loadImage('pets/food.png').then((img) => { foodSheet = img; }).catch(() => {});
  // Enquanto o jogador esteve fora, quem teve fome comeu do comedouro.
  if (catchUpBowl(state, items(), Date.now())) save();
  const hearts: Heart[] = [];
  let cuddling: Actor | null = null;
  let music = false;

  const itemAt = (id: PetItemId): PetPiece | undefined => pieces().find((i) => i.id === id);
  const busyWith = (mode: Mode, me: Actor): boolean => actors.some((a) => a !== me && (a.mode === mode || (a.mode === 'walk' && a.then === mode)));

  function goTo(actor: Actor, x: number, then: Mode): void {
    actor.targetX = Math.max(WALK_MIN, Math.min(WALK_MAX, x));
    actor.then = then;
    actor.mode = 'walk';
    actor.y = actor.lane;
  }

  /** Lado do dono em que o bicho para quando vem pedir alguma coisa. */
  const beside = (actor: Actor, playerX: number, gap: number): number => playerX + (actor.x < playerX ? -gap : gap);

  /** Escolhe o que o bicho faz depois de ficar parado. O sentimento manda mais que o acaso. */
  function decide(actor: Actor, playerX: number): void {
    const roll = Math.random();
    const bowl = itemAt('comedouro');
    // Fome e comida servida: vai sozinho até o comedouro.
    if (bowl && petStatus(items(), actor.pet, Date.now()).fome < PET_SEEKS_FOOD && bowlFoodFor(state, actor.pet.kind)) {
      return goTo(actor, bowl.x - 14, 'eat');
    }
    switch (actor.feeling) {
      case 'faminto':
        // Sem forças: vai até o pote vazio (ou até o dono) e se deita ali.
        return goTo(actor, bowl ? bowl.x - 14 : beside(actor, playerX, 70), 'mope');
      case 'com_fome':
        // Metade das vezes fica olhando o pote vazio; na outra, vem pedir ao dono.
        if (bowl && roll < 0.5) return goTo(actor, bowl.x - 14, 'beg');
        return goTo(actor, beside(actor, playerX, 64 + Math.random() * 30), 'beg');
      case 'carente':
        // Segue o dono e fica pedindo, olhando para cima.
        return goTo(actor, beside(actor, playerX, 64 + Math.random() * 30), 'beg');
      case 'triste':
        // Vai se amuar no canto mais longe do dono.
        return goTo(actor, playerX > (WALK_MIN + WALK_MAX) / 2 ? WALK_MIN + Math.random() * 120 : WALK_MAX - Math.random() * 120, 'sad');
      default:
    }
    // Quem está bem vem ouvir a música e dança perto do instrumento.
    if (music) return goTo(actor, hooks.musicX + (Math.random() - 0.5) * 420, 'dance');
    if (actor.feeling === 'feliz' && roll > 0.82) { actor.mode = 'hop'; actor.timer = 0.9; return; }
    const perch = actor.def.bird ? itemAt('poleiro') : undefined;
    if (perch && roll < 0.45 && !busyWith('perch', actor)) return goTo(actor, perch.x + 46, 'perch');
    if (roll < 0.18) {
      // Soneca: na caminha (ou na casinha, se for o caramelo), se estiver livre; senão, onde está.
      const bed = (actor.pet.kind === 'caramelo' ? itemAt('casinha') : undefined) ?? itemAt('caminha');
      if (bed && !busyWith('sleep', actor)) return goTo(actor, bed.x + bed.rect[2] / 2, 'sleep');
      actor.mode = 'sleep';
      actor.timer = 8 + Math.random() * 8;
      return;
    }
    // Passeio: bicho feliz anda mais atrás do dono; os outros, para um canto qualquer.
    const near = roll > (actor.feeling === 'feliz' ? 0.5 : 0.75);
    goTo(actor, near ? playerX + (Math.random() - 0.5) * 220 : WALK_MIN + Math.random() * (WALK_MAX - WALK_MIN), 'idle');
  }

  function arrive(actor: Actor, playerX: number): void {
    actor.mode = actor.then;
    actor.then = 'idle';
    const faceOwner = (): void => { actor.dir = playerX < actor.x ? -1 : 1; };
    switch (actor.mode) {
      case 'idle': actor.timer = 2 + Math.random() * 4; break;
      case 'eat': {
        // No comedouro: come uma porção do que tiver para ele (se outro bicho não comeu antes).
        const food = actor.fed ? 'ok' : eatFromBowl(state, items(), actor.pet, Date.now());
        actor.fed = false;
        actor.dir = 1;
        if (food) { actor.timer = 3.2; if (food !== 'ok') { save(); hooks.say(`${actor.pet.name} foi comer no comedouro (${foodDef(food).name}).`); } }
        else { actor.mode = 'beg'; actor.timer = 3; }
        break;
      }
      case 'sleep': actor.timer = 10 + Math.random() * 10; break;
      case 'beg': actor.timer = 3 + Math.random() * 2; faceOwner(); break;
      case 'sad': actor.timer = 7 + Math.random() * 6; actor.dir = actor.x < (WALK_MIN + WALK_MAX) / 2 ? -1 : 1; break; // de costas para o quarto
      case 'mope': actor.timer = 6 + Math.random() * 4; break;
      case 'dance': actor.timer = 4 + Math.random() * 3; actor.dir = hooks.musicX < actor.x ? -1 : 1; break;
      case 'perch': {
        const perch = itemAt('poleiro');
        actor.timer = 12 + Math.random() * 14;
        // No poleiro o pássaro fica em cima da trave.
        if (perch) actor.y = perch.rect[1] + 40;
        break;
      }
      default:
    }
  }

  function update(actor: Actor, dt: number, playerX: number): void {
    actor.clock += dt;
    actor.feelIn -= dt;
    if (actor.feelIn <= 0) {
      const before = actor.feeling;
      actor.feeling = petFeeling(items(), actor.pet, Date.now());
      actor.feelIn = 1.5;
      // Mudou de humor: larga o passeio à toa e reage (quem dorme, come ou ganha carinho termina primeiro).
      if (before !== actor.feeling && (actor.mode === 'idle' || (actor.mode === 'walk' && actor.then === 'idle') || actor.mode === 'perch')) {
        actor.mode = 'idle'; actor.y = actor.lane; actor.timer = 0.2;
      }
    }
    if (actor.mode === 'wait') {
      // Esperando o dono chegar para o carinho: parado, olhando para ele.
      actor.dir = playerX < actor.x ? -1 : 1;
      actor.timer -= dt;
      if (actor.timer <= 0) { actor.mode = 'idle'; actor.timer = 1; if (cuddling === actor) cuddling = null; }
      return;
    }
    if (actor.mode === 'cuddle') {
      actor.timer -= dt;
      // Coraçõezinhos durante o carinho; o coração grande sai no fim.
      if (Math.floor((actor.timer + dt) / 0.7) !== Math.floor(actor.timer / 0.7) && actor.timer > 0.4) spawnHeart(actor, false);
      if (actor.timer <= 0) finishCuddle(actor);
      return;
    }
    if (actor.mode === 'walk') {
      const d = actor.targetX - actor.x;
      // Triste anda arrastado; com a música tocando, quem está bem corre para ouvir.
      const pace = actor.feeling === 'triste' || actor.feeling === 'faminto' ? 0.5 : actor.then === 'dance' ? 1.4 : 1;
      const step = actor.def.speed * pace * dt;
      if (Math.abs(d) <= step) { actor.x = actor.targetX; arrive(actor, playerX); return; }
      actor.dir = d > 0 ? 1 : -1;
      actor.x += actor.dir * step;
      return;
    }
    if (actor.mode === 'dance') {
      // Ouvir o dono tocar deixa o bicho contente, aos poucos.
      actor.cheerIn -= dt;
      if (actor.cheerIn <= 0) { actor.cheerIn = 10; cheerPet(items(), actor.pet, Date.now(), 2); save(); }
      if (!music) actor.timer = 0;
    }
    actor.timer -= dt;
    if (actor.timer > 0) return;
    if (actor.mode !== 'idle') {
      // Enquanto a música toca, quem dança continua dançando.
      if (actor.mode === 'dance' && music) { actor.timer = 4; return; }
      actor.mode = 'idle'; actor.y = actor.lane; actor.timer = actor.mode === 'idle' ? 1 + Math.random() * 2.5 : 1;
      return;
    }
    decide(actor, playerX);
  }

  function spawnHeart(actor: Actor, big: boolean): void {
    const fh = sizes?.[actor.pet.kind].h ?? 60;
    hearts.push({ x: actor.x + actor.dir * 14 + (Math.random() - 0.5) * 16, y: actor.y - fh - 4, age: 0, big, drift: (Math.random() - 0.5) * 30 });
  }

  function finishCuddle(actor: Actor): void {
    const { pet } = actor;
    const before = actor.feeling;
    const gain = cuddlePet(items(), pet, Date.now());
    if (gain) save();
    cuddling = null;
    spawnHeart(actor, true);
    actor.feeling = petFeeling(items(), pet, Date.now());
    // Depois do carinho, um pulinho de alegria; de barriga vazia, só um olhar agradecido.
    actor.mode = before === 'faminto' || before === 'com_fome' ? 'beg' : 'hop';
    actor.timer = actor.mode === 'hop' ? 0.9 : 2.5;
    hooks.say(!gain ? `${pet.name} adorou, mas já estava cheio de carinho.`
      : before === 'faminto' || before === 'com_fome' ? `${pet.name} gostou do carinho, mas a barriga continua roncando.`
      : before === 'triste' || before === 'carente' ? `${pet.name} estava precisando disso! Humor +${gain}.`
      : `${pet.name} adorou o carinho. Humor +${gain}.`);
  }

  /** Quadro a desenhar: [folha de emoções?, índice]. Sem a folha de emoções, cai numa pose básica parecida. */
  function frameOf(actor: Actor): [emo: boolean, index: number] {
    const emo = (index: number, fallback: number): [boolean, number] => (actor.emo ? [true, index] : [false, fallback]);
    switch (actor.mode) {
      case 'walk': return [false, [PET_FRAME.stepA, PET_FRAME.idle, PET_FRAME.stepB, PET_FRAME.idle][Math.floor(actor.clock * (actor.def.speed > 90 ? 8 : 5)) % 4]!];
      case 'eat': return [false, Math.floor(actor.clock * 3) % 2 ? PET_FRAME.eat : PET_FRAME.idle];
      case 'sleep': return [false, PET_FRAME.sleep];
      case 'cuddle': return emo(Math.floor(actor.clock / 0.24) % 2 ? PET_EMO.petB : PET_EMO.petA, PET_FRAME.blink);
      case 'hop': return emo(PET_EMO.hop, PET_FRAME.idle);
      case 'dance': return Math.floor(actor.clock / BEAT) % 2 ? emo(PET_EMO.hop, PET_FRAME.blink) : [false, PET_FRAME.idle];
      case 'beg':
      case 'wait': return emo(PET_EMO.beg, PET_FRAME.idle);
      case 'sad': return emo(PET_EMO.sad, PET_FRAME.idle);
      case 'mope': return emo(PET_EMO.cry, PET_FRAME.sleep);
      default: return [false, actor.clock % 3.4 < 0.25 ? PET_FRAME.blink : PET_FRAME.idle];
    }
  }

  /** Altura do pulo (em pixels acima do chão) para os pulinhos de alegria e a dança. */
  function lift(actor: Actor): number {
    if (actor.mode === 'hop') return Math.abs(Math.sin((0.9 - actor.timer) / 0.45 * Math.PI)) * 22;
    if (actor.mode === 'dance') return Math.abs(Math.sin(actor.clock / BEAT * Math.PI)) * 9;
    return 0;
  }

  function pixels(ctx: CanvasRenderingContext2D, rows: readonly string[], x: number, y: number, px: number, color: string): void {
    // Contorno escuro: a forma deslocada um pixel para cada lado, por baixo.
    ctx.fillStyle = '#2b1a1c';
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      rows.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === 'X') ctx.fillRect(x + (c + dx) * px, y + (r + dy) * px, px, px); }));
    }
    ctx.fillStyle = color;
    rows.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === 'X') ctx.fillRect(x + c * px, y + r * px, px, px); }));
  }

  /** Balão de pensamento com um ícone dentro, acima da cabeça do bicho. */
  function thought(ctx: CanvasRenderingContext2D, x: number, top: number, clock: number, paint: (cx: number, cy: number) => void): void {
    const y = top - 34 + Math.round(Math.sin(clock * 2.4) * 2);
    ctx.fillStyle = '#2b1a1c';
    ctx.fillRect(x - 19, y - 17, 38, 34);
    ctx.fillRect(x - 4, y + 17, 8, 5);
    ctx.fillStyle = '#fff1c8';
    ctx.fillRect(x - 16, y - 14, 32, 28);
    ctx.fillRect(x - 2, y + 14, 4, 5);
    paint(x, y);
  }

  /** O que o bicho mostra acima da cabeça conforme o que sente ou faz. */
  function bubbleFor(ctx: CanvasRenderingContext2D, actor: Actor, x: number, top: number): void {
    const { clock, mode, feeling } = actor;
    if (mode === 'cuddle' || mode === 'eat' || mode === 'hop') return;
    if (mode === 'sleep') return bubble(ctx, x, top, 'sleep', clock);
    if (mode === 'dance') {
      // Notas subindo enquanto ele dança.
      const rise = (clock % 1.4) / 1.4;
      ctx.save();
      ctx.globalAlpha = 1 - rise * rise;
      pixels(ctx, NOTE, Math.round(x + 8 + Math.sin(clock * 3) * 5), Math.round(top - 12 - rise * 34), 3, '#9de8ff');
      ctx.restore();
      return;
    }
    if (feeling === 'faminto' || feeling === 'com_fome') {
      // Pensa na comida preferida; faminto, o balão não some.
      if (feeling === 'com_fome' && clock % 4 > 2.6) return;
      const food = actor.def.diet[0]!;
      return thought(ctx, x, top, clock, (cx, cy) => {
        if (foodSheet) ctx.drawImage(foodSheet, FOOD_IDS.indexOf(food) * FOOD_ICON, 0, FOOD_ICON, FOOD_ICON, cx - 13, cy - 13, 26, 26);
        else pixels(ctx, QUESTION, cx - 7, cy - 9, 3, '#d5a11c');
      });
    }
    if (feeling === 'triste') return thought(ctx, x, top, clock, (cx, cy) => pixels(ctx, BROKEN, cx - 10, cy - 9, 3, '#8fa3c8'));
    if (feeling === 'carente' && clock % 4 < 3) {
      return thought(ctx, x, top, clock, (cx, cy) => {
        pixels(ctx, HEART, cx - 14, cy - 8, 3, '#ff7fb8');
        pixels(ctx, QUESTION, cx + 6, cy - 9, 2, '#d5a11c');
      });
    }
  }

  function drawHearts(ctx: CanvasRenderingContext2D, dt: number): void {
    for (let i = hearts.length - 1; i >= 0; i--) {
      const hrt = hearts[i]!;
      hrt.age += dt;
      const life = hrt.age / (hrt.big ? 1.8 : 1.1);
      if (life >= 1) { hearts.splice(i, 1); continue; }
      // O coração grande "estoura" da cabeça: cresce rápido, sobe e some.
      const px = hrt.big ? Math.min(6, 2 + Math.floor(hrt.age * 16)) : 3;
      ctx.save();
      ctx.globalAlpha = life < 0.7 ? 1 : (1 - life) / 0.3;
      pixels(ctx, HEART, Math.round(hrt.x + hrt.drift * life - 3.5 * px), Math.round(hrt.y - life * (hrt.big ? 70 : 44) - 6 * px), px, hrt.big ? '#ff4f7b' : '#ff9ec4');
      ctx.restore();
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
    const { fome, humor } = petStatus(items(), pet, now);
    title.textContent = pet.name;
    text.textContent = `${def.species}. ${petMoodLine(items(), pet, now)}`;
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
      h('p', { text: itemAt('comedouro') ? 'Dica: encha o comedouro e ele vai comer sozinho quando tiver fome.' : hasFood ? 'Com um comedouro em casa, ele come sozinho quando tem fome.' : 'Sem comida para ele na despensa. Compre no pet shop.' }),
      h('div', { class: 'room-info-actions' }, button('Fazer carinho', () => requestCuddle(actor), true)),
    );
    say(message);
  }

  /** Carinho: a janela fecha, o bicho espera, o dono vai até ele e a animação acontece no quarto. */
  function requestCuddle(actor: Actor): void {
    if (cuddling) return;
    dialog.close();
    const w = sizes?.[actor.pet.kind].w ?? 90;
    actor.mode = 'wait';
    actor.timer = 12;
    actor.y = actor.lane;
    cuddling = actor;
    // O dono chega pelo lado em que o bicho já está olhando e para a um braço de distância da cabeça.
    const side = actor.dir;
    hooks.cuddle({
      x: actor.x + side * (w * 0.3 + 74), face: side > 0 ? -1 : 1, name: actor.pet.name,
      begin: () => { if (cuddling === actor) { actor.mode = 'cuddle'; actor.timer = CUDDLE_TIME; actor.clock = 0; } },
      cancel: () => { if (cuddling === actor) { cuddling = null; actor.mode = 'idle'; actor.timer = 1; } },
    });
  }

  function feed(actor: Actor, food: FoodId): void {
    const { pet } = actor;
    if (!feedPet(state, items(), pet, food, Date.now())) return showPet(actor, `${pet.name} está de barriga cheia.`);
    save();
    // Com comedouro no quarto, ele vai até lá para comer; sem, come onde está.
    const bowl = itemAt('comedouro');
    if (bowl) { goTo(actor, bowl.x - 14, 'eat'); actor.fed = true; }
    else { actor.mode = 'eat'; actor.timer = 3.2; actor.y = actor.lane; }
    showPet(actor, `${pet.name} está comendo.`);
  }

  /** Mudar de lugar e guardar é pelo Baú, como os outros móveis da casa. */
  const BAU_TIP = 'Para mudar a peça de lugar ou guardá-la, abra o Baú.';

  function showItem(item: PetPiece, message = ''): void {
    const def = petItemDef(item.id);
    title.textContent = def.name;
    text.textContent = def.about;
    if (item.id !== 'comedouro') {
      content.replaceChildren();
      return say(message || BAU_TIP);
    }
    // Comedouro: o jogador serve a comida da despensa e os bichos comem sozinhos quando têm fome.
    const served = PET_FOODS.filter((f) => state.bowl[f.id] > 0).map((f) => `${f.name} ×${state.bowl[f.id]}`).join(', ');
    const total = bowlPortions(state);
    const foods = h('div', { class: 'pet-foods' });
    for (const food of PET_FOODS) {
      const b = h('button', { type: 'button' }, foodIcon(food.id), h('span', { text: `Pôr ${food.name} (tem ${state.food[food.id]})` }));
      b.disabled = state.food[food.id] < 1 || total >= BOWL_CAPACITY;
      b.onclick = () => {
        if (!serveFood(state, items(), food.id)) return;
        save();
        showItem(item, `${food.name} servida. Quem tiver fome vem comer.`);
      };
      foods.append(b);
    }
    content.replaceChildren(
      h('p', { text: total ? `Na vasilha (${total}/${BOWL_CAPACITY}): ${served}.` : `A vasilha está vazia (cabem ${BOWL_CAPACITY} porções).` }),
      foods, h('p', { text: BAU_TIP }));
    say(message || (PET_FOODS.some((f) => state.food[f.id] > 0) ? '' : 'Sua despensa está vazia. Compre comida no pet shop.'));
  }

  return {
    dialog,
    drawItems(ctx) {
      for (const item of pieces()) {
        if (item.id !== 'comedouro') continue;
        const [x, y, w] = item.rect;
        // Quanto de comida ainda há na vasilha: um quadradinho por porção.
        const full = bowlPortions(state);
        const x0 = Math.round(x + w / 2 - BOWL_CAPACITY * 5);
        ctx.fillStyle = '#2b1a1c';
        ctx.fillRect(x0 - 2, y - 16, BOWL_CAPACITY * 10 + 2, 12);
        for (let k = 0; k < BOWL_CAPACITY; k++) {
          ctx.fillStyle = k < full ? '#ffb23e' : '#5a4046';
          ctx.fillRect(x0 + k * 10, y - 14, 8, 8);
        }
      }
    },
    cuddleTime: () => (cuddling?.mode === 'cuddle' ? CUDDLE_TIME - cuddling.timer : null),
    draw(ctx, dt, playerX, playing) {
      if (!sizes) return;
      music = playing;
      for (const actor of [...actors].sort((a, b) => a.y - b.y)) {
        update(actor, dt, playerX);
        if (!actor.img) continue;
        const [useEmo, index] = frameOf(actor);
        const { w, h: fh } = sizes[useEmo ? `${actor.pet.kind}_emo` as const : actor.pet.kind] ?? sizes[actor.pet.kind];
        const x = Math.round(actor.x), y = Math.round(actor.y);
        const up = Math.round(lift(actor));
        if (actor.mode !== 'perch') {
          ctx.fillStyle = '#38251f45';
          ctx.beginPath();
          ctx.ellipse(x, y, w * 0.32 * (1 - up / 60), 5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.save();
        ctx.translate(x, y - fh + 2 - up);
        ctx.scale(actor.dir, 1);
        ctx.drawImage(useEmo ? actor.emo! : actor.img, index * w, 0, w, fh, -w / 2, 0, w, fh);
        ctx.restore();
        bubbleFor(ctx, actor, x, y - sizes[actor.pet.kind].h - up);
      }
      drawHearts(ctx, dt);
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
      for (const item of pieces().reverse()) {
        const box = item.rect;
        const [x, y, w, hgt] = box;
        if (px >= x && px <= x + w && py >= y && py <= y + hgt) {
          return { x: x + w / 2, box, name: petItemDef(item.id).name, open: () => { showItem(item); dialog.showModal(); } };
        }
      }
      return null;
    },
  };
}
