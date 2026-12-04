// Local da cidade visto por dentro (academia, lanchonete, pista de skate, show): o carro some na
// chegada e o personagem aparece aqui, andando como no quarto. A saída leva de volta à cidade.
import { walkHint } from '../core/touch';
import { controlsLearned, noteControl } from '../core/controls-hint';
import {
  ANIMATIONS, PLACE_INTERIORS, ROOM, STAGE_HEIGHT, STAGE_WIDTH, classicLook, formatAddress,
} from '@vida-musical/shared';
import { artLookOf } from '../avatar/look-art';
import { lookPalette } from '../avatar/recolor';
import { loadImage } from '../core/assets';
import { ctx2d, h } from '../core/dom';
import { hideLoading } from '../ui/loading';
import { HeldKeys } from '../core/held-keys';
import { isFullscreen, toggleFullscreen } from '../core/fullscreen';
import { startTrip } from '../core/net';
import { PLAYER_CHANGED, loadPlayer, recordMission } from '../core/save';
import type { Scene } from '../core/scene';
import { createDestinationDialog } from '../ui/destinations';
import { createVenue } from '../ui/venue';
import { interactionIcon } from '../ui/interaction-icon';
import { autoWalkSpeed, drawHoverBox, inBox, type Box, type WalkTarget } from './hover';
import { smoothIfShrinking } from './sprite-smooth';
import { createHud } from '../ui/hud';
import { createClock, drawDaylight, gameHour } from '../core/daylight';
import { WeatherLayer } from '../core/weather';
import { loadFrames, portraitFrom, type Frames } from './room';

const MOVE_KEYS = ['a', 'd', 'arrowleft', 'arrowright'];
const ACCELERATION = 1350;
const BRAKING = 1750;
const WALK_CYCLE = (ROOM.walkSpeed * ANIMATIONS.walk.frames) / ANIMATIONS.walk.fps;

export const placeScene: Scene = (root, game) => {
  const place = game.place;
  if (!place) {
    // Sem saber onde o jogador está, a cidade descobre pelo servidor.
    queueMicrotask(() => game.go('city'));
    return () => {};
  }
  const interior = PLACE_INTERIORS[place.kind];
  const { exit } = interior;
  const saved = game.character;
  const look = { ...classicLook(saved?.sex ?? 'masculina'), mirror: saved?.mirror ?? false };
  const player = loadPlayer();
  const palette = lookPalette(saved ?? look, player.career.equipped.outer);
  // Cabeça e corte das roupas escolhidos: cada corte tem a sua arte (ver avatar/look-art).
  let artLook = artLookOf(saved, player.career.equipped.outer);
  const hintDefault = `${walkHint()} · F na ${exit.name.toLowerCase()} para sair`;
  const events = new AbortController();
  const { signal } = events;

  let x = interior.spawnX;
  let dir = 1;
  let velocity = 0;
  let gait = 0;
  let stride = 0;
  let frames: Frames | null = null;
  let bg: HTMLImageElement | null = null;
  let last = 0;
  let raf = 0;
  let scale = 1;
  let dpr = 1;
  let viewW: number = STAGE_WIDTH;
  let viewH: number = STAGE_HEIGHT;
  let camX = 0;
  let camY = 0;
  let camReady = false;
  let nearExit = false;
  let leaving = false;
  const keys = new HeldKeys();

  const canvas = h('canvas', { class: 'room-canvas', 'aria-label': place.name });
  const ctx = ctx2d(canvas);
  const hint = h('div', { class: 'hint', 'aria-live': 'polite', text: hintDefault });
  const title = h('div', { class: 'place-title' }, h('strong', { text: place.name }), h('span', { text: formatAddress(place) }));
  const exitAction = h('button', { type: 'button', class: 'context-button object-action', 'aria-haspopup': 'dialog' },
    h('span', { class: 'object-action-symbol', 'aria-hidden': true, text: 'i' }), h('span', { text: 'Sair' }));
  const exitKey = h('button', { type: 'button', class: 'context-button object-menu', text: 'F', 'aria-label': 'Sair (F)', title: 'Sair (F)' });
  const exitControls = h('div', { class: 'object-controls', inert: true }, exitAction, exitKey);

  // Saída: duas escolhas grandes com ícone (casa ou outro lugar) e "ficar" discreto embaixo.
  const dialogTitle = h('h2', { id: 'place-exit-title', text: `Sair de ${place.name}` });
  const dialogText = h('p', { id: 'place-exit-text', text: 'Para onde você quer ir?' });
  const dialogStatus = h('p', { class: 'notice', role: 'status', 'aria-live': 'polite', hidden: true });
  const choice = (icon: HTMLCanvasElement, label: string, detail: string, primary = false): HTMLButtonElement =>
    h('button', { type: 'button', class: 'window-choice' + (primary ? ' primary' : '') },
      icon, h('span', { class: 'window-choice-text' }, h('strong', { text: label }), h('small', { text: detail })),
      h('span', { class: 'window-choice-arrow', 'aria-hidden': 'true', text: '›' }));
  const home = choice(interactionIcon('casa'), 'Voltar para casa', 'De carro, pelas ruas da cidade', true);
  const other = choice(interactionIcon('veiculos'), 'Ir para outro lugar', 'Lojas, amigos ou um endereço');
  const stay = h('button', { type: 'button', class: 'window-stay', text: 'Ficar aqui' });
  const dialog = h('dialog', { class: 'room-info window-exit', 'aria-labelledby': dialogTitle.id, 'aria-describedby': dialogText.id },
    h('header', { class: 'window-head' }, interactionIcon('porta'), h('div', {}, dialogTitle, dialogText)),
    dialogStatus,
    h('div', { class: 'window-choices' }, home, other),
    stay);
  const travel = (trip: NonNullable<typeof game.trip>): void => {
    game.trip = trip;
    game.go('city');
  };
  const destinations = createDestinationDialog(travel, () => ({ kind: 'place', id: place.id }));
  stay.onclick = () => dialog.close();
  other.onclick = () => { dialog.close(); destinations.open(); };
  home.onclick = async () => {
    if (leaving) return;
    leaving = true;
    try {
      travel(await startTrip({ home: true }));
    } catch (err) {
      leaving = false;
      dialogStatus.textContent = err instanceof Error ? err.message : 'Não foi possível sair agora.';
      dialogStatus.hidden = false;
    }
  };

  const touchButton = (label: string, aria: string): HTMLButtonElement => h('button', { type: 'button', 'aria-label': aria, text: label });
  const left = touchButton('◀', 'Andar para a esquerda');
  const right = touchButton('▶', 'Andar para a direita');
  const interact = touchButton('F', 'Sair');
  const fullscreen = h('button', { type: 'button', class: 'corner', title: 'Tela cheia', 'aria-label': 'Alternar tela cheia', text: '⛶' });
  fullscreen.onclick = toggleFullscreen;

  let hud = createHud(null, player);
  const venue = createVenue(place, player, game, () => {
    const updated = createHud(frames ? portraitFrom(frames.idle[0]!) : null, player);
    hud.replaceWith(updated); hud = updated;
    if (place.kind === 'roupas' && saved) {
      const nextPalette = lookPalette(saved, player.career.equipped.outer);
      artLook = artLookOf(saved, player.career.equipped.outer);
      void loadFrames(artLook, nextPalette).then(loaded => {
        if (!signal.aborted && nextPalette.toString() === lookPalette(saved, player.career.equipped.outer).toString()) frames = loaded;
      }).catch(() => {});
    }
  });
  const stands = venue.stations.map(station => {
    const button = h('button', {class:'venue-sign', type:'button', text:station.label});
    // De longe, o personagem vai até a vitrine antes de abrir.
    button.onclick = () => { keys.clear(); goThen(station.x, station.label, station.open); };
    return {station, button};
  });
  const clock = createClock();
  const weather = new WeatherLayer();
  const stage = h('div', { class: 'stage' },
    canvas, hud, clock.el, title, hint, exitControls, ...stands.map(s => s.button),
    h('div', { class: 'touch touch-move' }, left, right),
    h('div', { class: 'touch touch-act' }, interact),
    fullscreen,
  );
  const screen = h('div', { class: 'room-screen' }, stage, dialog, destinations.el, venue.dialog);

  const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
  const cameraTargetX = (): number => clamp(x - viewW / 2, 0, STAGE_WIDTH - viewW);
  const blocked = (): boolean => dialog.open || destinations.el.open || venue.dialog.open;

  function placeControls(): void {
    for (const {station,button} of stands) {
      button.style.left = ((station.x-camX)*scale)+'px';
      button.style.top = ((440-camY)*scale)+'px';
    }
    const [bx, by, width] = exit.box;
    exitControls.style.setProperty('--object-x', `${(bx + width / 2 - camX) * scale}px`);
    exitControls.style.setProperty('--object-y', `${(by - camY) * scale}px`);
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

  /** Item sob o mouse (ganha destaque) e caminhada automática até o que foi clicado. */
  let hover: Box | null = null;
  let walkTo: WalkTarget | null = null;
  /** Faz `then` agora se o personagem já está perto de `targetX`; senão, anda até lá primeiro. */
  function goThen(targetX: number, name: string, then: () => void): void {
    if (blocked() || !frames) return;
    if (Math.abs(x - targetX) < ROOM.interactRange) { walkTo = null; then(); return; }
    walkTo = { x: clamp(targetX, interior.minX, interior.maxX), then };
    hint.textContent = `Indo até ${name}`;
  }

  function openExit(): void {
    if (blocked() || !frames) return;
    if (Math.abs(x - exit.x) >= ROOM.interactRange) {
      hint.textContent = `Aproxime-se da ${exit.name.toLowerCase()} para sair`;
      return;
    }
    keys.clear();
    dialogStatus.hidden = true;
    dialog.showModal();
    home.focus({ preventScroll: true });
  }
  function interactHere() {
    if (blocked()) return;
    noteControl('use');
    const near = stands.find(s => Math.abs(s.station.x-x)<ROOM.interactRange);
    if (near) near.button.click(); else openExit();
  }
  exitAction.onclick = exitKey.onclick = openExit;
  interact.onclick = interactHere;

  function advanceWalk(dt: number, targetSpeed: number): void {
    const rate = Math.abs(targetSpeed) > Math.abs(velocity) && targetSpeed * velocity >= 0 ? ACCELERATION : BRAKING;
    velocity += clamp(targetSpeed - velocity, -rate * dt, rate * dt);
    const previous = x;
    x = clamp(x + velocity * dt, interior.minX, interior.maxX);
    const travelled = x - previous;
    if (Math.abs(travelled) > .001) {
      dir = Math.sign(travelled);
      // O passo avança com a distância percorrida, para os pés não deslizarem no chão.
      stride = (stride + Math.abs(travelled) / WALK_CYCLE) % 1;
    }
    if (x === previous && (x === interior.minX || x === interior.maxX)) velocity = 0;
    const amount = Math.abs(velocity) > 0 ? Math.min(1, Math.sqrt(Math.abs(velocity) / (ROOM.walkSpeed * .8))) : 0;
    gait += (amount - gait) * (1 - Math.exp(-dt * (amount > gait ? 18 : 24)));
    if (gait < .012) { gait = 0; stride = 0; }
  }

  function loop(t: number): void {
    raf = requestAnimationFrame(loop);
    if (!bg || !frames) return;
    const dt = last ? Math.min((t - last) / 1000, .05) : 0;
    last = t;

    const direction = blocked() ? 0 : Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
    if (direction) noteControl('walk');
    if (blocked()) velocity = 0;
    // Andar pelo teclado cancela a caminhada automática.
    if (direction || blocked()) walkTo = null;
    const auto = walkTo ? autoWalkSpeed(x, walkTo.x, ROOM.walkSpeed, BRAKING) : 0;
    advanceWalk(dt, walkTo ? auto : direction * ROOM.walkSpeed);
    if (walkTo && (!auto || Math.abs(walkTo.x - x) < 3)) {
      const { then } = walkTo;
      walkTo = null;
      velocity = 0;
      hint.textContent = hintDefault;
      then();
    }
    if (direction && hint.textContent !== hintDefault) hint.textContent = hintDefault;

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
    ctx.drawImage(bg, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
    ctx.fillStyle = '#38251f45';
    ctx.beginPath();
    ctx.ellipse(x, ROOM.floorY, 34 + 8 * gait, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    const list = gait > 0 ? frames.walk : frames.idle;
    const index = gait > 0 ? stride * list.length : (t / 1000) * ANIMATIONS.idle.fps;
    ctx.save();
    ctx.translate(Math.round(x), ROOM.spriteTop);
    ctx.scale(dir, 1);
    smoothIfShrinking(ctx);
    ctx.drawImage(list[Math.floor(index) % list.length]!, -ROOM.spriteDrawSize / 2, 0, ROOM.spriteDrawSize, ROOM.spriteDrawSize);
    ctx.restore();
    // Lugar fechado e iluminado: a hora do dia pesa pouco (o que se vê pelas janelas).
    drawDaylight(ctx, canvas.width, canvas.height, gameHour(), 0.3);
    weather.draw(ctx, canvas.width, canvas.height, { strength: 0.3, particles: false });
    if (hover) drawHoverBox(ctx, hover, t / 1000);

    const near = Math.abs(x - exit.x) < ROOM.interactRange;
    if (near !== nearExit) {
      nearExit = near;
      exitControls.inert = !near;
      exitControls.classList.toggle('visible', near);
    }
    const hideHint = near || blocked() || (controlsLearned() && hint.textContent === hintDefault);
    if (hint.hidden !== hideHint) hint.hidden = hideHint;
  }

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || destinations.el.open || venue.dialog.open) return;
    const k = e.key.toLowerCase();
    if (k === 'f') {
      e.preventDefault();
      if (!e.repeat) interactHere();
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
  recordMission('local'); // visitar lugares da cidade conta para as missões
  keys.releaseOnFocusLoss(signal);
  document.addEventListener('fullscreenchange', () => fullscreen.classList.toggle('active', isFullscreen()), { signal });

  const hold = (button: HTMLButtonElement, key: string): void => {
    button.onpointerdown = (e) => { button.setPointerCapture(e.pointerId); keys.hold(key); };
    button.onpointerup = button.onpointercancel = button.onlostpointercapture = () => keys.delete(key);
  };
  hold(left, 'a');
  hold(right, 'd');

  canvas.onclick = (e) => {
    const r = canvas.getBoundingClientRect();
    const px = (e.clientX - r.left) / scale + camX;
    const py = (e.clientY - r.top) / scale + camY;
    const [bx, by, bw, bh] = exit.box;
    if (px >= bx && px <= bx + bw && py >= by && py <= by + bh) goThen(exit.x, exit.name, openExit);
    else walkTo = null;
  };
  canvas.onpointermove = (e) => {
    const r = canvas.getBoundingClientRect();
    const over = e.pointerType !== 'touch' && !blocked() && inBox(exit.box, (e.clientX - r.left) / scale + camX, (e.clientY - r.top) / scale + camY);
    hover = over ? exit.box : null;
    canvas.style.cursor = over ? 'pointer' : '';
  };
  canvas.onpointerleave = () => { hover = null; canvas.style.cursor = ''; };

  root.append(screen);
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  resize();
  Promise.all([loadImage(interior.background), loadFrames(artLook, palette)])
    .then(([image, loaded]) => {
      if (signal.aborted) return;
      bg = image;
      frames = loaded;
      const updated = createHud(portraitFrom(loaded.idle[0]!), player);
      hud.replaceWith(updated);
      hud = updated;
    })
    .catch((err: unknown) => { hint.textContent = 'Erro ao carregar os arquivos de arte'; console.error(err); })
    .finally(hideLoading);
  raf = requestAnimationFrame(loop);

  return () => {
    clock.stop();
    venue.close();
    destinations.close();
    cancelAnimationFrame(raf);
    events.abort();
    observer.disconnect();
    if (dialog.open) dialog.close();
    screen.remove();
  };
};
