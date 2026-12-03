// Celular e tablet (tela de toque): textos dos controles com os botões da tela em vez do teclado, e um
// aviso para deitar o celular, porque o jogo é de rolar para os lados e em pé tudo fica pequeno.
import { h } from './dom';

/** Aparelho de toque (sem mouse fino): mostra os botões ◀ ▶ F na tela. */
export const isTouch = (): boolean => matchMedia('(pointer: coarse)').matches;

/** Texto do controle de andar: teclado no computador, botões no celular. */
export const walkHint = (): string => (isTouch() ? '◀ ▶ para andar' : 'A / D ou setas para caminhar');

const KEY = 'rockvita:jogar-em-pe';
let dismissed = ((): boolean => { try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; } })();

const rotate = h('div', { class: 'rotate-hint', role: 'dialog', 'aria-label': 'Gire o celular' },
  h('div', { class: 'rotate-icon', 'aria-hidden': true, text: '📱' }),
  h('strong', { text: 'Gire o celular' }),
  h('p', { text: 'O RockVita fica melhor deitado: a cena, os botões e o texto ficam maiores.' }));
const stay = h('button', { type: 'button', class: 'rotate-stay', text: 'Jogar em pé mesmo assim' });
stay.onclick = () => {
  dismissed = true;
  try { sessionStorage.setItem(KEY, '1'); } catch { /* sem armazenamento: vale até recarregar */ }
  update();
};
rotate.append(stay);

const portrait = matchMedia('(orientation: portrait)');
function update(): void {
  // Só nas cenas do jogo (onde há HUD); menus e telas de conta funcionam bem em pé.
  const inGame = Boolean(document.querySelector('.stage .hud, .stage .touch'));
  const show = isTouch() && portrait.matches && inGame && !dismissed;
  if (show && !rotate.isConnected) document.body.append(rotate);
  else if (!show && rotate.isConnected) rotate.remove();
}
portrait.addEventListener('change', update);
// As cenas trocam dentro do #app (e o HUD entra depois da cena): confere quando ele muda.
const app = document.getElementById('app');
let queued = false;
if (app) new MutationObserver(() => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; update(); });
}).observe(app, { childList: true, subtree: true });
window.setTimeout(update, 0);

/** No toque, tela cheia também tenta travar a tela deitada (Android; o iPhone ignora). */
export async function lockLandscape(): Promise<void> {
  if (!isTouch()) return;
  const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
  await o.lock?.('landscape').catch(() => undefined);
}
