// Cartão "Primeiros passos": checklist do tutorial nas telas do jogo (quarto, cidade, lugares, lojas).
// Os passos são marcados pelas próprias ações (shared/tutorial.ts); aqui só mostra e entrega o prêmio.
import { TUTORIAL_REWARD, TUTORIAL_STEPS, claimTutorial, skipTutorial, tutorialDone } from '@vida-musical/shared';
import { h } from '../core/dom';
import { PLAYER_CHANGED, loadPlayer, savePlayer } from '../core/save';
import type { SceneName } from '../core/scene';
import { toast } from './inbox';

const GAME_SCENES: readonly SceneName[] = ['room', 'city', 'place', 'shop'];
const MIN_KEY = 'rockvita:tutorial-min';

const title = h('strong', { class: 'tut-title' });
const list = h('ol', { class: 'tut-steps' });
const hint = h('p', { class: 'tut-hint' });
const claim = h('button', { type: 'button', class: 'tut-claim', text: `Receber prêmio: $ ${TUTORIAL_REWARD.dinheiro} e ${TUTORIAL_REWARD.xp} XP` });
const skip = h('button', { type: 'button', class: 'tut-skip', text: 'Pular tutorial' });
const minBtn = h('button', { type: 'button', class: 'tut-min', 'aria-label': 'Minimizar', text: '–' });
const body = h('div', { class: 'tut-body' }, list, hint, claim, skip);
const card = h('aside', { class: 'tut-card', 'aria-label': 'Primeiros passos', hidden: true },
  h('div', { class: 'tut-head' }, title, minBtn), body);
document.body.append(card);

let inGame = false;
let minimized = ((): boolean => { try { return localStorage.getItem(MIN_KEY) === '1'; } catch { return false; } })();

function render(): void {
  const p = loadPlayer();
  const t = p.tutorial;
  card.hidden = !inGame || !t || t.fim;
  if (card.hidden) return;
  const done = t.passos.length;
  title.textContent = `🎸 Primeiros passos · ${done} de ${TUTORIAL_STEPS.length}`;
  const next = TUTORIAL_STEPS.find((s) => !t.passos.includes(s.id));
  list.replaceChildren(...TUTORIAL_STEPS.map((s) => h('li', { class: t.passos.includes(s.id) ? 'done' : s === next ? 'current' : '' },
    h('span', { class: 'tut-check', 'aria-hidden': 'true', text: t.passos.includes(s.id) ? '✓' : '' }), h('span', { text: s.title }))));
  const finished = tutorialDone(p);
  hint.textContent = finished ? 'Tudo pronto! Pegue seu prêmio.' : next ? next.hint : '';
  claim.hidden = !finished;
  skip.hidden = finished;
  card.classList.toggle('finished', finished);
  card.classList.toggle('min', minimized && !finished);
  body.hidden = minimized && !finished;
  minBtn.textContent = minimized && !finished ? '+' : '–';
  minBtn.setAttribute('aria-label', minimized ? 'Mostrar passos' : 'Minimizar');
}

claim.onclick = () => {
  const p = loadPlayer();
  const err = claimTutorial(p);
  if (err) { toast(err); return; }
  savePlayer(p);
  toast(`Primeiros passos concluídos! +$ ${TUTORIAL_REWARD.dinheiro} e +${TUTORIAL_REWARD.xp} XP. Agora a carreira é sua. 🎤`);
  render();
};
skip.onclick = () => {
  if (!confirm('Pular os primeiros passos? O prêmio do tutorial não será entregue.')) return;
  const p = loadPlayer();
  skipTutorial(p);
  savePlayer(p);
  render();
};
minBtn.onclick = () => {
  minimized = !minimized;
  try { localStorage.setItem(MIN_KEY, minimized ? '1' : '0'); } catch { /* sem armazenamento */ }
  render();
};

// Passo novo feito: avisa e atualiza o cartão.
let lastCount = -1;
addEventListener(PLAYER_CHANGED, () => {
  const t = loadPlayer().tutorial;
  if (inGame && t && !t.fim && lastCount >= 0 && t.passos.length > lastCount) {
    const step = TUTORIAL_STEPS.find((s) => s.id === t.passos[t.passos.length - 1]);
    if (step) toast(`✓ ${step.title}!`);
  }
  lastCount = t?.passos.length ?? 0;
  render();
});

/** Chamado a cada troca de cena: o cartão só aparece dentro do jogo. */
export function tutorialSceneChanged(scene: SceneName): void {
  inGame = GAME_SCENES.includes(scene);
  lastCount = loadPlayer().tutorial?.passos.length ?? 0;
  render();
}
