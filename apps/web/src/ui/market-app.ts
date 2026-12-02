// App "Mercado" do RockOS (estilo mercado da Steam): vitrine dos itens raros com menor preço e última
// venda, página do item com anúncios e gráfico de preços, inventário (usar, vender, drop semanal) e o
// Saldo RockVita (recarga pelo Stripe; o saldo não pode ser sacado, só usado no jogo).
import {
  MARKET, PRODUCTS, RARE_ITEMS, RARITIES, WALLET_PACKS, brl, rareItem, rareProductId, sellerGets,
  type MarketEntry, type MarketListing, type MarketMe, type MarketSale, type RareItemDef,
} from '@vida-musical/shared';
import { sfx } from '../audio/sfx';
import { h } from '../core/dom';
import {
  buyListing, cancelListing, claimWeeklyDrop, fetchMarket, fetchMarketItem, fetchMarketMe, fetchPremium, listRare, startCheckout,
} from '../core/net';
import { flushPlayer, loadPlayer, savePlayer } from '../core/save';
import { productThumb } from './product-thumb';
import { buyOrEquip } from './shop-buy';

type Tab = 'vitrine' | 'inventario' | 'saldo';
interface Ctx { say: (t: string) => void; rerender: () => void }

let tab: Tab = 'vitrine';
let open: RareItemDef | null = null;
let catalog: MarketEntry[] | null = null;
let me: MarketMe | null = null;
let detail: { def: string; listings: MarketListing[]; sales: MarketSale[] } | null = null;
let payEnabled: boolean | null = null;
let error = '';
const errorText = (err: unknown): string => (err instanceof Error ? err.message : 'Algo deu errado.');
const productOf = (def: RareItemDef) => PRODUCTS.find((p) => p.id === rareProductId(def))!;

/**
 * O inventário do servidor manda: itens raros da conta ficam liberados para vestir/aplicar; os que
 * foram vendidos saem (e deixam de estar em uso).
 */
export function syncRareOwnership(data: MarketMe): void {
  const p = loadPlayer();
  const have = new Set(data.items.map((i) => i.def));
  let changed = false;
  for (const def of RARE_ITEMS) {
    const pid = rareProductId(def);
    const owned = p.career.owned.includes(pid);
    if (have.has(def.id) && !owned) { p.career.owned.push(pid); changed = true; }
    if (!have.has(def.id) && owned) {
      p.career.owned = p.career.owned.filter((x) => x !== pid);
      if (p.career.equipped[def.slot] === def.value) delete p.career.equipped[def.slot];
      changed = true;
    }
  }
  if (changed) { savePlayer(p); flushPlayer(); }
}

async function load(ctx: Ctx): Promise<void> {
  try {
    [catalog, me] = await Promise.all([fetchMarket(), fetchMarketMe()]);
    syncRareOwnership(me);
    error = '';
  } catch (err) { error = errorText(err); }
  if (payEnabled === null) fetchPremium().then((r) => { payEnabled = r.enabled; ctx.rerender(); }).catch(() => { payEnabled = false; });
  ctx.rerender();
}

async function loadDetail(def: RareItemDef, ctx: Ctx): Promise<void> {
  try { detail = { def: def.id, ...(await fetchMarketItem(def.id)) }; } catch (err) { ctx.say(errorText(err)); }
  ctx.rerender();
}

const rarityBadge = (def: RareItemDef): HTMLElement => {
  const b = h('span', { class: 'mk-rarity', text: RARITIES[def.rarity].label });
  b.style.setProperty('--rar', RARITIES[def.rarity].color);
  return b;
};

/** Gráfico de linha das últimas vendas (SVG simples). */
function priceChart(sales: readonly MarketSale[]): HTMLElement {
  if (sales.length < 2) return h('p', { class: 'mk-muted', text: sales.length ? `Uma venda até agora: ${brl(sales[0]!.priceCents)}.` : 'Ainda não houve vendas deste item.' });
  const W = 300, H = 70;
  const prices = sales.map((s) => s.priceCents);
  const min = Math.min(...prices), max = Math.max(...prices);
  const pts = prices.map((v, i) => `${(i / (prices.length - 1)) * W},${H - 6 - ((v - min) / Math.max(1, max - min)) * (H - 12)}`).join(' ');
  const svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="mk-chart-svg" role="img" aria-label="Preço das últimas vendas">
    <polyline points="0,${H} ${pts} ${W},${H}" fill="#7c5cff33" stroke="none"/><polyline points="${pts}" fill="none" stroke="#a48bff" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
  const box = h('div', { class: 'mk-chart' });
  box.innerHTML = svg;
  box.append(h('div', { class: 'mk-chart-legend' }, h('span', { text: `Mín. ${brl(min)}` }), h('span', { text: `Últ. ${brl(prices[prices.length - 1]!)}` }), h('span', { text: `Máx. ${brl(max)}` })));
  return box;
}

export function renderMarket(main: HTMLElement, ctx: Ctx): void {
  if (!catalog && !error) void load(ctx);
  const tabs = h('div', { class: 'dest-tabs pc-tabs', role: 'tablist' }, ...([
    ['vitrine', 'Mercado'], ['inventario', 'Meu inventário'], ['saldo', 'Saldo RockVita'],
  ] as const).map(([id, label]) => {
    const b = h('button', { type: 'button', role: 'tab', class: 'dest-tab', 'aria-selected': String(tab === id && !open), text: label });
    b.onclick = () => { tab = id; open = null; ctx.rerender(); void load(ctx); };
    return b;
  }));
  const wallet = h('div', { class: 'mk-wallet' }, h('small', { text: 'Saldo RockVita' }), h('strong', { text: me ? brl(me.walletCents) : '…' }));
  const head = h('div', { class: 'mk-head' }, tabs, wallet);
  if (error) { main.replaceChildren(head, h('p', { class: 'pc-intro', text: error })); return; }
  if (!catalog || !me) { main.replaceChildren(head, h('p', { class: 'pc-intro', text: 'Abrindo o mercado…' })); return; }
  const body = open ? itemPage(open, ctx) : tab === 'inventario' ? inventory(ctx) : tab === 'saldo' ? walletPage(ctx) : storefront(ctx);
  main.replaceChildren(head, body);
}

function storefront(ctx: Ctx): HTMLElement {
  const cards = RARE_ITEMS.map((def) => {
    const e = catalog!.find((c) => c.def === def.id)!;
    const b = h('button', { type: 'button', class: 'mk-card' },
      productThumb(productOf(def)),
      h('strong', { text: def.name }), rarityBadge(def),
      h('span', { class: 'mk-price', text: e.lowestCents !== null ? `a partir de ${brl(e.lowestCents)}` : 'Sem ofertas' }),
      h('small', { text: `${e.listings} à venda · ${e.minted}/${def.supply} existem${e.lastSaleCents !== null ? ` · últ. ${brl(e.lastSaleCents)}` : ''}` }));
    b.style.setProperty('--rar', RARITIES[def.rarity].color);
    b.onclick = () => { open = def; detail = null; ctx.rerender(); void loadDetail(def, ctx); };
    return b;
  });
  return h('div', {},
    h('p', { class: 'pc-intro', text: 'Itens raros, numerados e com tiragem limitada, comprados e vendidos entre jogadores. Só aparência: não dão vantagem no jogo.' }),
    h('div', { class: 'mk-grid' }, ...cards));
}

function itemPage(def: RareItemDef, ctx: Ctx): HTMLElement {
  const back = h('button', { type: 'button', class: 'pc-wbtn', text: '← Voltar ao mercado' });
  back.onclick = () => { open = null; ctx.rerender(); };
  const e = catalog!.find((c) => c.def === def.id)!;
  const rows = !detail || detail.def !== def.id ? [h('li', { class: 'mk-muted', text: 'Carregando ofertas…' })]
    : detail.listings.length ? detail.listings.map((l) => {
      const b = h('button', { type: 'button', class: 'room-info-confirm', text: l.mine ? 'Seu anúncio' : `Comprar · ${brl(l.priceCents)}` });
      b.disabled = Boolean(l.mine) || (me?.walletCents ?? 0) < l.priceCents;
      b.onclick = async () => {
        if (!window.confirm(`Comprar ${def.name} #${l.serial} por ${brl(l.priceCents)} do seu Saldo RockVita?`)) return;
        b.disabled = true;
        try {
          await buyListing(l.id);
          sfx('cash');
          ctx.say(`${def.name} #${l.serial} é seu! Já pode usar pelo inventário.`);
          await load(ctx); await loadDetail(def, ctx);
        } catch (err) { ctx.say(errorText(err)); sfx('error'); b.disabled = false; }
      };
      return h('li', { class: 'wallet-gig' }, h('div', { class: 'wallet-gig-text' }, h('strong', { text: `#${l.serial} · ${brl(l.priceCents)}` }), h('small', { text: `Vendedor: ${l.mine ? 'você' : l.seller}` })), b);
    }) : [h('li', { class: 'mk-muted', text: 'Ninguém está vendendo este item agora.' })];
  const thumb = productThumb(productOf(def));
  thumb.classList.add('big');
  return h('div', { class: 'mk-item' },
    back,
    h('div', { class: 'mk-item-head' }, thumb,
      h('div', { class: 'mk-item-text' }, h('strong', { text: def.name }), rarityBadge(def), h('p', { text: def.about }),
        h('small', { text: `${e.minted} de ${def.supply} já existem · aparece ${def.slot === 'outer' ? 'na jaqueta do personagem' : def.slot === 'parede' ? 'na parede do quarto' : 'no piso do quarto'}` }))),
    h('h3', { text: 'Preço das últimas vendas' }),
    detail && detail.def === def.id ? priceChart(detail.sales) : h('p', { class: 'mk-muted', text: '…' }),
    h('h3', { text: 'À venda agora' }),
    h('ul', { class: 'wallet-gigs' }, ...rows),
    (me?.walletCents ?? 0) === 0 ? h('p', { class: 'mk-muted', text: 'Coloque saldo na aba Saldo RockVita para comprar.' }) : '');
}

function inventory(ctx: Ctx): HTMLElement {
  const drop = h('div', { class: 'mk-drop' });
  if (me!.canDrop) {
    const b = h('button', { type: 'button', class: 'room-info-confirm', text: '🎁 Pegar o drop da semana' });
    b.onclick = async () => {
      b.disabled = true;
      try {
        const r = await claimWeeklyDrop();
        const def = r.item ? rareItem(r.item.def) : undefined;
        if (def) { sfx('sparkle'); ctx.say(`Você ganhou: ${def.name} #${r.item!.serial} (${RARITIES[def.rarity].label})!`); }
        else ctx.say('Todos os itens raros já foram distribuídos. Compre no mercado!');
        await load(ctx);
      } catch (err) { ctx.say(errorText(err)); b.disabled = false; }
    };
    drop.append(h('span', { text: 'Um item raro grátis por semana, só por jogar.' }), b);
  } else {
    const p = loadPlayer();
    drop.append(h('span', { text: me!.nextDropAt && me!.nextDropAt > Date.now()
      ? `Próximo drop grátis em ${Math.ceil((me!.nextDropAt - Date.now()) / 86_400_000)} dia(s). Subir ao palco num show também pode render um raro.`
      : `O drop semanal grátis libera no nível ${MARKET.dropMinLevel} (você está no ${p.nivel}).` }));
  }
  const items = me!.items.length ? me!.items.map((it) => {
    const def = rareItem(it.def)!;
    const product = productOf(def);
    const p = loadPlayer();
    const inUse = p.career.equipped[product.slot] === product.value;
    const use = h('button', { type: 'button', text: inUse ? 'Em uso' : 'Usar' });
    use.disabled = inUse;
    use.onclick = () => { ctx.say(buyOrEquip(product)); ctx.rerender(); };
    const sell = h('div', { class: 'mk-sell' });
    if (it.listed) {
      const c = h('button', { type: 'button', text: 'Cancelar venda' });
      c.onclick = async () => { try { await cancelListing(it.listed!); ctx.say('Anúncio cancelado.'); await load(ctx); } catch (err) { ctx.say(errorText(err)); } };
      const mine = me!.listings.find((l) => l.id === it.listed);
      sell.append(h('span', { class: 'pc-badge hot', text: mine ? `À venda · ${brl(mine.priceCents)}` : 'À venda' }), c);
    } else {
      const price = h('input', { type: 'number', min: MARKET.minCents / 100, max: MARKET.maxCents / 100, step: 0.5, placeholder: 'R$', 'aria-label': `Preço de venda de ${def.name}` });
      const gets = h('small', { class: 'mk-muted', text: `Taxa ${MARKET.fee * 100}%` });
      price.oninput = () => { const c = Math.round(Number(price.value) * 100); gets.textContent = c > 0 ? `Você recebe ${brl(sellerGets(c))}` : `Taxa ${MARKET.fee * 100}%`; };
      const b = h('button', { type: 'button', class: 'room-info-confirm', text: 'Vender' });
      b.onclick = async () => {
        const cents = Math.round(Number(price.value) * 100);
        b.disabled = true;
        try { await listRare(it.id, cents); ctx.say(`${def.name} #${it.serial} anunciado por ${brl(cents)}.`); await load(ctx); }
        catch (err) { ctx.say(errorText(err)); b.disabled = false; }
      };
      sell.append(price, b, gets);
    }
    return h('li', { class: 'wallet-gig mk-inv' }, productThumb(product),
      h('div', { class: 'wallet-gig-text' }, h('strong', { text: `${def.name} #${it.serial}` }), rarityBadge(def)), use, sell);
  }) : [h('li', { class: 'mk-muted', text: 'Seu inventário de raros está vazio. Pegue o drop da semana ou compre no mercado.' })];
  return h('div', {}, drop, h('h3', { text: 'Seus itens raros' }), h('ul', { class: 'wallet-gigs' }, ...items));
}

function walletPage(ctx: Ctx): HTMLElement {
  const packs = WALLET_PACKS.map((pk) => {
    const b = h('button', { type: 'button', class: 'premium-pack' + (pk.tag ? ' featured' : '') },
      pk.tag ? h('span', { class: 'premium-tag', text: pk.tag }) : '',
      h('span', { class: 'premium-coins', text: brl(pk.cents) }), h('span', { class: 'premium-name', text: 'de saldo' }));
    b.disabled = payEnabled !== true;
    b.onclick = async () => {
      b.disabled = true;
      ctx.say('Abrindo o pagamento seguro…');
      try { flushPlayer(); const { url } = await startCheckout(pk.id); location.href = url; }
      catch (err) { ctx.say(errorText(err)); b.disabled = false; }
    };
    return b;
  });
  const hist = me!.history.length ? me!.history.map((t) => h('li', { class: t.delta > 0 ? 'in' : 'out' },
    h('span', { text: t.reason }), h('strong', { text: `${t.delta > 0 ? '+' : '−'}${brl(Math.abs(t.delta))}` }))) : [h('li', { class: 'mk-muted', text: 'Nenhuma movimentação ainda.' })];
  return h('div', {},
    h('div', { class: 'wallet-balance special' }, h('span', { text: 'Saldo RockVita' }), h('strong', { text: brl(me!.walletCents) })),
    h('h3', { text: 'Colocar saldo' }),
    h('div', { class: 'premium-packs' }, ...packs),
    h('p', { class: 'mk-legal', text: 'O Saldo RockVita é usado para comprar itens no Mercado. Como na Steam, ele não pode ser sacado nem transferido para fora do jogo; o que você ganha vendendo volta como saldo. Pagamento seguro pelo Stripe. Menores de idade só com autorização dos responsáveis.' }),
    h('p', { class: 'store-legal' }, 'Ao comprar, você aceita os ', h('a', { href: '/termos.html', target: '_blank', rel: 'noopener', text: 'Termos de uso' }), ' (inclui o direito de arrependimento em 7 dias) e a ', h('a', { href: '/privacidade.html', target: '_blank', rel: 'noopener', text: 'Política de privacidade' }), '.'),
    h('h3', { text: 'Extrato' }),
    h('ul', { class: 'mk-history' }, ...hist));
}
