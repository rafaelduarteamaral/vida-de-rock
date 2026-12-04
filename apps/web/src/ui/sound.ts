// Botão de som (♪) no canto da tela, em todas as cenas: abre um painel com o nome da música tocando,
// volume de música, efeitos e ambiente, e um botão para silenciar tudo. A escolha fica no aparelho.
import { LANGS, lang, setLang, type Lang } from '../core/i18n';
import { setSound, soundSettings, type Bus } from '../audio/engine';
import { currentSong } from '../audio/music';
import { h } from '../core/dom';
import { activeCharacterId } from '../core/net';
import { openStory } from './story';
import { setTipsEnabled, tipsEnabled } from './tips';

const LABELS: Record<Bus, string> = { music: 'Música', sfx: 'Efeitos', ambience: 'Ambiente' };

/** Idioma do jogo (recarrega na hora). */
function langPicker(): HTMLElement {
  const select = h('select', { 'aria-label': 'Idioma', class: 'lang-select' }, ...LANGS.map((l) => {
    const o = h('option', { value: l.id, text: l.label });
    o.setAttribute('translate', 'no');
    if (l.id === lang) o.selected = true;
    return o;
  }));
  select.onchange = () => setLang(select.value as Lang);
  return h('label', { class: 'sound-row lang-row' }, h('span', { text: 'Idioma' }), select);
}

const button = h('button', { type: 'button', class: 'sound-toggle', 'aria-haspopup': 'true', 'aria-expanded': 'false' });
const nowPlaying = h('p', { class: 'sound-now' });
const mute = h('button', { type: 'button', class: 'sound-mute' });
const sliders = (['music', 'sfx', 'ambience'] as const).map((bus) => {
  const input = h('input', { type: 'range', min: 0, max: 100, step: 5, 'aria-label': LABELS[bus] });
  input.oninput = () => { setSound({ [bus]: Number(input.value) / 100, muted: false }); refresh(); };
  return { bus, input, row: h('label', { class: 'sound-row' }, h('span', { text: LABELS[bus] }), input) };
});
// As dicas em balão também se ligam e desligam aqui.
const tips = h('input', { type: 'checkbox' });
tips.onchange = () => setTipsEnabled(tips.checked);
// Rever a abertura da história (só com um personagem em jogo).
const story = h('button', { type: 'button', class: 'sound-mute sound-story', text: '📖 Rever a história' });
story.onclick = () => { toggle(false); openStory(true); };
const panel = h('div', { class: 'sound-panel', role: 'dialog', 'aria-label': 'Som e dicas', hidden: true },
  h('strong', { class: 'sound-title', text: 'Som' }), nowPlaying, ...sliders.map((s) => s.row), mute,
  h('label', { class: 'sound-tips' }, tips, h('span', { text: 'Mostrar dicas da Marina' })),
  story,
  langPicker());

function refresh(): void {
  const s = soundSettings();
  button.textContent = s.muted ? '♪̸' : '♪';
  button.classList.toggle('muted', s.muted);
  button.setAttribute('aria-label', s.muted ? 'Som desligado. Abrir controles de som' : 'Abrir controles de som');
  mute.textContent = s.muted ? 'Ligar o som' : 'Silenciar tudo';
  for (const { bus, input } of sliders) input.value = String(Math.round(s[bus] * 100));
  const song = currentSong();
  nowPlaying.textContent = song ? `Tocando: ${song.title}` : 'Sem música nesta tela';
  tips.checked = tipsEnabled();
  story.hidden = !activeCharacterId();
}

function toggle(open = panel.hidden): void {
  panel.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  if (open) refresh();
}

button.onclick = () => toggle();
mute.onclick = () => { setSound({ muted: !soundSettings().muted }); refresh(); };
document.addEventListener('pointerdown', (e) => {
  if (!panel.hidden && !(e.target as Element).closest('.sound-panel, .sound-toggle')) toggle(false);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { toggle(false); button.focus(); } });
// Atalho: M liga e desliga o som (fora de campos de texto).
document.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() !== 'm' || e.ctrlKey || e.metaKey || e.altKey) return;
  if ((e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable]')) return;
  setSound({ muted: !soundSettings().muted });
  refresh();
});

refresh();
document.body.append(h('div', { class: 'sound-dock' }, panel, button));
