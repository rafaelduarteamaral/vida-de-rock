// Casa de um amigo vista por dentro: o carro estaciona na frente, some, e o visitante aparece no
// quarto do amigo, com os móveis e cômodos dele (o baú não vem: é só do dono). O visitante anda e
// passa de um cômodo para outro pelas portas, como em casa; a porta do quarto leva de volta à rua.
import {
  ANIMATIONS, HOUSE_ROOM_EXTRAS, ROOM, STAGE_HEIGHT, STAGE_WIDTH, classicLook, drawOrder, floorOffset, furnitureDef,
  houseLayout, placedRect, type FriendVisit, type FurnitureId, type HouseRoomId, type PlayerState, type RoomObject,
} from '@vida-musical/shared';
import { artLookOf } from '../avatar/look-art';
import { lookPalette } from '../avatar/recolor';
import { loadImage } from '../core/assets';
import { controlsLearned, noteControl } from '../core/controls-hint';
import { createClock, drawDaylight, drawWindowSky, gameHour } from '../core/daylight';
import { ctx2d, h } from '../core/dom';
import { isFullscreen, toggleFullscreen } from '../core/fullscreen';
import { HeldKeys } from '../core/held-keys';
import { startTrip } from '../core/net';
import { PLAYER_CHANGED, loadPlayer } from '../core/save';
import type { Scene } from '../core/scene';
import { walkHint } from '../core/touch';
import { WeatherLayer } from '../core/weather';
import { createDestinationDialog } from '../ui/destinations';
import { createHud } from '../ui/hud';
import { interactionIcon } from '../ui/interaction-icon';
import { hideLoading } from '../ui/loading';
import { autoWalkSpeed, drawHoverBox, inBox, type Box, type WalkTarget } from './hover';
import { loadFrames, portraitFrom, type Frames } from './room';
import { createHousemates } from './housemates';
import { createRoomPets, type RoomPets } from './room-pets';
import { createRoomDoors, type RoomDoors } from './room-doors';
import { furnishRoom } from './room-furnishings';

const MOVE_KEYS = ['a', 'd', 'arrowleft', 'arrowright'];
const ACCELERATION = 1350;
const BRAKING = 1750;
const WALK_CYCLE = (ROOM.walkSpeed * ANIMATIONS.walk.frames) / ANIMATIONS.walk.fps;
const EMPTY_ROOM = 'room/quarto_vazio.png';
/** Vidro da peça `janela`, em medidas locais à peça (o mesmo do quarto). */
const WINDOW_GLASS = [28, 30, 198, 116] as const;
const HINT_DEFAULT = `${walkHint()} · F na porta para sair`;

export const visitScene: Scene = (root, game) => {
  const arrived = game.visit;
  game.visit = undefined;
  if (!arrived) {
    // Sem saber de quem é a casa, a cidade descobre pelo servidor onde o jogador está.
    queueMicrotask(() => game.go('city'));
    return () => {};
  }
  const saved = game.character;
  const look = { ...classicLook(saved?.sex ?? 'masculina'), mirror: saved?.mirror ?? false };
  const player = loadPlayer();
  const palette = lookPalette(saved ?? look, player.career.equipped.outer);
  const artLook = artLookOf(saved, player.career.equipped.outer);
  const events = new AbortController();
  const { signal } = events;

  let visit: FriendVisit | null = null;
  let doors: RoomDoors | null = null;
  let doorObjects: RoomObject[] = [];
  let windows: (readonly [number, number, number, number])[] = [];
  const roomX = new Map<HouseRoomId, number>();
  const roomArt = new Map<HouseRoomId, HTMLImageElement>();
  const art = new Map<FurnitureId, CanvasImageSource>();
  let bg: CanvasImageSource | null = null;
  let frames: Frames | null = null;

  const quartoDoor = ROOM.objects.find((o) => o.id === 'porta')!;
  let x = quartoDoor.x + 90;
  let dir = 1;
  let velocity = 0;
  let gait = 0;
  let stride = 0;
  let last = 0;
  let raf = 0;
  let scale = 1;
  let dpr = 1;
  let viewW: number = STAGE_WIDTH;
  let viewH: number = STAGE_HEIGHT;
  let camX = 0;
  let camY = 0;
  let camReady = false;
  let nearDoor: RoomObject | null = null;
  let leaving = false;
  const keys = new HeldKeys();
  const mates = createHousemates(arrived.lotId);
  /** Bichos do dono: passeiam, dormem e vêm pedir carinho a quem visita (só para ver; nada é salvo). */
  let pets: RoomPets | null = null;

  const canvas = h('canvas', { class: 'room-canvas', 'aria-label': 'Casa de amigo' });
  const ctx = ctx2d(canvas);
  const hint = h('div', { class: 'hint', 'aria-live': 'polite', text: 'Tocando a campainha…' });
  const titleName = h('strong', { text: 'Casa de amigo' });
  const titleAddress = h('span');
  const title = h('div', { class: 'place-title' }, titleName, titleAddress);
  const doorAction = h('button', { type: 'button', class: 'context-button object-action', 'aria-haspopup': 'dialog' },
    h('span', { class: 'object-action-symbol', 'aria-hidden': true, text: 'i' }), h('span', { text: 'Porta' }));
  const doorKey = h('button', { type: 'button', class: 'context-button object-menu', text: 'F', 'aria-label': 'Porta (F)', title: 'Porta (F)' });
  const doorControls = h('div', { class: 'object-controls', inert: true }, doorAction, doorKey);

  // Porta: cômodos da casa do amigo (se houver) e, na rua, voltar para casa ou ir para outro lugar.
  const dialogTitle = h('h2', { id: 'visit-exit-title', text: 'Para onde você quer ir?' });
  const dialogText = h('p', { id: 'visit-exit-text', text: 'Escolha um cômodo ou saia para a cidade.' });
  const dialogStatus = h('p', { class: 'notice', role: 'status', 'aria-live': 'polite', hidden: true });
  const choices = h('div', { class: 'window-choices' });
  const stay = h('button', { type: 'button', class: 'window-stay', text: 'Ficar aqui' });
  const dialog = h('dialog', { class: 'room-info window-exit', 'aria-labelledby': dialogTitle.id, 'aria-describedby': dialogText.id },
    h('header', { class: 'window-head' }, interactionIcon('porta'), h('div', {}, dialogTitle, dialogText)),
    dialogStatus, choices, stay);
  const choice = (icon: HTMLCanvasElement, label: string, detail: string, onClick: () => void, primary = false): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: 'window-choice' + (primary ? ' primary' : '') },
      icon, h('span', { class: 'window-choice-text' }, h('strong', { text: label }), h('small', { text: detail })),
      h('span', { class: 'window-choice-arrow', 'aria-hidden': 'true', text: '›' }));
    b.onclick = onClick;
    return b;
  };
  const travel = (trip: NonNullable<typeof game.trip>): void => {
    game.trip = trip;
    game.go('city');
  };
  const destinations = createDestinationDialog(travel, () => ({ kind: 'house', lotId: arrived.lotId }));
  stay.onclick = () => dialog.close();

  async function goHome(): Promise<void> {
    if (leaving) return;
    leaving = true;
    try {
      travel(await startTrip({ home: true }));
    } catch (err) {
      leaving = false;
      dialogStatus.textContent = err instanceof Error ? err.message : 'Não foi possível sair agora.';
      dialogStatus.hidden = false;
    }
  }

  const touchButton = (label: string, aria: string): HTMLButtonElement => h('button', { type: 'button', 'aria-label': aria, text: label });
  const left = touchButton('◀', 'Andar para a esquerda');
  const right = touchButton('▶', 'Andar para a direita');
  const interact = touchButton('F', 'Porta');
  const fullscreen = h('button', { type: 'button', class: 'corner', title: 'Tela cheia', 'aria-label': 'Alternar tela cheia', text: '⛶' });
  fullscreen.onclick = toggleFullscreen;

  let hud = createHud(null, player);
  const clock = createClock();
  const weather = new WeatherLayer();
  const stage = h('div', { class: 'stage' },
    canvas, hud, clock.el, title, hint, doorControls,
    h('div', { class: 'touch touch-move' }, left, right),
    h('div', { class: 'touch touch-act' }, interact),
    fullscreen,
  );
  const screen = h('div', { class: 'room-screen' }, stage, dialog, destinations.el);

  const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
  const walkRange = (): [number, number] => doors?.walkRange(x) ?? [ROOM.minX, ROOM.maxX];
  const cameraTargetX = (): number => clamp(x - viewW / 2, ...(doors?.cameraRange(x, viewW) ?? [0, STAGE_WIDTH - viewW]));
  const blocked = (): boolean => dialog.open || destinations.el.open || Boolean(doors?.busy);
  const allDoors = (): RoomObject[] => [quartoDoor, ...doorObjects];
  const doorNear = (): RoomObject | null => allDoors().find((d) => Math.abs(x - d.x) < ROOM.interactRange) ?? null;

  function placeControls(): void {
    const door = nearDoor ?? quartoDoor;
    const [bx, by, width] = door.box;
    doorControls.style.setProperty('--object-x', `${(bx + width / 2 - camX) * scale}px`);
    doorControls.style.setProperty('--object-y', `${(by - camY) * scale}px`);
  }

  function resize(): void {
    const w = stage.clientWidth;
    const hgt = stage.clientHeight;
    if (!w || !hgt) return;
    dpr = window.devicePixelRatio || 1;
    scale = Math.max(hgt / ROOM.camera.viewHeight, w / STAGE_WIDTH);
    viewW = w / scale;
    viewH = hgt / scale;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(hgt * dpr);
    camY = clamp(ROOM.camera.centerY - viewH / 2, 0, STAGE_HEIGHT - viewH);
    camX = cameraTargetX();
    stage.style.setProperty('--u', `${scale * 16}px`);
    placeControls();
  }

  let hover: Box | null = null;
  let walkTo: WalkTarget | null = null;
  function goThen(targetX: number, name: string, then: () => void): void {
    if (blocked() || !frames) return;
    if (Math.abs(x - targetX) < ROOM.interactRange) { walkTo = null; then(); return; }
    walkTo = { x: clamp(targetX, ...walkRange()), then };
    hint.textContent = `Indo até a ${name.toLowerCase()}`;
  }

  function openDoor(): void {
    if (blocked() || !frames || !visit) return;
    if (!doorNear()) {
      hint.textContent = 'Aproxime-se da porta';
      return;
    }
    keys.clear();
    dialogStatus.hidden = true;
    const rooms = doors?.choices(x) ?? [];
    choices.replaceChildren(
      ...rooms.map((room) => choice(interactionIcon('porta'), room.name, `Na casa de ${visit!.name}`, () => {
        dialog.close();
        walkTo = null;
        doors?.travel(room.id, (nx) => { x = nx; velocity = 0; gait = 0; stride = 0; dir = 1; camReady = false; hover = null; });
      })),
      choice(interactionIcon('casa'), 'Voltar para casa', 'De carro, pelas ruas da cidade', () => void goHome(), true),
      choice(interactionIcon('veiculos'), 'Ir para outro lugar', 'Lojas, amigos ou um endereço', () => { dialog.close(); destinations.open(); }),
    );
    dialog.showModal();
    (choices.querySelector('.primary') as HTMLButtonElement | null)?.focus({ preventScroll: true });
  }
  doorAction.onclick = doorKey.onclick = interact.onclick = () => { noteControl('use'); openDoor(); };

  function advanceWalk(dt: number, targetSpeed: number): void {
    const [minX, maxX] = walkRange();
    const rate = Math.abs(targetSpeed) > Math.abs(velocity) && targetSpeed * velocity >= 0 ? ACCELERATION : BRAKING;
    velocity += clamp(targetSpeed - velocity, -rate * dt, rate * dt);
    const previous = x;
    x = clamp(x + velocity * dt, minX, maxX);
    const travelled = x - previous;
    if (Math.abs(travelled) > .001) {
      dir = Math.sign(travelled);
      stride = (stride + Math.abs(travelled) / WALK_CYCLE) % 1;
    }
    if (x === previous && (x === minX || x === maxX)) velocity = 0;
    const amount = Math.abs(velocity) > 0 ? Math.min(1, Math.sqrt(Math.abs(velocity) / (ROOM.walkSpeed * .8))) : 0;
    gait += (amount - gait) * (1 - Math.exp(-dt * (amount > gait ? 18 : 24)));
    if (gait < .012) { gait = 0; stride = 0; }
  }

  function drawHouse(hour: number): void {
    if (!visit || !bg) return;
    ctx.drawImage(bg, 0, 0);
    for (const [id, image] of roomArt) ctx.drawImage(image, roomX.get(id) ?? 0, 0);
    doors?.drawBack(ctx);
    for (const glass of windows) drawWindowSky(ctx, glass, hour);
    for (const piece of drawOrder(visit.house.placed)) {
      const d = furnitureDef(piece.item, visit.instrument);
      const image = art.get(piece.item);
      if (!image) continue;
      const [px, py, pw, ph] = placedRect(d, piece);
      const room = piece.room ?? 'quarto';
      const ox = roomX.get(room) ?? 0;
      ctx.drawImage(image, ox + px, py + floorOffset(d, room), pw, ph);
      if (piece.item === 'janela') drawWindowSky(ctx, [ox + px + WINDOW_GLASS[0], py + WINDOW_GLASS[1], WINDOW_GLASS[2], WINDOW_GLASS[3]], hour);
    }
  }

  function loop(t: number): void {
    raf = requestAnimationFrame(loop);
    if (!bg || !frames || !visit) return;
    const dt = last ? Math.min((t - last) / 1000, .05) : 0;
    last = t;

    const direction = blocked() ? 0 : Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
    if (direction) noteControl('walk');
    if (blocked()) velocity = 0;
    if (direction || blocked()) walkTo = null;
    const auto = walkTo ? autoWalkSpeed(x, walkTo.x, ROOM.walkSpeed, BRAKING) : 0;
    advanceWalk(dt, walkTo ? auto : direction * ROOM.walkSpeed);
    if (walkTo && (!auto || Math.abs(walkTo.x - x) < 3)) {
      const { then } = walkTo;
      walkTo = null;
      velocity = 0;
      hint.textContent = HINT_DEFAULT;
      then();
    }
    if (direction && hint.textContent !== HINT_DEFAULT) hint.textContent = HINT_DEFAULT;

    const targetX = cameraTargetX();
    const previousCameraPixel = Math.round(camX * scale * dpr);
    camX = camReady ? camX + (targetX - camX) * Math.min(1, dt * ROOM.camera.followSpeed) : targetX;
    camReady = true;
    if (Math.round(camX * scale * dpr) !== previousCameraPixel) placeControls();

    const s = scale * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(s, 0, 0, s, -Math.round(camX * s), -Math.round(camY * s));
    ctx.imageSmoothingEnabled = false;
    const hour = gameHour();
    drawHouse(hour);
    pets?.drawItems(ctx);
    // Quem mais está na casa (o dono e outras visitas), atrás do próprio personagem.
    mates.update(x, dir, gait > 0);
    mates.draw(ctx, dt, t);
    ctx.fillStyle = '#38251f45';
    ctx.beginPath();
    ctx.ellipse(x, ROOM.floorY, 34 + 8 * gait, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    // Num gesto (abraço, toca aqui, dança) o personagem se aproxima, pula ou dança por cima do andar.
    const pose = mates.selfPose(t);
    const moving = pose ? pose.dance : gait > 0;
    const list = moving ? frames.walk : frames.idle;
    const index = pose?.dance ? (t / 1000) * 10 : moving ? stride * list.length : (t / 1000) * ANIMATIONS.idle.fps;
    ctx.save();
    ctx.translate(Math.round(x + (pose?.dx ?? 0)), ROOM.spriteTop + (pose?.dy ?? 0));
    ctx.scale((pose?.dir ?? dir) * (pose?.sx ?? 1), 1);
    ctx.drawImage(list[Math.floor(index) % list.length]!, -ROOM.spriteDrawSize / 2, 0, ROOM.spriteDrawSize, ROOM.spriteDrawSize);
    ctx.restore();
    pets?.draw(ctx, dt, x, false);
    mates.drawEffects(ctx, t, frames);
    drawDaylight(ctx, canvas.width, canvas.height, hour, 0.22);
    weather.draw(ctx, canvas.width, canvas.height, { strength: 0.22, particles: false });
    if (hover) drawHoverBox(ctx, hover, t / 1000);
    doors?.draw(ctx, dt, x, { x: camX, y: camY, w: viewW, h: viewH });

    const near = blocked() ? null : doorNear();
    if (near !== nearDoor) {
      nearDoor = near;
      doorControls.inert = !near;
      doorControls.classList.toggle('visible', Boolean(near));
      placeControls();
    }
    const hideHint = Boolean(near) || blocked() || (controlsLearned() && hint.textContent === HINT_DEFAULT);
    if (hint.hidden !== hideHint) hint.hidden = hideHint;
  }

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || destinations.el.open) return;
    const k = e.key.toLowerCase();
    if (k === 'f') {
      e.preventDefault();
      if (!e.repeat) { noteControl('use'); openDoor(); }
    } else if (MOVE_KEYS.includes(k)) {
      e.preventDefault();
      if (!dialog.open) keys.add(k);
    }
  }, { signal });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()), { signal });
  window.addEventListener(PLAYER_CHANGED, () => {
    const updated = createHud(frames ? portraitFrom(frames.idle[0]!) : null, player);
    hud.replaceWith(updated); hud = updated;
  }, { signal });
  keys.releaseOnFocusLoss(signal);
  document.addEventListener('fullscreenchange', () => fullscreen.classList.toggle('active', isFullscreen()), { signal });

  const hold = (button: HTMLButtonElement, key: string): void => {
    button.onpointerdown = (e) => { button.setPointerCapture(e.pointerId); keys.hold(key); };
    button.onpointerup = button.onpointercancel = button.onlostpointercapture = () => keys.delete(key);
  };
  hold(left, 'a');
  hold(right, 'd');

  const pointAt = (e: MouseEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / scale + camX, (e.clientY - r.top) / scale + camY];
  };
  canvas.onclick = (e) => {
    const [px, py] = pointAt(e);
    // Clique em outro jogador: menu de gestos.
    if (!blocked() && mates.click(px, py, e.clientX, e.clientY)) return;
    const door = allDoors().find((d) => inBox(d.box, px, py));
    if (door) goThen(door.x, door.name, openDoor);
    else walkTo = null;
  };
  canvas.onpointermove = (e) => {
    const [px, py] = pointAt(e);
    const door = e.pointerType !== 'touch' && !blocked() ? allDoors().find((d) => inBox(d.box, px, py)) : undefined;
    hover = door ? door.box : null;
    canvas.style.cursor = door || (e.pointerType !== 'touch' && mates.hit(px, py)) ? 'pointer' : '';
  };
  canvas.onpointerleave = () => { hover = null; canvas.style.cursor = ''; };

  root.append(screen);
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  resize();

  /** Monta a casa do amigo: cômodos, portas, janelas e as peças com os acabamentos dele. */
  function furnish(v: FriendVisit): void {
    visit = v;
    titleName.textContent = `Casa de ${v.name}`;
    titleAddress.textContent = v.address;
    canvas.setAttribute('aria-label', `Casa de ${v.name}`);
    const layout = houseLayout(v.house.rooms);
    doors = createRoomDoors(layout);
    stage.append(doors.banner);
    doorObjects = [...doors.objects];
    windows = layout.rooms.flatMap((room) => {
      const glass = HOUSE_ROOM_EXTRAS[room.id]?.window;
      return glass ? [[glass[0] + room.x, glass[1], glass[2], glass[3]] as const] : [];
    });
    for (const room of layout.rooms) {
      roomX.set(room.id, room.x);
      if (room.id !== 'quarto') loadImage(room.background).then((image) => { if (!signal.aborted) roomArt.set(room.id, image); }).catch(() => undefined);
    }
    for (const piece of v.house.placed) {
      if (art.has(piece.item)) continue;
      const d = furnitureDef(piece.item, v.instrument);
      const size = Math.max(d.rect[2], d.rect[3]);
      art.set(piece.item, h('canvas', { width: 1, height: 1 }));
      loadImage(d.art)
        .then((image) => {
          if (signal.aborted) return;
          art.set(piece.item, d.price === undefined && !d.home && !d.pet && piece.item !== 'notebook'
            ? furnishRoom(image, v, { cell: size, region: [d.rect[0], d.rect[1], size, size] }) : image);
        })
        .catch((err: unknown) => console.error(err));
    }
    if (v.pets?.owned.length) {
      const owner = { pets: structuredClone(v.pets) } as PlayerState;
      pets = createRoomPets(owner, { save() {}, cuddle(r) { r.cancel(); }, say() {}, musicX: STAGE_WIDTH / 2, house: v.house });
    }
    hint.textContent = HINT_DEFAULT;
    resize();
  }

  // A casa já vem da cidade (buscada na chegada); aqui só carrega a arte.
  Promise.all([loadImage(EMPTY_ROOM), loadFrames(artLook, palette)])
    .then(([image, loaded]) => {
      if (signal.aborted) return;
      bg = furnishRoom(image, arrived);
      frames = loaded;
      furnish(arrived);
      const updated = createHud(portraitFrom(loaded.idle[0]!), player);
      hud.replaceWith(updated);
      hud = updated;
    })
    .catch((err: unknown) => { hint.textContent = 'Erro ao carregar os arquivos de arte'; console.error(err); })
    .finally(hideLoading);
  raf = requestAnimationFrame(loop);

  return () => {
    mates.stop();
    clock.stop();
    destinations.close();
    cancelAnimationFrame(raf);
    events.abort();
    observer.disconnect();
    if (dialog.open) dialog.close();
    screen.remove();
  };
};
