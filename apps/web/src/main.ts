import './styles.css';
import { initI18n } from './core/i18n';
// Idioma primeiro: o catálogo carrega antes da primeira tela.
const i18nReady = initI18n();
// Digitando num campo (título da música, chat, busca), as teclas são do campo: A/D não andam com o
// boneco e F não abre o menu. Os atalhos das cenas ficam na janela (window), que vem depois do document.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return;
  if ((e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable]')) e.stopPropagation();
});
import { activeCharacterId, fetchAccount, hasSession, localLogin, whenSessionLost } from './core/net';
import type { Game, Scene, SceneName } from './core/scene';
import { accountScene } from './scenes/account';
import { charactersScene, enterCharacter } from './scenes/characters';
import { creatorScene } from './scenes/creator';
import { roomScene } from './scenes/room';
import { cityScene } from './scenes/city';
import { placeScene } from './scenes/place';
import { visitScene } from './scenes/visit';
import { shopScene } from './scenes/shop';
import { hideLoading, showLoading } from './ui/loading';
import './ui/energy'; // painel de energia (abre pela barra de energia do HUD)
import './ui/sound'; // botão de som (♪) e volumes
import { sceneChanged } from './audio/director';
import { bindGame } from './ui/shop-buy';
import { tipsSceneChanged } from './ui/tips';
import { backpackSceneChanged } from './ui/backpack';
import { tutorialSceneChanged } from './ui/tutorial';
import { globalChatSceneChanged } from './ui/global-chat';
import { dailySceneChanged } from './ui/daily';
import './ui/wallet'; // carteira e loja ✦ (abrem pelo dinheiro e pela moeda especial do HUD)

const scenes: Record<SceneName, Scene> = {
  account: accountScene, characters: charactersScene, creator: creatorScene, room: roomScene, city: cityScene, place: placeScene, visit: visitScene, shop: shopScene,
};

/** Cenas com arte pesada: a tela de carregamento fica até elas avisarem (hideLoading) que estão prontas. */
const LOADING_TEXT: Partial<Record<SceneName, string>> = {
  room: 'Arrumando o quarto…', city: 'Ligando o motor…', place: 'Abrindo as portas…', shop: 'Arrumando a vitrine…', creator: 'Separando o figurino…',
};

const root = document.getElementById('app');
if (!root) throw new Error('#app não encontrado');

let unmount: (() => void) | null = null;
const game: Game = {
  character: null,
  characterId: null,
  go(scene) {
    const text = LOADING_TEXT[scene];
    if (text) showLoading(text);
    unmount?.();
    unmount = scenes[scene](root, game);
    sceneChanged(scene, scene === 'place' ? game.place?.kind : null);
    tipsSceneChanged();
    backpackSceneChanged(scene);
    tutorialSceneChanged(scene);
    globalChatSceneChanged(scene);
    dailySceneChanged(scene);
    if (!text) hideLoading();
  },
};

bindGame(game);

// Instalar como aplicativo (celular e computador): só no site publicado.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
}

// Sessão encerrada (expirou ou saiu em outro aparelho): volta para a tela de entrar.
whenSessionLost(() => {
  game.character = null;
  game.characterId = null;
  // No ambiente local não há tela de entrar: abre de novo e o servidor devolve outra sessão.
  if (import.meta.env.DEV) void boot();
  else game.go('account');
});

/** Abre o jogo: sem conta, na tela de entrar; com personagem escolhido, direto no quarto; senão, na escolha. */
async function boot(): Promise<void> {
  await i18nReady;
  // O link de recuperação de senha sempre abre a tela de conta, mesmo com sessão neste aparelho.
  if (new URLSearchParams(location.search).has('redefinir')) return game.go('account');
  // Rodando no computador de quem desenvolve, o jogo entra sozinho na conta local, sem login.
  if (!hasSession() && !(import.meta.env.DEV && await localLogin())) return game.go('account');
  showLoading('Entrando no RockVita…');
  root!.replaceChildren();
  try {
    const account = await fetchAccount();
    const id = activeCharacterId();
    if (id && account.characters.some((c) => c.id === id)) await enterCharacter(game, id);
    else game.go('characters');
  } catch {
    hideLoading();
    if (!hasSession()) return; // whenSessionLost já levou para a tela de entrar
    const retry = Object.assign(document.createElement('button'), { className: 'boot-retry', textContent: 'Tentar de novo' });
    retry.onclick = () => { void boot(); };
    root!.replaceChildren(
      Object.assign(document.createElement('p'), { className: 'boot-msg', textContent: 'Sem conexão com o servidor do jogo.' }),
      retry,
    );
  }
}

void boot();
