import {
  CATEGORY_DEFS, DEFAULT_INSTRUMENT, HAIR_COLORS, INSTRUMENTS, INSTRUMENT_ART, NAME_MAX_LENGTH, PARTS, PART_CATEGORIES, QUICK_LOOKS, SKINS, baseLook, classicLook, instrumentStation, toCharacterConfig,
  type Category, type CharacterLook, type InstrumentId, type Option, type Sex, type Swatch,
} from '@vida-musical/shared';
import { LAYER_SIZE, avatarSprite, drawAvatar, hasClassicBody, hasClassicHead, loadAvatarLayers } from '../avatar/compose';
import { assetUrl, loadImage } from '../core/assets';
import { ctx2d, h } from '../core/dom';
import { hideLoading } from '../ui/loading';
import { toggleFullscreen } from '../core/fullscreen';
import { createCharacter, updateCharacter } from '../core/net';
import { loadPlayer, savePlayer } from '../core/save';
import type { Scene } from '../core/scene';
import { enterCharacter } from './characters';

const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

/** Tela "Criar personagem" — porte do protótipo interativo. */
export const creatorScene: Scene = (root, game) => {
  const saved = game.character;
  let state: CharacterLook = saved ? { ...saved } : classicLook();
  let instrument: InstrumentId = saved?.instrumento ?? DEFAULT_INSTRUMENT;
  let instrumentSheet: HTMLImageElement | null = null;

  const presets = h('div', { class: 'presets' });
  const hero = h('canvas', { width: LAYER_SIZE, height: LAYER_SIZE, 'aria-label': 'Prévia do personagem' });
  const native = h('canvas', { width: 128, height: 128 });
  const options = h('section', { class: 'options' });
  const status = h('div', { class: 'status', 'aria-live': 'polite' });
  const name = h('input', { class: 'name', maxlength: NAME_MAX_LENGTH, placeholder: 'Nome artístico (opcional)', 'aria-label': 'Nome artístico' });
  name.value = saved?.nome ?? '';

  const btn = (cls: string, label: string, onClick: () => void): HTMLButtonElement => {
    const b = h('button', { class: cls, type: 'button', text: label });
    b.onclick = onClick;
    return b;
  };
  const notify = (msg: string): void => { status.textContent = msg; };

  const sexButtons = ([['feminina', '♀ Feminino'], ['masculina', '♂ Masculino']] as const).map(([sex, label]) => {
    const b = btn('', label, () => {
      if (hasClassicBody(state)) state.outer = classicLook(sex).outer;
      state.sex = sex;
      render();
    });
    b.dataset.sex = sex;
    return b;
  });
  const mirror = btn('small', '↔ Espelhar', () => { state.mirror = !state.mirror; render(); });
  const zoom = h('select', { class: 'small', 'aria-label': 'Tamanho da prévia' });
  for (const [px, label] of [[256, 'Pequeno'], [384, 'Médio'], [512, 'Grande']] as const)
    zoom.append(h('option', { value: px, selected: px === 384, text: label }));
  zoom.onchange = () => render();

  const reset = (): void => {
    state = { ...classicLook(state.sex), mirror: state.mirror };
    render();
    notify('Visual clássico restaurado.');
  };
  const randomize = (): void => {
    for (const cat of PART_CATEGORIES) state[cat] = pick(PARTS[cat])[0];
    state.skin = pick(SKINS)[0];
    state.hairColor = pick(HAIR_COLORS)[0];
    render();
    notify('Nova combinação!');
  };
  // Editando um personagem que já tem casa, ou criando um novo para a conta.
  const editing = game.characterId;
  let saving = false;
  const start = async (): Promise<void> => {
    if (saving) return;
    saving = true;
    startButton.disabled = true;
    const config = toCharacterConfig(state, name.value, instrument);
    notify(editing ? 'Salvando…' : 'Criando personagem…');
    try {
      if (editing) {
        await updateCharacter(editing, config);
        // Peça trocada aqui deixa de valer a que estava em uso pelas lojas — senão a jaqueta de
        // palco equipada continuaria cobrindo a jaqueta escolhida.
        const player = loadPlayer();
        const worn = player.career.equipped;
        const replaced = (['top', 'outer', 'bottom', 'shoes'] as const).filter((slot) => worn[slot] && config[slot] !== saved?.[slot]);
        for (const slot of replaced) delete worn[slot];
        if (replaced.length) savePlayer(player);
        game.character = config;
        game.go('room');
      } else {
        const created = await createCharacter(config);
        await enterCharacter(game, created.id);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Não foi possível salvar.');
      saving = false;
      startButton.disabled = false;
    }
  };
  const startButton = btn('primary', editing ? '♪ Salvar' : '♪ Começar', () => { void start(); });
  const back = btn('secondary', editing && game.character ? '← Voltar ao quarto' : '← Personagens', () => game.go(editing && game.character ? 'room' : 'characters'));

  const header = h('header', { class: 'banner', 'aria-label': 'RockVita' });
  header.style.backgroundImage = `url("${assetUrl('ui/banner.png')}")`;

  const screen = h('div', { class: 'creator' },
    header,
    h('main', {},
      h('h1', { text: '♪ Criar personagem' }),
      h('div', { class: 'layout' },
        h('aside', { class: 'panel' },
          h('div', { class: 'panel-title' }, '★ Looks rápidos', h('span', { class: 'sub', text: 'Escolha um estilo inicial' })),
          presets,
          btn('small wide', '⚄ Randomizar', randomize),
          btn('small wide', 'Restaurar base', reset),
        ),
        h('section', { class: 'panel' },
          h('div', { class: 'gender' }, ...sexButtons),
          h('div', { class: 'preview' }, h('div', { class: 'shadow' }), hero),
          h('div', { class: 'controls-preview' }, mirror, zoom),
          h('div', { class: 'native' }, native, h('span', {}, 'Sprite do jogo', h('br'), h('b', { text: `${LAYER_SIZE} × ${LAYER_SIZE} px` }))),
          name,
          status,
        ),
        options,
      ),
      h('footer', { class: 'footer' },
        back,
        btn('secondary', '↺ Restaurar', reset),
        h('div', { class: 'tip', text: '♫ Personalize seu personagem e comece sua jornada no RockVita.' }),
        btn('small', '⛶ Tela cheia', toggleFullscreen),
        startButton,
      ),
    ),
  );

  // Recortes (x, y, largura, altura) no sprite 512 para as miniaturas de cada categoria.
  const THUMB_CROP: Record<'head' | 'torso' | 'legs' | 'feet', readonly [number, number, number, number]> = {
    head: [150, 20, 210, 184], torso: [150, 150, 210, 184], legs: [140, 250, 230, 230], feet: [150, 400, 210, 100],
  };

  function thumbnail(canvas: HTMLCanvasElement, cat: Category, value: string): void {
    const look: CharacterLook = { ...state, [cat]: value, mirror: false };
    if (cat === 'top') look.outer = 'nenhuma';
    const ctx = ctx2d(canvas);
    ctx.imageSmoothingQuality = 'high';
    const sprite = avatarSprite(look);
    const part = cat === 'hair' || cat === 'face' ? 'head' : cat === 'top' || cat === 'outer' ? 'torso' : cat === 'bottom' ? 'legs' : 'feet';
    const [x, y, w, hgt] = THUMB_CROP[part];
    const scale = Math.min(canvas.width / w, canvas.height / hgt);
    const dw = w * scale, dh = hgt * scale;
    ctx.drawImage(sprite, x, y, w, hgt, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
  }

  function renderOptions(): void {
    const scroll = new Map<string, number>();
    options.querySelectorAll<HTMLElement>('.tiles').forEach((t) => scroll.set(t.dataset.cat ?? '', t.scrollLeft));
    options.replaceChildren(instrumentRow());

    for (const [cat, icon, label] of CATEGORY_DEFS) {
      const tiles = h('div', { class: 'tiles' });
      tiles.dataset.cat = cat;
      const isColor = cat === 'hairColor' || cat === 'skin';
      const items: readonly (Option | Swatch)[] = cat === 'hairColor' ? HAIR_COLORS : cat === 'skin' ? SKINS : PARTS[cat];

      for (const item of items) {
        const [value, second, third] = item;
        const selected = state[cat] === value;
        const title = isColor ? (third ?? second) : second;
        const b = h('button', {
          type: 'button', title, 'aria-label': title, 'aria-pressed': String(selected),
          class: (isColor ? 'swatch' : 'tile') + (selected ? ' selected' : ''),
        });
        if (isColor) {
          b.style.backgroundColor = second;
          b.style.setProperty('--swatch', second);
        } else {
          const canvas = h('canvas', { width: 96, height: 84 });
          thumbnail(canvas, cat, value);
          b.append(canvas, second);
        }
        b.onclick = () => { state[cat] = value; render(); };
        tiles.append(b);
      }

      const arrow = (sign: string, delta: number): HTMLButtonElement => {
        const b = btn('arrow', sign, () => tiles.scrollBy({ left: delta, behavior: 'smooth' }));
        b.setAttribute('aria-label', `${delta < 0 ? 'Anteriores' : 'Próximos'}: ${label}`);
        return b;
      };
      options.append(h('div', { class: 'option' },
        h('div', { class: 'label', text: `${icon} ${label}` }),
        h('div', { class: 'choicewrap' }, arrow('‹', -150), tiles, arrow('›', 150)),
      ));
      tiles.scrollLeft = scroll.get(cat) ?? 0;
    }
  }

  /** Linha "Instrumento inicial": o instrumento que o personagem leva para o quarto. */
  function instrumentRow(): HTMLElement {
    const tiles = h('div', { class: 'tiles' });
    tiles.dataset.cat = 'instrument';
    INSTRUMENTS.forEach(([id, label], index) => {
      const selected = instrument === id;
      const b = h('button', {
        type: 'button', title: label, 'aria-label': label, 'aria-pressed': String(selected),
        class: 'tile instrument' + (selected ? ' selected' : ''),
      });
      const canvas = h('canvas', { width: 66, height: 60 });
      if (instrumentSheet) {
        const { cell } = INSTRUMENT_ART;
        const thumb = instrumentStation(id)?.thumb ?? INSTRUMENT_ART.thumb;
        ctx2d(canvas).drawImage(instrumentSheet, index * cell + thumb[0], thumb[1], thumb[2], thumb[3], 0, 0, 66, 60);
      }
      b.append(canvas, label);
      b.onclick = () => { instrument = id; render(); };
      tiles.append(b);
    });
    return h('div', { class: 'option' },
      h('div', { class: 'label', text: '♫ Instrumento inicial' }),
      h('div', { class: 'choicewrap' }, tiles),
    );
  }

  function renderPresets(): void {
    const classic = h('button', {
      type: 'button', class: 'preset' + (hasClassicBody(state) && hasClassicHead(state) ? ' selected' : ''),
    }, avatarSprite(classicLook(state.sex), 256), 'Clássico');
    classic.onclick = reset;
    presets.replaceChildren(classic);
    for (const [label, outfit] of QUICK_LOOKS) {
      const look: CharacterLook = { ...baseLook(state.sex), ...outfit, skin: state.skin, hairColor: state.hairColor, hair: state.hair, face: state.face };
      const active = (['top', 'outer', 'bottom', 'shoes'] as const).every((k) => look[k] === state[k]);
      const b = h('button', { type: 'button', class: 'preset' + (active ? ' selected' : '') }, avatarSprite(look, 256), label);
      b.onclick = () => {
        Object.assign(state, { top: look.top, outer: look.outer, bottom: look.bottom, shoes: look.shoes });
        render();
      };
      presets.append(b);
    }
  }

  function render(): void {
    drawAvatar(hero, state);
    drawAvatar(native, state);
    hero.style.width = `${Number(zoom.value)}px`;
    mirror.classList.toggle('selected', state.mirror);
    for (const b of sexButtons) {
      const on = (b.dataset.sex as Sex) === state.sex;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-pressed', String(on));
    }
    renderOptions();
    renderPresets();
  }

  root.append(screen);
  let alive = true;
  Promise.all([loadAvatarLayers(), loadImage(INSTRUMENT_ART.sheet)])
    .then(([, sheet]) => { instrumentSheet = sheet; if (alive) render(); })
    .catch((err: unknown) => { notify('Não foi possível carregar os sprites.'); console.error(err); })
    .finally(hideLoading);

  return () => { alive = false; screen.remove(); };
};
