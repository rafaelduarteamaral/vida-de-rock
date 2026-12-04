// Abertura da história: o personagem acabou de sair da casa dos pais e a Marina (Agência Panorama) liga
// para virar sua empresária. Aparece uma vez, na primeira entrada no quarto de um personagem novo, e dá
// para rever pelo painel de som (♪). Telas de diálogo no estilo de visual novel: o texto vai aparecendo,
// um clique (ou Enter/Espaço) completa a fala ou passa para a próxima.
import { seeTutorialIntro } from '@vida-musical/shared';
import { sfx } from '../audio/sfx';
import { assetUrl } from '../core/assets';
import { h } from '../core/dom';
import { loadPlayer, savePlayer } from '../core/save';

interface Page { who: 'narrador' | 'marina'; text: string }

const PAGES: readonly Page[] = [
  { who: 'narrador', text: 'Uma mala, um instrumento e um quarto alugado do outro lado da cidade. Você finalmente saiu da casa dos seus pais em busca da fama na música.' },
  { who: 'narrador', text: 'Na primeira noite, ainda no meio das caixas, o celular toca. Número desconhecido…' },
  { who: 'marina', text: 'Alô? Aqui é a Marina, da Agência Panorama! Vi o seu vídeo tocando na garagem dos seus pais e não consegui parar de ouvir.' },
  { who: 'marina', text: 'Olha, eu ainda não sou uma empresária famosa, e você ainda não é um astro. Mas a gente pode crescer junto. Topa?' },
  { who: 'marina', text: 'Ótimo! Eu fico com 20% dos cachês e você fica com o palco. Vou te passar umas tarefas para começar. Bora?' },
];

const MARINA = 'Marina · sua empresária';

let open = false;

/** Abre a abertura. `replay`: revendo pelo painel de som (não mexe no progresso). */
export function openStory(replay = false): void {
  if (open) return;
  open = true;
  let page = 0;
  let shown = 0;
  let typing = 0;

  const portrait = h('img', { class: 'story-portrait', alt: '', src: assetUrl('ui/marina.png') });
  const phone = h('div', { class: 'story-phone', 'aria-hidden': 'true', text: '📱' });
  const name = h('strong', { class: 'story-name' });
  const text = h('p', { class: 'story-text', 'aria-live': 'polite' });
  const next = h('button', { type: 'button', class: 'story-next' });
  const skip = h('button', { type: 'button', class: 'story-skip', text: 'Pular' });
  const dots = h('div', { class: 'story-dots', 'aria-hidden': 'true' }, ...PAGES.map(() => h('span')));
  const box = h('div', { class: 'story-box' },
    h('div', { class: 'story-face' }, portrait, phone),
    h('div', { class: 'story-body' }, name, text, h('div', { class: 'story-actions' }, dots, skip, next)));
  const el = h('div', { class: 'story', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'O começo da história' },
    h('div', { class: 'story-scene', 'aria-hidden': 'true' }), box);
  (el.querySelector('.story-scene') as HTMLElement).style.backgroundImage = `url("${assetUrl('places/agencia.png')}")`;

  const full = (): string => PAGES[page]!.text;
  function render(): void {
    const p = PAGES[page]!;
    el.dataset.who = p.who;
    name.textContent = p.who === 'marina' ? MARINA : '';
    name.hidden = p.who !== 'marina';
    next.textContent = page === PAGES.length - 1 ? 'Bora! 🎸' : 'Continuar ›';
    dots.querySelectorAll('span').forEach((d, i) => d.classList.toggle('on', i === page));
    shown = 0;
    text.textContent = '';
    clearInterval(typing);
    // O texto aparece aos poucos; quem prefere menos movimento vê tudo de uma vez.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { shown = full().length; text.textContent = full(); return; }
    typing = window.setInterval(() => {
      shown = Math.min(full().length, shown + 2);
      text.textContent = full().slice(0, shown);
      if (shown >= full().length) clearInterval(typing);
    }, 24);
  }
  function advance(): void {
    if (shown < full().length) { clearInterval(typing); shown = full().length; text.textContent = full(); return; }
    if (page < PAGES.length - 1) { page++; sfx('open'); render(); return; }
    finish();
  }
  function finish(): void {
    clearInterval(typing);
    removeEventListener('keydown', onKey, true);
    open = false;
    el.classList.add('out');
    window.setTimeout(() => el.remove(), 300);
    if (replay) return;
    const p = loadPlayer();
    seeTutorialIntro(p);
    savePlayer(p);
  }
  function onKey(e: KeyboardEvent): void {
    // Enquanto a história está na tela, as teclas são dela (o quarto não anda nem abre menus).
    e.stopPropagation();
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); advance(); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(); }
  }

  next.onclick = (e) => { e.stopPropagation(); advance(); };
  skip.onclick = (e) => { e.stopPropagation(); finish(); };
  box.onclick = advance;
  addEventListener('keydown', onKey, true);
  document.body.append(el);
  render();
  next.focus();
}

/** Primeira entrada no quarto de um personagem novo: espera a tela de carregamento sumir e abre a história. */
export function maybeOpenStory(): void {
  const p = loadPlayer();
  if (!p.tutorial || p.tutorial.intro !== false || p.tutorial.fim) return;
  const tryOpen = (tries: number): void => {
    if (document.querySelector('.loading-screen') && tries > 0) { window.setTimeout(() => tryOpen(tries - 1), 300); return; }
    openStory();
  };
  window.setTimeout(() => tryOpen(40), 400);
}
