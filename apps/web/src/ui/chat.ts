// Caixa de chat ao vivo, com abas por canal: "Geral" (todo mundo, em qualquer tela), "Cidade" e o
// chat de cada show. A cidade recebe as mensagens novas pelo tempo real (WebSocket); nos outros
// lugares a caixa busca de tempos em tempos (mais devagar quando está fechada, só para o contador).
import { h } from '../core/dom';
import { blockChatAuthor, fetchChat, reportChat, sendChat, type ChatLine } from '../core/net';
import { openProfile } from './profile-app';

export interface ChatBox {
  el: HTMLElement;
  /** Mensagem nova recebida pelo tempo real (vai para a aba do canal dela). */
  add(line: ChatLine): void;
  /** Busca as mensagens recentes de todos os canais da caixa. */
  load(): Promise<void>;
  destroy(): void;
}

export interface ChatChannel { id: string; label: string }

const MAX_LINES = 60;
const EMPTY = 'Ninguém falou nada ainda. Diga oi!';

export function createChatBox(channels: string | ChatChannel[], opts: { title: string; poll?: number; collapsed?: boolean }): ChatBox {
  const tabs: ChatChannel[] = typeof channels === 'string' ? [{ id: channels, label: opts.title }] : channels;
  let current = tabs[0]!.id;
  const lines = new Map<string, ChatLine[]>(tabs.map((t) => [t.id, []]));
  const missed = new Map<string, number>(tabs.map((t) => [t.id, 0]));
  const seen = new Set<string>();

  // Mensagens dos jogadores não passam pelo tradutor.
  const list = h('ol', { class: 'chat-list', 'aria-live': 'polite', translate: 'no' });
  const input = h('input', { type: 'text', maxlength: 200, placeholder: 'Escreva uma mensagem…', 'aria-label': 'Mensagem', autocomplete: 'off', enterkeyhint: 'send' });
  const send = h('button', { type: 'submit', class: 'chat-send', 'aria-label': 'Enviar', text: '➤' });
  const status = h('p', { class: 'chat-status', role: 'status' });
  const form = h('form', { class: 'chat-form' }, input, send);
  const toggle = h('button', { type: 'button', class: 'chat-toggle', 'aria-expanded': 'true' });
  const unread = h('span', { class: 'chat-unread', hidden: true });
  toggle.append(h('span', { text: `💬 ${opts.title}` }), unread);
  const tabButtons = tabs.map((t) => {
    const count = h('span', { class: 'chat-unread', hidden: true });
    const b = h('button', { type: 'button', role: 'tab', class: 'chat-tab' }, h('span', { text: t.label }), count);
    b.onclick = () => { current = t.id; missed.set(t.id, 0); render(); input.focus(); };
    return { id: t.id, b, count };
  });
  const tabBar = h('div', { class: 'chat-tabs', role: 'tablist', hidden: tabs.length < 2 }, ...tabButtons.map((t) => t.b));
  const body = h('div', { class: 'chat-body' }, tabBar, list, status, form);
  const el = h('section', { class: 'chat-box', 'aria-label': opts.title }, toggle, body);
  let open = !opts.collapsed;
  let loaded = false;
  let timer = 0;

  const time = (at: number): string => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  // Clique no nome de outra pessoa: menu com silenciar e denunciar.
  const lineEl = (line: ChatLine): HTMLElement => {
    const who = line.self ? h('strong', { text: 'Você' })
      : h('button', { type: 'button', class: 'chat-who', text: line.name, title: 'Ver perfil, silenciar ou denunciar', 'aria-label': `${line.name}: ver perfil, silenciar ou denunciar` });
    if (!line.self) (who as HTMLButtonElement).onclick = () => openMenu(line, who);
    return h('li', { class: line.self ? 'self' : '' }, who, h('span', { text: line.text }), h('small', { text: time(line.at) }));
  };

  let menu: HTMLElement | null = null;
  const closeMenu = (): void => { menu?.remove(); menu = null; };
  /** Esquece as linhas de quem foi silenciado e busca de novo (o servidor já filtra). */
  async function reloadAll(): Promise<void> {
    for (const t of tabs) lines.set(t.id, []);
    seen.clear();
    loaded = false;
    await load().catch(() => undefined);
    render();
  }
  function openMenu(line: ChatLine, anchor: HTMLElement): void {
    closeMenu();
    const say = (t: string): void => { status.textContent = t; };
    const profile = h('button', { type: 'button', text: '👤 Ver perfil' });
    profile.onclick = () => { closeMenu(); openProfile({ message: line.id }); };
    const mute = h('button', { type: 'button', text: '🔇 Silenciar' });
    const report = h('button', { type: 'button', text: '🚩 Denunciar' });
    const cancel = h('button', { type: 'button', class: 'chat-menu-cancel', text: 'Cancelar' });
    const box = h('div', { class: 'chat-menu', role: 'menu' }, h('strong', { text: line.name }), profile, mute, report, cancel);
    mute.onclick = async () => {
      try { await blockChatAuthor(line.id); closeMenu(); await reloadAll(); say(`Você não vai mais ver as mensagens de ${line.name}. Dá para desfazer no Perfil.`); }
      catch (err) { say(err instanceof Error ? err.message : 'Não deu para silenciar.'); }
    };
    report.onclick = () => {
      // Motivo em um toque.
      const reasons = ['Ofensa ou preconceito', 'Assédio', 'Spam', 'Golpe', 'Conteúdo sexual', 'Outro'];
      box.replaceChildren(h('strong', { text: `Denunciar ${line.name}` }), h('small', { text: `"${line.text.slice(0, 80)}"` }),
        ...reasons.map((r) => {
          const b = h('button', { type: 'button', text: r });
          b.onclick = async () => {
            try { await reportChat(line.id, r); closeMenu(); await reloadAll(); say(`Denúncia enviada. Obrigado! ${line.name} foi silenciado para você.`); }
            catch (err) { say(err instanceof Error ? err.message : 'Não deu para denunciar.'); }
          };
          return b;
        }), cancel);
    };
    cancel.onclick = closeMenu;
    menu = box;
    body.append(box);
    anchor.blur();
    (box.querySelector('button') as HTMLButtonElement | null)?.focus();
  }

  function render(): void {
    el.classList.toggle('collapsed', !open);
    toggle.setAttribute('aria-expanded', String(open));
    body.hidden = !open;
    const total = [...missed.values()].reduce((a, n) => a + n, 0);
    unread.hidden = open || !total;
    unread.textContent = String(total);
    for (const t of tabButtons) {
      const on = t.id === current;
      t.b.classList.toggle('selected', on);
      t.b.setAttribute('aria-selected', String(on));
      const n = missed.get(t.id) ?? 0;
      t.count.hidden = on || !n;
      t.count.textContent = String(n);
    }
    const mine = lines.get(current) ?? [];
    list.replaceChildren(...mine.map(lineEl));
    status.textContent = mine.length ? (status.textContent === EMPTY ? '' : status.textContent) : EMPTY;
    if (open) list.scrollTop = list.scrollHeight;
  }

  function add(line: ChatLine): void {
    const bucket = lines.get(line.channel);
    if (!bucket || seen.has(line.id)) return;
    seen.add(line.id);
    bucket.push(line);
    if (bucket.length > MAX_LINES) bucket.splice(0, bucket.length - MAX_LINES);
    if (line.channel === current && open) {
      const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
      list.append(lineEl(line));
      while (list.children.length > MAX_LINES) list.firstElementChild!.remove();
      if (status.textContent === EMPTY) status.textContent = '';
      if (atBottom || line.self) list.scrollTop = list.scrollHeight;
      return;
    }
    if (!line.self) missed.set(line.channel, (missed.get(line.channel) ?? 0) + 1);
    render();
  }

  async function load(): Promise<void> {
    for (const t of tabs) {
      const got = await fetchChat(t.id);
      // Na primeira carga, o histórico não conta como "não lido".
      for (const line of got) {
        if (!loaded) { if (!seen.has(line.id)) { seen.add(line.id); lines.get(t.id)!.push(line); } }
        else add(line);
      }
    }
    if (!loaded) { loaded = true; render(); }
  }

  toggle.onclick = () => {
    open = !open;
    if (open) missed.set(current, 0);
    render();
    if (open) input.focus();
    schedule();
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    send.disabled = true;
    try {
      add(await sendChat(current, text));
      input.value = '';
      status.textContent = '';
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : 'Não foi possível enviar.';
    }
    send.disabled = false;
    input.focus();
  };
  // Teclas do jogo não disparam enquanto escreve.
  input.addEventListener('keydown', (e) => e.stopPropagation());
  input.addEventListener('keyup', (e) => e.stopPropagation());

  // Busca periódica: rápida com a caixa aberta, lenta fechada (só para o contador de novas).
  function schedule(): void {
    clearInterval(timer);
    if (!opts.poll) return;
    timer = window.setInterval(() => { if (!document.hidden) load().catch(() => undefined); }, open ? opts.poll : opts.poll * 4);
  }
  render();
  schedule();
  return { el, add, load, destroy: () => clearInterval(timer) };
}
