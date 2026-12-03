import { MAX_CHARACTERS, type AccountInfo, type CharacterSummary } from '@vida-musical/shared';
import { avatarSprite, loadAvatarLayers } from '../avatar/compose';
import { assetUrl } from '../core/assets';
import { h } from '../core/dom';
import { activeCharacterId, deleteAccount, deleteCharacter, fetchAccount, fetchCharacterData, fetchMarketMe, logout, setActiveCharacter } from '../core/net';
import { flushPlayer, useCharacterData } from '../core/save';
import { afterEnter } from '../ui/wallet';
import { claimInbox } from '../ui/inbox';
import { syncRareOwnership } from '../ui/market-app';
import type { Game, Scene } from '../core/scene';

/** Entra no jogo com um personagem da conta: baixa visual, progresso e casa, e abre o quarto. */
export async function enterCharacter(game: Game, id: string): Promise<void> {
  flushPlayer(); // o progresso pendente ainda é do personagem anterior
  setActiveCharacter(id);
  const data = await fetchCharacterData();
  useCharacterData(data);
  game.characterId = id;
  game.character = data.look;
  // Personagem sem visual (veio da versão antiga sem aparência salva): monta o visual primeiro.
  game.go(data.look ? 'room' : 'creator');
  // Compras de ✦ confirmadas (e a volta do pagamento) entram depois que o quarto abriu.
  void afterEnter();
  // Bilheteria dos seus shows e inspiração dos shows que você viu, enquanto esteve fora.
  void claimInbox();
  // Itens raros da conta (mercado): o servidor diz o que é seu.
  void fetchMarketMe().then(syncRareOwnership).catch(() => undefined);
}

/** Escolha de personagem: até MAX_CHARACTERS por conta, criar novo, apagar e sair da conta. */
export const charactersScene: Scene = (root, game) => {
  let alive = true;
  let account: AccountInfo | null = null;
  let layersReady = false;
  /** Personagem aguardando a segunda confirmação para ser apagado. */
  let confirming: string | null = null;
  let busy = false;

  const list = h('div', { class: 'char-list' });
  const status = h('p', { class: 'account-status', role: 'alert' });
  const counter = h('span', { class: 'char-count' });
  const who = h('span', { class: 'char-who' });

  const btn = (cls: string, label: string, onClick: () => void): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: cls, text: label });
    b.onclick = onClick;
    return b;
  };

  const exit = btn('secondary', 'Sair da conta', async () => {
    await logout();
    game.character = null;
    game.characterId = null;
    game.go('account');
  });

  // Excluir a conta de vez (LGPD): confirma com a senha, numa janela própria.
  const delPass = h('input', { type: 'password', autocomplete: 'current-password', maxlength: 200, 'aria-label': 'Sua senha' });
  const delStatus = h('p', { class: 'account-status', role: 'alert' });
  const delConfirm = h('button', { type: 'submit', class: 'danger', text: 'Excluir minha conta' });
  const delCancel = h('button', { type: 'button', class: 'secondary', text: 'Cancelar' });
  const delDialog = h('dialog', { class: 'room-info delete-account', 'aria-labelledby': 'del-title' },
    h('form', { method: 'dialog', class: 'account-form' },
      h('h2', { id: 'del-title', text: 'Excluir conta' }),
      h('p', { text: 'Isso apaga a conta, todos os personagens, a casa, o progresso, os amigos, os shows e as músicas publicadas. Não dá para desfazer.' }),
      h('p', { text: 'O saldo do RockVita e os itens raros também são perdidos. Os registros de pagamento ficam guardados, como a lei exige.' }),
      h('label', { class: 'field' }, h('span', { text: 'Digite sua senha para confirmar' }), delPass),
      delStatus,
      h('div', { class: 'room-info-actions' }, delCancel, delConfirm)));
  delCancel.onclick = () => delDialog.close();
  delConfirm.onclick = async (e) => {
    e.preventDefault();
    if (!delPass.value) { delStatus.textContent = 'Digite sua senha.'; return; }
    delConfirm.disabled = true;
    delStatus.textContent = 'Excluindo…';
    try {
      await deleteAccount(delPass.value);
      delDialog.close();
      game.character = null;
      game.characterId = null;
      game.go('account');
    } catch (err) {
      delStatus.textContent = err instanceof Error ? err.message : 'Não foi possível excluir agora.';
      delConfirm.disabled = false;
    }
  };
  const removeAccount = btn('secondary', 'Excluir conta', async () => {
    delPass.value = '';
    delStatus.textContent = '';
    delConfirm.disabled = false;
    delDialog.showModal();
    delPass.focus();
  });
  removeAccount.classList.add('char-delete-account');

  async function play(c: CharacterSummary): Promise<void> {
    if (busy) return;
    busy = true;
    status.textContent = `Entrando com ${c.name}…`;
    try {
      await enterCharacter(game, c.id);
    } catch (err) {
      busy = false;
      if (alive) status.textContent = err instanceof Error ? err.message : 'Não foi possível entrar.';
    }
  }

  async function remove(c: CharacterSummary): Promise<void> {
    if (confirming !== c.id) { confirming = c.id; render(); return; }
    busy = true;
    try {
      await deleteCharacter(c.id);
      if (activeCharacterId() === c.id) {
        setActiveCharacter('');
        game.characterId = null;
        game.character = null;
      }
      confirming = null;
      status.textContent = `${c.name} foi apagado.`;
      await refresh();
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : 'Não foi possível apagar.';
    } finally {
      busy = false;
    }
  }

  function card(c: CharacterSummary): HTMLElement {
    const art = h('div', { class: 'char-art' });
    if (c.look && layersReady) art.append(avatarSprite(c.look, 256));
    else art.append(h('span', { class: 'char-placeholder', text: c.look ? '♪' : '?' }));
    const asking = confirming === c.id;
    const del = btn('small danger', asking ? 'Confirmar: apagar' : 'Apagar', () => { void remove(c); });
    del.title = 'Apaga o personagem, a casa e as amizades dele. Não dá para desfazer.';
    const actions = asking
      ? h('div', { class: 'char-actions' }, btn('small', 'Cancelar', () => { confirming = null; render(); }), del)
      : h('div', { class: 'char-actions' }, btn('primary', c.look ? '▶ Jogar' : 'Montar visual', () => { void play(c); }), del);
    return h('article', { class: 'char-card' + (asking ? ' asking' : '') },
      art,
      h('h2', { text: c.name }),
      h('p', { class: 'char-address', text: `🏠 ${c.address}` }),
      asking ? h('p', { class: 'char-warning', text: 'A casa, os móveis e as amizades somem para sempre.' }) : '',
      actions,
    );
  }

  function render(): void {
    if (!account) return;
    const chars = account.characters;
    who.textContent = `Conta: ${account.username}`;
    counter.textContent = `${chars.length} / ${MAX_CHARACTERS} personagens`;
    const items = chars.map(card);
    if (chars.length < MAX_CHARACTERS) {
      const add = h('button', { type: 'button', class: 'char-card char-new' }, h('span', { class: 'char-plus', text: '+' }), h('span', { text: 'Novo personagem' }));
      add.onclick = () => {
        flushPlayer();
        setActiveCharacter('');
        game.characterId = null;
        game.character = null;
        game.go('creator');
      };
      items.push(add);
    }
    list.replaceChildren(...items);
  }

  async function refresh(): Promise<void> {
    account = await fetchAccount();
    if (alive) render();
  }

  const header = h('header', { class: 'banner', 'aria-label': 'RockVita' });
  header.style.backgroundImage = `url("${assetUrl('ui/banner.png')}")`;
  const screen = h('div', { class: 'creator account characters' },
    header,
    h('main', {},
      h('h1', { text: '♪ Escolha seu personagem' }),
      h('div', { class: 'char-bar' }, who, counter, exit),
      list,
      status,
      h('p', { class: 'legal-links' },
        h('a', { href: '/termos.html', target: '_blank', rel: 'noopener', text: 'Termos de uso' }), ' · ',
        h('a', { href: '/privacidade.html', target: '_blank', rel: 'noopener', text: 'Privacidade' }), ' · ',
        removeAccount),
    ),
    delDialog,
  );
  root.append(screen);

  status.textContent = 'Carregando personagens…';
  refresh()
    .then(() => { if (alive) status.textContent = ''; })
    .catch((err: unknown) => { if (alive) status.textContent = err instanceof Error ? err.message : 'Erro ao carregar.'; });
  loadAvatarLayers()
    .then(() => { layersReady = true; if (alive) render(); })
    .catch(() => undefined); // sem as artes, os cartões mostram só o nome

  return () => { alive = false; screen.remove(); };
};
