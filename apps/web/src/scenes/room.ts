import { walkHint } from '../core/touch';
import {
  buildCity, ANIMATIONS, ARC_MENU, COOKING, DEFAULT_INSTRUMENT, FURNITURE_SHOP, GARDENING, HOUSE_ROOM_EXTRAS, INSTRUMENT_ART, PRACTICE, ROOM, STAGE_HEIGHT, STAGE_WIDTH, STAT_MAX, classicLook, drawOrder, floorOffset, movePetItemsHome, furnitureDef, houseLayout, placedRect, roomsForSale, sunlight, instrumentLabel, instrumentStation, markTutorial, practiceCatchUp, practiceSheet,
  AWAY, isNight, sleepRate, sleepTick, spendPractice, startActivity, stopActivity, touchActivity, type AwayReport,
  type AnimationName, type CharacterLook, type FurnitureDef, type FurnitureId, type FurnitureRole, type HouseRoomId, type RoomObject,
} from '@vida-musical/shared';
import { loadEquippedAvatar } from '../avatar/compose';
import { createAvatarRig, type AvatarRig } from '../avatar/rig';
import { artLookOf, loadLookArt } from '../avatar/look-art';
import { lookPalette, type Palette } from '../avatar/recolor';
import { loadImage } from '../core/assets';
import { ctx2d, h } from '../core/dom';
import { hideLoading } from '../ui/loading';
import { HeldKeys } from '../core/held-keys';
import { isFullscreen, toggleFullscreen } from '../core/fullscreen';
import { PLAYER_CHANGED, loadAutoCollect, loadHouse, loadPlayer, resetLocalGame, saveAutoCollect, saveHouse, savePlayer, takeAwayReport } from '../core/save';
import type { Scene } from '../core/scene';
import { createHud } from '../ui/hud';
import { openMissions } from '../ui/missions';
import { createClock, drawDaylight, drawWindowSky, gameHour } from '../core/daylight';
import { WeatherLayer } from '../core/weather';
import { interactionIcon } from '../ui/interaction-icon';
import { createDestinationDialog } from '../ui/destinations';
import { ensureSession, fetchStatus, hasSession, pushHouse, serverNow, startTrip } from '../core/net';
import { createHousemates, drawPosed } from './housemates';
import { smoothIfShrinking } from './sprite-smooth';
import { drawAmpEffect, findAmpLed, type AmpLed } from './amp-effect';
import { controlsLearned, noteControl } from '../core/controls-hint';
import { ORB_LABELS, createPractice, type Practice } from './practice';
import { openComputer } from '../ui/computer';
import { setSleeping } from '../audio/director';
import { setPractice } from '../audio/music';
import { sfx } from '../audio/sfx';
import { createDecor } from './room-decor';
import { furnishRoom } from './room-furnishings';
import { CUDDLE_TIME, createRoomPets } from './room-pets';
import { createRoomDoors } from './room-doors';
import { autoWalkSpeed, drawHoverBox, inBox, type Box, type WalkTarget } from './hover';
import {
  BED_DURATION, BED_ENTRY_X, LAMP_DURATION, LAMP_ENTRY_X,
  drawBedPose, drawLampReach, drawRoomLighting, lampBrightness,
} from './room-animation';

const MOVE_KEYS = ['a', 'd', 'arrowleft', 'arrowright'];
const HINT_DEFAULT = `${walkHint()} · F para interagir`;
// Fundo do quarto sem móveis: cada móvel é uma peça desenhada por cima (ver shared/house).
const EMPTY_ROOM = 'room/quarto_vazio.png';
// Vidro da janela dentro da peça `janela` ([dx, dy, largura, altura]), onde aparece o céu da hora do dia.
const WINDOW_GLASS = [28, 30, 198, 116] as const;
const ACCELERATION = 1350;
const BRAKING = 1750;
// Distância percorrida num ciclo completo da caminhada desenhada (6 quadros a 8 fps na velocidade normal).
const WALK_CYCLE = (ROOM.walkSpeed * ANIMATIONS.walk.frames) / ANIMATIONS.walk.fps;

export type Frames = Record<AnimationName, CanvasImageSource[]>;

/** Quadros desenhados à mão (512×512) do personagem: parado e caminhando. */
export async function loadFrames(look: CharacterLook, palette: Palette): Promise<Frames> {
  const set = look.sex === 'masculina' ? 'm' : 'f';
  const load = (anim: AnimationName): Promise<CanvasImageSource[]> =>
    Promise.all(Array.from({ length: ANIMATIONS[anim].frames }, (_, i) => loadLookArt(`character/${set}/${anim}_${i}.png`, look, palette)));
  const [idle, walk] = await Promise.all([load('idle'), load('walk')]);
  return { idle, walk };
}

/** Retrato do HUD: a cabeça recortada do primeiro quadro parado, já com as cores escolhidas. */
export function portraitFrom(frame: CanvasImageSource): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  ctx2d(canvas).drawImage(frame, 160, 28, 192, 192, 0, 0, 96, 96);
  return canvas.toDataURL();
}

type RoomActionAnimation = { kind: 'sleep' | 'wake' | 'lamp' | 'practice' | 'cook' | 'garden'; time: number };
const money = new Intl.NumberFormat('pt-BR');

/** Quarto inicial — porte do protótipo jogável v0.1, ocupando toda a janela. */
export const roomScene: Scene = (root, game) => {
  const saved = game.character;
  // No quarto o personagem usa a arte original detalhada (quadros desenhados à mão), que existe
  // apenas com a roupa clássica de cada sexo; as roupas do criador ainda não têm animação própria.
  const look = { ...classicLook(saved?.sex ?? 'masculina'), mirror: saved?.mirror ?? false };
  const set = look.sex === 'masculina' ? 'm' : 'f';
  // As cores escolhidas no criador (pele, cabelo e roupas) são aplicadas sobre a arte detalhada.
  const player = loadPlayer();
  const palette = lookPalette(saved ?? look, player.career.equipped.outer);
  // Cabeça e corte das roupas escolhidos: cada corte tem a sua arte (ver avatar/look-art).
  const artLook = artLookOf(saved, player.career.equipped.outer);
  let portrait: string | null = null;
  // O instrumento inicial do personagem ocupa o lugar da guitarra no quarto.
  const instrument = saved?.instrumento ?? DEFAULT_INSTRUMENT;
  const station = instrumentStation(instrument);
  // A casa é customizável: os móveis são peças com posição salva (ver shared/house). Cama, abajur
  // e instrumento continuam com as suas ações, que acompanham o lugar em que a peça estiver.
  const house = loadHouse();
  // Móveis de pet de saves antigos ficavam fora da casa (sem Baú, sem mudar de lugar): entram nela.
  if (player.pets.items.length) {
    if (movePetItemsHome(house, player.pets.items)) { saveHouse(house); pushHouse(house); }
    player.pets.items = [];
    savePlayer(player);
  }
  // A casa é uma faixa só: o quarto e, à direita, os cômodos comprados. Tudo em X da faixa.
  const layout = houseLayout(house.rooms);
  const maxX = layout.width - (STAGE_WIDTH - ROOM.maxX);
  /** Portas da casa: cada cômodo é fechado e a porta leva direto ao cômodo escolhido. */
  const doors = createRoomDoors(layout);
  const def = (id: FurnitureId): FurnitureDef => furnitureDef(id, instrument);
  const art = new Map<FurnitureId, CanvasImageSource>();
  const ensureArt = (id: FurnitureId): void => {
    if (art.has(id)) return;
    const d = def(id);
    // Os móveis da arte original recebem os acabamentos comprados, como quando eram pintados no fundo.
    const size = Math.max(d.rect[2], d.rect[3]);
    loadImage(d.art)
      .then((image) => art.set(id, d.price === undefined && !d.home && !d.pet && id !== 'notebook' ? furnishRoom(image, player.career, { cell: size, region: [d.rect[0], d.rect[1], size, size] }) : image))
      .catch((err: unknown) => console.error(err));
  };
  /** Quanto a peça com esta função está deslocada do lugar original; `undefined` se está no baú. */
  const shiftOf = (role: FurnitureRole): number | undefined => {
    const piece = house.placed.find((p) => !p.room && def(p.item).role === role);
    return piece && piece.x - def(piece.item).originX;
  };
  const bedDx = shiftOf('cama') ?? 0;
  const lampDx = shiftOf('abajur');
  const instrumentDx = shiftOf('instrumento') ?? 0;
  const ampDx = shiftOf('amplificador');
  const within = (v: number): number => Math.max(ROOM.minX, Math.min(ROOM.maxX, v));
  const bedEntry = within(BED_ENTRY_X + bedDx);
  const lampEntry = within(LAMP_ENTRY_X + (lampDx ?? 0));
  const practiceEntry = within(PRACTICE.entryX + instrumentDx);
  /** O notebook é uma peça: a ação acompanha o lugar (e o cômodo) em que ele foi posto. */
  function computerObject(): RoomObject[] {
    const piece = house.placed.find((p) => p.item === 'notebook');
    if (!piece) return [];
    const d = def('notebook');
    const rx = piece.room ? layout.rooms.find((r) => r.id === piece.room)?.x ?? 0 : 0;
    return [{
      id: 'computador', name: 'Notebook', x: Math.max(ROOM.minX, Math.min(maxX, rx + piece.x + d.rect[2] / 2)),
      box: [rx + piece.x - 6, piece.y - 6, d.rect[2] + 12, d.rect[3] + 12], action: 'Usar o computador',
      msg: 'Bicos, loja online, agenda de shows com ingressos para jogadores de verdade e o seu banco.',
    }];
  }
  const objects: readonly RoomObject[] = [
    ...ROOM.objects.flatMap((obj): RoomObject[] => {
      if (obj.id === 'porta') return [obj];
      // Sem o criado-mudo no quarto não há abajur para apagar.
      const dx = obj.id === 'cama' ? bedDx : obj.id === 'abajur' ? lampDx : instrumentDx;
      if (dx === undefined) return [];
      const box = obj.id !== 'guitarra' ? obj.box : station?.box ?? (instrument === 'bateria' ? [600, 440, 225, 225] as const : obj.box);
      return [{
        ...obj,
        name: obj.id === 'guitarra' ? instrumentLabel(instrument) : obj.name,
        x: within((obj.id === 'guitarra' && station ? PRACTICE.entryX : obj.x) + dx),
        box: [box[0] + dx, box[1], box[2], box[3]],
      }];
    }),
    ...layout.rooms.flatMap((room) => (HOUSE_ROOM_EXTRAS[room.id]?.objects ?? []).map((obj): RoomObject => {
      // A horta é uma peça: a ação acompanha o lugar em que ela foi posta no jardim.
      const piece = obj.id === 'horta' ? house.placed.find((p) => p.item === 'horta') : undefined;
      const dx = room.x + (piece ? piece.x - def('horta').originX : 0);
      return { ...obj, x: obj.x + dx, box: [obj.box[0] + dx, obj.box[1], obj.box[2], obj.box[3]] };
    })),
    ...computerObject(),
    ...doors.objects,
  ];
  /** Vidros de janela dos cômodos comprados, onde aparece o céu da hora do dia (o do quarto é a peça `janela`). */
  const windows = layout.rooms.flatMap((room) => {
    const glass = HOUSE_ROOM_EXTRAS[room.id]?.window;
    return glass ? [[glass[0] + room.x, glass[1], glass[2], glass[3]] as const] : [];
  });
  /** X em que cada cômodo começa na faixa, para desenhar as peças que estão nele. */
  const roomX = new Map<HouseRoomId, number>(layout.rooms.map((room) => [room.id, room.x]));
  /** Fundos dos cômodos comprados (o do quarto é `bg`). */
  const roomArt = new Map<HouseRoomId, HTMLImageElement>();
  const events = new AbortController();
  const { signal } = events;

  // Depois de uma obra o personagem volta ao ponto em que estava.
  let x: number = Math.min(game.roomX ?? ROOM.spawnX, maxX);
  game.roomX = undefined;
  let dir = look.mirror ? -1 : 1;
  let velocity = 0;
  let gait = 0;
  /** Amigos que vieram visitar: entram na casa do lote do personagem e aparecem andando aqui. */
  const mates = createHousemates(hasSession() ? ensureSession().then((m) => m.house.lotId) : Promise.resolve(null));
  let stride = 0;
  let frames: Frames | null = null;
  let bedSheet: CanvasImageSource | null = null;
  let lampSheet: CanvasImageSource | null = null;
  let keyboardFront: HTMLImageElement | null = null;
  let last = 0;
  let menuOpen = false;
  let raf = 0;
  // Câmera: `scale` = pixels de tela (CSS) por pixel do cenário; `cam*` = canto superior esquerdo visível.
  let scale = 1;
  let dpr = 1;
  let viewW: number = STAGE_WIDTH;
  let viewH: number = STAGE_HEIGHT;
  let camX = 0;
  let camY = 0;
  let camReady = false;
  let bg: HTMLImageElement | HTMLCanvasElement | null = null;
  let rig: AvatarRig | null = null;
  let activeObject: RoomObject | undefined;
  let sleeping = false;
  let practice: Practice | null = null;
  let practiceTick = 0;
  /** Último quadro em que o sono foi contado (0 = acabou de deitar). */
  let sleepClock = 0;
  let practiceSaved = 0;
  let sleepSaved = 0;
  let playSheet: HTMLImageElement | HTMLCanvasElement | null = null;
  /** Quadros do personagem agachando para fazer carinho num bicho. */
  let careFrames: CanvasImageSource[] | null = null;
  let ampLed: AmpLed | null = null;
  let practiceStart = 0;
  let lightOn = true;
  let interactionAnimation: RoomActionAnimation | undefined;
  /** X em que o personagem para antes da ação em andamento. */
  let actionEntry = 0;
  /** Até quando o aviso do rodapé fica à vista mesmo perto de um objeto. */
  let noticeUntil = 0;
  const keys = new HeldKeys();
  /** Item sob o mouse (ganha destaque) e caminhada automática até o item clicado. */
  let hover: Box | null = null;
  let walkTo: WalkTarget | null = null;

  const canvas = h('canvas', { class: 'room-canvas', 'aria-label': 'Quarto inicial do RockVita' });
  const ctx = ctx2d(canvas);
  const hint = h('div', { class: 'hint', 'aria-live': 'polite', text: HINT_DEFAULT });
  const arc = h('div', { id: 'room-interaction-menu', class: 'arc', role: 'group', 'aria-label': 'Menu de interação', hidden: true });
  const menuObjectTitle = h('h2', { class: 'arc-object-title' });
  const menuContext = h('div', { class: 'arc-context' });
  const objectControls = objects.map((obj) => {
    const label = h('span', { text: obj.action });
    const action = h('button', {
      type: 'button', class: 'context-button object-action', 'aria-haspopup': 'dialog',
      'aria-label': `${obj.action} — ver detalhes de ${obj.name}`,
    }, h('span', { class: 'object-action-symbol', 'aria-hidden': true, text: 'i' }), label);
    const menu = h('button', {
      type: 'button', class: 'context-button object-menu', text: 'F',
      'aria-label': 'Abrir menu de interação', 'aria-controls': arc.id, 'aria-expanded': 'false',
      title: 'Abrir menu de interação (F)',
    });
    action.onclick = () => showObjectInfo(obj);
    menu.onclick = toggleMenu;
    const group = h('div', { class: 'object-controls', inert: true }, action, menu);
    return { obj, group, action, label, menu };
  });
  let menuControls: (typeof objectControls)[number] | undefined;

  const dialogTitle = h('h2', { id: 'room-info-title' });
  const dialogText = h('p', { id: 'room-info-description' });
  const dialogOptions = h('ul', { class: 'room-info-options', 'aria-label': 'Instrumentos de treino', hidden: true });
  const dialogStatus = h('p', { id: 'room-info-status', class: 'notice' });
  const dialogClose = h('button', { type: 'button', text: 'Voltar' });
  const dialogConfirm = h('button', { type: 'button', class: 'room-info-confirm', hidden: true });
  const wakeButton = h('button', { type: 'button', class: 'context-button object-action wake-button', text: 'Acordar', hidden: true });
  wakeButton.onclick = wakeUp;
  const stopButton = h('button', { type: 'button', class: 'context-button object-action', text: 'Parar de praticar' });
  stopButton.onclick = stopPractice;
  let autoCollect = loadAutoCollect();
  const autoButton = h('button', { type: 'button', class: 'context-button auto-collect',
    'aria-pressed': String(autoCollect), text: 'Coleta automática' });
  const practiceControls = h('div', { class: 'practice-controls', hidden: true }, stopButton, autoButton);
  autoButton.onclick = () => {
    autoCollect = !autoCollect;
    autoButton.setAttribute('aria-pressed', String(autoCollect));
    saveAutoCollect(autoCollect);
    // Só a prática com coleta automática segue com o jogo fechado.
    if (practice) {
      if (autoCollect) startActivity(player, 'praticar', serverNow(), instrument); else stopActivity(player);
      savePlayer(player);
    }
    updatePracticeHint();
  };
  const dialog = h('dialog', {
    class: 'room-info',
    'aria-labelledby': dialogTitle.id, 'aria-describedby': `${dialogText.id} ${dialogStatus.id}`,
  }, dialogTitle, dialogText, dialogOptions, dialogStatus,
  h('div', { class: 'room-info-actions' }, dialogClose, dialogConfirm));
  dialogClose.onclick = () => dialog.close();
  // Porta: janela "Para onde você quer ir?". Fechar ou voltar mantém o jogador no quarto.
  const destinations = createDestinationDialog((trip) => {
    game.trip = trip;
    game.go('city');
  });

  const touchButton = (label: string, aria: string): HTMLButtonElement => h('button', { type: 'button', 'aria-label': aria, text: label });
  const left = touchButton('◀', 'Andar para a esquerda');
  const right = touchButton('▶', 'Andar para a direita');
  const interact = touchButton('F', 'Abrir menu de interação');
  interact.setAttribute('aria-controls', arc.id);
  interact.setAttribute('aria-expanded', 'false');
  const fullscreen = h('button', { type: 'button', class: 'corner', title: 'Tela cheia', 'aria-label': 'Alternar tela cheia', text: '⛶' });
  fullscreen.onclick = toggleFullscreen;
  const switchCharacter = h('button', { type: 'button', class: 'corner', title: 'Trocar personagem', 'aria-label': 'Trocar personagem', text: '⇄' });
  switchCharacter.onclick = () => game.go('characters');
  const expand = h('button', { type: 'button', class: 'corner', title: 'Ampliar a casa', 'aria-label': 'Ampliar a casa', 'aria-haspopup': 'dialog', text: '⌂' });
  expand.onclick = showExpansion;
  expand.hidden = !roomsForSale(layout.rooms.map((room) => room.id)).length;
  const roomTools = h('div', { class: 'room-tools' }, expand, switchCharacter, fullscreen);
  if (import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
    const reset = h('button', { type: 'button', class: 'corner dev-reset', text: 'Resetar',
      title: 'Resetar partida de teste', 'aria-haspopup': 'dialog' });
    roomTools.prepend(reset);
    reset.onclick = () => {
      closeMenu();
      keys.clear();
      dialogTitle.textContent = 'Resetar a partida?';
      dialogText.textContent = 'Você voltará à criação de personagem. Atributos, moedas, compras, decoração, agenda e gravações deste navegador voltarão ao estado inicial.';
      dialogOptions.hidden = true;
      dialogStatus.hidden = true;
      dialogClose.textContent = 'Cancelar';
      dialogConfirm.textContent = 'Resetar partida';
      dialogConfirm.disabled = false;
      dialogConfirm.hidden = false;
      dialogConfirm.onclick = () => {
        try {
          resetLocalGame();
        } catch {
          dialogStatus.textContent = 'Não foi possível concluir o reset. Verifique o armazenamento deste navegador e tente novamente.';
          dialogStatus.hidden = false;
        }
      };
      dialog.showModal();
      dialogClose.focus();
    };
  }

  // Bichos de estimação e móveis de pet do jogador.
  let cancelCuddle: (() => void) | null = null;
  const pets = createRoomPets(player, {
    save: () => savePlayer(player),
    say: (message) => { hint.textContent = message; },
    musicX: practiceEntry,
    house,
    // Carinho: o personagem vai até o bicho, vira para ele e só então a animação começa.
    cuddle: ({ x: petX, face, name, begin, cancel }) => {
      keys.clear();
      cancelCuddle = cancel;
      hint.textContent = `Indo fazer carinho em ${name}`;
      walkTo = { x: clamp(petX, ...doors.walkRange(x)), then: () => { cancelCuddle = null; dir = face; begin(); } };
    },
  });
  /** Desiste da caminhada automática (e do carinho que estava a caminho). */
  const stopWalkTo = (): void => { walkTo = null; cancelCuddle?.(); cancelCuddle = null; };
  let hud = createHud(null, player);
  const clock = createClock();
  // Clima visto pelas janelas: as do cômodo (fundo) e as janelas compradas (móvel).
  const windowWeather = new WeatherLayer();
  const furnitureWeather = new WeatherLayer();
  let houseChanged = false;
  const decor = createDecor({
    house, instrument, canvas, ensureArt,
    view: () => ({ x: camX, y: camY, w: viewW, h: viewH, scale }),
    changed: () => { houseChanged = true; saveHouse(house); },
    done: closeDecor,
  });
  const stage = h('div', { class: 'stage' },
    canvas,
    hud, clock.el, hint, ...objectControls.map(({ group }) => group), arc, wakeButton, practiceControls, decor.el,
    h('div', { class: 'touch touch-move' }, left, right),
    h('div', { class: 'touch touch-act' }, interact),
    roomTools, doors.banner,
  );
  const screen = h('div', { class: 'room-screen' }, stage, dialog, destinations.el, pets.dialog);

  const boxArea = ({ box }: RoomObject): number => box[2] * box[3];
  /**
   * O objeto ao alcance mais perto do personagem. Com dois praticamente no mesmo lugar (o notebook
   * em cima da cama ou do criado-mudo), vale o menor, que é o que está por cima.
   */
  const nearest = (): RoomObject | undefined => objects
    .filter((o) => Math.abs(x - o.x) < ROOM.interactRange)
    .sort((a, b) => {
      const gap = Math.abs(x - a.x) - Math.abs(x - b.x);
      return Math.abs(gap) > 12 ? gap : boxArea(a) - boxArea(b);
    })[0];

  const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
  // A câmera enquadra só o cômodo em que o personagem está (ver room-doors).
  const cameraTargetX = (): number => decor.active
    ? clamp(decor.cameraCenter() - viewW / 2, ...doors.cameraRange(x, viewW))
    : clamp(x - viewW / 2, ...doors.cameraRange(x, viewW));

  /** Ajusta o canvas à janela: o cenário cobre toda a área, com zoom definido pela altura visível. */
  function resize(): void {
    const w = stage.clientWidth;
    const hgt = stage.clientHeight;
    if (!w || !hgt) return;
    dpr = window.devicePixelRatio || 1;
    // Decorando, a câmera afasta para caber o quarto de cima a baixo (parede alta e tapetes).
    scale = Math.max(hgt / (decor.active ? STAGE_HEIGHT : ROOM.camera.viewHeight), w / STAGE_WIDTH);
    viewW = w / scale;
    viewH = hgt / scale;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(hgt * dpr);
    camY = clamp(ROOM.camera.centerY - viewH / 2, 0, STAGE_HEIGHT - viewH);
    camX = cameraTargetX();
    // Unidade do menu em arco: 1u = 16 px do cenário, para acompanhar o zoom do personagem.
    stage.style.setProperty('--u', `${scale * 16}px`);
    if (menuOpen) placeMenu();
    placeObjectControls();
  }

  function placeMenu(): void {
    const box = menuControls?.obj.box;
    const anchorX = ((box ? box[0] + box[2] / 2 : x) - camX) * scale;
    const anchorY = ((box ? box[1] + box[3] / 2 : STAGE_HEIGHT * 0.53) - camY) * scale;
    arc.dataset.side = anchorX > viewW * scale * 0.62 ? 'left' : 'right';
    arc.style.setProperty('--menu-x', `${anchorX}px`);
    arc.style.setProperty('--menu-y', `${anchorY}px`);
  }

  function placeObjectControls(): void {
    for (const { obj, group } of objectControls) {
      const [bx, by, width] = obj.box;
      const objectX = `${(bx + width / 2 - camX) * scale}px`;
      const objectY = `${(by - camY) * scale}px`;
      group.style.setProperty('--object-x', objectX);
      group.style.setProperty('--object-y', objectY);
      if (obj.id === 'cama') {
        wakeButton.style.setProperty('--object-x', objectX);
        wakeButton.style.setProperty('--object-y', objectY);
      }
      if (obj.id === 'guitarra') {
        practiceControls.style.setProperty('--object-x', objectX);
        const stopY = Math.min(obj.box[1] - 70, ROOM.spriteTop);
        practiceControls.style.setProperty('--object-y', `${(stopY - camY) * scale}px`);
      }
    }
  }

  function updateObjectControls(near: RoomObject | undefined): void {
    const next = interactionAnimation || sleeping || practice || decor.active ? undefined : near;
    // O aviso de cozinhar ou de cuidar da horta (e o do resultado, por alguns segundos) aparece mesmo ao lado do objeto.
    const hideHint = decor.active || Boolean(near || menuOpen || dialog.open || interactionAnimation || sleeping) && !practice
      && interactionAnimation?.kind !== 'cook' && interactionAnimation?.kind !== 'garden' && performance.now() > noticeUntil;
    const hideGuide = controlsLearned() && hint.textContent === HINT_DEFAULT;
    if (hint.hidden !== (hideHint || hideGuide)) hint.hidden = hideHint || hideGuide;
    if (activeObject === next) return;
    activeObject = next;
    for (const { obj, group } of objectControls) {
      const visible = obj === activeObject;
      group.inert = !visible;
      group.classList.toggle('visible', visible);
    }
  }

  function closeMenu(restoreFocus = false): void {
    if (!menuOpen) return;
    const previous = menuControls;
    if (previous) {
      previous.group.append(previous.action, previous.menu);
      setMenuButton(previous.menu, false);
    }
    setMenuButton(interact, false);
    menuControls = undefined;
    menuOpen = false;
    arc.hidden = true;
    if (restoreFocus) (previous?.menu ?? interact).focus({ preventScroll: true });
  }

  function showObjectInfo(obj: RoomObject): void {
    if (interactionAnimation || sleeping || practice || dialog.open || destinations.el.open) return;
    noteControl('use');
    keys.clear();
    if (obj.id === 'computador') {
      closeMenu();
      openComputer(game);
      return;
    }
    if (obj.id === 'porta') {
      closeMenu();
      // Casa de um cômodo só: a porta dá direto na rua.
      if (doors.choices(x).length) openDoor();
      else destinations.open();
      return;
    }
    const label = obj.id === 'abajur' && !lightOn ? 'Acender a luz' : obj.action;
    dialogTitle.textContent = `${obj.name} · ${label}`;
    dialogText.textContent = obj.id === 'abajur' && !lightOn ? 'Acenda o abajur para iluminar o quarto.' : obj.msg;
    dialogOptions.classList.remove('mission-list');
    dialogOptions.setAttribute('aria-label', 'Instrumentos de treino');
    dialogOptions.hidden = !obj.previewOptions?.length;
    dialogOptions.replaceChildren(...(obj.previewOptions ?? []).map((label) => h('li', { text: label })));
    // Cozinhar custa os ingredientes e não adianta com a energia cheia.
    const cooking = obj.id !== 'fogao' ? undefined
      : player.dinheiro < COOKING.price ? `Os ingredientes custam $ ${COOKING.price}. Você tem $ ${money.format(Math.floor(player.dinheiro))}.`
      : player.stats.energia >= STAT_MAX ? 'Sua energia já está cheia.'
      : `Ingredientes: $ ${COOKING.price} · +${COOKING.energia} de energia e +${COOKING.criatividade} de criatividade.`;
    // A horta troca energia por criatividade: precisa de fôlego e de espaço para ideias novas.
    const gardening = obj.id !== 'horta' ? undefined
      : player.stats.energia < GARDENING.energia ? `Você está sem fôlego: a horta pede ${GARDENING.energia} de energia.`
      : player.stats.criatividade >= STAT_MAX ? 'Sua criatividade já está no máximo.'
      : `−${GARDENING.energia} de energia · +${GARDENING.criatividade} de criatividade.`;
    const status = cooking ?? gardening ?? obj.availability;
    dialogStatus.hidden = !status;
    dialogStatus.textContent = status ?? '';
    dialogClose.textContent = menuOpen ? 'Voltar às opções' : 'Voltar';
    dialogConfirm.textContent = label;
    dialogConfirm.disabled = (obj.id === 'fogao' && (player.dinheiro < COOKING.price || player.stats.energia >= STAT_MAX))
      || (obj.id === 'horta' && (player.stats.energia < GARDENING.energia || player.stats.criatividade >= STAT_MAX));
    dialogConfirm.hidden = obj.id === 'guitarra' && !playSheet;
    dialogConfirm.onclick = () => {
      dialog.close();
      closeMenu();
      actionEntry = obj.id === 'cama' ? bedEntry : obj.id === 'abajur' ? lampEntry : obj.id === 'fogao' || obj.id === 'horta' ? obj.x : practiceEntry;
      interactionAnimation = { kind: obj.id === 'cama' ? 'sleep' : obj.id === 'abajur' ? 'lamp' : obj.id === 'fogao' ? 'cook' : obj.id === 'horta' ? 'garden' : 'practice', time: 0 };
    };
    dialog.showModal();
  }

  /** Porta: pergunta para onde ir e leva direto ao cômodo escolhido (ou abre os destinos da cidade). */
  function openDoor(): void {
    dialogTitle.textContent = 'Para onde você quer ir?';
    dialogText.textContent = 'Escolha um cômodo da casa ou saia para a cidade.';
    dialogOptions.classList.remove('mission-list');
    dialogOptions.setAttribute('aria-label', 'Cômodos da casa');
    dialogOptions.replaceChildren();
    dialogOptions.hidden = false;
    dialogStatus.hidden = true;
    dialogConfirm.hidden = true;
    dialogClose.textContent = 'Ficar aqui';
    const option = (label: string, go: () => void): void => {
      const b = h('button', { type: 'button', class: 'venue-choice' }, interactionIcon('porta'), h('span', { text: label }));
      b.onclick = () => { dialog.close(); go(); };
      dialogOptions.append(h('li', {}, b));
    };
    for (const room of doors.choices(x)) {
      option(room.name, () => {
        stopWalkTo();
        keys.clear();
        doors.travel(room.id, (nx) => { x = nx; velocity = 0; gait = 0; stride = 0; dir = 1; camReady = false; hover = null; });
      });
    }
    option('Cidade', () => destinations.open());
    dialog.showModal();
    dialogOptions.querySelector('button')?.focus();
  }

  /** Baú: abre o modo de decorar, em que os móveis mudam de lugar, vão para o baú e voltam. */
  function openDecor(): void {
    if (interactionAnimation || sleeping || practice || dialog.open || destinations.el.open) return;
    closeMenu();
    stopWalkTo();
    keys.clear();
    velocity = 0;
    hover = null;
    canvas.style.cursor = '';
    stage.classList.add('decorating');
    // Decora-se o cômodo em que o personagem está.
    const here = layout.rooms.reduce((found, room) => (x >= room.x ? room : found), layout.rooms[0]!);
    decor.open({ id: here.id, name: here.name, x: here.x, width: here.width }, x);
    resize();
  }

  function closeDecor(): void {
    if (!decor.active) return;
    decor.close();
    stage.classList.remove('decorating');
    resize();
    if (!houseChanged) return;
    saveHouse(house);
    pushHouse(house);
    // As ações de cama, abajur e instrumento dependem do lugar das peças: o quarto é remontado.
    game.roomX = x;
    game.go('room');
  }

  /** Planta da casa: os cômodos que ainda dá para construir, com o preço. */
  function showExpansion(): void {
    if (interactionAnimation || sleeping || practice || dialog.open || destinations.el.open || decor.active) return;
    const room = roomsForSale(layout.rooms.map((owned) => owned.id))[0];
    if (!room) return;
    closeMenu();
    keys.clear();
    const price = room.price ?? 0;
    const short = price - player.dinheiro;
    dialogTitle.textContent = `Ampliar a casa · ${room.name}`;
    dialogText.textContent = room.about ?? '';
    dialogOptions.hidden = true;
    dialogStatus.textContent = `Preço: $ ${money.format(price)} · Você tem $ ${money.format(Math.floor(player.dinheiro))}`
      + (short > 0 ? ` · Faltam $ ${money.format(Math.ceil(short))}.` : '');
    dialogStatus.hidden = false;
    dialogClose.textContent = 'Agora não';
    dialogConfirm.textContent = `Construir ${room.name.toLowerCase()}`;
    dialogConfirm.disabled = short > 0;
    dialogConfirm.hidden = false;
    dialogConfirm.onclick = () => {
      // O save é relido na hora: a casa pode ter mudado em outra aba.
      const house = loadHouse();
      if (player.dinheiro < price || house.rooms.includes(room.id)) return dialog.close();
      player.dinheiro -= price;
      house.rooms.push(room.id);
      savePlayer(player);
      saveHouse(house);
      pushHouse(house);
      dialog.close();
      // A cena é montada de novo já com o cômodo; o personagem fica onde estava.
      game.roomX = x;
      game.go('room');
    };
    dialog.showModal();
    (dialogConfirm.disabled ? dialogClose : dialogConfirm).focus();
  }

  /** Missões diárias (ui/missions): 4 por dia, renovadas à meia-noite de Brasília. */
  function showMissions(): void {
    closeMenu();
    keys.clear();
    openMissions();
  }

  function openVenues(group: 'Lojas' | 'Agentes') {
    dialogTitle.textContent = group === 'Lojas' ? 'Lojas' : 'Agência e estúdio';
    dialogText.textContent = 'Escolha seu destino para ir de carro.';
    dialogOptions.classList.remove('mission-list');
    dialogOptions.setAttribute('aria-label','Destinos');
    dialogOptions.replaceChildren();
    dialogOptions.hidden = false;
    dialogConfirm.hidden = true;
    dialogStatus.hidden = true;
    dialogClose.textContent = 'Voltar ao menu';
    let traveling = false;
    for (const p of buildCity(0).places) {
      const k = p.kind;
      if (k !== 'decoracao' && k !== 'instrumentos' && k !== 'roupas' && k !== 'agencia' && k !== 'estudio' && k !== 'veiculos' && k !== 'bicicletas' && k !== 'pets') continue;
      if ((group === 'Agentes') !== (k === 'agencia' || k === 'estudio')) continue;
      const b = h('button', {type:'button', class:'venue-choice'}, interactionIcon(k), h('span',{text:p.detail+' · '+p.name}));
      b.onclick = async () => {
        if(traveling) return;
        traveling = true;
        dialogClose.disabled = true;
        try {
          await ensureSession();
          game.trip = await startTrip({destination:{kind:'place',id:p.id}});
          if (!signal.aborted) game.go('city');
        } catch(err) {
          dialogStatus.textContent = err instanceof Error ? err.message : 'Viagem indisponível.';
          dialogStatus.hidden = false;
        } finally { traveling=false; dialogClose.disabled=false; }
      };
      dialogOptions.append(h('li',{},b));
    }
    if (group === 'Lojas') {
      // A loja de móveis abastece o baú: o que for comprado lá é colocado no quarto pelo Baú.
      const b = h('button', { type: 'button', class: 'venue-choice' }, interactionIcon('Baú'), h('span', { text: `Móveis · ${FURNITURE_SHOP.name}` }));
      b.onclick = () => { if (!traveling) { dialog.close(); game.go('shop'); } };
      dialogOptions.append(h('li', {}, b));
    }
    dialog.showModal();
  }

  function updatePracticeHint(): void {
    hint.textContent = autoCollect ? 'Coleta automática ligada · F para parar' : 'Clique nas orbes para coletar · F para parar';
  }

  function startPractice(): void {
    if (player.stats.energia < 1) {
      hint.textContent = 'Sem energia para praticar. Durma na cama ou tome algo da mochila (clique na energia).';
      return;
    }
    practice = createPractice(player, instrument, (message) => {
      refreshHud();
      if (message) hint.textContent = message;
    });
    practiceTick = 0;
    practiceStart = performance.now();
    if (autoCollect) { startActivity(player, 'praticar', serverNow(), instrument); savePlayer(player); }
    setPractice(instrument);
    updatePracticeHint();
    practiceControls.hidden = false;
  }

  function stopPractice(): void {
    if (!practice) return;
    practice = null;
    stopActivity(player);
    setPractice(null);
    practiceControls.hidden = true;
    hint.textContent = HINT_DEFAULT;
    savePlayer(player);
  }

  function wakeUp(): void {
    if (!sleeping) return;
    sleeping = false;
    stopActivity(player);
    setSleeping(false);
    wakeButton.hidden = true;
    interactionAnimation = { kind: 'wake', time: 0 };
    // O sono já foi recuperando a energia aos poucos (ver o laço); acordar não enche a barra.
    hint.textContent = HINT_DEFAULT;
    savePlayer(player);
    refreshHud();
  }

  /** Sono: recupera energia aos poucos, o dobro à noite (horário de Brasília). */
  function sleepStep(dt: number): void {
    const hour = gameHour();
    const before = Math.floor(player.stats.energia);
    const steps = player.tutorial.passos.length;
    sleepTick(player, dt, hour);
    // O sono segue com o jogo fechado: a marca diz até onde ele já foi contado aqui.
    touchActivity(player, serverNow());
    const stamp = performance.now();
    if (stamp - sleepSaved > 5000) { sleepSaved = stamp; savePlayer(player); }
    // Passo "Descanse na cama" do tutorial (5 s deitado): salva na hora para o cartão atualizar.
    if (player.tutorial.passos.length !== steps) savePlayer(player);
    const now = Math.floor(player.stats.energia);
    const text = now >= STAT_MAX
      ? 'Energia cheia! Clique em Acordar quando quiser.'
      : `Dormindo · energia ${now}/${STAT_MAX} · +${sleepRate(hour) * 60}/hora${isNight(hour) ? ' (noite: rende o dobro)' : ''}`;
    if (hint.textContent !== text) hint.textContent = text;
    if (now !== before) { savePlayer(player); refreshHud(); }
  }

  function refreshHud(): void {
    const updatedHud = createHud(portrait, player);
    hud.replaceWith(updatedHud);
    hud = updatedHud;
  }

  function advanceInteractionAnimation(dt: number): boolean {
    if (!interactionAnimation) return false;
    interactionAnimation.time += dt;
    const { kind, time } = interactionAnimation;
    if (kind === 'practice') {
      // Chegou ao lado do instrumento: começa a tocar.
      interactionAnimation = undefined;
      startPractice();
      return false;
    }
    if (kind === 'cook') {
      if (time < COOKING.time) {
        hint.textContent = 'Cozinhando…';
        return true;
      }
      player.dinheiro -= COOKING.price;
      player.stats.energia = Math.min(STAT_MAX, player.stats.energia + COOKING.energia);
      player.stats.criatividade = Math.min(STAT_MAX, player.stats.criatividade + COOKING.criatividade);
      savePlayer(player);
      refreshHud();
      hint.textContent = `Refeição pronta: +${COOKING.energia} de energia e +${COOKING.criatividade} de criatividade`;
      noticeUntil = performance.now() + 3500;
      interactionAnimation = undefined;
      return false;
    }
    if (kind === 'garden') {
      if (time < GARDENING.time) {
        hint.textContent = 'Cuidando da horta…';
        return true;
      }
      player.stats.energia = Math.max(0, player.stats.energia - GARDENING.energia);
      player.stats.criatividade = Math.min(STAT_MAX, player.stats.criatividade + GARDENING.criatividade);
      savePlayer(player);
      refreshHud();
      hint.textContent = `Horta em dia: +${GARDENING.criatividade} de criatividade, −${GARDENING.energia} de energia`;
      noticeUntil = performance.now() + 3500;
      interactionAnimation = undefined;
      return false;
    }
    if (time < (kind === 'lamp' ? LAMP_DURATION : BED_DURATION)) return true;
    if (kind === 'lamp') {
      lightOn = !lightOn;
      sfx('lamp');
      const lamp = objectControls.find(({ obj }) => obj.id === 'abajur')!;
      const label = lightOn ? lamp.obj.action : 'Acender a luz';
      lamp.label.textContent = label;
      lamp.action.setAttribute('aria-label', `${label} — ver detalhes de Abajur`);
    } else {
      sleeping = kind === 'sleep';
      if (sleeping) { setSleeping(true); startActivity(player, 'dormir', serverNow()); savePlayer(player); }
      sleepClock = 0;
      wakeButton.hidden = !sleeping;
      if (sleeping) wakeButton.focus({ preventScroll: true });
    }
    interactionAnimation = undefined;
    return false;
  }

  function advanceWalk(dt: number, targetSpeed: number, limit?: number): void {
    const rate = Math.abs(targetSpeed) > Math.abs(velocity) && targetSpeed * velocity >= 0 ? ACCELERATION : BRAKING;
    velocity += clamp(targetSpeed - velocity, -rate * dt, rate * dt);
    const previous = x;
    const [roomMin, roomMax] = doors.walkRange(x);
    const next = clamp(x + velocity * dt, roomMin, roomMax);
    x = limit === undefined ? next : limit > previous ? Math.min(next, limit) : Math.max(next, limit);
    const travel = x - previous;
    if (Math.abs(travel) > .001) {
      dir = Math.sign(travel);
      // O passo avança com a distância percorrida, para os pés não deslizarem no chão.
      stride = (stride + Math.abs(travel) / WALK_CYCLE) % 1;
    }
    if (x === limit || (x === previous && (x === roomMin || x === roomMax))) velocity = 0;
    const amount = Math.abs(velocity) > 0
      ? Math.min(1, Math.sqrt(Math.abs(velocity) / (ROOM.walkSpeed * .8)))
      : 0;
    gait += (amount - gait) * (1 - Math.exp(-dt * (amount > gait ? 18 : 24)));
    if (gait < .012) { gait = 0; stride = 0; }
  }

  function setMenuButton(button: HTMLButtonElement, expanded: boolean): void {
    const label = `${expanded ? 'Fechar' : 'Abrir'} menu de interação`;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-expanded', String(expanded));
    button.title = `${label} (F)`;
  }

  function toggleMenu(): void {
    if (sleeping) return wakeUp();
    if (practice) return stopPractice();
    if (!rig || !frames || dialog.open || destinations.el.open || interactionAnimation || decor.active || doors.busy) return;
    if (menuOpen) return closeMenu(true);
    keys.clear();
    menuOpen = true;
    menuControls = objectControls.find(({ obj }) => obj === nearest());
    placeMenu();
    setMenuButton(interact, true);
    arc.classList.toggle('contextual', Boolean(menuControls));
    if (menuControls) {
      const { obj, action, menu } = menuControls;
      arc.setAttribute('aria-label', `Menu de interação — ${obj.name}`);
      menuObjectTitle.replaceChildren(interactionIcon(obj.id), obj.name);
      setMenuButton(menu, true);
      menuContext.replaceChildren(action, menu);
      arc.replaceChildren(menuObjectTitle, menuContext);
      arc.hidden = false;
      action.focus();
      return;
    }

    arc.setAttribute('aria-label', 'Menu de interação');
    const options = ARC_MENU.map((label) => {
      const button = h('button', { type: 'button', class: 'arc-option' }, interactionIcon(label), h('span', { text: label === 'Agentes' ? 'Agência e estúdio' : label }));
      if (label === 'Lojas' || label === 'Agentes') button.onclick = () => openVenues(label);
      if (label === 'Personalização') button.onclick = () => game.go('creator');
      if (label === 'Missões') button.onclick = showMissions;
      if (label === 'Baú') button.onclick = openDecor;
      // Música e Shows abrem o laptop direto no app; Praticar leva o personagem até o instrumento.
      if (label === 'Música') button.onclick = () => { closeMenu(); openComputer(game, 'musicas'); };
      if (label === 'Shows') button.onclick = () => { closeMenu(); openComputer(game, 'shows'); };
      if (label === 'Praticar') button.onclick = () => {
        closeMenu();
        if (!playSheet || practice || sleeping || interactionAnimation) return;
        actionEntry = practiceEntry;
        interactionAnimation = { kind: 'practice', time: 0 };
      };
      return button;
    });
    arc.replaceChildren(...options);
    arc.hidden = false;
    options.find((button) => !button.disabled)?.focus();
  }

  function loop(t: number): void {
    raf = requestAnimationFrame(loop);
    if (!bg || !rig || !frames || !bedSheet || !lampSheet) return;
    const dt = last ? Math.min((t - last) / 1000, .05) : 0;
    last = t;

    let acting = false;
    if (interactionAnimation) {
      const entry = interactionAnimation.kind === 'wake' ? bedEntry : actionEntry;
      const distance = entry - x;
      const speed = Math.min(ROOM.walkSpeed * .8, Math.sqrt(2 * BRAKING * Math.abs(distance)));
      advanceWalk(dt, Math.sign(distance) * speed, entry);
      if (x === entry && gait === 0) {
        dir = 1;
        acting = advanceInteractionAnimation(dt);
      }
    } else if (practice) {
      // A afinidade conta o tempo real, inclusive o que passou com a janela em segundo plano.
      let elapsed = practiceTick ? Math.max(0, (t - practiceTick) / 1000) : 0;
      practiceTick = t;
      // Aba em segundo plano: o navegador para de desenhar, então nenhuma orbe caiu nesse tempo.
      // Com a coleta automática, o tempo fora rende as orbes que teriam caído (e gasta a energia delas);
      // sem ela, a prática fica pausada: nem gasta energia nem conta afinidade.
      const gap = elapsed - dt;
      let away = '';
      if (gap > 2) {
        elapsed = dt;
        if (autoCollect) {
          const r = practiceCatchUp(player, instrument, gap);
          const parts = Object.entries(r.totals).map(([k, v]) => `+${v} ${ORB_LABELS[k as keyof typeof ORB_LABELS]}`);
          away = r.orbs ? `Enquanto você estava fora: ${r.orbs} orbes coletadas (${parts.join(', ')}).` : '';
          if (r.level) away += ` Afinidade com ${instrumentLabel(instrument)} subiu para o nível ${r.level}!`;
          if (r.leveled) away += ` Você chegou ao nível ${player.nivel}!`;
          savePlayer(player);
          refreshHud();
        } else {
          away = 'Prática pausada enquanto você estava em outra aba. Ligue a Coleta automática para continuar rendendo.';
        }
      }
      practice.update(dt, elapsed, { x: camX, y: camY, w: viewW, h: viewH }, autoCollect);
      if (away) hint.textContent = away;
      // Praticar cansa: 1 de energia a cada 90 s. Sem energia, a prática para.
      touchActivity(player, serverNow());
      const energyBefore = Math.floor(player.stats.energia);
      if (!spendPractice(player, elapsed)) {
        stopPractice();
        refreshHud();
        hint.textContent = 'A energia acabou. Durma na cama ou tome algo da mochila (clique na energia).';
      } else if (Math.floor(player.stats.energia) !== energyBefore) refreshHud();
      if (t - practiceSaved > 5000) { practiceSaved = t; savePlayer(player); }
    } else if (decor.active) {
      decor.update(dt);
      advanceWalk(dt, 0);
    } else if (sleeping) {
      // Como na prática, o sono conta o tempo real: com a janela minimizada o navegador quase não
      // desenha quadros, mas a energia tem de continuar voltando (GDD 05: o jogo segue minimizado).
      const slept = sleepClock ? Math.max(0, (t - sleepClock) / 1000) : 0;
      sleepClock = t;
      sleepStep(slept);
    } else {
      const left = keys.has('a') || keys.has('arrowleft');
      const right = keys.has('d') || keys.has('arrowright');
      const blocked = menuOpen || dialog.open || destinations.el.open || pets.dialog.open || doors.busy;
      // Durante o carinho o personagem fica agachado ao lado do bicho.
      const petting = pets.cuddleTime() !== null;
      const direction = blocked || petting ? 0 : Number(right) - Number(left);
      if (direction) {
        noteControl('walk');
        if (markTutorial(player, 'andar')) savePlayer(player);
      }
      if (blocked || petting) velocity = 0;
      // Andar pelo teclado cancela a caminhada automática.
      if ((direction || blocked) && walkTo) stopWalkTo();
      if (walkTo) {
        const speed = autoWalkSpeed(x, walkTo.x, ROOM.walkSpeed, BRAKING);
        advanceWalk(dt, speed, walkTo.x);
        if (!speed || x === walkTo.x) {
          const { then } = walkTo;
          walkTo = null;
          velocity = 0;
          hint.textContent = HINT_DEFAULT;
          then();
        }
      } else advanceWalk(dt, direction * ROOM.walkSpeed);
      if (direction && hint.textContent !== HINT_DEFAULT) hint.textContent = HINT_DEFAULT;
    }

    // A câmera segue o personagem com suavidade e para nas paredes do quarto.
    const targetX = cameraTargetX();
    const previousCameraPixel = Math.round(camX * scale * dpr);
    camX = camReady ? camX + (targetX - camX) * Math.min(1, dt * ROOM.camera.followSpeed) : targetX;
    camReady = true;
    if (Math.round(camX * scale * dpr) !== previousCameraPixel) {
      if (menuOpen) placeMenu();
      placeObjectControls();
    }

    const s = scale * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(s, 0, 0, s, -Math.round(camX * s), -Math.round(camY * s));
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bg, 0, 0);
    for (const room of layout.rooms) {
      const art = roomArt.get(room.id);
      if (art) ctx.drawImage(art, room.x, 0);
    }
    const hour = gameHour();
    // O céu nas janelas acompanha a hora de Brasília (antes do personagem, para não tingi-lo).
    // As portas entram antes do céu: no jardim ele cobre o cômodo todo e escurece a porta junto.
    doors.drawBack(ctx);
    for (const glass of windows) drawWindowSky(ctx, glass, hour);
    if (windows.length) windowWeather.draw(ctx, 1280, 720, { clip: windows });
    const lampTime = acting && interactionAnimation?.kind === 'lamp' ? interactionAnimation.time : undefined;
    const bedPose = sleeping ? BED_DURATION
      : interactionAnimation?.kind === 'wake' ? BED_DURATION - interactionAnimation.time
      : acting && interactionAnimation?.kind === 'sleep' ? interactionAnimation.time
      : undefined;
    // O móvel da ação em andamento vem desenhado no próprio quadro da animação.
    const inAction: FurnitureRole | undefined = bedPose !== undefined ? 'cama'
      : practice && playSheet ? 'instrumento' : lampTime !== undefined ? 'abajur' : undefined;
    for (const piece of drawOrder(house.placed)) {
      const d = def(piece.item);
      const image = art.get(piece.item);
      if (!image || (inAction && d.role === inAction && !piece.room)) continue;
      const [px, py, pw, ph] = placedRect(d, piece);
      const ox = roomX.get(piece.room ?? 'quarto') ?? 0;
      const oy = floorOffset(d, piece.room ?? 'quarto');
      ctx.drawImage(image, ox + px, py + oy, pw, ph);
      if (piece.item === 'janela') {
        const glass = [ox + px + WINDOW_GLASS[0], py + WINDOW_GLASS[1], WINDOW_GLASS[2], WINDOW_GLASS[3]] as const;
        drawWindowSky(ctx, glass, hour);
        furnitureWeather.draw(ctx, 1280, 720, { clip: [glass] });
      }
    }
    pets.drawItems(ctx);
    // Amigos de visita na casa (atrás do dono).
    mates.update(x, dir, gait > 0);
    mates.draw(ctx, dt, t);
    if (bedPose !== undefined) {
      drawBedPose(ctx, bedSheet, bedPose, t / 1000, bedDx);
    } else if (practice && playSheet) {
      // Quadro do personagem tocando, já com o instrumento, no lugar em que a peça está.
      const { cell, region } = INSTRUMENT_ART;
      const elapsed = Math.max(0, t - practiceStart) / 1000;
      const frame = Math.floor(elapsed / PRACTICE.frameTime) % (playSheet.width / cell);
      ctx.drawImage(playSheet, frame * cell, 0, cell, cell, region[0] + instrumentDx, region[1], region[2], region[3]);
    } else {
      ctx.save();
      ctx.fillStyle = '#38251f45';
      ctx.beginPath();
      ctx.ellipse(x, ROOM.floorY, 34 + 8 * gait, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (lampTime !== undefined) {
        drawLampReach(ctx, lampSheet, lampTime, lampDx);
      } else {
        // Num gesto com a visita (abraço, toca aqui, dança) o personagem se aproxima, inclina, pula ou dança.
        const pose = mates.selfPose(t);
        const care = careFrames ? pets.cuddleTime() : null;
        if (pose && care === null) drawPosed(ctx, frames, x, pose);
        else {
          const list = gait > 0 ? frames.walk : frames.idle;
          const index = gait > 0 ? stride * list.length : (t / 1000) * ANIMATIONS.idle.fps;
          const frame = list[Math.floor(index) % list.length]!;
          ctx.save();
          ctx.translate(Math.round(x), ROOM.spriteTop);
          ctx.scale(dir, 1);
          smoothIfShrinking(ctx);
          if (care !== null && careFrames) {
            // Quadros do carinho: agacha, alisa (vai e vem da mão) e levanta.
            const cell = care < 0.18 ? 1 : care < 0.4 ? 2 : care > CUDDLE_TIME - 0.22 ? 5 : [3, 2, 4, 2][Math.floor((care - 0.4) / 0.2) % 4]!;
            ctx.drawImage(careFrames[cell]!, -ROOM.spriteDrawSize / 2, 0, ROOM.spriteDrawSize, ROOM.spriteDrawSize);
          } else ctx.drawImage(frame, -ROOM.spriteDrawSize / 2, 0, ROOM.spriteDrawSize, ROOM.spriteDrawSize);
          ctx.restore();
        }
        if (keyboardFront) {
          const [kx, ky, kw, kh] = INSTRUMENT_ART.keyboard.box;
          ctx.drawImage(keyboardFront, kx + instrumentDx, ky, kw, kh);
        }
      }
    }
    pets.draw(ctx, dt, x, Boolean(practice));
    mates.drawEffects(ctx, t, frames);
    // De dia a luz da janela ilumina o quarto mesmo com o abajur apagado; à noite só o abajur.
    const lamp = lampTime === undefined ? Number(lightOn) : lampBrightness(lampTime, lightOn);
    drawRoomLighting(ctx, Math.max(lamp, 0.85 * sunlight(hour)));
    drawDaylight(ctx, canvas.width, canvas.height, hour, 0.22);
    if (hover && !practice && !sleeping && !interactionAnimation && !decor.active) drawHoverBox(ctx, hover, t / 1000);
    // A luz é medida na arte da peça do amplificador, assim que ela carrega.
    if (practice && !ampLed && ampDx !== undefined) {
      const ampArt = art.get('amplificador');
      if (ampArt instanceof HTMLImageElement || ampArt instanceof HTMLCanvasElement) ampLed = findAmpLed(ampArt, def('amplificador').rect);
    }
    if (practice && playSheet && ampLed && ampDx !== undefined) drawAmpEffect(ctx, { ...ampLed, x: ampLed.x + ampDx }, Math.max(0, (t - practiceStart) / 1000));
    decor.draw(ctx, t / 1000);
    practice?.draw(ctx, t / 1000);
    doors.draw(ctx, dt, x, { x: camX, y: camY, w: viewW, h: viewH });

    updateObjectControls(nearest());
  }

  window.addEventListener('keydown', (e) => {
    // Com a janela de destinos aberta, as teclas são dela (digitar, setas, Esc).
    if (e.ctrlKey || e.metaKey || e.altKey || destinations.el.open || pets.dialog.open) return;
    const k = e.key.toLowerCase();
    if (decor.key(e)) return;
    if (k === 'escape') {
      // Em tela cheia o navegador usa o Esc para sair; aqui ele só fecha menu e diálogo.
      if (dialog.open) dialog.close();
      else closeMenu(true);
      keys.clear();
    } else if (k === 'f') {
      e.preventDefault();
      if (!e.repeat) toggleMenu();
    } else if (MOVE_KEYS.includes(k)) {
      e.preventDefault();
      if (!dialog.open && !interactionAnimation && !sleeping && !practice) { closeMenu(); keys.add(k); }
    }
  }, { signal });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()), { signal });
  // Energia recarregada em segundo plano, bebida tomada, missão: o HUD acompanha.
  window.addEventListener(PLAYER_CHANGED, refreshHud, { signal });
  keys.releaseOnFocusLoss(signal);
  document.addEventListener('fullscreenchange', () => fullscreen.classList.toggle('active', isFullscreen()), { signal });

  const hold = (button: HTMLButtonElement, key: string): void => {
    button.onpointerdown = (e) => {
      if (interactionAnimation || sleeping || practice) return;
      button.setPointerCapture(e.pointerId); closeMenu(); keys.hold(key);
    };
    button.onpointerup = button.onpointercancel = button.onlostpointercapture = () => keys.delete(key);
  };
  hold(left, 'a');
  hold(right, 'd');
  interact.onclick = toggleMenu;

  /** O que dá para usar nesse ponto do cenário: bicho, móvel de pet ou objeto do quarto. */
  function pickAt(px: number, py: number): { x: number; box: Box; name: string; open(): void } | null {
    const pet = pets.pick(px, py);
    if (pet) return pet;
    // Com um objeto em cima do outro (notebook sobre a cama), o clique pega o menor, que está por cima.
    const obj = objects.filter(({ box }) => inBox(box, px, py)).sort((a, b) => boxArea(a) - boxArea(b))[0];
    return obj ? { x: obj.x, box: obj.box, name: obj.name, open: () => showObjectInfo(obj) } : null;
  }
  const scenePoint = (e: MouseEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / scale + camX, (e.clientY - r.top) / scale + camY];
  };
  canvas.onpointermove = (e) => {
    const busy = Boolean(practice || interactionAnimation || sleeping || menuOpen || decor.active || doors.busy);
    hover = busy || e.pointerType === 'touch' ? null : pickAt(...scenePoint(e))?.box ?? null;
    canvas.style.cursor = hover || (!busy && e.pointerType !== 'touch' && mates.hit(...scenePoint(e))) ? 'pointer' : '';
  };
  canvas.onpointerleave = () => { hover = null; canvas.style.cursor = ''; };

  canvas.onclick = (e) => {
    const r = canvas.getBoundingClientRect();
    const px = (e.clientX - r.left) / scale + camX;
    const py = (e.clientY - r.top) / scale + camY;
    if (practice) { practice.click(px, py); return; }
    if (interactionAnimation || sleeping || decor.active || doors.busy) return;
    if (menuOpen) return closeMenu();
    // Clique num amigo de visita: menu de gestos (acenar, abraçar...).
    if (mates.click(px, py, e.clientX, e.clientY)) return;
    const target = pickAt(px, py);
    if (pets.cuddleTime() !== null) return;
    if (!target) { stopWalkTo(); return; }
    keys.clear();
    // De perto abre na hora; de longe o personagem vai até lá e então abre.
    if (Math.abs(x - target.x) < ROOM.interactRange) { stopWalkTo(); target.open(); }
    else {
      stopWalkTo();
      walkTo = { x: clamp(target.x, ...doors.walkRange(x)), then: target.open };
      hint.textContent = `Indo até ${target.name}`;
    }
  };

  root.append(screen);
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  resize();
  Promise.all([loadImage(EMPTY_ROOM), loadFrames(artLook, palette),
    loadLookArt(ROOM.bedAnimation.sheet[set], artLook, palette), loadLookArt(ROOM.lampAnimation.sheet[set], artLook, palette),
    instrument === 'teclado' ? loadImage(INSTRUMENT_ART.keyboard.sprite) : null, loadEquippedAvatar(look)])
    .then(([image, loaded, sheet, lamp, keyboard]) => {
      if (signal.aborted) return;
      bg = furnishRoom(image, player.career);
      frames = loaded;
      portrait = portraitFrom(loaded.idle[0]!);
      bedSheet = furnishRoom(sheet, player.career, ROOM.bedAnimation);
      lampSheet = furnishRoom(lamp, player.career, ROOM.lampAnimation);
      keyboardFront = keyboard;
      rig = createAvatarRig(look);
      refreshHud();
    })
    .catch((err: unknown) => { hint.textContent = 'Erro ao carregar os arquivos de arte'; console.error(err); })
    .finally(hideLoading);
  for (const room of layout.rooms) {
    if (room.id !== 'quarto') loadImage(room.background).then((image) => { if (!signal.aborted) roomArt.set(room.id, image); }).catch(() => undefined);
  }
  loadLookArt(practiceSheet(set, instrument), artLook, palette)
    .then((sheet) => {
      if (signal.aborted) return;
      playSheet = furnishRoom(sheet, player.career, INSTRUMENT_ART);
    })
    .catch(() => undefined); // Sem a arte de tocar, o botão Praticar não aparece.
  Promise.all(Array.from({ length: 6 }, (_, i) => loadLookArt(`character/${set}/care_${i}.png`, artLook, palette)))
    .then((loaded) => { if (!signal.aborted) careFrames = loaded; })
    .catch(() => undefined); // Sem a arte, o personagem fica de pé ao lado do bicho.
  for (const piece of house.placed) ensureArt(piece.item);
  raf = requestAnimationFrame(loop);
  // Se o jogador saiu e ainda não voltou (viagem em andamento ou fora de casa), retoma na cidade.
  ensureSession().then(fetchStatus)
    .then((s) => { if (!signal.aborted && (s.trip || s.location)) game.go('city'); })
    .catch(() => undefined); // Sem servidor o quarto funciona normalmente.

  // ---------------------------------------------------------------- volta de uma ausência (jogo ocioso)
  let awayDialog: HTMLDialogElement | null = null;
  function showAway(r: AwayReport): void {
    const hours = Math.floor(r.seconds / 3600), minutes = Math.round((r.seconds % 3600) / 60);
    const away = hours ? `${hours} h${minutes ? ` ${minutes} min` : ''}` : `${minutes} min`;
    const lines: string[] = [];
    if (r.tipo === 'dormir') {
      lines.push(`ϟ +${Math.round(r.energia)} de energia dormindo`);
      lines.push(r.ended ? 'A energia encheu e o personagem acordou.' : 'Ele acordou quando você voltou: dá para dormir de novo.');
    } else {
      const m = Math.round(r.practiced / 60);
      lines.push(`♪ ${m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`} de prática de ${instrumentLabel(r.instrumento ?? instrument).toLowerCase()}`);
      if (r.xp) lines.push(`★ +${money.format(r.xp)} XP${r.leveled ? ' · subiu de nível!' : ''}`);
      if (r.dinheiro) lines.push(`$ +${money.format(r.dinheiro)}`);
      const stats = ([['criatividade', 'criatividade'], ['carisma', 'carisma'], ['fama', 'fama']] as const)
        .filter(([key]) => r[key] > 0).map(([key, label]) => `+${r[key]} ${label}`);
      if (stats.length) lines.push(stats.join(' · '));
      if (r.afinidade) lines.push(`Afinidade com o instrumento subiu para o nível ${r.afinidade}.`);
      lines.push(`ϟ ${Math.round(r.energia)} de energia${r.ended ? ' · a energia acabou e a prática parou' : ''}`);
      lines.push('Com o jogo fechado a prática rende a metade; orbes especiais e ✦ só aparecem ao vivo.');
    }
    if (r.capped) lines.push(`Só as primeiras ${AWAY.maxHours} horas de ausência contam.`);
    const ok = h('button', { type: 'button', class: 'room-info-confirm', text: 'Continuar' });
    const title = h('h2', { id: 'away-title', text: `Enquanto você esteve fora · ${away}` });
    const box = h('dialog', { class: 'room-info away-report', 'aria-labelledby': title.id },
      title, h('ul', { class: 'away-list' }, ...lines.map((text) => h('li', { text }))),
      h('div', { class: 'room-info-actions' }, ok));
    ok.onclick = () => box.close();
    box.onclose = () => { box.remove(); awayDialog = null; };
    awayDialog = box;
    screen.append(box);
    keys.clear();
    box.showModal();
    refreshHud();
  }
  const awayReport = takeAwayReport();
  // Depois que o quarto apareceu, para o aviso não disputar com a tela de carregamento.
  const awayTimer = window.setTimeout(() => { if (awayReport && screen.isConnected) showAway(awayReport); }, 600);

  return () => {
    mates.stop();
    setPractice(null);
    destinations.close();
    decor.close();
    clock.stop();
    // Saiu do quarto (cidade, loja, criador): a atividade acaba. Fechar a página não passa por aqui,
    // e é assim que o sono e a prática automática seguem valendo.
    stopActivity(player);
    savePlayer(player);
    cancelAnimationFrame(raf);
    clearTimeout(awayTimer);
    awayDialog?.remove();
    events.abort();
    observer.disconnect();
    if (dialog.open) dialog.close();
    screen.remove();
  };
};
