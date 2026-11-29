import {
  buildCity, ANIMATIONS, ARC_MENU, DEFAULT_INSTRUMENT, INSTRUMENT_ART, PRACTICE, ROOM, STAGE_HEIGHT, STAGE_WIDTH, STAT_MAX, classicLook, instrumentIndex, sunlight, instrumentLabel, instrumentStation, practiceSheet,
  isNight, sleepRate, sleepTick, spendPractice,
  type AnimationName, type CharacterLook, type RoomObject,
} from '@vida-musical/shared';
import { loadEquippedAvatar } from '../avatar/compose';
import { createAvatarRig, type AvatarRig } from '../avatar/rig';
import { loadLookArt } from '../avatar/look-art';
import { lookPalette, type Palette } from '../avatar/recolor';
import { loadImage } from '../core/assets';
import { ctx2d, h } from '../core/dom';
import { hideLoading } from '../ui/loading';
import { HeldKeys } from '../core/held-keys';
import { isFullscreen, toggleFullscreen } from '../core/fullscreen';
import { PLAYER_CHANGED, loadAutoCollect, loadPlayer, resetLocalGame, saveAutoCollect, savePlayer } from '../core/save';
import type { Scene } from '../core/scene';
import { createHud } from '../ui/hud';
import { openMissions } from '../ui/missions';
import { createClock, drawDaylight, drawWindowSky, gameHour } from '../core/daylight';
import { interactionIcon } from '../ui/interaction-icon';
import { createDestinationDialog } from '../ui/destinations';
import { ensureSession, fetchStatus, startTrip } from '../core/net';
import { drawAmpEffect, findAmpLed, type AmpLed } from './amp-effect';
import { createPractice, type Practice } from './practice';
import { furnishRoom } from './room-furnishings';
import { createRoomPets } from './room-pets';
import { autoWalkSpeed, drawHoverBox, inBox, type Box, type WalkTarget } from './hover';
import {
  BED_DURATION, BED_ENTRY_X, LAMP_DURATION, LAMP_ENTRY_X,
  drawBedPose, drawLampReach, drawRoomLighting, lampBrightness,
} from './room-animation';

const MOVE_KEYS = ['a', 'd', 'arrowleft', 'arrowright'];
const HINT_DEFAULT = 'A / D ou setas para caminhar · F para interagir';
// Vidro da janela do quarto (quarto.png), onde aparece o céu da hora do dia.
const WINDOW_GLASS = [1128, 268, 198, 116] as const;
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

type RoomActionAnimation = { kind: 'sleep' | 'wake' | 'lamp' | 'practice'; time: number };

/** Quarto inicial — porte do protótipo jogável v0.1, ocupando toda a janela. */
export const roomScene: Scene = (root, game) => {
  const saved = game.character;
  // No quarto o personagem usa a arte original detalhada (quadros desenhados à mão), que existe
  // apenas com a roupa clássica de cada sexo; as roupas do criador ainda não têm animação própria.
  const look = { ...classicLook(saved?.sex ?? 'masculina'), mirror: saved?.mirror ?? false };
  // Cabelo e rosto escolhidos são encaixados na cabeça de cada quadro (ver avatar/look-art).
  const artLook: CharacterLook = saved ? { ...look, hair: saved.hair, hairColor: saved.hairColor, face: saved.face, skin: saved.skin } : look;
  const set = look.sex === 'masculina' ? 'm' : 'f';
  // As cores escolhidas no criador (pele, cabelo e roupas) são aplicadas sobre a arte detalhada.
  const player = loadPlayer();
  const palette = lookPalette(saved ?? look, player.career.equipped.outer);
  let portrait: string | null = null;
  // O instrumento inicial do personagem ocupa o lugar da guitarra no quarto.
  const instrument = saved?.instrumento ?? DEFAULT_INSTRUMENT;
  const instrumentFrame = instrumentIndex(instrument);
  const station = instrumentStation(instrument);
  const objects: readonly RoomObject[] = ROOM.objects.map((obj) => obj.id !== 'guitarra' ? obj : {
    ...obj,
    name: instrumentLabel(instrument),
    x: station ? PRACTICE.entryX : obj.x,
    box: station?.box ?? (instrument === 'bateria' ? [600, 440, 225, 225] : obj.box),
  });
  const events = new AbortController();
  const { signal } = events;

  let x: number = ROOM.spawnX;
  let dir = look.mirror ? -1 : 1;
  let velocity = 0;
  let gait = 0;
  let stride = 0;
  let frames: Frames | null = null;
  let bedSheet: CanvasImageSource | null = null;
  let lampSheet: CanvasImageSource | null = null;
  let instrumentSheet: HTMLImageElement | HTMLCanvasElement | null = null;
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
  let playSheet: HTMLImageElement | HTMLCanvasElement | null = null;
  let ampLed: AmpLed | null = null;
  let practiceStart = 0;
  let lightOn = true;
  let interactionAnimation: RoomActionAnimation | undefined;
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
  const roomTools = h('div', { class: 'room-tools' }, switchCharacter, fullscreen);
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
  const pets = createRoomPets(player, () => savePlayer(player));
  let hud = createHud(null, player);
  const clock = createClock();
  const stage = h('div', { class: 'stage' },
    canvas,
    hud, clock.el, hint, ...objectControls.map(({ group }) => group), arc, wakeButton, practiceControls,
    h('div', { class: 'touch touch-move' }, left, right),
    h('div', { class: 'touch touch-act' }, interact),
    roomTools,
  );
  const screen = h('div', { class: 'room-screen' }, stage, dialog, destinations.el, pets.dialog);

  const nearest = (): RoomObject | undefined => objects.find((o) => Math.abs(x - o.x) < ROOM.interactRange);

  const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
  const cameraTargetX = (): number => clamp(x - viewW / 2, 0, STAGE_WIDTH - viewW);

  /** Ajusta o canvas à janela: o cenário cobre toda a área, com zoom definido pela altura visível. */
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
    const next = interactionAnimation || sleeping || practice ? undefined : near;
    const hideHint = Boolean(near || menuOpen || dialog.open || interactionAnimation || sleeping) && !practice;
    if (hint.hidden !== hideHint) hint.hidden = hideHint;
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
    keys.clear();
    if (obj.id === 'porta') {
      closeMenu();
      destinations.open();
      return;
    }
    const label = obj.id === 'abajur' && !lightOn ? 'Acender a luz' : obj.action;
    dialogTitle.textContent = `${obj.name} · ${label}`;
    dialogText.textContent = obj.id === 'abajur' && !lightOn ? 'Acenda o abajur para iluminar o quarto.' : obj.msg;
    dialogOptions.classList.remove('mission-list');
    dialogOptions.setAttribute('aria-label', 'Instrumentos de treino');
    dialogOptions.hidden = !obj.previewOptions?.length;
    dialogOptions.replaceChildren(...(obj.previewOptions ?? []).map((label) => h('li', { text: label })));
    dialogStatus.hidden = !obj.availability;
    dialogStatus.textContent = obj.availability ?? '';
    dialogClose.textContent = menuOpen ? 'Voltar às opções' : 'Voltar ao quarto';
    dialogConfirm.textContent = label;
    dialogConfirm.hidden = obj.id === 'guitarra' && !playSheet;
    dialogConfirm.onclick = () => {
      dialog.close();
      closeMenu();
      interactionAnimation = { kind: obj.id === 'cama' ? 'sleep' : obj.id === 'abajur' ? 'lamp' : 'practice', time: 0 };
    };
    dialog.showModal();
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
    updatePracticeHint();
    practiceControls.hidden = false;
  }

  function stopPractice(): void {
    if (!practice) return;
    practice = null;
    practiceControls.hidden = true;
    hint.textContent = HINT_DEFAULT;
    savePlayer(player);
  }

  function wakeUp(): void {
    if (!sleeping) return;
    sleeping = false;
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
    sleepTick(player, dt, hour);
    const now = Math.floor(player.stats.energia);
    const text = now >= STAT_MAX
      ? 'Energia cheia! Clique em Acordar quando quiser.'
      : `Dormindo · energia ${now}/${STAT_MAX} · +${sleepRate(hour)}/min${isNight(hour) ? ' (noite: rende o dobro)' : ''}`;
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
    if (time < (kind === 'lamp' ? LAMP_DURATION : BED_DURATION)) return true;
    if (kind === 'lamp') {
      lightOn = !lightOn;
      const lamp = objectControls.find(({ obj }) => obj.id === 'abajur')!;
      const label = lightOn ? lamp.obj.action : 'Acender a luz';
      lamp.label.textContent = label;
      lamp.action.setAttribute('aria-label', `${label} — ver detalhes de Abajur`);
    } else {
      sleeping = kind === 'sleep';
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
    const next = clamp(x + velocity * dt, ROOM.minX, ROOM.maxX);
    x = limit === undefined ? next : limit > previous ? Math.min(next, limit) : Math.max(next, limit);
    const travel = x - previous;
    if (Math.abs(travel) > .001) {
      dir = Math.sign(travel);
      // O passo avança com a distância percorrida, para os pés não deslizarem no chão.
      stride = (stride + Math.abs(travel) / WALK_CYCLE) % 1;
    }
    if (x === limit || (x === previous && (x === ROOM.minX || x === ROOM.maxX))) velocity = 0;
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
    if (!rig || !frames || dialog.open || destinations.el.open || interactionAnimation) return;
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
      const available = label === 'Personalização' || label === 'Missões' || label === 'Lojas' || label === 'Agentes';
      const button = h('button', {
        type: 'button', class: 'arc-option',
        disabled: !available, title: available ? undefined : 'Ainda não implementado',
      }, interactionIcon(label), h('span', { text: label === 'Agentes' ? 'Agência e estúdio' : label }));
      if (label === 'Lojas' || label === 'Agentes') button.onclick = () => openVenues(label);
      if (label === 'Personalização') button.onclick = () => game.go('creator');
      if (label === 'Missões') button.onclick = showMissions;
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
      const entry = interactionAnimation.kind === 'lamp' ? LAMP_ENTRY_X
        : interactionAnimation.kind === 'practice' ? PRACTICE.entryX : BED_ENTRY_X;
      const distance = entry - x;
      const speed = Math.min(ROOM.walkSpeed * .8, Math.sqrt(2 * BRAKING * Math.abs(distance)));
      advanceWalk(dt, Math.sign(distance) * speed, entry);
      if (x === entry && gait === 0) {
        dir = 1;
        acting = advanceInteractionAnimation(dt);
      }
    } else if (practice) {
      // A afinidade conta o tempo real, inclusive o que passou com a janela em segundo plano.
      const elapsed = practiceTick ? Math.max(0, (t - practiceTick) / 1000) : 0;
      practiceTick = t;
      practice.update(dt, elapsed, { x: camX, y: camY, w: viewW, h: viewH }, autoCollect);
      // Praticar cansa: 1 de energia a cada 15 s. Sem energia, a prática para.
      const energyBefore = Math.floor(player.stats.energia);
      if (!spendPractice(player, elapsed)) {
        stopPractice();
        refreshHud();
        hint.textContent = 'A energia acabou. Durma na cama ou tome algo da mochila (clique na energia).';
      } else if (Math.floor(player.stats.energia) !== energyBefore) refreshHud();
      if (t - practiceSaved > 5000) { practiceSaved = t; savePlayer(player); }
    } else if (sleeping) {
      // Como na prática, o sono conta o tempo real: com a janela minimizada o navegador quase não
      // desenha quadros, mas a energia tem de continuar voltando (GDD 05: o jogo segue minimizado).
      const slept = sleepClock ? Math.max(0, (t - sleepClock) / 1000) : 0;
      sleepClock = t;
      sleepStep(slept);
    } else {
      const left = keys.has('a') || keys.has('arrowleft');
      const right = keys.has('d') || keys.has('arrowright');
      const blocked = menuOpen || dialog.open || destinations.el.open || pets.dialog.open;
      const direction = blocked ? 0 : Number(right) - Number(left);
      if (blocked) velocity = 0;
      // Andar pelo teclado cancela a caminhada automática.
      if (direction || blocked) walkTo = null;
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
    const hour = gameHour();
    // O céu na janela acompanha a hora de Brasília (antes do personagem, para não tingi-lo).
    drawWindowSky(ctx, WINDOW_GLASS, hour);
    if (instrumentSheet && instrumentFrame > 0) {
      const { cell, region } = INSTRUMENT_ART;
      ctx.drawImage(instrumentSheet, instrumentFrame * cell, 0, cell, cell, region[0], region[1], region[2], region[3]);
    }
    pets.drawItems(ctx);
    const lampTime = acting && interactionAnimation?.kind === 'lamp' ? interactionAnimation.time : undefined;
    const bedPose = sleeping ? BED_DURATION
      : interactionAnimation?.kind === 'wake' ? BED_DURATION - interactionAnimation.time
      : acting && interactionAnimation?.kind === 'sleep' ? interactionAnimation.time
      : undefined;
    if (bedPose !== undefined) {
      drawBedPose(ctx, bedSheet, bedPose, t / 1000);
    } else if (practice && playSheet) {
      // Quadro do personagem tocando, desenhado por cima do instrumento do quarto.
      const { cell, region } = INSTRUMENT_ART;
      const elapsed = Math.max(0, t - practiceStart) / 1000;
      const frame = Math.floor(elapsed / PRACTICE.frameTime) % (playSheet.width / cell);
      ctx.drawImage(playSheet, frame * cell, 0, cell, cell, region[0], region[1], region[2], region[3]);
    } else {
      ctx.save();
      ctx.fillStyle = '#38251f45';
      ctx.beginPath();
      ctx.ellipse(x, ROOM.floorY, 34 + 8 * gait, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (lampTime !== undefined) {
        drawLampReach(ctx, lampSheet, lampTime);
      } else {
        const list = gait > 0 ? frames.walk : frames.idle;
        const index = gait > 0 ? stride * list.length : (t / 1000) * ANIMATIONS.idle.fps;
        const frame = list[Math.floor(index) % list.length]!;
        ctx.save();
        ctx.translate(Math.round(x), ROOM.spriteTop);
        ctx.scale(dir, 1);
        ctx.drawImage(frame, -ROOM.spriteDrawSize / 2, 0, ROOM.spriteDrawSize, ROOM.spriteDrawSize);
        ctx.restore();
        if (keyboardFront) ctx.drawImage(keyboardFront, ...INSTRUMENT_ART.keyboard.box);
      }
    }
    pets.draw(ctx, dt, x);
    // De dia a luz da janela ilumina o quarto mesmo com o abajur apagado; à noite só o abajur.
    const lamp = lampTime === undefined ? Number(lightOn) : lampBrightness(lampTime, lightOn);
    drawRoomLighting(ctx, Math.max(lamp, 0.85 * sunlight(hour)));
    drawDaylight(ctx, canvas.width, canvas.height, hour, 0.22);
    if (hover && !practice && !sleeping && !interactionAnimation) drawHoverBox(ctx, hover, t / 1000);
    if (practice && playSheet && ampLed) drawAmpEffect(ctx, ampLed, Math.max(0, (t - practiceStart) / 1000));
    practice?.draw(ctx, t / 1000);

    updateObjectControls(nearest());
  }

  window.addEventListener('keydown', (e) => {
    // Com a janela de destinos aberta, as teclas são dela (digitar, setas, Esc).
    if (e.ctrlKey || e.metaKey || e.altKey || destinations.el.open || pets.dialog.open) return;
    const k = e.key.toLowerCase();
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
    const obj = objects.find(({ box }) => inBox(box, px, py));
    return obj ? { x: obj.x, box: obj.box, name: obj.name, open: () => showObjectInfo(obj) } : null;
  }
  const scenePoint = (e: MouseEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / scale + camX, (e.clientY - r.top) / scale + camY];
  };
  canvas.onpointermove = (e) => {
    const busy = Boolean(practice || interactionAnimation || sleeping || menuOpen);
    hover = busy || e.pointerType === 'touch' ? null : pickAt(...scenePoint(e))?.box ?? null;
    canvas.style.cursor = hover ? 'pointer' : '';
  };
  canvas.onpointerleave = () => { hover = null; canvas.style.cursor = ''; };

  canvas.onclick = (e) => {
    const r = canvas.getBoundingClientRect();
    const px = (e.clientX - r.left) / scale + camX;
    const py = (e.clientY - r.top) / scale + camY;
    if (practice) { practice.click(px, py); return; }
    if (interactionAnimation || sleeping) return;
    if (menuOpen) return closeMenu();
    const target = pickAt(px, py);
    if (!target) { walkTo = null; return; }
    keys.clear();
    // De perto abre na hora; de longe o personagem vai até lá e então abre.
    if (Math.abs(x - target.x) < ROOM.interactRange) { walkTo = null; target.open(); }
    else {
      walkTo = { x: clamp(target.x, ROOM.minX, ROOM.maxX), then: target.open };
      hint.textContent = `Indo até ${target.name}`;
    }
  };

  root.append(screen);
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  resize();
  Promise.all([loadImage(ROOM.background), loadFrames(artLook, palette),
    loadLookArt(ROOM.bedAnimation.sheet[set], artLook, palette), loadLookArt(ROOM.lampAnimation.sheet[set], artLook, palette),
    loadImage(INSTRUMENT_ART.sheet), instrument === 'teclado' ? loadImage(INSTRUMENT_ART.keyboard.sprite) : null, loadEquippedAvatar(look)])
    .then(([image, loaded, sheet, lamp, instruments, keyboard]) => {
      if (signal.aborted) return;
      bg = furnishRoom(image, player.career);
      frames = loaded;
      portrait = portraitFrom(loaded.idle[0]!);
      bedSheet = furnishRoom(sheet, player.career, ROOM.bedAnimation);
      lampSheet = furnishRoom(lamp, player.career, ROOM.lampAnimation);
      instrumentSheet = furnishRoom(instruments, player.career, INSTRUMENT_ART);
      keyboardFront = keyboard;
      rig = createAvatarRig(look);
      refreshHud();
    })
    .catch((err: unknown) => { hint.textContent = 'Erro ao carregar os arquivos de arte'; console.error(err); })
    .finally(hideLoading);
  loadLookArt(practiceSheet(set, instrument), artLook, palette)
    .then((sheet) => {
      if (signal.aborted) return;
      playSheet = furnishRoom(sheet, player.career, INSTRUMENT_ART);
      ampLed = findAmpLed(sheet);
    })
    .catch(() => undefined); // Sem a arte de tocar, o botão Praticar não aparece.
  raf = requestAnimationFrame(loop);
  // Se o jogador saiu e ainda não voltou (viagem em andamento ou fora de casa), retoma na cidade.
  ensureSession().then(fetchStatus)
    .then((s) => { if (!signal.aborted && (s.trip || s.location)) game.go('city'); })
    .catch(() => undefined); // Sem servidor o quarto funciona normalmente.

  return () => {
    destinations.close();
    clock.stop();
    savePlayer(player);
    cancelAnimationFrame(raf);
    events.abort();
    observer.disconnect();
    if (dialog.open) dialog.close();
    screen.remove();
  };
};
