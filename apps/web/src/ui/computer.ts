// Computador do quarto ("RockOS"): bicos e streaming, loja online com entrega em casa (e itens
// exclusivos em ✦), agenda de shows aberta a TODOS os jogadores — comprar ingresso, assistir ao vivo,
// aplaudir —, os seus shows (agendar, impulsionar, subir ao palco) e o banco com a Loja ✦.
import { createChatBox } from './chat';
import {
  LEVEL_UNLOCKS, LIBRARY, PRODUCTS, PUBLIC_SHOWS, SHOW_CATEGORIES, SHOW_DEFS, SHOW_VENUES, formatClock, isInstrument, missionById,
  missionComplete, performShow, showPhase, syncMissions, xpForNextLevel,
  type Product, type PublicShow, type PublicSingle, type ShowCategory,
} from '@vida-musical/shared';
import { applause, playLiveSet } from '../audio/live';
import { sfx } from '../audio/sfx';
import { gameHour } from '../core/daylight';
import { h } from '../core/dom';
import {
  ApiError, attendShow, boostShow, buyTicket, cancelShow, cheerShow, createShow, fetchShows, fetchSingles, goOnStage, serverNow,
  type LiveCrowd, type ShowList,
} from '../core/net';
import { PLAYER_CHANGED, flushPlayerNow, loadPlayer, savePlayer } from '../core/save';
import type { Game } from '../core/scene';
import { claimInbox, inboxMessages } from './inbox';
import { interactionIcon } from './interaction-icon';
import { renderSpecial, renderWallet } from './wallet';
import { buyOrEquip, canAfford, freightOf, refreshRoomIfNeeded } from './shop-buy';
import { productThumb } from './product-thumb';
import { renderMarket } from './market-app';
import { renderMusic, stopMusicPreview, type MusicTab } from './music-app';
import { openMissions } from './missions';
import { renderModeration } from './mod-app';
import { renderBand, resetBandApp, stopBandDemo } from './band-app';
import { renderCharts } from './charts-app';
import { renderProfile } from './profile-app';
import { fetchModMe } from '../core/net';

type App = 'inicio' | 'musicas' | 'bicos' | 'loja' | 'mercado' | 'shows' | 'banda' | 'paradas' | 'perfil' | 'banco' | 'moderacao';
type ShowsTab = 'agenda' | 'ingressos' | 'meus' | 'novo';

/** Apps do RockOS: ícone, nome, cor do ícone e subtítulo da janela. */
const APPS: readonly [App, string, string, string, string][] = [
  ['inicio', '🏠', 'Início', '#4f8cff', 'Seu painel de artista'],
  ['musicas', '🎵', 'Músicas', '#ff4fa8', 'Biblioteca, criação e Rádio RockVita'],
  ['bicos', '💼', 'Bicos', '#f2a33a', 'Trabalhos do dia e streaming'],
  ['loja', '🛒', 'Loja online', '#2fbf71', 'Entrega em casa e exclusivos ✦'],
  ['mercado', '📈', 'Mercado', '#7c5cff', 'Itens raros entre jogadores · Saldo RockVita'],
  ['shows', '🎤', 'Shows', '#ff4d5e', 'Agenda da cidade com jogadores de verdade'],
  ['banda', '🥁', 'Banda', '#ff8a3d', 'Sua banda com amigos'],
  ['paradas', '🏆', 'Paradas', '#e0b020', 'Festival do fim de semana e mais ouvidos'],
  ['perfil', '👤', 'Perfil', '#3fb6c9', 'Conquistas, prêmio do dia e silenciados'],
  ['banco', '💎', 'Banco ✦', '#c9a227', 'Moeda especial e pacotes'],
  // Só aparece para a moderação (conta em ADMIN_USERNAMES no servidor).
  ['moderacao', '🛡', 'Moderação', '#5a6b7c', 'Denúncias do chat'],
];
const appInfo = (id: App) => APPS.find((a) => a[0] === id)!;
const greeting = (hour: number): string => (hour < 5 ? 'Boa madrugada' : hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite');
const dateFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: 'numeric', month: 'long' });
const money = new Intl.NumberFormat('pt-BR');
const when = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: '2-digit' });
const errorText = (err: unknown): string => (err instanceof Error ? err.message : 'Algo deu errado.');

let dialog: HTMLDialogElement | null = null;

/**
 * Abre o RockOS; `start` escolhe o app (o menu do quarto abre direto em Músicas ou Shows).
 * `phone: true` abre no celular da mochila (mesmos apps, em formato de celular, de qualquer lugar).
 */
export function openComputer(game: Game, start: App = 'inicio', opts: { phone?: boolean } = {}): void {
  if (dialog?.open) return;
  let app: App = start;
  let tab: ShowsTab = 'agenda';
  let musicTab: MusicTab = 'biblioteca';
  let shows: ShowList | null = null;
  let showsError = '';
  let stopLive: (() => void) | null = null;
  let liveTimer = 0;

  const clock = h('span', { class: 'pc-clock' });
  const balance = h('span', { class: 'pc-balance' });
  const nav = h('nav', { class: 'pc-apps', 'aria-label': 'Aplicativos' });
  const main = h('div', { class: 'pc-main' });
  const status = h('p', { class: 'pc-status', role: 'status', 'aria-live': 'polite' });
  const off = h('button', { type: 'button', class: 'pc-dot red', 'aria-label': 'Desligar o notebook', title: 'Desligar' });
  const phone = opts.phone === true;
  const title = h('h2', { id: 'pc-title', class: 'pc-sr', text: phone ? 'Celular' : 'Notebook' });
  // X bem visível no canto, para fechar o notebook ou o celular.
  const closeX = h('button', { type: 'button', class: 'pc-close', 'aria-label': phone ? 'Fechar o celular' : 'Fechar o notebook', title: 'Fechar', text: '✕' });
  const winIcon = h('span', { class: 'pc-win-icon', 'aria-hidden': true });
  const winTitle = h('strong', { class: 'pc-win-title' });
  const winSub = h('small', { class: 'pc-win-sub' });
  const screen = h('div', { class: 'pc-screen' },
    h('div', { class: 'pc-bar' },
      h('strong', { class: 'pc-logo' }, h('span', { class: 'pc-logo-dot', 'aria-hidden': true }), 'RockOS'),
      balance,
      h('span', { class: 'pc-tray', 'aria-hidden': true, text: '📶 🔋' }),
      clock, closeX),
    h('div', { class: 'pc-body' }, nav,
      h('section', { class: 'pc-window' },
        h('header', { class: 'pc-win-bar' },
          h('span', { class: 'pc-dots' }, off, h('span', { class: 'pc-dot yellow', 'aria-hidden': true }), h('span', { class: 'pc-dot green', 'aria-hidden': true })),
          winIcon, h('span', { class: 'pc-win-text' }, winTitle, winSub)),
        main, status)));
  const laptop = h('div', { class: 'pc-laptop' },
    h('div', { class: 'pc-lid' }, h('span', { class: 'pc-cam', 'aria-hidden': true }), screen),
    h('div', { class: 'pc-base', 'aria-hidden': true }, h('span', { class: 'pc-notch' })));
  dialog = h('dialog', { class: 'room-info computer' + (phone ? ' phone' : ''), 'aria-labelledby': title.id }, title, laptop);
  let statusTimer = 0;
  const say = (t: string): void => {
    status.textContent = t;
    status.classList.toggle('on', Boolean(t));
    clearTimeout(statusTimer);
    if (t) statusTimer = window.setTimeout(() => status.classList.remove('on'), 7000);
  };

  const navButtons = APPS.map(([id, icon, label, color]) => {
    const b = h('button', { type: 'button', class: 'pc-app', title: label },
      h('span', { class: 'pc-app-icon', 'aria-hidden': true, text: icon }), h('span', { class: 'pc-app-label', text: label }));
    (b.firstElementChild as HTMLElement).style.setProperty('--app', color);
    b.onclick = () => go(id);
    nav.append(b);
    return [id, b] as const;
  });
  // A moderação só aparece para quem é da moderação.
  const modButton = navButtons.find(([id]) => id === 'moderacao')![1];
  modButton.hidden = true;
  fetchModMe().then((r) => { modButton.hidden = !r.admin; }).catch(() => undefined);

  /** Troca de app (dock, atalhos e widgets). */
  function go(id: App, t?: ShowsTab, m?: MusicTab): void {
    leaveLive();
    stopMusicPreview();
    stopBandDemo();
    if (id === 'banda') resetBandApp();
    app = id;
    if (t) tab = t;
    if (m) musicTab = m;
    say('');
    render();
    if (id === 'shows' || id === 'inicio') void loadShows();
    if (id === 'inicio') void loadRadio();
    main.scrollTop = 0;
  }

  let radio: PublicSingle[] | null = null;
  async function loadRadio(): Promise<void> {
    try { radio = (await fetchSingles()).top.slice(0, 3); } catch { radio = []; }
    if (dialog?.open && app === 'inicio') render();
  }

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
    const [, icon, label, color, sub] = appInfo(app);
    winIcon.textContent = icon;
    winIcon.style.setProperty('--app', color);
    winTitle.textContent = label;
    winSub.textContent = sub;
    if (stopLive) return;
    switch (app) {
      case 'inicio': return renderHome();
      case 'musicas': return renderMusic(main, { game, tab: musicTab, setTab: (t) => { musicTab = t; render(); }, say, rerender: render });
      case 'bicos': return renderWallet(main, say);
      case 'loja': return renderShop();
      case 'mercado': return renderMarket(main, { say, rerender: render });
      case 'shows': return renderShows();
      case 'banco': return renderSpecial(main, say);
      case 'moderacao': return renderModeration(main, { say, rerender: render });
      case 'banda': return renderBand(main, { say, rerender: render, me: game.characterId });
      case 'paradas': return renderCharts(main, { say, rerender: render });
      case 'perfil': return renderProfile(main, { say, rerender: render });
    }
  }

  // ---------------------------------------------------------------- início

  function renderHome(): void {
    const p = loadPlayer();
    const now = serverNow();
    const hour = gameHour();
    const name = game.character?.nome?.trim() || 'artista';
    const need = xpForNextLevel(p.nivel);
    const pct = Math.min(100, Math.round((p.stats.xp / need) * 100));

    // Destaque: saudação, data e anel de nível com o XP.
    const ring = h('div', { class: 'pc-ring', role: 'img', 'aria-label': `Nível ${p.nivel}, ${Math.floor(p.stats.xp)} de ${need} XP` },
      h('div', { class: 'pc-ring-in' }, h('small', { text: 'NÍVEL' }), h('strong', { text: String(p.nivel) })));
    ring.style.setProperty('--pct', `${pct}%`);
    const next = Object.entries(LEVEL_UNLOCKS).map(([l, t]) => [Number(l), t] as const).find(([l]) => l > p.nivel);
    const hero = h('section', { class: 'pc-hero' },
      h('div', { class: 'pc-hero-text' },
        h('small', { class: 'pc-date', text: dateFmt.format(now) }),
        h('strong', { class: 'pc-greet', text: `${greeting(hour)}, ${name}!` }),
        h('span', { class: 'pc-xp', text: `${money.format(Math.floor(p.stats.xp))} / ${money.format(need)} XP para o nível ${p.nivel + 1}` }),
        next ? h('span', { class: 'pc-next', text: `Nível ${next[0]} libera: ${next[1]}` }) : ''),
      ring);

    // Recursos em cartões.
    const meter = (label: string, value: number, max: number, color: string, hint: string): HTMLElement => {
      const bar = h('div', { class: 'pc-meter' }, h('div'));
      (bar.firstElementChild as HTMLElement).style.cssText = `width:${Math.min(100, (value / max) * 100)}%;background:${color}`;
      return h('div', { class: 'pc-stat' }, h('small', { text: label }), h('strong', { text: `${Math.floor(value)}` }), bar, h('em', { text: hint }));
    };
    const stats = h('div', { class: 'pc-stats' },
      h('div', { class: 'pc-stat money' }, h('small', { text: 'Dinheiro' }), h('strong', { text: `$ ${money.format(Math.floor(p.dinheiro))}` }), h('em', { text: `${p.career.songs.length} música(s) na biblioteca` })),
      h('div', { class: 'pc-stat special' }, h('small', { text: 'Moeda especial' }), h('strong', { text: `✦ ${money.format(p.especial)}` }), h('em', { text: 'Só aparência' })),
      meter('Energia', p.stats.energia, 100, 'linear-gradient(90deg,#e5c30d,#fff279)', p.stats.energia < 20 ? 'Hora de descansar' : 'Pronto para tocar'),
      meter('Criatividade', p.stats.criatividade, 100, 'linear-gradient(90deg,#d92b37,#ff7771)', p.stats.criatividade >= LIBRARY.createCost ? 'Dá para criar uma música!' : `${LIBRARY.createCost} cria uma música`));

    const widget = (cls: string, icon: string, titleText: string, body: (Node | string)[], action?: [string, () => void]): HTMLElement => {
      const btn = action ? h('button', { type: 'button', class: 'pc-wbtn', text: action[0] }) : null;
      if (btn && action) btn.onclick = action[1];
      return h('section', { class: `pc-widget ${cls}` },
        h('header', {}, h('span', { class: 'pc-wicon', 'aria-hidden': true, text: icon }), h('strong', { text: titleText }), btn ?? ''),
        ...body);
    };

    // Missões do dia.
    const m = syncMissions(p, now);
    const done = m.ids.filter((id) => missionComplete(m, id)).length;
    const missionBar = h('div', { class: 'pc-meter' }, h('div'));
    (missionBar.firstElementChild as HTMLElement).style.cssText = `width:${m.ids.length ? (done / m.ids.length) * 100 : 0}%;background:linear-gradient(90deg,#7ee07e,#ffd27f)`;
    const missions = widget('missions', '🎯', 'Missões do dia', [
      h('p', { class: 'pc-wbig', text: `${done} de ${m.ids.length} completas` }), missionBar,
      h('ul', { class: 'pc-checks' }, ...m.ids.map((id) => {
        const def = missionById(id);
        const ok = missionComplete(m, id);
        return h('li', { class: ok ? 'ok' : '' }, h('span', { 'aria-hidden': true, text: ok ? '✔' : '○' }), def?.label ?? id);
      })),
    ], ['Abrir', () => openMissions()]);

    // Agenda: ao vivo agora ou os próximos shows.
    const list = shows?.upcoming ?? [];
    const live = list.filter((s) => showPhase(s, now) === 'live');
    const soon = list.filter((s) => showPhase(s, now) === 'soon').slice(0, 3);
    const agendaItems = live.length ? live : soon;
    const agenda = widget('agenda', '🎤', live.length ? 'Ao vivo agora' : 'Próximos shows',
      !shows ? [h('p', { text: showsError || 'Carregando…' })]
        : agendaItems.length ? [h('ul', { class: 'pc-mini' }, ...agendaItems.map(miniShow))]
        : [h('p', { text: 'Nenhum show marcado. Que tal ser o primeiro da cidade?' })],
      ['Agendar', () => go('shows', 'novo')]);

    // Rádio: top da semana.
    const top3 = widget('radio', '📻', 'Top da Rádio', radio === null ? [h('p', { text: 'Sintonizando…' })]
      : radio.length ? [h('ol', { class: 'pc-top' }, ...radio.map((r) => h('li', {}, h('strong', { text: r.title }), h('small', { text: `${r.mine ? 'Você' : r.artist} · ${r.weekPlays} na semana` }))))]
      : [h('p', { text: 'A rádio está esperando o primeiro single. Publique o seu!' })],
      ['Ouvir', () => go('musicas', undefined, 'radio')]);

    // Novidades (vendas, plateia, reproduções).
    const news = inboxMessages();
    const feed = widget('news', '🔔', 'Novidades', news.length
      ? [h('ul', { class: 'pc-news' }, ...news.slice(0, 5).map((n) => h('li', { text: n.text })))]
      : [h('p', { text: 'Vendas de ingresso, plateia e reproduções das suas músicas aparecem aqui.' })]);

    // Atalhos grandes.
    const tile = (id: App, label: string, hint: string, t?: ShowsTab, mt?: MusicTab): HTMLButtonElement => {
      const [, icon, , color] = appInfo(id);
      const b = h('button', { type: 'button', class: 'pc-tile' },
        h('span', { class: 'pc-app-icon', 'aria-hidden': true, text: icon }), h('strong', { text: label }), h('small', { text: hint }));
      (b.firstElementChild as HTMLElement).style.setProperty('--app', color);
      b.onclick = () => go(id, t, mt);
      return b;
    };
    main.replaceChildren(hero, stats,
      h('div', { class: 'pc-tiles' },
        tile('musicas', 'Criar música', `${LIBRARY.createCost} de criatividade`, undefined, 'criar'),
        tile('bicos', 'Procurar bicos', 'Dinheiro e XP rápidos'),
        tile('shows', 'Agendar show', 'Venda ingressos', 'novo'),
        tile('shows', 'Comprar ingressos', 'Shows de outros jogadores', 'agenda')),
      h('div', { class: 'pc-widgets' }, missions, agenda, top3, feed));
  }

  const miniShow = (s: PublicShow): HTMLLIElement => {
    const live = showPhase(s, serverNow()) === 'live';
    const b = h('button', { type: 'button', class: 'pc-wbtn', text: s.mine ? 'Abrir' : s.ticket || (s.npc && live) ? (live ? 'Assistir' : 'Ingresso ✓') : 'Ver' });
    b.onclick = () => go('shows', s.mine ? 'meus' : s.ticket ? 'ingressos' : 'agenda');
    return h('li', {}, h('span', {}, h('strong', { text: s.title }), h('small', { text: `${s.band ? `🎸 ${s.band.name}` : s.mine ? 'Você' : s.performer}${s.npc ? ' (NPC)' : ''} · ${SHOW_VENUES[s.category].label} · ${when.format(s.startsAt)}` })), b);
  };

  // ---------------------------------------------------------------- loja online

  function renderShop(): void {
    const p = loadPlayer();
    const career = p.career;
    const group = (label: string, items: Product[]): HTMLElement[] => [h('h3', { text: label }), h('ul', { class: 'wallet-gigs' }, ...items.map(shopItem))];
    const shopItem = (item: Product): HTMLLIElement => {
      const owned = career.owned.includes(item.id);
      const equipped = career.equipped[item.slot] === item.value;
      const freight = freightOf(item);
      const cost = item.especial ? `✦ ${item.especial}` : `$ ${money.format(item.price + freight)}`;
      const b = h('button', { type: 'button', class: 'room-info-confirm', text: equipped ? 'Em uso' : owned ? 'Usar' : cost });
      b.disabled = equipped || (!owned && !canAfford(item));
      b.onclick = () => say(buyOrEquip(item));
      return h('li', { class: 'wallet-gig' + (item.especial ? ' pc-exclusive' : '') }, productThumb(item),
        h('div', { class: 'wallet-gig-text' }, h('strong', { text: item.name }),
          h('small', { text: item.especial ? 'Exclusivo · só aparência · pago em ✦' : owned ? 'Já é seu' : `Preço $ ${money.format(item.price)} + frete $ ${freight}` })), b);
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
    // Lista vazia: ícone grande, explicação e o próximo passo.
    const cta = h('button', { type: 'button', class: 'room-info-confirm', text: tab === 'ingressos' ? 'Ver a agenda da cidade' : 'Agendar um show' });
    cta.onclick = () => { tab = tab === 'ingressos' ? 'agenda' : 'novo'; render(); };
    const emptyState = h('div', { class: 'pc-empty' }, h('span', { class: 'pc-empty-icon', 'aria-hidden': true, text: tab === 'ingressos' ? '🎟️' : '🎤' }), h('p', { text: empty }), cta);
    main.replaceChildren(tabs, list.length ? h('ul', { class: 'pc-shows' }, ...list.map(showCard)) : emptyState);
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
    } else if (s.npc) {
      // Show de morador (NPC): entrada franca, sem ingresso.
      if (phase === 'live') btn('Assistir ao vivo · entrada franca', true, () => enterLive(s));
      else actions.append(h('span', { class: 'pc-badge ok', text: 'Entrada franca' }));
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
        h('strong', { text: s.title }), s.npc ? h('span', { class: 'pc-badge npc', text: 'NPC', title: 'Morador da cidade, não é um jogador' }) : ''),
      h('small', { text: `${s.band ? `🎸 ${s.band.name}` : s.mine ? 'Você' : s.performer} · ${SHOW_VENUES[s.category].label} · ${when.format(s.startsAt)}` }),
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
      const need = [p.nivel < v.minLevel ? `nível ${v.minLevel}` : '', p.stats.fama < v.minFama ? `${v.minFama} de fama` : ''].filter(Boolean).join(' e ');
      return h('option', { value: c, disabled: Boolean(need), text: `${v.label} · ${v.capacity} lugares · aluguel $ ${v.rent}${need ? ` (precisa de ${need})` : ''}` });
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
      field('Local', category, 'Nível e fama liberam lugares maiores.'),
      h('div', { class: 'pc-row' }, field('Dia', day), field('Horário (Brasília)', hour)),
      h('div', { class: 'pc-row' }, field('Ingresso ($)', price, `$ ${PUBLIC_SHOWS.price[0]} a ${PUBLIC_SHOWS.price[1]}`), field('VIP (✦, opcional)', vip, '0 = sem área VIP')),
      submit);
  }

  // ---------------------------------------------------------------- ao vivo

  let liveChat: ReturnType<typeof createChatBox> | null = null;
  function leaveLive(): void {
    stopLive?.();
    stopLive = null;
    clearInterval(liveTimer);
    liveChat?.destroy();
    liveChat = null;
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
      if (r.first) {
        message = 'Você entrou no show! A inspiração já está a caminho.';
        const p = loadPlayer();
        p.extras.contadores.showsVistos++;
        savePlayer(p);
        void claimInbox();
      }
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
        h('div', { class: 'pc-performer' }, interactionIcon(isInstrument(s.instrument) ? 'Praticar' : 'Música'), h('strong', { text: s.band ? `${s.band.name} (${s.band.members.map((m) => m.name).join(', ')})` : s.performer }))),
      h('div', { class: 'pc-live-head' }, h('span', { class: 'pc-badge live', text: '● AO VIVO' }), h('strong', { text: s.title }), cheers),
      nowPlaying,
      h('h3', { text: 'Plateia' }), audience,
      h('div', { class: 'pc-show-actions' }, clap, leave),
      (liveChat = createChatBox(`show:${s.id}`, { title: 'Chat do show', poll: 4000 })).el));
    liveChat.load().catch(() => undefined);
    say(message);
    stopLive = playLiveSet(s.setlist, s.instrument, (name, i) => {
      if (i < 0) { nowPlaying.textContent = 'Fim do repertório! A plateia pede bis.'; applause(1.6); return; }
      nowPlaying.textContent = `♪ Tocando agora: ${name} (${i + 1} de ${Math.max(1, s.setlist.length)})`;
      if (i > 0) applause(1);
    }, s.band ? { band: s.band.members.map((m) => m.instrument) } : {});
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
  closeX.onclick = () => dialog?.close();
  // A biblioteca e a rádio não são refeitas a cada mudança de progresso (cortaria a música tocando).
  const refresh = (): void => { if (app !== 'shows' && app !== 'musicas' && !stopLive) render(); else top(); };
  const tick = window.setInterval(top, 15_000);
  dialog.onclose = () => {
    leaveLive();
    stopMusicPreview();
    stopBandDemo();
    clearInterval(tick);
    removeEventListener(PLAYER_CHANGED, refresh);
    dialog?.remove();
    dialog = null;
    // Roupa, instrumento ou decoração comprados: o quarto é redesenhado para aparecer.
    refreshRoomIfNeeded();
  };
  addEventListener(PLAYER_CHANGED, refresh);
  document.body.append(dialog);
  render();
  dialog.showModal();
  void loadShows();
  void loadRadio();
  void claimInbox().then((c) => { if (c?.messages.length && app === 'inicio') render(); });
}
