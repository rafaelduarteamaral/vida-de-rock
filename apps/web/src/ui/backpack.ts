// Mochila do personagem: fica sempre na tela (no quarto, na cidade e nos lugares). Dentro dela estão
// o celular (o RockOS, para usar de qualquer lugar), a carteira, as bebidas, as missões e a Loja ✦.
// Atalho: tecla B.
import { DRINKS, missionComplete, pendingStream, syncMissions } from '@vida-musical/shared';
import { sfx } from '../audio/sfx';
import { h } from '../core/dom';
import { activeCharacterId, serverNow } from '../core/net';
import { PLAYER_CHANGED, loadPlayer } from '../core/save';
import type { SceneName } from '../core/scene';
import { openComputer } from './computer';
import { openEnergyPanel } from './energy';
import { openMissions } from './missions';
import { boundGame } from './shop-buy';
import { openSpecialShop, openWallet } from './wallet';

const money = new Intl.NumberFormat('pt-BR');
const PLAYING: readonly SceneName[] = ['room', 'visit', 'city', 'place', 'shop'];

const badge = h('span', { class: 'bag-badge', hidden: true });
const button = h('button', { type: 'button', class: 'bag-toggle', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-label': 'Abrir a mochila (B)', title: 'Mochila (B)' },
  h('span', { class: 'bag-emoji', 'aria-hidden': true, text: '🎒' }), badge);
const grid = h('div', { class: 'bag-grid' });
const panel = h('div', { class: 'bag-panel', role: 'dialog', 'aria-label': 'Mochila', hidden: true },
  h('div', { class: 'bag-head' }, h('strong', { text: 'Mochila' }), h('small', { text: 'Sempre com você' })), grid);
const dock = h('div', { class: 'bag-dock', hidden: true }, panel, button);
document.body.append(dock);

interface Item { icon: string; label: string; info: string; alert?: boolean; run: () => void }

function items(): Item[] {
  const p = loadPlayer();
  const now = serverNow();
  const game = boundGame();
  const drinks = DRINKS.reduce((n, d) => n + (p.bebidas[d.id] ?? 0), 0);
  const m = syncMissions(p, now);
  const ready = m.ids.filter((id) => missionComplete(m, id) && !m.resgatadas.includes(id)).length;
  const stream = pendingStream(p, now).money;
  return [
    { icon: '📱', label: 'Celular', info: 'RockOS no bolso', run: () => { if (game) openComputer(game, 'inicio', { phone: true }); } },
    { icon: '👛', label: 'Carteira', info: stream >= 1 ? `$ ${money.format(Math.floor(p.dinheiro))} · +$ ${stream} pra coletar` : `$ ${money.format(Math.floor(p.dinheiro))}`, alert: stream >= 40, run: openWallet },
    { icon: '🥤', label: 'Bebidas', info: drinks ? `${drinks} na mochila` : 'Nenhuma ainda', run: openEnergyPanel },
    { icon: '🎯', label: 'Missões', info: ready ? `${ready} pronta(s) para resgatar` : `${m.resgatadas.length} de ${m.ids.length} resgatadas`, alert: ready > 0, run: openMissions },
    { icon: '💎', label: 'Loja ✦', info: `✦ ${money.format(p.especial)}`, run: () => openSpecialShop() },
  ];
}

function render(): void {
  const list = items();
  grid.replaceChildren(...list.map((it) => {
    const b = h('button', { type: 'button', class: 'bag-item' + (it.alert ? ' alert' : '') },
      h('span', { class: 'bag-item-icon', 'aria-hidden': true, text: it.icon }),
      h('span', { class: 'bag-item-text' }, h('strong', { text: it.label }), h('small', { text: it.info })));
    b.onclick = () => { toggle(false); it.run(); };
    return b;
  }));
  // Bolinha no botão quando tem algo esperando (missão pronta, streaming acumulado).
  const pending = list.filter((it) => it.alert).length;
  badge.hidden = !pending;
  badge.textContent = String(pending);
}

function toggle(open = Boolean(panel.hidden)): void {
  if (open) render();
  panel.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  button.classList.toggle('open', open);
  // A dica do Roadie sai da frente enquanto a mochila está aberta.
  if (open) document.querySelector<HTMLButtonElement>('.tip:not([hidden]) .tip-close')?.click();
  if (open) { sfx('open'); grid.querySelector<HTMLButtonElement>('.bag-item')?.focus({ preventScroll: true }); }
}

button.onclick = () => toggle();
document.addEventListener('pointerdown', (e) => {
  if (!panel.hidden && !(e.target as Element).closest('.bag-dock')) toggle(false);
});
document.addEventListener('keydown', (e) => {
  if (dock.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  if ((e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable]')) return;
  if (document.querySelector('dialog[open]')) return;
  if (e.key === 'Escape' && !panel.hidden) { toggle(false); button.focus(); return; }
  if (e.key.toLowerCase() === 'b' && !e.repeat) { e.preventDefault(); toggle(); }
});
addEventListener(PLAYER_CHANGED, () => { if (!dock.hidden) render(); });

/** A mochila só aparece com um personagem em jogo (não nos menus). */
export function backpackSceneChanged(scene: SceneName): void {
  dock.hidden = !(activeCharacterId() && PLAYING.includes(scene));
  if (dock.hidden) toggle(false);
  else render();
}
