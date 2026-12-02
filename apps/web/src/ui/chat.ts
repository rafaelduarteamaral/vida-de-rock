// Caixa de chat ao vivo (cidade e shows): lista das últimas mensagens e campo para escrever.
// A cidade recebe as mensagens novas pelo tempo real (WebSocket); o show busca a cada poucos segundos.
import { h } from '../core/dom';
import { fetchChat, sendChat, type ChatLine } from '../core/net';

export interface ChatBox {
  el: HTMLElement;
  /** Mensagem nova recebida pelo tempo real. */
  add(line: ChatLine): void;
  /** Busca as mensagens recentes no servidor. */
  load(): Promise<void>;
  destroy(): void;
}

const MAX_LINES = 60;

export function createChatBox(channel: string, opts: { title: string; poll?: number; collapsed?: boolean }): ChatBox {
  const list = h('ol', { class: 'chat-list', 'aria-live': 'polite' });
  const input = h('input', { type: 'text', maxlength: 200, placeholder: 'Escreva uma mensagem…', 'aria-label': 'Mensagem', autocomplete: 'off', enterkeyhint: 'send' });
  const send = h('button', { type: 'submit', class: 'chat-send', 'aria-label': 'Enviar', text: '➤' });
  const status = h('p', { class: 'chat-status', role: 'status' });
  const form = h('form', { class: 'chat-form' }, input, send);
  const toggle = h('button', { type: 'button', class: 'chat-toggle', 'aria-expanded': 'true' });
  const unread = h('span', { class: 'chat-unread', hidden: true });
  toggle.append(h('span', { text: `💬 ${opts.title}` }), unread);
  const body = h('div', { class: 'chat-body' }, list, status, form);
  const el = h('section', { class: 'chat-box', 'aria-label': opts.title }, toggle, body);
  const seen = new Set<string>();
  let missed = 0;
  let timer = 0;

  const setOpen = (open: boolean): void => {
    el.classList.toggle('collapsed', !open);
    toggle.setAttribute('aria-expanded', String(open));
    body.hidden = !open;
    if (open) { missed = 0; unread.hidden = true; list.scrollTop = list.scrollHeight; }
  };
  setOpen(!opts.collapsed);
  toggle.onclick = () => setOpen(Boolean(body.hidden));

  const time = (at: number): string => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  function add(line: ChatLine): void {
    if (line.channel !== channel || seen.has(line.id)) return;
    seen.add(line.id);
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    list.append(h('li', { class: line.self ? 'self' : '' },
      h('strong', { text: line.self ? 'Você' : line.name }), h('span', { text: line.text }), h('small', { text: time(line.at) })));
    while (list.children.length > MAX_LINES) list.firstElementChild!.remove();
    if (atBottom || line.self) list.scrollTop = list.scrollHeight;
    if (body.hidden && !line.self) { missed++; unread.hidden = false; unread.textContent = String(missed); }
  }

  async function load(): Promise<void> {
    const lines = await fetchChat(channel);
    for (const line of lines) add(line);
    if (!list.children.length) status.textContent = 'Ninguém falou nada ainda. Diga oi!';
    else if (status.textContent === 'Ninguém falou nada ainda. Diga oi!') status.textContent = '';
  }

  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    send.disabled = true;
    try {
      add(await sendChat(channel, text));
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

  if (opts.poll) timer = window.setInterval(() => { if (!document.hidden) load().catch(() => undefined); }, opts.poll);
  return { el, add, load, destroy: () => clearInterval(timer) };
}
