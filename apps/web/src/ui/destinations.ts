// Janela "Para onde você quer ir?": destinos por categoria, busca por nome ou endereço,
// casas de amigos e confirmação da viagem. Mesmo visual do diálogo do quarto.
import {
  PLACE_KIND_LABEL, buildCity, findPlaceByAddress, formatAddress, normalizeText, parseAddress, searchPlaces,
  type City, type Destination, type PlaceKind, type Trip,
} from '@vida-musical/shared';
import { interactionIcon } from './interaction-icon';
import { h } from '../core/dom';
import { loadPlayer } from '../core/save';
import { currentVehicle, ownedVehicles, takeVehicle, vehicleThumb } from './vehicles';
import { vehicleById } from '@vida-musical/shared';
import {
  ApiError, acceptFriend, currentMe, ensureSession, fetchCity, fetchFriends, removeFriend, requestFriend, resolveAddress, startTrip,
  type Friends,
} from '../core/net';

export const UNAVAILABLE = 'Endereço indisponível para visita';

type Tab = 'todos' | PlaceKind | 'amigos' | 'lojas' | 'carreira';
const TABS: readonly [Tab, string][] = [
  ['todos', 'Todos'], ['lanchonete', PLACE_KIND_LABEL.lanchonete], ['academia', PLACE_KIND_LABEL.academia],
  ['skate', PLACE_KIND_LABEL.skate], ['show', PLACE_KIND_LABEL.show], ['lojas','Lojas'], ['carreira','Agência e estúdio'], ['amigos', 'Casas de amigos'],
];
type IconKind = PlaceKind | 'casa' | 'local';
/** Ícones 7×7 em pixel art, no mesmo desenho dos ícones do menu do quarto. */
const KIND_ICON: Partial<Record<IconKind, readonly string[]>> = {
  lanchonete: ['0111110', '1111111', '0000000', '1111111', '0000000', '1111111', '0111110'],
  academia: ['0000000', '1100011', '1100011', '1111111', '1100011', '1100011', '0000000'],
  skate: ['0000000', '0000000', '1111111', '0111110', '0000000', '0100010', '0000000'],
  show: ['0011100', '0011100', '0011100', '0001000', '0001000', '0001000', '0011100'],
  casa: ['0001000', '0011100', '0111110', '1111111', '0100010', '0101010', '0101010'],
  local: ['0011100', '0100010', '0100010', '0011100', '0011100', '0001000', '0001000'],
};

function pixelIcon(kind: IconKind): HTMLCanvasElement {
  if (kind === 'decoracao' || kind === 'instrumentos' || kind === 'roupas' || kind === 'agencia' || kind === 'estudio' || kind === 'veiculos' || kind === 'bicicletas' || kind === 'pets') return interactionIcon(kind);
  const icon = h('canvas', { class: 'arc-icon', width: 7, height: 7, 'aria-hidden': true });
  const ctx = icon.getContext('2d')!;
  ctx.fillStyle = '#ffebbf';
  KIND_ICON[kind]!.forEach((row, y) => Array.from(row).forEach((p, x) => { if (p === '1') ctx.fillRect(x, y, 1, 1); }));
  return icon;
}

interface Option { dest: Destination; name: string; detail: string; address: string; icon: IconKind }

export interface DestinationDialog {
  el: HTMLDialogElement;
  open(): void;
  close(): void;
}

/**
 * Cria a janela. `onTravel` recebe a viagem já aceita pelo servidor.
 */
export function createDestinationDialog(onTravel: (trip: Trip) => void, here: () => Destination | null = () => null): DestinationDialog {
  let city: City = buildCity(0);
  let friends: Friends = { houses: [], incoming: [], outgoing: [] };
  let tab: Tab = 'todos';
  let chosen: Option | null = null;
  let resolved: { query: string; option: Option | null } | null = null;
  let resolveTimer = 0;
  let busy = false;

  const title = h('h2', { id: 'dest-title', text: 'Para onde você quer ir?' });
  const search = h('input', {
    type: 'search', class: 'dest-search', placeholder: 'Digite um local ou endereço', 'aria-label': 'Digite um local ou endereço',
    autocomplete: 'off', enterkeyhint: 'search', maxlength: 120,
  });
  const tabButtons = TABS.map(([id, label]) => {
    const b = h('button', { type: 'button', role: 'tab', class: 'dest-tab', id: `dest-tab-${id}`, 'aria-controls': 'dest-list', text: label });
    b.onclick = () => selectTab(id, true);
    return b;
  });
  const tabList = h('div', { class: 'dest-tabs', role: 'tablist', 'aria-label': 'Filtrar destinos' }, ...tabButtons);
  const list = h('ul', { id: 'dest-list', class: 'dest-list', role: 'tabpanel', 'aria-labelledby': 'dest-tab-todos' });
  const status = h('p', { class: 'notice dest-status', role: 'status', 'aria-live': 'polite', hidden: true });
  const friendBox = h('div', { class: 'dest-friends', hidden: true });
  const closeButton = h('button', { type: 'button', text: 'Voltar ao quarto' });
  const pickView = h('div', { class: 'dest-pick' }, search, tabList, list, friendBox, status, h('div', { class: 'room-info-actions' }, closeButton));

  const confirmName = h('h3', { class: 'dest-confirm-name' });
  const confirmAddress = h('p', { class: 'dest-confirm-address' });
  const confirmStatus = h('p', { class: 'notice', role: 'status', 'aria-live': 'polite', hidden: true });
  const goButton = h('button', { type: 'button', class: 'room-info-confirm', text: 'Ir agora' });
  const backButton = h('button', { type: 'button', text: 'Voltar' });
  // Com mais de um veículo na garagem, o jogador escolhe com qual vai sair.
  // Cada veículo vira um cartão com a miniatura; por baixo é um grupo de rádios (teclado e leitor de tela).
  let vehicleChoice = '';
  const vehicleCards = h('div', { class: 'dest-vehicle-cards', role: 'radiogroup', 'aria-labelledby': 'dest-vehicle-label' });
  const vehicleRow = h('div', { class: 'dest-vehicle', hidden: true },
    h('span', { id: 'dest-vehicle-label', class: 'dest-vehicle-label', text: 'Sair de' }), vehicleCards);
  const confirmView = h('div', { class: 'dest-confirm', hidden: true },
    confirmName, confirmAddress, vehicleRow, confirmStatus, h('div', { class: 'room-info-actions' }, backButton, goButton));

  const el = h('dialog', { class: 'room-info dest-dialog', 'aria-labelledby': title.id }, title, pickView, confirmView);
  closeButton.onclick = () => el.close();
  backButton.onclick = () => showPick();
  goButton.onclick = () => void go();

  const setStatus = (node: HTMLElement, text: string): void => { node.textContent = text; node.hidden = !text; };

  function selectTab(id: Tab, focus = false): void {
    tab = id;
    tabButtons.forEach((b, k) => {
      const on = TABS[k]![0] === id;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    list.setAttribute('aria-labelledby', `dest-tab-${id}`);
    render();
  }

  // Setas trocam de aba (padrão de abas acessíveis).
  tabList.onkeydown = (e) => {
    const k = TABS.findIndex(([id]) => id === tab);
    const next = e.key === 'ArrowRight' ? k + 1 : e.key === 'ArrowLeft' ? k - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    selectTab(TABS[(next + TABS.length) % TABS.length]![0], true);
  };

  function placeOptions(): Option[] {
    return searchPlaces(city, search.value)
      .filter((p) => tab === 'todos' || p.kind === tab
        || (tab === 'lojas' && ['decoracao','instrumentos','roupas','veiculos','bicicletas','pets'].includes(p.kind))
        || (tab === 'carreira' && ['agencia','estudio'].includes(p.kind)))
      .map((p) => ({ dest: { kind: 'place', id: p.id }, name: p.name, detail: p.detail, address: formatAddress(p), icon: p.kind }));
  }

  function friendOptions(): Option[] {
    const q = normalizeText(search.value);
    return friends.houses
      .map((f): Option => ({ dest: { kind: 'house', lotId: f.lotId }, name: `Casa de ${f.name}`, detail: 'Casa de amigo', address: formatAddress(f), icon: 'casa' }))
      .filter((o) => !q || normalizeText(`${o.name} ${o.address}`).includes(q));
  }

  const isHere = (d: Destination): boolean => JSON.stringify(d) === JSON.stringify(here());

  function optionItem(o: Option): HTMLLIElement {
    const disabled = isHere(o.dest);
    const b = h('button', { type: 'button', class: 'dest-option', disabled },
      h('span', { class: 'dest-icon', 'aria-hidden': true }, pixelIcon(o.icon)),
      h('span', { class: 'dest-text' },
        h('strong', { text: o.name }),
        h('span', { text: disabled ? 'Você está aqui' : `${o.detail} · ${o.address}` })));
    b.onclick = () => showConfirm(o);
    return h('li', {}, b);
  }

  function render(): void {
    const items: HTMLLIElement[] = [];
    const looksLikeAddress = parseAddress(search.value) && !findPlaceByAddress(city, search.value);
    if (looksLikeAddress) {
      const q = search.value.trim();
      if (resolved?.query === q) {
        if (resolved.option) items.push(optionItem(resolved.option));
        else items.push(h('li', { class: 'dest-empty', text: UNAVAILABLE }));
      } else items.push(h('li', { class: 'dest-empty', text: 'Procurando endereço…' }));
    } else {
      if (tab !== 'amigos') items.push(...placeOptions().map(optionItem));
      if (tab === 'todos' || tab === 'amigos') items.push(...friendOptions().map(optionItem));
      if (!items.length) {
        items.push(h('li', {
          class: 'dest-empty',
          text: tab === 'amigos' && !search.value ? 'Nenhuma casa de amigo ainda. Troque códigos de amigo para visitar.' : 'Nenhum local encontrado.',
        }));
      }
    }
    list.replaceChildren(...items);
    renderFriends();
  }

  function renderFriends(): void {
    friendBox.hidden = tab !== 'amigos';
    if (friendBox.hidden) return;
    const me = currentMe();
    const code = h('input', { type: 'text', class: 'dest-code', placeholder: 'Código do amigo', 'aria-label': 'Código de amigo', maxlength: 6, autocapitalize: 'characters', autocomplete: 'off' });
    const add = h('button', { type: 'button', text: 'Adicionar' });
    const send = async (): Promise<void> => {
      if (!code.value.trim()) return;
      try {
        const r = await requestFriend(code.value);
        setStatus(status, r.status === 'accepted' ? 'Amizade confirmada!' : 'Pedido enviado. Falta o seu amigo aceitar.');
        await refreshFriends();
      } catch (err) { setStatus(status, err instanceof Error ? err.message : 'Erro'); }
    };
    add.onclick = () => void send();
    code.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); void send(); } };
    const requests = friends.incoming.map((r) => {
      const yes = h('button', { type: 'button', class: 'room-info-confirm', text: 'Aceitar' });
      const no = h('button', { type: 'button', text: 'Recusar' });
      yes.onclick = () => void acceptFriend(r.playerId).then(refreshFriends).catch((e: Error) => setStatus(status, e.message));
      no.onclick = () => void removeFriend(r.playerId).then(refreshFriends).catch((e: Error) => setStatus(status, e.message));
      return h('li', {}, h('span', { text: `${r.name} quer ser seu amigo` }), yes, no);
    });
    const waiting = friends.outgoing.map((r) => h('li', {}, h('span', { text: `Aguardando ${r.name} aceitar` })));
    friendBox.replaceChildren(
      h('p', { class: 'dest-mycode' }, 'Seu código de amigo: ', h('strong', { text: me?.friendCode ?? '…' })),
      inviteRow(me?.friendCode),
      h('div', { class: 'dest-add' }, code, add),
      ...(requests.length || waiting.length ? [h('ul', { class: 'dest-requests', 'aria-label': 'Pedidos de amizade' }, ...requests, ...waiting)] : []),
    );
  }

  /** Link de convite: quem criar conta por ele vira seu amigo e vocês dois ganham um prêmio. */
  function inviteRow(code: string | undefined): HTMLElement {
    if (!code) return h('span');
    const link = `${location.origin}/?convite=${encodeURIComponent(code)}`;
    const copy = h('button', { type: 'button', class: 'room-info-confirm', text: 'Copiar link' });
    copy.onclick = async () => {
      try {
        if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'RockVita', text: 'Vem tocar comigo no RockVita!', url: link });
        else { await navigator.clipboard.writeText(link); copy.textContent = 'Copiado! ✓'; }
      } catch { copy.textContent = 'Copie o link ao lado'; }
    };
    return h('div', { class: 'dest-invite' },
      h('p', { text: 'Convide amigos: quem criar conta pelo seu link vira seu amigo, e vocês dois ganham $ 500 e 100 XP.' }),
      h('div', { class: 'dest-invite-row' }, h('input', { type: 'text', readonly: true, value: link, 'aria-label': 'Seu link de convite' }), copy));
  }

  async function refreshFriends(): Promise<void> {
    friends = await fetchFriends();
    render();
  }

  // Busca de endereço no servidor: só casas de amigos voltam como destino.
  search.oninput = () => {
    setStatus(status, '');
    clearTimeout(resolveTimer);
    const q = search.value.trim();
    if (parseAddress(q) && !findPlaceByAddress(city, q)) resolveTimer = window.setTimeout(() => void lookup(q), 350);
    render();
  };
  search.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = list.querySelector<HTMLButtonElement>('.dest-option:enabled');
      if (first) first.click();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      list.querySelector<HTMLButtonElement>('.dest-option:enabled')?.focus();
    }
  };
  // Setas para cima e para baixo percorrem a lista.
  list.onkeydown = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const buttons = [...list.querySelectorAll<HTMLButtonElement>('.dest-option:enabled')];
    const k = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (k < 0) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && k === 0) search.focus();
    else buttons[Math.max(0, Math.min(buttons.length - 1, k + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };

  async function lookup(q: string): Promise<void> {
    try {
      const r = await resolveAddress(q);
      resolved = { query: q, option: { dest: r.destination, name: r.name, detail: r.destination.kind === 'house' ? 'Casa de amigo' : 'Local', address: r.address, icon: r.destination.kind === 'house' ? 'casa' : 'local' } };
    } catch (err) {
      resolved = { query: q, option: null };
      if (err instanceof ApiError && err.status === 0) setStatus(status, err.message);
    }
    if (search.value.trim() === q) render();
  }

  function showConfirm(o: Option): void {
    chosen = o;
    confirmName.replaceChildren(h('span', { class: 'dest-icon', 'aria-hidden': true }, pixelIcon(o.icon)), o.name);
    confirmAddress.textContent = o.address;
    setStatus(confirmStatus, '');
    const garage = ownedVehicles(loadPlayer());
    vehicleChoice = currentVehicle().id;
    vehicleCards.replaceChildren(...garage.map((v) => {
      const input = h('input', { type: 'radio', name: 'dest-vehicle', value: v.id, class: 'dest-vehicle-radio' });
      input.checked = v.id === vehicleChoice;
      input.onchange = () => { if (input.checked) vehicleChoice = v.id; };
      return h('label', { class: 'dest-vehicle-card' }, input,
        h('span', { class: 'dest-vehicle-art' }, vehicleThumb(v)),
        h('strong', { text: v.name }),
        h('span', { class: 'dest-vehicle-kind', text: v.kind }));
    }));
    vehicleRow.hidden = garage.length < 2;
    goButton.disabled = false;
    pickView.hidden = true;
    confirmView.hidden = false;
    title.textContent = 'Confirmar destino';
    goButton.focus();
  }

  function showPick(): void {
    chosen = null;
    pickView.hidden = false;
    confirmView.hidden = true;
    title.textContent = 'Para onde você quer ir?';
    if (matchMedia('(pointer: fine)').matches) search.focus();
  }

  async function go(): Promise<void> {
    if (!chosen || busy) return;
    busy = true;
    goButton.disabled = true;
    try {
      const vehicle = vehicleById(vehicleChoice);
      if (vehicle && vehicle.index !== currentVehicle().index) await takeVehicle(loadPlayer(), vehicle);
      const trip = await startTrip({ destination: chosen.dest });
      el.close();
      onTravel(trip);
    } catch (err) {
      // A amizade é conferida de novo na confirmação; qualquer recusa de casa vira a mesma mensagem.
      const msg = err instanceof ApiError && err.status === 0 ? err.message : err instanceof Error ? err.message : UNAVAILABLE;
      setStatus(confirmStatus, msg);
      goButton.disabled = false;
    } finally {
      busy = false;
    }
  }

  async function load(): Promise<void> {
    try {
      await ensureSession();
      const [state, f] = await Promise.all([fetchCity(), fetchFriends()]);
      city = buildCity(state.expansions);
      friends = f;
      setStatus(status, '');
    } catch (err) {
      setStatus(status, err instanceof Error ? err.message : 'Sem conexão com a cidade.');
    }
    render();
  }

  return {
    el,
    open() {
      search.value = '';
      resolved = null;
      closeButton.textContent = here() ? 'Fechar' : 'Voltar ao quarto';
      showPick();
      selectTab('todos');
      el.showModal();
      // No toque, não abre o teclado sozinho.
      if (matchMedia('(pointer: fine)').matches) search.focus(); else el.focus();
      void load();
    },
    close() { if (el.open) el.close(); },
  };
}
