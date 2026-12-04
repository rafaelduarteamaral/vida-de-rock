// Cartão "Primeiros passos" com a Marina, sua empresária: ela pede cada passo com uma fala (e a dica de
// como fazer embaixo), nas telas do jogo (quarto, cidade, lugares, lojas). Os passos são marcados pelas
// próprias ações (shared/tutorial.ts); aqui só mostra, dá os versos da primeira música e entrega o prêmio.
// Personagem novo: antes de tudo, a abertura da história (story.ts).
import { TUTORIAL_REWARD, TUTORIAL_STEPS, TUTORIAL_VERSES, claimTutorial, giveTutorialVerses, nextTutorialStep, skipTutorial, tutorialDone } from '@vida-musical/shared';
import { assetUrl } from '../core/assets';
import { h } from '../core/dom';
import { PLAYER_CHANGED, loadPlayer, savePlayer } from '../core/save';
import type { SceneName } from '../core/scene';
import { toast } from './inbox';
import { maybeOpenStory } from './story';

const GAME_SCENES: readonly SceneName[] = ['room', 'visit', 'city', 'place', 'shop'];
const MIN_KEY = 'rockvita:tutorial-min';

const title = h('strong', { class: 'tut-title' });
const face = h('img', { class: 'tut-face', alt: '', src: assetUrl('ui/marina.png') });
const speech = h('p', { class: 'tut-speech' });
const list = h('ol', { class: 'tut-steps' });
const hint = h('p', { class: 'tut-hint' });
const claim = h('button', { type: 'button', class: 'tut-claim', text: `Receber prêmio: $ ${TUTORIAL_REWARD.dinheiro} e ${TUTORIAL_REWARD.xp} XP` });
const skip = h('button', { type: 'button', class: 'tut-skip', text: 'Pular tutorial' });
const minBtn = h('button', { type: 'button', class: 'tut-min', 'aria-label': 'Minimizar', text: '–' });
const body = h('div', { class: 'tut-body' }, h('div', { class: 'tut-marina' }, face, speech), list, hint, claim, skip);
const card = h('aside', { class: 'tut-card', 'aria-label': 'Primeiros passos com a Marina', hidden: true },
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
  const next = nextTutorialStep(p);
  list.replaceChildren(...TUTORIAL_STEPS.map((s) => h('li', { class: t.passos.includes(s.id) ? 'done' : s === next ? 'current' : '' },
    h('span', { class: 'tut-check', 'aria-hidden': 'true', text: t.passos.includes(s.id) ? '✓' : '' }), h('span', { text: s.title }))));
  const finished = tutorialDone(p);
  speech.textContent = finished ? 'Primeiro cachê! Seus pais iam ficar orgulhosos… ou preocupados. Pega o seu prêmio!' : next ? next.marina : '';
  hint.textContent = finished ? '' : next ? next.hint : '';
  hint.hidden = !hint.textContent;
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
  toast(`Marina: “Agora a carreira é sua. Eu cuido da agenda!” +$ ${TUTORIAL_REWARD.dinheiro} e +${TUTORIAL_REWARD.xp} XP. 🎤`);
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

/** Na vez da primeira música, a Marina dá os versos (criatividade para criar uma faixa). */
function verses(): void {
  if (!inGame) return;
  const p = loadPlayer();
  if (!p.tutorial || p.tutorial.versos) return;
  const gave = giveTutorialVerses(p);
  // Sem versos novos (ainda não é a vez, ou já tinha criatividade): só guarda a marca, sem avisar.
  if (p.tutorial.versos) savePlayer(p);
  if (!gave) return;
  toast(`Marina te deu uns versos: criatividade ${TUTORIAL_VERSES}. Dá para criar sua primeira música no notebook!`);
}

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
  verses();
});

/** Chamado a cada troca de cena: o cartão só aparece dentro do jogo. */
export function tutorialSceneChanged(scene: SceneName): void {
  inGame = GAME_SCENES.includes(scene);
  lastCount = loadPlayer().tutorial?.passos.length ?? 0;
  render();
  verses();
  if (scene === 'room') maybeOpenStory();
}
