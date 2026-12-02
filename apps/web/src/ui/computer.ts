// Computador do quarto ("RockOS"): bicos e streaming, loja online com entrega em casa (e itens
// exclusivos em ✦), agenda de shows aberta a TODOS os jogadores — comprar ingresso, assistir ao vivo,
// aplaudir —, os seus shows (agendar, impulsionar, subir ao palco) e o banco com a Loja ✦.
import {
  PRODUCTS, PUBLIC_SHOWS, SHOW_CATEGORIES, SHOW_DEFS, SHOW_VENUES, formatClock, isInstrument, performShow, showPhase,
  trackMission, type Product, type PublicShow, type ShowCategory,
} from '@vida-musical/shared';
import { applause, playLiveSet } from '../audio/live';
import { sfx } from '../audio/sfx';
import { gameHour } from '../core/daylight';
import { h } from '../core/dom';
import {
  ApiError, attendShow, boostShow, buyTicket, cancelShow, cheerShow, createShow, fetchShows, goOnStage, serverNow,
  type LiveCrowd, type ShowList,
} from '../core/net';
import { PLAYER_CHANGED, flushPlayerNow, loadPlayer, saveCharacter, savePlayer } from '../core/save';
import type { Game } from '../core/scene';
import { claimInbox, inboxMessages } from './inbox';
import { interactionIcon } from './interaction-icon';
import { renderSpecial, renderWallet } from './wallet';
import { renderMusic, stopMusicPreview, type MusicTab } from './music-app';

type App = 'inicio' | 'musicas' | 'bicos' | 'loja' | 'shows' | 'banco';
type ShowsTab = 'agenda' | 'ingressos' | 'meus' | 'novo';

const APPS: readonly [App, string, string][] = [
  ['inicio', '⌂', 'Início'], ['musicas', '♫', 'Músicas'], ['bicos', '💼', 'Bicos'], ['loja', '🛒', 'Loja online'], ['shows', '🎤', 'Shows'], ['banco', '✦', 'Banco ✦'],
];
const money = new Intl.NumberFormat('pt-BR');
const when = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: '2-digit' });
const errorText = (err: unknown): string => (err instanceof Error ? err.message : 'Algo deu errado.');

let dialog: HTMLDialogElement | null = null;

/** Abre o laptop; `start` escolhe o app (o menu do quarto abre direto em Músicas ou Shows). */
export function openComputer(game: Game, start: App = 'inicio'): void {
  if (dialog?.open) return;
  let app: App = start;
  let tab: ShowsTab = 'agenda';
  let musicTab: MusicTab = 'biblioteca';
  let shows: ShowList | null = null;
  let showsError = '';
  let stopLive: (() => void) | null = null;
  let liveTimer = 0;
  /** Roupa, instrumento ou decoração comprados: o quarto recarrega ao desligar, para aparecer. */
  let reloadRoom = false;

  const clock = h('span', { class: 'pc-clock' });
  const balance = h('span', { class: 'pc-balance' });
  const nav = h('nav', { class: 'pc-apps', 'aria-label': 'Aplicativos' });
  const main = h('div', { class: 'pc-main' });
  const status = h('p', { class: 'notice pc-status', role: 'status', 'aria-live': 'polite' });
  const off = h('button', { type: 'button', text: 'Desligar' });
  const title = h('h2', { id: 'pc-title', text: 'Notebook' });
  const screen = h('div', { class: 'pc-screen' },
    h('div', { class: 'pc-bar' }, h('strong', { class: 'pc-logo', text: 'RockOS' }), balance, clock),
    h('div', { class: 'pc-body' }, nav, main));
  dialog = h('dialog', { class: 'room-info computer', 'aria-labelledby': title.id }, title, screen, status, h('div', { class: 'room-info-actions' }, off));
  const say = (t: string): void => { status.textContent = t; };

  const navButtons = APPS.map(([id, icon, label]) => {
    const b = h('button', { type: 'button', class: 'pc-app' }, h('span', { class: 'pc-app-icon', 'aria-hidden': true, text: icon }), h('span', { text: label }));
    b.onclick = () => { leaveLive(); stopMusicPreview(); app = id; say(''); render(); if (id === 'shows' || id === 'inicio') void loadShows(); };
    nav.append(b);
    return [id, b] as const;
  });

  function top(): void {
    const p = loadPlayer();
    clock.textContent = formatClock(gameHour());
    balance.textContent = `$ ${money.format(Math.floor(p.dinheiro))} · ✦ ${money.format(p.especial)}`;
  }

  async function loadShows(): Promise<void> {
    try { shows = await fetchShows(); showsError = ''; } catch (err) { showsError = errorText(err); }
    if (dialog?.open && (app === 'shows' || app === 'inicio') && !stopLive) render();
  }

  function render(): void {
    top();
    for (const [id, b] of navButtons) b.setAttribute('aria-current', String(id === app));
    if (stopLive) return;
    switch (app) {
      case 'inicio': return renderHome();
      case 'musicas': return renderMusic(main, { game, tab: musicTab, setTab: (t) => { musicTab = t; render(); }, say, rerender: render });
      case 'bicos': return renderWallet(main, say);
      case 'loja': return renderShop();
      case 'shows': return renderShows();
      case 'banco': return renderSpecial(main, say);
    }
  }

  // ---------------------------------------------------------------- início

  function renderHome(): void {
    const p = loadPlayer();
    const name = game.character?.nome ?? 'artista';
    const live = (shows?.upcoming ?? []).filter((s) => showPhase(s, serverNow()) === 'live');
    const hot = (shows?.upcoming ?? []).filter((s) => s.featured && showPhase(s, serverNow()) === 'soon').slice(0, 3);
    const news = inboxMessages();
    const card = (icon: string, titleText: string, ...children: (Node | string)[]): HTMLElement =>
      h('section', { class: 'pc-card' }, h('h3', {}, h('span', { 'aria-hidden': true, text: icon + ' ' }), titleText), ...children);
    main.replaceChildren(
      h('div', { class: 'pc-hello' }, h('strong', { text: `Olá, ${name}!` }),
        h('small', { text: `Nível ${p.nivel} · fama ${Math.floor(p.stats.fama)} · ${p.career.songs.length} música(s) gravada(s)` })),
      card('●', 'Ao vivo agora', live.length ? h('ul', { class: 'pc-mini' }, ...live.map((s) => miniShow(s))) : h('p', { text: 'Nenhum show ao vivo neste momento.' })),
      card('★', 'Em alta na agenda', hot.length ? h('ul', { class: 'pc-mini' }, ...hot.map((s) => miniShow(s))) : h('p', { text: 'Impulsione o seu show com ✦ para ele aparecer aqui para todo mundo.' })),
      card('✉', 'Novidades', news.length ? h('ul', { class: 'pc-news' }, ...news.slice(0, 6).map((m) => h('li', { text: m.text }))) : h('p', { text: 'Quando alguém comprar ingresso do seu show, o aviso chega aqui.' })),
      h('div', { class: 'pc-shortcuts' },
        shortcut('Criar música', 'musicas'), shortcut('Procurar bicos', 'bicos'), shortcut('Agendar um show', 'shows', 'novo'), shortcut('Comprar ingressos', 'shows', 'agenda'), shortcut('Comprar ✦', 'banco')),
    );
  }

  const shortcut = (label: string, to: App, t?: ShowsTab): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: 'pc-shortcut', text: label });
    b.onclick = () => { app = to; if (t) tab = t; render(); if (to === 'shows') void loadShows(); };
    return b;
  };

  const miniShow = (s: PublicShow): HTMLLIElement => {
    const b = h('button', { type: 'button', text: s.mine ? 'Abrir' : s.ticket ? 'Assistir' : 'Ver' });
    b.onclick = () => { app = 'shows'; tab = s.mine ? 'meus' : s.ticket ? 'ingressos' : 'agenda'; render(); };
    return h('li', {}, h('span', {}, h('strong', { text: s.title }), ` · ${s.performer} · ${SHOW_VENUES[s.category].label}`), b);
  };

  // ---------------------------------------------------------------- loja online

  function renderShop(): void {
    const p = loadPlayer();
    const career = p.career;
    const group = (label: string, items: Product[]): HTMLElement[] => [h('h3', { text: label }), h('ul', { class: 'wallet-gigs' }, ...items.map(shopItem))];
    const shopItem = (item: Product): HTMLLIElement => {
      const owned = career.owned.includes(item.id);
      const equipped = career.equipped[item.slot] === item.value;
      const freight = Math.max(5, Math.round(item.price * 0.1));
      const cost = item.especial ? `✦ ${item.especial}` : `$ ${money.format(item.price + freight)}`;
      const b = h('button', { type: 'button', class: 'room-info-confirm', text: equipped ? 'Em uso' : owned ? 'Usar' : cost });
      b.disabled = equipped || (!owned && (item.especial ? p.especial < item.especial : p.dinheiro < item.price + freight));
      b.onclick = () => {
        if (!owned) {
          if (item.especial) p.especial -= item.especial; else p.dinheiro -= item.price + freight;
          career.owned.push(item.id);
          trackMission(p, 'compra', 1);
        }
        career.equipped[item.slot] = item.value;
        if (game.character) {
          const instrument = item.value === 'guitarra-rubi' ? 'guitarra' : item.value;
          if (item.slot === 'instrumento' && isInstrument(instrument)) game.character.instrumento = instrument;
          if (item.slot === 'top' || item.slot === 'outer' || item.slot === 'bottom' || item.slot === 'shoes')
            game.character[item.slot] = item.value.startsWith('jaqueta-') ? 'jaqueta_couro' : item.value;
          saveCharacter(game.character);
        }
        savePlayer(p);
        reloadRoom = true;
        say(owned ? `${item.name} em uso.` : `${item.name} entregue em casa${item.especial ? '' : ` (frete $ ${freight})`}! Já está em uso.`);
      };
      return h('li', { class: 'wallet-gig' + (item.especial ? ' pc-exclusive' : '') },
        h('div', { class: 'wallet-gig-text' }, h('strong', { text: item.name }),
          h('small', { text: item.especial ? 'Só na loja online · pago em ✦' : owned ? 'Já é seu' : `Preço $ ${money.format(item.price)} + frete $ ${freight}` })), b);
    };
    const by = (shop: Product['shop']): Product[] => PRODUCTS.filter((x) => x.shop === shop);
    main.replaceChildren(
      h('p', { class: 'pc-intro', text: 'Compre sem sair de casa: tudo é entregue na hora (com frete). Carros, bikes e pets ficam nas lojas da cidade.' }),
      ...group('Exclusivos ✦', by('online')),
      ...group('Instrumentos e amplificadores', by('instrumentos')),
      ...group('Roupas', by('roupas').slice(0, 14)),
      ...group('Decoração', by('decoracao')),
    );
  }

  // ---------------------------------------------------------------- shows

  function renderShows(): void {
    const tabs = h('div', { class: 'dest-tabs pc-tabs', role: 'tablist' }, ...([
      ['agenda', 'Agenda da cidade'], ['ingressos', 'Meus ingressos'], ['meus', 'Meus shows'], ['novo', '+ Agendar show'],
    ] as const).map(([id, label]) => {
      const b = h('button', { type: 'button', role: 'tab', class: 'dest-tab', 'aria-selected': String(tab === id), text: label });
      b.onclick = () => { tab = id; render(); };
      return b;
    }));
    if (tab === 'novo') { main.replaceChildren(tabs, newShowForm()); return; }
    if (!shows) { main.replaceChildren(tabs, h('p', { text: showsError || 'Carregando a agenda…' })); return; }
    const list = tab === 'agenda' ? shows.upcoming : tab === 'ingressos' ? shows.tickets : shows.mine;
    const empty = tab === 'agenda' ? 'Nenhum show marcado na cidade. Que tal ser o primeiro?' : tab === 'ingressos' ? 'Você ainda não comprou ingressos. Veja a agenda da cidade!' : 'Você não tem shows marcados. Agende um e venda ingressos para outros jogadores.';
    main.replaceChildren(tabs, list.length ? h('ul', { class: 'pc-shows' }, ...list.map(showCard)) : h('p', { class: 'pc-intro', text: empty }));
  }

  function showCard(s: PublicShow): HTMLLIElement {
    const now = serverNow();
    const phase = showPhase(s, now);
    const p = loadPlayer();
    const actions = h('div', { class: 'pc-show-actions' });
    const btn = (label: string, primary: boolean, fn: () => Promise<void> | void, disabled = false): void => {
      const b = h('button', { type: 'button', class: primary ? 'room-info-confirm' : undefined, text: label });
      b.disabled = disabled;
      b.onclick = async () => { b.disabled = true; try { await fn(); } catch (err) { say(errorText(err)); sfx('error'); } finally { b.disabled = false; } };
      actions.append(b);
    };
    if (s.mine) {
      if (phase === 'live') btn(s.performed ? 'Voltar ao palco' : 'Subir ao palco', true, () => enterLive(s));
      if (phase === 'soon') {
        btn(s.featured ? 'Em alta ✓' : `Impulsionar · ✦ ${PUBLIC_SHOWS.boostCost}`, true, () => boost(s), s.featured || p.especial < PUBLIC_SHOWS.boostCost);
        btn('Cancelar', false, () => cancel(s));
      }
    } else if (s.ticket) {
      if (phase === 'live') btn('Assistir ao vivo', true, () => enterLive(s));
      else actions.append(h('span', { class: 'pc-badge ok', text: s.ticket === 'vip' ? 'Ingresso VIP ✓' : 'Ingresso garantido ✓' }));
    } else if (phase !== 'over') {
      const full = s.sold >= s.capacity;
      btn(full ? 'Esgotado' : s.price ? `Ingresso · $ ${s.price}` : 'Ingresso grátis', true, () => buy(s, 'normal'), full || p.dinheiro < s.price);
      if (s.vipPrice) btn(`VIP · ✦ ${s.vipPrice}`, false, () => buy(s, 'vip'), full || p.especial < s.vipPrice);
    }
    const pct = Math.min(100, Math.round((s.sold / s.capacity) * 100));
    const bar = h('div', { class: 'pc-sold' }, h('div'));
    (bar.firstElementChild as HTMLElement).style.width = `${pct}%`;
    return h('li', { class: 'pc-show' + (s.featured ? ' featured' : '') + (phase === 'live' ? ' live' : '') },
      h('div', { class: 'pc-show-head' },
        phase === 'live' ? h('span', { class: 'pc-badge live', text: '● AO VIVO' }) : s.featured ? h('span', { class: 'pc-badge hot', text: '★ EM ALTA' }) : '',
        h('strong', { text: s.title })),
      h('small', { text: `${s.mine ? 'Você' : s.performer} · ${SHOW_VENUES[s.category].label} · ${when.format(s.startsAt)}` }),
      h('small', { text: `${s.price ? `$ ${s.price}` : 'Grátis'}${s.vipPrice ? ` · VIP ✦ ${s.vipPrice}` : ''} · ${s.setlist.length || 'sem'} música(s) no repertório` }),
      bar, h('small', { class: 'pc-sold-text', text: `${s.sold} de ${s.capacity} ingressos` }),
      actions);
  }

  async function buy(s: PublicShow, kind: 'normal' | 'vip'): Promise<void> {
    await flushPlayerNow();
    const r = await buyTicket(s.id, kind);
    const p = loadPlayer();
    if (kind === 'vip') p.especial -= r.paid; else p.dinheiro -= r.paid;
    savePlayer(p);
    say(`Ingresso${kind === 'vip' ? ' VIP' : ''} comprado para "${s.title}"! Volte aqui no horário para assistir ao vivo.`);
    await loadShows();
  }

  async function boost(s: PublicShow): Promise<void> {
    await flushPlayerNow();
    const r = await boostShow(s.id);
    const p = loadPlayer();
    p.especial -= r.cost;
    savePlayer(p);
    say(`"${s.title}" está em alta por 24 h: aparece no topo da agenda de todo mundo.`);
    await loadShows();
  }

  async function cancel(s: PublicShow): Promise<void> {
    if (!window.confirm(`Cancelar "${s.title}"? Quem comprou ingresso recebe o dinheiro de volta e o aluguel não é devolvido.`)) return;
    await cancelShow(s.id);
    say('Show cancelado. Os ingressos foram reembolsados.');
    await loadShows();
    void claimInbox();
  }

  function newShowForm(): HTMLElement {
    const p = loadPlayer();
    const titleIn = h('input', { type: 'text', maxlength: 48, placeholder: 'Nome do show (ex.: Noite do Rock)', 'aria-label': 'Nome do show' });
    const category = h('select', { 'aria-label': 'Local' }, ...SHOW_CATEGORIES.map((c) => {
      const v = SHOW_VENUES[c];
      const locked = p.stats.fama < v.minFama;
      return h('option', { value: c, disabled: locked, text: `${v.label} · ${v.capacity} lugares · aluguel $ ${v.rent}${locked ? ` (precisa de ${v.minFama} de fama)` : ''}` });
    }));
    const now = serverNow();
    const day = h('select', { 'aria-label': 'Dia' }, ...Array.from({ length: 8 }, (_, i) => {
      const d = now + i * 86_400_000;
      return h('option', { value: String(i), text: i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : dayFmt.format(d) });
    }));
    const hour = h('select', { 'aria-label': 'Horário' }, ...Array.from({ length: 48 }, (_, i) => h('option', { value: String(i * 30), text: `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}` })));
    // Sugere o próximo horário redondo com folga (pelo relógio de Brasília).
    const nextSlot = Math.ceil((gameHour() * 60 + PUBLIC_SHOWS.minLeadMs / 60_000 + 5) / 30) * 30;
    hour.value = String(nextSlot % 1440);
    if (nextSlot >= 1440) day.value = '1';
    const price = h('input', { type: 'number', min: PUBLIC_SHOWS.price[0], max: PUBLIC_SHOWS.price[1], step: 5, value: '30', 'aria-label': 'Preço do ingresso em $' });
    const vip = h('input', { type: 'number', min: PUBLIC_SHOWS.vip[0], max: PUBLIC_SHOWS.vip[1], step: 1, value: '0', 'aria-label': 'Preço do VIP em ✦' });
    const submit = h('button', { type: 'button', class: 'room-info-confirm', text: 'Agendar e abrir a venda' });
    submit.onclick = async () => {
      // Horário de Brasília (UTC−3) → instante.
      const minutes = Number(hour.value);
      const base = new Date(now + Number(day.value) * 86_400_000 - 3 * 3_600_000);
      const startsAt = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), 0, minutes) + 3 * 3_600_000;
      submit.disabled = true;
      try {
        await flushPlayerNow();
        const r = await createShow({ title: titleIn.value, category: category.value as ShowCategory, startsAt, price: Number(price.value), vipPrice: Number(vip.value) });
        const pl = loadPlayer();
        pl.dinheiro -= r.rent;
        savePlayer(pl);
        say(`Show agendado! Aluguel de $ ${r.rent} pago. Agora qualquer jogador pode comprar ingresso.`);
        tab = 'meus';
        await loadShows();
      } catch (err) { say(errorText(err)); sfx('error'); } finally { submit.disabled = false; }
    };
    const field = (label: string, input: HTMLElement, hint?: string): HTMLElement =>
      h('label', { class: 'pc-field' }, h('span', { text: label }), input, hint ? h('small', { text: hint }) : '');
    return h('div', { class: 'pc-form' },
      h('p', { class: 'pc-intro', text: `O show entra na agenda de TODOS os jogadores. Seu repertório são as músicas que você gravou no estúdio (${p.career.songs.length} agora). A bilheteria cai na sua conta (a casa fica com ${PUBLIC_SHOWS.feeMoney * 100}% do $ e ${PUBLIC_SHOWS.feeSpecial * 100}% do ✦).` }),
      field('Nome do show', titleIn),
      field('Local', category, 'Fama libera lugares maiores.'),
      h('div', { class: 'pc-row' }, field('Dia', day), field('Horário (Brasília)', hour)),
      h('div', { class: 'pc-row' }, field('Ingresso ($)', price, `$ ${PUBLIC_SHOWS.price[0]} a ${PUBLIC_SHOWS.price[1]}`), field('VIP (✦, opcional)', vip, '0 = sem área VIP')),
      submit);
  }

  // ---------------------------------------------------------------- ao vivo

  function leaveLive(): void {
    stopLive?.();
    stopLive = null;
    clearInterval(liveTimer);
  }

  async function enterLive(s: PublicShow): Promise<void> {
    leaveLive();
    let crowd: LiveCrowd;
    let message = '';
    if (s.mine && !s.performed) {
      const p = loadPlayer();
      const need = SHOW_DEFS[s.category].energia;
      if (p.stats.energia < need) throw new ApiError(400, `Subir ao palco pede ${need} de energia. Durma ou tome algo antes.`);
      const r = await goOnStage(s.id);
      crowd = r;
      const inst = game.character?.instrumento ?? 'guitarra';
      const result = performShow(p, s.category, 0, p.afinidade[inst].nivel, serverNow());
      if (typeof result !== 'string') {
        savePlayer(p);
        message = `Cachê do local: +$ ${result.liquido} · +${result.fama} de fama. A bilheteria chega pela caixa de entrada.`;
      }
    } else if (s.mine) {
      crowd = await attendShowAsArtist(s);
    } else {
      const r = await attendShow(s.id);
      crowd = r;
      if (r.first) { message = 'Você entrou no show! A inspiração já está a caminho.'; void claimInbox(); }
    }
    const nowPlaying = h('p', { class: 'pc-live-song', text: 'Afinando os instrumentos…' });
    const audience = h('div', { class: 'pc-audience' });
    const cheers = h('span', { class: 'pc-cheers' });
    const showCrowd = (c: LiveCrowd): void => {
      audience.replaceChildren(...(c.audience.length ? c.audience.map((n) => h('span', { class: 'pc-fan', text: n })) : [h('span', { class: 'pc-fan empty', text: 'A plateia está chegando…' })]));
      cheers.textContent = `${c.cheers} aplausos`;
    };
    showCrowd(crowd);
    const clap = h('button', { type: 'button', class: 'room-info-confirm', text: s.mine ? 'Agradecer à plateia' : 'Aplaudir 👏' });
    let lastClap = 0;
    clap.onclick = async () => {
      if (performance.now() - lastClap < 1200) return;
      lastClap = performance.now();
      applause(s.mine ? 1.4 : 0.8);
      if (!s.mine) { try { showCrowd(await cheerShow(s.id)); } catch (err) { say(errorText(err)); } }
    };
    const leave = h('button', { type: 'button', text: 'Sair do show' });
    leave.onclick = () => { leaveLive(); app = 'shows'; render(); };
    main.replaceChildren(h('div', { class: 'pc-live' },
      h('div', { class: 'pc-stage', 'aria-hidden': true }, h('div', { class: 'pc-light a' }), h('div', { class: 'pc-light b' }), h('div', { class: 'pc-light c' }),
        h('div', { class: 'pc-performer' }, interactionIcon(isInstrument(s.instrument) ? 'Praticar' : 'Música'), h('strong', { text: s.performer }))),
      h('div', { class: 'pc-live-head' }, h('span', { class: 'pc-badge live', text: '● AO VIVO' }), h('strong', { text: s.title }), cheers),
      nowPlaying,
      h('h3', { text: 'Plateia' }), audience,
      h('div', { class: 'pc-show-actions' }, clap, leave)));
    say(message);
    stopLive = playLiveSet(s.setlist, s.instrument, (name, i) => {
      if (i < 0) { nowPlaying.textContent = 'Fim do repertório! A plateia pede bis.'; applause(1.6); return; }
      nowPlaying.textContent = `♪ Tocando agora: ${name} (${i + 1} de ${Math.max(1, s.setlist.length)})`;
      if (i > 0) applause(1);
    });
    // A plateia é atualizada enquanto o show acontece.
    liveTimer = window.setInterval(async () => {
      if (showPhase(s, serverNow()) !== 'live') { nowPlaying.textContent = 'O show terminou. Obrigado por vir!'; clearInterval(liveTimer); return; }
      try { showCrowd(s.mine ? await attendShowAsArtist(s) : await attendShow(s.id)); } catch { /* segue */ }
    }, 8000);
  }

  /** O artista vê a plateia sem gastar a subida ao palco de novo. */
  const attendShowAsArtist = (s: PublicShow): Promise<LiveCrowd> => attendShow(s.id);

  // ---------------------------------------------------------------- ciclo da janela

  off.onclick = () => dialog?.close();
  // A biblioteca e a rádio não são refeitas a cada mudança de progresso (cortaria a música tocando).
  const refresh = (): void => { if (app !== 'shows' && app !== 'musicas' && !stopLive) render(); else top(); };
  const tick = window.setInterval(top, 15_000);
  dialog.onclose = () => {
    leaveLive();
    stopMusicPreview();
    clearInterval(tick);
    removeEventListener(PLAYER_CHANGED, refresh);
    dialog?.remove();
    dialog = null;
    if (reloadRoom) game.go('room');
  };
  addEventListener(PLAYER_CHANGED, refresh);
  document.body.append(dialog);
  render();
  dialog.showModal();
  void loadShows();
  void claimInbox().then((c) => { if (c?.messages.length && app === 'inicio') render(); });
}
