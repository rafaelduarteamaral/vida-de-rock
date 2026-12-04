// Loja de móveis vista por dentro: o personagem anda entre os produtos expostos, escolhe um, vê o
// preço e compra com moeda padrão. O que é comprado vai para o baú; a arrumação é feita no quarto.
import { walkHint } from '../core/touch';
import { controlsLearned, noteControl } from '../core/controls-hint';
import {
  ANIMATIONS, DEFAULT_INSTRUMENT, FURNITURE_SHOP, HOUSE, ROOM, SHOP_FURNITURE, STAGE_HEIGHT, STAGE_WIDTH, classicLook, furnitureDef, placedRect, trackMission,
  type FurnitureDef, type FurnitureId,
} from '@vida-musical/shared';
import { artLookOf } from '../avatar/look-art';
import { lookPalette } from '../avatar/recolor';
import { assetUrl, loadImage } from '../core/assets';
import { ctx2d, h } from '../core/dom';
import { hideLoading } from '../ui/loading';
import { HeldKeys } from '../core/held-keys';
import { isFullscreen, toggleFullscreen } from '../core/fullscreen';
import { pushHouse } from '../core/net';
import { PLAYER_CHANGED, loadHouse, loadPlayer, saveHouse, savePlayer } from '../core/save';
import type { Scene } from '../core/scene';
import { createHud } from '../ui/hud';
import { createClock, drawDaylight, gameHour } from '../core/daylight';
import { WeatherLayer } from '../core/weather';
import { loadFrames, portraitFrom, type Frames } from './room';
import { smoothIfShrinking } from './sprite-smooth';

const MOVE_KEYS = ['a', 'd', 'arrowleft', 'arrowright'];
const ACCELERATION = 1350;
const BRAKING = 1750;
const WALK_CYCLE = (ROOM.walkSpeed * ANIMATIONS.walk.frames) / ANIMATIONS.walk.fps;
const HINT = `${walkHint()} · F para ver o produto mais próximo`;
const money = new Intl.NumberFormat('pt-BR');

interface Product { def: FurnitureDef; price: number; rect: [number, number, number, number]; centerX: number; image?: CanvasImageSource }

export const shopScene: Scene = (root, game) => {
  const shop = FURNITURE_SHOP;
  const saved = game.character;
  const look = { ...classicLook(saved?.sex ?? 'masculina'), mirror: saved?.mirror ?? false };
  const palette = lookPalette(saved ?? look, loadPlayer().career.equipped.outer);
  // Cabeça e corte das roupas escolhidos: cada corte tem a sua arte (ver avatar/look-art).
  const artLook = artLookOf(saved, loadPlayer().career.equipped.outer);
  const instrument = saved?.instrumento ?? DEFAULT_INSTRUMENT;
  const events = new AbortController();
  const { signal } = events;

  const display: Partial<Record<FurnitureId, readonly [number, number]>> = shop.display;
  const products: Product[] = SHOP_FURNITURE.flatMap((id) => {
    const spot = display[id];
    const def = furnitureDef(id, instrument);
    if (!spot || def.price === undefined) return [];
    const rect = placedRect(def, { x: spot[0], y: def.slot === 'floor' ? def.rect[1] : spot[1] });
    return [{ def, price: def.price, rect, centerX: rect[0] + rect[2] / 2 }];
  });

  let x: number = shop.spawnX;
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
  /** O que está ao alcance do personagem: a saída, um produto ou nada. */
  let target: Product | 'exit' | undefined;
  let viewing = 0;
  const keys = new HeldKeys();

  const canvas = h('canvas', { class: 'room-canvas', 'aria-label': shop.name });
  const ctx = ctx2d(canvas);
  const hint = h('div', { class: 'hint', 'aria-live': 'polite', text: HINT });
  const title = h('div', { class: 'place-title' }, h('strong', { text: shop.name }), h('span', { text: 'Tudo o que você comprar vai para o baú' }));
  const actionLabel = h('span', { text: 'Ver' });
  const action = h('button', { type: 'button', class: 'context-button object-action', 'aria-haspopup': 'dialog' },
    h('span', { class: 'object-action-symbol', 'aria-hidden': true, text: 'i' }), actionLabel);
  const actionKey = h('button', { type: 'button', class: 'context-button object-menu', text: 'F', 'aria-label': 'Interagir (F)', title: 'Interagir (F)' });
  const controls = h('div', { class: 'object-controls', inert: true }, action, actionKey);

  const dialogTitle = h('h2', { id: 'shop-item-title' });
  const dialogImage = h('img', { class: 'shop-item-art', alt: '' });
  const dialogText = h('p', { id: 'shop-item-text' });
  const dialogPrice = h('p', { class: 'shop-item-price' });
  const dialogStatus = h('p', { class: 'notice', role: 'status', 'aria-live': 'polite', hidden: true });
  const back = h('button', { type: 'button', text: 'Voltar' });
  const previous = h('button', { type: 'button', text: '◀', 'aria-label': 'Produto anterior' });
  const next = h('button', { type: 'button', text: '▶', 'aria-label': 'Próximo produto' });
  const buy = h('button', { type: 'button', class: 'room-info-confirm', text: 'Comprar' });
  const dialog = h('dialog', { class: 'room-info shop-item', 'aria-labelledby': dialogTitle.id, 'aria-describedby': dialogText.id },
    dialogTitle, h('div', { class: 'shop-item-frame' }, dialogImage), dialogText, dialogPrice, dialogStatus,
    h('div', { class: 'room-info-actions' }, back, previous, next, buy));

  const touchButton = (label: string, aria: string): HTMLButtonElement => h('button', { type: 'button', 'aria-label': aria, text: label });
  const left = touchButton('◀', 'Andar para a esquerda');
  const right = touchButton('▶', 'Andar para a direita');
  const interact = touchButton('F', 'Interagir');
  const fullscreen = h('button', { type: 'button', class: 'corner', title: 'Tela cheia', 'aria-label': 'Alternar tela cheia', text: '⛶' });
  fullscreen.onclick = toggleFullscreen;

  const player = loadPlayer();
  let portrait: string | null = null;
  let hud = createHud(null, player);
  const clock = createClock();
  const weather = new WeatherLayer();
  const stage = h('div', { class: 'stage' },
    canvas, hud, clock.el, title, hint, controls,
    h('div', { class: 'touch touch-move' }, left, right),
    h('div', { class: 'touch touch-act' }, interact),
    fullscreen,
  );
  const screen = h('div', { class: 'room-screen' }, stage, dialog);

  const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
  const cameraTargetX = (): number => clamp(x - viewW / 2, 0, STAGE_WIDTH - viewW);

  function refreshHud(): void {
    const updated = createHud(portrait, player);
    hud.replaceWith(updated);
    hud = updated;
  }

  function placeControls(): void {
    if (!target) return;
    const [bx, by, width] = target === 'exit' ? shop.exit.box : target.rect;
    controls.style.setProperty('--object-x', `${(bx + width / 2 - camX) * scale}px`);
    controls.style.setProperty('--object-y', `${(by - camY) * scale}px`);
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

  /** Mostra o produto `index` na janela: nome, arte, preço e se o dinheiro dá. */
  function show(index: number, message?: string): void {
    viewing = (index + products.length) % products.length;
    const { def, price } = products[viewing]!;
    const owned = loadHouse();
    const inChest = owned.chest.filter((id) => id === def.id).length;
    const short = price - player.dinheiro;
    dialogTitle.textContent = def.name;
    dialogImage.src = assetUrl(def.art);
    dialogText.textContent = def.about ?? '';
    dialogPrice.textContent = `Preço: $ ${money.format(price)} · Você tem $ ${money.format(Math.floor(player.dinheiro))}`;
    const note = message ?? (short > 0 ? `Faltam $ ${money.format(Math.ceil(short))}. Praticar rende dinheiro.`
      : inChest ? `Você já tem ${inChest} no baú.` : '');
    dialogStatus.textContent = note;
    dialogStatus.hidden = !note;
    buy.disabled = short > 0 || owned.chest.length >= HOUSE.maxChest;
  }

  function openProduct(product: Product): void {
    if (dialog.open) return;
    noteControl('use');
    keys.clear();
    show(products.indexOf(product));
    dialog.showModal();
    (buy.disabled ? back : buy).focus({ preventScroll: true });
  }

  function purchase(): void {
    const { def, price } = products[viewing]!;
    // O save é relido na hora: outra aba pode ter mexido no baú.
    const owned = loadHouse();
    if (player.dinheiro < price || owned.chest.length >= HOUSE.maxChest) return show(viewing);
    player.dinheiro -= price;
    trackMission(player, 'compra', 1);
    owned.chest.push(def.id);
    savePlayer(player);
    saveHouse(owned);
    pushHouse(owned);
    refreshHud();
    show(viewing, `${def.name} comprado e guardado no baú. No quarto, abra o Baú para colocar.`);
    back.focus({ preventScroll: true });
  }

  back.onclick = () => dialog.close();
  previous.onclick = () => show(viewing - 1);
  next.onclick = () => show(viewing + 1);
  buy.onclick = purchase;

  /** O que está mais perto do personagem, dentro do alcance. */
  function reach(): Product | 'exit' | undefined {
    if (Math.abs(x - shop.exit.x) < ROOM.interactRange) return 'exit';
    let best: Product | undefined;
    for (const product of products) {
      const distance = Math.abs(x - product.centerX);
      if (distance < Math.max(90, product.rect[2] / 2) && (!best || distance < Math.abs(x - best.centerX))) best = product;
    }
    return best;
  }

  function use(): void {
    if (dialog.open || !frames) return;
    const near = reach();
    if (near === 'exit') game.go('room');
    else if (near) openProduct(near);
    else hint.textContent = 'Chegue perto de um produto ou da porta';
  }
  action.onclick = actionKey.onclick = interact.onclick = use;

  function advanceWalk(dt: number, targetSpeed: number): void {
    const rate = Math.abs(targetSpeed) > Math.abs(velocity) && targetSpeed * velocity >= 0 ? ACCELERATION : BRAKING;
    velocity += clamp(targetSpeed - velocity, -rate * dt, rate * dt);
    const before = x;
    x = clamp(x + velocity * dt, shop.minX, shop.maxX);
    const travelled = x - before;
    if (Math.abs(travelled) > .001) {
      dir = Math.sign(travelled);
      stride = (stride + Math.abs(travelled) / WALK_CYCLE) % 1;
    }
    if (x === before && (x === shop.minX || x === shop.maxX)) velocity = 0;
    const amount = Math.abs(velocity) > 0 ? Math.min(1, Math.sqrt(Math.abs(velocity) / (ROOM.walkSpeed * .8))) : 0;
    gait += (amount - gait) * (1 - Math.exp(-dt * (amount > gait ? 18 : 24)));
    if (gait < .012) { gait = 0; stride = 0; }
  }

  /** Etiqueta de preço acima do produto. */
  function drawTag(product: Product, highlighted: boolean): void {
    const label = `$ ${money.format(product.price)}`;
    ctx.font = '800 20px system-ui, sans-serif';
    const w = Math.ceil(ctx.measureText(label).width) + 20;
    const tx = Math.round(product.centerX - w / 2);
    const ty = Math.round(product.rect[1] - 38);
    ctx.fillStyle = '#281a20';
    ctx.fillRect(tx - 3, ty - 3, w + 6, 32);
    ctx.fillStyle = highlighted ? '#ffd27f' : '#ffebbf';
    ctx.fillRect(tx, ty, w, 26);
    ctx.fillStyle = '#281a20';
    ctx.fillRect(Math.round(product.centerX) - 2, ty + 29, 4, 6);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, product.centerX, ty + 14);
  }

  function loop(t: number): void {
    raf = requestAnimationFrame(loop);
    if (!bg || !frames) return;
    const dt = last ? Math.min((t - last) / 1000, .05) : 0;
    last = t;

    const direction = dialog.open ? 0 : Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
    if (direction) noteControl('walk');
    if (dialog.open) velocity = 0;
    advanceWalk(dt, direction * ROOM.walkSpeed);
    if (direction && hint.textContent !== HINT) hint.textContent = HINT;

    const targetX = cameraTargetX();
    const previousCameraPixel = Math.round(camX * scale * dpr);
    camX = camReady ? camX + (targetX - camX) * Math.min(1, dt * ROOM.camera.followSpeed) : targetX;
    camReady = true;

    const near = reach();
    if (near !== target) {
      target = near;
      controls.inert = !near;
      controls.classList.toggle('visible', Boolean(near));
      actionLabel.textContent = near === 'exit' ? 'Sair' : 'Ver';
      placeControls();
    } else if (Math.round(camX * scale * dpr) !== previousCameraPixel) placeControls();

    const s = scale * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(s, 0, 0, s, -Math.round(camX * s), -Math.round(camY * s));
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bg, 0, 0);
    // Parede e tapetes primeiro, depois os móveis de chão, como no quarto.
    for (const slot of ['wall', 'rug', 'floor'] as const) {
      for (const product of products) {
        if (product.def.slot === slot && product.image) ctx.drawImage(product.image, ...product.rect);
      }
    }
    for (const product of products) drawTag(product, product === target);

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
    // Lugar fechado e iluminado: a hora do dia pesa pouco.
    drawDaylight(ctx, canvas.width, canvas.height, gameHour(), 0.3);
    weather.draw(ctx, canvas.width, canvas.height, { strength: 0.3, particles: false });

    const hideHint = Boolean(near) || dialog.open || (controlsLearned() && hint.textContent === HINT);
    if (hint.hidden !== hideHint) hint.hidden = hideHint;
  }

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (dialog.open) {
      // Na janela do produto, as setas folheiam o catálogo.
      if (k === 'arrowleft') { e.preventDefault(); show(viewing - 1); }
      else if (k === 'arrowright') { e.preventDefault(); show(viewing + 1); }
      return;
    }
    if (k === 'f') {
      e.preventDefault();
      if (!e.repeat) use();
    } else if (MOVE_KEYS.includes(k)) {
      e.preventDefault();
      keys.add(k);
    }
  }, { signal });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()), { signal });
  window.addEventListener(PLAYER_CHANGED, refreshHud, { signal });
  keys.releaseOnFocusLoss(signal);
  document.addEventListener('fullscreenchange', () => fullscreen.classList.toggle('active', isFullscreen()), { signal });

  const hold = (button: HTMLButtonElement, key: string): void => {
    button.onpointerdown = (e) => { button.setPointerCapture(e.pointerId); keys.hold(key); };
    button.onpointerup = button.onpointercancel = button.onlostpointercapture = () => keys.delete(key);
  };
  hold(left, 'a');
  hold(right, 'd');

  // Clicar (ou tocar) num produto abre a janela dele direto, de qualquer distância.
  canvas.onclick = (e) => {
    const r = canvas.getBoundingClientRect();
    const px = (e.clientX - r.left) / scale + camX;
    const py = (e.clientY - r.top) / scale + camY;
    const inside = ([bx, by, bw, bh]: readonly [number, number, number, number]): boolean => px >= bx && px <= bx + bw && py >= by - 40 && py <= by + bh;
    const hit = [...products].reverse().find((product) => product.def.slot === 'floor' && inside(product.rect))
      ?? products.find((product) => inside(product.rect));
    if (hit) openProduct(hit);
    else if (inside(shop.exit.box)) {
      if (Math.abs(x - shop.exit.x) < ROOM.interactRange) game.go('room');
      else hint.textContent = `Aproxime-se da ${shop.exit.name.toLowerCase()} para sair`;
    }
  };

  root.append(screen);
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  resize();
  Promise.all([loadImage(shop.background), loadFrames(artLook, palette)])
    .then(([image, loaded]) => {
      if (signal.aborted) return;
      bg = image;
      frames = loaded;
      portrait = portraitFrom(loaded.idle[0]!);
      refreshHud();
    })
    .catch((err: unknown) => { hint.textContent = 'Erro ao carregar os arquivos de arte'; console.error(err); })
    .finally(hideLoading);
  for (const product of products) {
    loadImage(product.def.art).then((image) => { product.image = image; }).catch((err: unknown) => console.error(err));
  }
  raf = requestAnimationFrame(loop);

  return () => {
    clock.stop();
    cancelAnimationFrame(raf);
    events.abort();
    observer.disconnect();
    if (dialog.open) dialog.close();
    screen.remove();
  };
};
