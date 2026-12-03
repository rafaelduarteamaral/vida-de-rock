// Área de trabalho do RockOS: plano de fundo e cor de destaque. É gosto de cada um, então fica
// guardado no navegador (não entra no progresso do jogo).
import { h } from '../core/dom';

export type Fit = 'cover' | 'contain' | 'tile' | 'center';
export interface DesktopPrefs {
  /** Id de um plano de fundo pronto, 'color' (cor sólida) ou 'custom' (imagem do jogador). */
  wall: string;
  color: string;
  /** Imagem do jogador, já reduzida, como data URL. */
  image: string;
  fit: Fit;
  accent: string;
}

/** Planos de fundo prontos: id, nome e o `background` em CSS. */
export const WALLPAPERS: readonly [string, string, string][] = [
  ['palco', 'Luzes do palco', 'radial-gradient(60% 70% at 15% 0%, #ff4fa855, transparent 70%), radial-gradient(60% 70% at 85% 0%, #4f8cff55, transparent 70%), radial-gradient(80% 60% at 50% 120%, #ffb34733, transparent 70%), linear-gradient(160deg, #1a1530, #0e0c1c 60%, #160f22)'],
  ['classico', 'Azul clássico', 'radial-gradient(90% 70% at 70% 40%, #4aa3ff, transparent 70%), linear-gradient(135deg, #0a2a6b, #0f5fd1 60%, #062a66)'],
  ['por-do-sol', 'Pôr do sol', 'radial-gradient(circle at 50% 78%, #fff3b0 0 6%, #ffb347 6.5% 11%, transparent 28%), linear-gradient(180deg, #2b1055 0%, #7b2d8e 35%, #e8556b 62%, #ff9a56 78%, #2a1632 78.4%, #120a1a 100%)'],
  ['aurora', 'Aurora', 'radial-gradient(70% 50% at 20% 30%, #3df2b066, transparent 70%), radial-gradient(60% 50% at 75% 20%, #7a5cff77, transparent 70%), radial-gradient(90% 60% at 50% 110%, #1fb6ff55, transparent 70%), linear-gradient(180deg, #06121f, #0b1d2e 60%, #071018)'],
  ['oceano', 'Oceano', 'radial-gradient(80% 60% at 80% 0%, #7fe3ff66, transparent 70%), linear-gradient(165deg, #0a3d7a, #0b6fb8 45%, #0aa5c9 75%, #6fe0d8)'],
  ['neon', 'Neon', 'repeating-linear-gradient(90deg, #ff4fa826 0 1px, transparent 1px 48px), repeating-linear-gradient(0deg, #4f8cff26 0 1px, transparent 1px 48px), radial-gradient(70% 60% at 50% 100%, #ff4fa866, transparent 70%), linear-gradient(180deg, #0d0221, #2a0845 70%, #4a0d5c)'],
  ['floresta', 'Floresta', 'radial-gradient(60% 50% at 30% 0%, #f6ffb055, transparent 70%), linear-gradient(170deg, #0f3d2e, #1b6b45 50%, #7bb661 95%)'],
  ['vinil', 'Vinil', 'repeating-radial-gradient(circle at 50% 50%, transparent 0 5px, #ffffff0d 5px 6px), radial-gradient(circle at 50% 50%, #ff4d5e 0 7%, #111 7.3% 8%, #1b1b22 8% 46%, #0c0c11 46.5%)'],
  ['grafite', 'Grafite', 'radial-gradient(120% 90% at 50% 0%, #3a3d48, #17181d 70%)'],
];
export const ACCENTS: readonly [string, string][] = [
  ['#4f8cff', 'Azul'], ['#ff4fa8', 'Rosa'], ['#8a6cff', 'Roxo'], ['#2fbf71', 'Verde'], ['#f2a33a', 'Laranja'], ['#ff4d5e', 'Vermelho'], ['#22c7c7', 'Turquesa'],
];
const FITS: readonly [Fit, string][] = [['cover', 'Preencher'], ['contain', 'Ajustar'], ['center', 'Centralizar'], ['tile', 'Lado a lado']];

const KEY = 'rockvitaDesktop';
const DEFAULTS: DesktopPrefs = { wall: 'palco', color: '#1f4e8c', image: '', fit: 'cover', accent: '#4f8cff' };
const HEX = /^#[0-9a-f]{6}$/i;

export function loadDesktopPrefs(): DesktopPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<DesktopPrefs> | null;
    if (!raw) return { ...DEFAULTS };
    const image = typeof raw.image === 'string' && raw.image.startsWith('data:image/') ? raw.image : '';
    const known = raw.wall === 'color' || (raw.wall === 'custom' && image) || WALLPAPERS.some((w) => w[0] === raw.wall);
    return {
      wall: known ? raw.wall! : DEFAULTS.wall,
      color: HEX.test(raw.color ?? '') ? raw.color! : DEFAULTS.color,
      image,
      fit: FITS.some((f) => f[0] === raw.fit) ? raw.fit! : DEFAULTS.fit,
      accent: HEX.test(raw.accent ?? '') ? raw.accent! : DEFAULTS.accent,
    };
  } catch { return { ...DEFAULTS }; }
}

function saveDesktopPrefs(prefs: DesktopPrefs): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); return true; } catch { return false; }
}

/** O `background` em CSS do plano de fundo escolhido. */
export function wallpaperCss(prefs: DesktopPrefs): string {
  if (prefs.wall === 'color') return prefs.color;
  if (prefs.wall === 'custom' && prefs.image) {
    const how = prefs.fit === 'contain' ? 'center / contain no-repeat' : prefs.fit === 'center' ? 'center / auto no-repeat'
      : prefs.fit === 'tile' ? '0 0 / 220px auto repeat' : 'center / cover no-repeat';
    return `#0b0b12 url("${prefs.image}") ${how}`;
  }
  return (WALLPAPERS.find((w) => w[0] === prefs.wall) ?? WALLPAPERS[0]!)[2];
}

/** Pinta a tela do notebook com o plano de fundo e a cor de destaque. */
export function applyDesktop(screen: HTMLElement, prefs: DesktopPrefs = loadDesktopPrefs()): void {
  screen.style.background = wallpaperCss(prefs);
  screen.style.setProperty('--accent', prefs.accent);
}

/** Troca para o próximo plano de fundo pronto (menu do botão direito). */
export function nextWallpaper(screen: HTMLElement): string {
  const prefs = loadDesktopPrefs();
  const i = WALLPAPERS.findIndex((w) => w[0] === prefs.wall);
  const next = WALLPAPERS[(i + 1) % WALLPAPERS.length]!;
  prefs.wall = next[0];
  saveDesktopPrefs(prefs);
  applyDesktop(screen, prefs);
  return next[1];
}

/** Abre a imagem do jogador e reduz para caber na tela (e no armazenamento do navegador). */
function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1280 / img.naturalWidth, 800 / img.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
      const ctx = canvas.getContext('2d');
      URL.revokeObjectURL(url);
      if (!ctx) { reject(new Error('Não consegui abrir essa imagem.')); return; }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não consegui abrir essa imagem.')); };
    img.src = url;
  });
}

/** App "Personalizar": plano de fundo (pronto, cor sólida ou imagem própria) e cor de destaque. */
export function renderPersonalize(main: HTMLElement, screen: HTMLElement, say: (text: string) => void): void {
  const prefs = loadDesktopPrefs();
  const commit = (message = ''): void => {
    const saved = saveDesktopPrefs(prefs);
    applyDesktop(screen, prefs);
    draw();
    say(saved ? message : 'Mudou só por agora: o navegador não deixou guardar a escolha.');
  };

  function draw(): void {
    // Prévia: um monitorzinho com o fundo, uma janela e a barra de tarefas.
    const preview = h('div', { class: 'pc-wall-preview', 'aria-hidden': true }, h('span', { class: 'pc-wall-win' }), h('span', { class: 'pc-wall-bar' }));
    preview.style.background = wallpaperCss(prefs);

    const thumb = (id: string, label: string, css: string): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'pc-wall', 'aria-pressed': String(prefs.wall === id), title: label },
        h('span', { class: 'pc-wall-art' }), h('span', { class: 'pc-wall-name', text: label }));
      (b.firstElementChild as HTMLElement).style.background = css;
      b.onclick = () => { prefs.wall = id; commit(`Plano de fundo: ${label}.`); };
      return b;
    };
    const walls = h('div', { class: 'pc-walls' }, ...WALLPAPERS.map(([id, label, css]) => thumb(id, label, css)));
    if (prefs.image) walls.prepend(thumb('custom', 'Sua imagem', wallpaperCss({ ...prefs, wall: 'custom', fit: 'cover' })));

    // Imagem do próprio computador do jogador.
    const file = h('input', { type: 'file', accept: 'image/*', class: 'pc-sr', 'aria-label': 'Imagem do plano de fundo', tabindex: -1 });
    const pick = h('button', { type: 'button', class: 'room-info-confirm', text: prefs.image ? 'Trocar a imagem…' : 'Escolher uma imagem…' });
    pick.onclick = () => file.click();
    file.onchange = async () => {
      const chosen = file.files?.[0];
      if (!chosen) return;
      const before = { image: prefs.image, wall: prefs.wall };
      try {
        prefs.image = await readImage(chosen);
        prefs.wall = 'custom';
        if (!saveDesktopPrefs(prefs)) {
          Object.assign(prefs, before);
          saveDesktopPrefs(prefs);
          applyDesktop(screen, prefs);
          draw();
          say('Essa imagem é grande demais para guardar. Tente uma menor.');
          return;
        }
        commit('Sua imagem virou o plano de fundo.');
      } catch (err) { say(err instanceof Error ? err.message : 'Não consegui abrir essa imagem.'); }
    };
    const fit = h('select', { 'aria-label': 'Ajuste da imagem' }, ...FITS.map(([id, label]) => h('option', { value: id, text: label })));
    fit.value = prefs.fit;
    fit.onchange = () => { prefs.fit = fit.value as Fit; prefs.wall = 'custom'; commit(); };
    const remove = h('button', { type: 'button', text: 'Remover' });
    remove.onclick = () => { prefs.image = ''; if (prefs.wall === 'custom') prefs.wall = DEFAULTS.wall; commit('Imagem removida.'); };
    const own = h('div', { class: 'pc-wall-own' }, pick, file,
      ...(prefs.image ? [h('label', { class: 'pc-field' }, h('span', { text: 'Ajuste' }), fit), remove] : []));

    // Cor sólida.
    const color = h('input', { type: 'color', value: prefs.color, 'aria-label': 'Cor do plano de fundo' });
    color.oninput = () => { prefs.color = color.value; prefs.wall = 'color'; saveDesktopPrefs(prefs); applyDesktop(screen, prefs); preview.style.background = prefs.color; };
    color.onchange = () => commit();
    const solid = h('label', { class: 'pc-wall-solid' + (prefs.wall === 'color' ? ' on' : '') }, color, h('span', { text: 'Cor sólida' }));

    const accents = h('div', { class: 'pc-accents', role: 'radiogroup', 'aria-label': 'Cor de destaque' }, ...ACCENTS.map(([hex, label]) => {
      const b = h('button', { type: 'button', class: 'pc-accent', role: 'radio', 'aria-checked': String(prefs.accent === hex), 'aria-label': label, title: label });
      b.style.background = hex;
      b.onclick = () => { prefs.accent = hex; commit(); };
      return b;
    }));

    main.replaceChildren(
      h('div', { class: 'pc-personalize' },
        h('div', { class: 'pc-wall-side' }, preview,
          h('p', { class: 'pc-intro', text: 'Dica: clique com o botão direito na área de trabalho para trocar o fundo rapidinho.' })),
        h('div', { class: 'pc-wall-opts' },
          h('h3', { text: 'Plano de fundo' }), walls,
          h('h3', { text: 'Do seu computador' }), own,
          h('h3', { text: 'Cor' }), solid,
          h('h3', { text: 'Cor de destaque' }), accents)));
  }
  draw();
}
