// Carteira (clique no dinheiro do HUD): royalties do streaming e bicos do dia.
// Loja ✦ (clique na moeda especial): pacotes de ✦ com dinheiro de verdade e o que o ✦ compra.
import {
  PREMIUM_PACKS, PRODUCTS, brl as brlCents, PUBLIC_SHOWS, STREAMING, boostActive, collectStream, finishGig, gigDone, gigEnergy, gigWeather, startGig, GIG_BONUS_AT,
  pendingStream, streamRate, todaysGigs,
} from '@vida-musical/shared';
import { h } from '../core/dom';
import { ApiError, claimPremium, fetchPremium, serverNow, startCheckout } from '../core/net';
import { PLAYER_CHANGED, flushPlayer, loadPlayer, savePlayer } from '../core/save';
import { buyOrEquip, refreshRoomIfNeeded } from './shop-buy';
import { toast } from './inbox';
import { productThumb } from './product-thumb';
import { playGigGame } from './gig-game';

const money = new Intl.NumberFormat('pt-BR');
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

let open: HTMLDialogElement | null = null;

/** Janela no padrão do jogo; `render` refaz o corpo quando o progresso muda. */
function panel(id: string, titleText: string, cls: string, render: (body: HTMLElement, say: (t: string) => void) => void): HTMLDialogElement {
  open?.close();
  const title = h('h2', { id, text: titleText });
  const body = h('div', { class: 'wallet-body' });
  const status = h('p', { class: 'notice', role: 'status', 'aria-live': 'polite' });
  const close = h('button', { type: 'button', text: 'Fechar' });
  const dialog = h('dialog', { class: `room-info wallet-panel ${cls}`, 'aria-labelledby': id }, title, body, status, h('div', { class: 'room-info-actions' }, close));
  const say = (t: string): void => { status.textContent = t; };
  const refresh = (): void => render(body, say);
  const timer = window.setInterval(refresh, 5000);
  close.onclick = () => dialog.close();
  dialog.onclose = () => { clearInterval(timer); removeEventListener(PLAYER_CHANGED, refresh); dialog.remove(); if (open === dialog) open = null; refreshRoomIfNeeded(); };
  addEventListener(PLAYER_CHANGED, refresh);
  document.body.append(dialog);
  refresh();
  dialog.showModal();
  close.focus();
  open = dialog;
  return dialog;
}

const hoursLeft = (until: number): string => {
  const m = Math.max(0, Math.round((until - serverNow()) / 60_000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};

// ---------------------------------------------------------------- carteira

/** Carteira: saldo, streaming e bicos (também usada no computador). */
/** Minijogo de bico rodando: enquanto isso, a carteira não se redesenha (senão o jogo some no meio). */
let gigRunning: HTMLElement | null = null;

export function renderWallet(body: HTMLElement, say: (t: string) => void): void {
  if (gigRunning?.isConnected && body.contains(gigRunning)) return;
  gigRunning = null;
  {
    const player = loadPlayer();
    const now = serverNow();
    const boost = boostActive(player, now);

    // Streaming
    const songs = player.career.songs.length;
    const pend = pendingStream(player, now);
    const collect = h('button', { type: 'button', class: 'room-info-confirm', text: pend.money ? `Coletar $ ${money.format(pend.money)}` : 'Nada para coletar' });
    collect.disabled = !pend.money;
    collect.onclick = () => {
      const got = collectStream(player, serverNow());
      if (!got) return;
      savePlayer(player);
      say(`+$ ${money.format(got)} de royalties! Suas músicas tocaram ${money.format(got * STREAMING.playsPerReal)} vezes.`);
    };
    const stream = h('section', { class: 'wallet-card wallet-stream' },
      h('div', { class: 'wallet-card-head' }, h('span', { class: 'wallet-emoji', 'aria-hidden': true, text: '♫' }),
        h('div', {}, h('strong', { text: 'Streaming das suas músicas' }),
          h('small', { text: songs
            ? `${songs} ${songs === 1 ? 'música rende' : 'músicas rendem'} $ ${money.format(Math.round(streamRate(player, now)))}/h${boost ? ' (contrato: em dobro)' : ''} · acumula até ${STREAMING.maxHours} h`
            : 'Grave músicas no estúdio da cidade para elas tocarem nas plataformas e renderem dinheiro.' }))),
      songs ? h('div', { class: 'wallet-stream-row' },
        h('span', { class: 'wallet-plays', text: `${money.format(pend.plays)} plays${pend.full ? ' · cheio, colete!' : ''}` }), collect) : '');

    // Bicos
    const gigs = todaysGigs(player, now).map((job) => {
      const done = gigDone(player, job.id, now);
      const locked = job.needs && player.stats[job.needs.stat] < job.needs.value;
      // O clima de agora mexe no pagamento e na energia (ver gigWeather).
      const weather = gigWeather(player, job.id, now);
      const cost = gigEnergy(player, job, now);
      const b = h('button', { type: 'button', class: 'room-info-confirm', text: done ? 'Feito ✓' : `Topar · −${cost} energia` });
      b.disabled = done || Boolean(locked) || player.stats.energia < cost;
      b.onclick = () => {
        const started = startGig(player, job.id, serverNow());
        if (typeof started === 'string') { say(started); return; }
        say('');
        // Primeiro o jogo entra na tela (a trava acima segura o redesenho que o salvamento dispara).
        gigRunning = playGigGame(body, started, (score) => {
          const p = loadPlayer();
          const r = finishGig(p, started, score, serverNow());
          gigRunning = null;
          savePlayer(p);
          const pct = `${Math.round(r.score * 100)}%`;
          say(r.failed
            ? `${job.name}: não foi dessa vez (${pct}). Ganhou só $ ${money.format(r.pay)} de ajuda de custo.`
            : `${job.name} (${pct}): +$ ${money.format(r.pay)}${r.bonus ? ` e +${r.bonus.value} de ${r.bonus.stat}` : r.score < GIG_BONUS_AT ? ' · capriche mais para ganhar o bônus' : ''}!`);
          renderWallet(body, say);
        });
        savePlayer(player);
      };
      const mult = (boost ? 1.5 : 1) * weather.pay;
      const range = [Math.round(job.pay[0] * mult), Math.round(job.pay[1] * mult)];
      return h('li', { class: 'wallet-gig' + (done ? ' done' : '') },
        h('div', { class: 'wallet-gig-text' },
          h('strong', { text: job.name }),
          h('small', { text: job.about }),
          h('small', { class: 'wallet-gig-how', text: `${job.game === 'tempo' ? '⏱ Ritmo' : '🎵 Memória'} · ${'●'.repeat(job.level)}${'○'.repeat(3 - job.level)}` }),
          h('span', { class: 'wallet-gig-pay', text: `$ ${range[0]} a $ ${range[1]}${locked ? ` · precisa de ${job.needs!.value} de ${job.needs!.stat}` : ''}` }),
          weather.note && !done ? h('small', { class: 'wallet-gig-weather' + (weather.pay < 1 || weather.energy > 1 ? ' bad' : ' good'), text: weather.note }) : ''),
        b);
    });

    body.replaceChildren(
      h('div', { class: 'wallet-balance' },
        h('span', { text: 'Saldo' }), h('strong', { text: `$ ${money.format(Math.floor(player.dinheiro))}` }),
        boost ? h('span', { class: 'wallet-boost', text: `Contrato de gravadora · ${hoursLeft(player.renda.boostAte)}` }) : ''),
      stream,
      h('h3', { text: 'Bicos de hoje · mudam à meia-noite' }),
      h('ul', { class: 'wallet-gigs' }, ...gigs),
      h('p', { class: 'wallet-tip', text: 'Sem energia? Durma (à noite rende o dobro) ou tome algo da lanchonete.' }),
    );
  }
}

export function openWallet(): void {
  panel('wallet-title', 'Carteira do músico', 'wallet-money', renderWallet);
}

// ---------------------------------------------------------------- loja ✦

let premiumEnabled: boolean | null = null;

let busy = false;
function loadPremium(): void {
  if (premiumEnabled !== null) return;
  fetchPremium().then((p) => { premiumEnabled = p.enabled; }).catch(() => { premiumEnabled = false; })
    .finally(() => window.dispatchEvent(new Event(PLAYER_CHANGED)));
}

/** Loja ✦: usar ✦ e comprar pacotes com dinheiro de verdade (também usada no computador). */
export function renderSpecial(body: HTMLElement, say: (t: string) => void): void {
  loadPremium();
  {
    const player = loadPlayer();
    const packs = PREMIUM_PACKS.map((p) => {
      const b = h('button', { type: 'button', class: 'premium-pack' + (p.tag === 'Mais popular' ? ' featured' : '') },
        p.tag ? h('span', { class: 'premium-tag', text: p.tag }) : '',
        h('span', { class: 'premium-coins', text: `✦ ${p.coins}` }),
        h('span', { class: 'premium-name', text: p.name }),
        h('span', { class: 'premium-price', text: brl.format(p.priceCents / 100) }));
      b.disabled = premiumEnabled !== true || busy;
      b.onclick = async () => {
        busy = true;
        say('Abrindo o pagamento seguro…');
        flushPlayer();
        try {
          const { url } = await startCheckout(p.id);
          location.href = url;
        } catch (err) {
          busy = false;
          say(err instanceof Error ? err.message : 'Não foi possível abrir o pagamento.');
          window.dispatchEvent(new Event(PLAYER_CHANGED));
        }
      };
      return b;
    });
    // Só aparência (GDD 15): roupas, paredes e pisos exclusivos. Nada de energia, dinheiro ou bônus.
    const items = PRODUCTS.filter((item) => item.especial).map((item) => {
      const owned = player.career.owned.includes(item.id);
      const equipped = player.career.equipped[item.slot] === item.value;
      const b = h('button', { type: 'button', class: 'room-info-confirm', text: equipped ? 'Em uso' : owned ? 'Usar' : `✦ ${item.especial}` });
      b.disabled = equipped || (!owned && player.especial < item.especial!);
      b.onclick = () => say(buyOrEquip(item));
      const kind = item.slot === 'outer' ? 'Roupa de palco' : item.slot === 'parede' ? 'Parede do quarto' : 'Piso do quarto';
      return h('li', { class: 'wallet-gig pc-exclusive' }, productThumb(item), h('div', { class: 'wallet-gig-text' }, h('strong', { text: item.name }), h('small', { text: owned ? `${kind} · já é seu` : kind })), b);
    });
    body.replaceChildren(
      h('div', { class: 'wallet-balance special' }, h('span', { text: 'Você tem' }), h('strong', { text: `✦ ${money.format(player.especial)}` })),
      h('h3', { text: 'Exclusivos ✦ · só aparência' }),
      h('ul', { class: 'wallet-gigs' }, ...items),
      h('p', { class: 'wallet-tip', text: `✦ também compra ingresso VIP e impulsiona o seu show (✦ ${PUBLIC_SHOWS.boostCost}) pelo laptop. Pela regra do jogo, ✦ nunca compra energia, dinheiro, fama ou bônus.` }),
      h('h3', { text: 'Comprar ✦' }),
      h('div', { class: 'premium-packs' }, ...packs),
      h('p', { class: 'wallet-tip', text: premiumEnabled === false
        ? 'Os pacotes ficam disponíveis em breve. Enquanto isso, ✦ também aparece nas orbes da prática (1% de chance).'
        : 'Pagamento seguro pelo Stripe (cartão e outros meios). O ✦ entra no personagem em jogo assim que o pagamento é confirmado. Toda compra ajuda a manter o RockVita no ar!' }),
      h('p', { class: 'store-legal' }, 'Ao comprar, você aceita os ', h('a', { href: '/termos.html', target: '_blank', rel: 'noopener', text: 'Termos de uso' }), ' (inclui o direito de arrependimento em 7 dias) e a ', h('a', { href: '/privacidade.html', target: '_blank', rel: 'noopener', text: 'Política de privacidade' }), '.'),
    );
  }
}

export function openSpecialShop(message = ''): void {
  panel('special-title', 'Loja ✦', 'wallet-special', renderSpecial);
  if (message) open?.querySelector<HTMLElement>('.notice')?.replaceChildren(message);
}

// ---------------------------------------------------------------- compras confirmadas

/**
 * Traz para o personagem os ✦ de pagamentos já confirmados. Chamado ao entrar com um personagem
 * e na volta do Stripe (?compra=ok). O servidor já somou no progresso salvo; aqui soma na cópia
 * em memória e salva, para as duas ficarem iguais.
 */
export async function claimPurchases(): Promise<number> {
  try {
    const { coins, walletCents } = await claimPremium();
    if (walletCents) toast(`Saldo RockVita: +${brlCents(walletCents)}. Já dá para comprar no Mercado!`);
    if (coins > 0) {
      const player = loadPlayer();
      player.especial += coins;
      savePlayer(player);
      flushPlayer();
    }
    return coins;
  } catch (err) {
    if (!(err instanceof ApiError)) console.warn(err);
    return 0;
  }
}

/** Depois de entrar no jogo: confere compras e, se voltou do Stripe, abre a loja com o resultado. */
export async function afterEnter(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const back = params.get('compra');
  const coins = await claimPurchases();
  if (back) {
    params.delete('compra');
    history.replaceState(null, '', location.pathname + (params.size ? `?${params}` : '') + location.hash);
    openSpecialShop(coins > 0 ? `Pagamento confirmado: +✦ ${coins}. Valeu pelo apoio!`
      : back === 'ok' ? 'Pagamento recebido. Se o ✦ ainda não apareceu, ele entra em instantes.' : 'Compra cancelada. Nada foi cobrado.');
  } else if (coins > 0) {
    openSpecialShop(`+✦ ${coins} de uma compra confirmada. Valeu pelo apoio!`);
  }
}

// Clique (ou Enter) no dinheiro ou na moeda especial de qualquer HUD.
const target = (e: Event): 'dinheiro' | 'especial' | null => {
  const el = (e.target as Element | null)?.closest?.('.hud-dinheiro, .hud-especial');
  return el ? (el.classList.contains('hud-dinheiro') ? 'dinheiro' : 'especial') : null;
};
document.addEventListener('click', (e) => {
  const t = target(e);
  if (t === 'dinheiro') openWallet(); else if (t === 'especial') openSpecialShop();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const t = target(e);
  if (!t) return;
  e.preventDefault();
  if (t === 'dinheiro') openWallet(); else openSpecialShop();
});
