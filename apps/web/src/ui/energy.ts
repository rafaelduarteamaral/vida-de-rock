import { DRINKS, ENERGY, STAT_MAX, drink, isNight, secondsToRecharge, sleepRate } from '@vida-musical/shared';
import { gameHour } from '../core/daylight';
import { h } from '../core/dom';
import { PLAYER_CHANGED, loadPlayer, savePlayer } from '../core/save';
import { drinkIcon } from './drink-art';

// Painel de energia: abre ao clicar na barra de energia do HUD, em qualquer cena. Mostra a recarga,
// quanto o sono recupera agora e as bebidas da mochila para tomar na hora.

let dialog: HTMLDialogElement | null = null;
let timer = 0;

const mmss = (s: number): string => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

function render(body: HTMLElement, status: HTMLElement): void {
  const player = loadPlayer();
  const energy = Math.floor(player.stats.energia);
  const left = secondsToRecharge(player);
  const hour = gameHour();
  const meter = h('div', { class: 'energy-meter', role: 'meter', 'aria-valuenow': energy, 'aria-valuemin': 0, 'aria-valuemax': STAT_MAX, 'aria-label': 'Energia' },
    h('div', { class: 'energy-fill' }));
  meter.style.setProperty('--p', `${(energy / STAT_MAX) * 100}%`);
  const lines = h('ul', { class: 'energy-facts' },
    h('li', {}, h('strong', { text: 'Recarga: ' }), left === null ? 'energia cheia' : `+${ENERGY.regenAmount} em ${mmss(left)} (só com o jogo aberto)`),
    h('li', {}, h('strong', { text: 'Dormir: ' }), `+${sleepRate(hour) * 60} por hora agora` + (isNight(hour) ? ' · é noite, rende o dobro' : ' · à noite (22h–6h) rende o dobro')),
    h('li', {}, h('strong', { text: 'Praticar: ' }), `gasta 1 a cada ${ENERGY.practiceCostEverySec} s (${Math.round(3600 / ENERGY.practiceCostEverySec)} por hora) · shows gastam mais`),
  );
  const bag = h('div', { class: 'energy-bag' });
  const owned = DRINKS.filter((d) => player.bebidas[d.id] > 0);
  if (!owned.length) bag.append(h('p', { class: 'energy-empty', text: 'Mochila sem bebidas. Passe numa lanchonete da cidade para comprar café, açaí ou o Energético RockVita.' }));
  for (const d of owned) {
    const extra = d.extra ? ` · +${d.extra.value} ${d.extra.stat}` : '';
    const b = h('button', { type: 'button', class: 'room-info-confirm', text: 'Beber' });
    b.onclick = () => {
      const error = drink(player, d.id);
      if (error) { status.textContent = error; return; }
      savePlayer(player);
      status.textContent = `${d.name}: +${d.energia} de energia${extra}.`;
      render(body, status);
    };
    bag.append(h('div', { class: 'energy-drink' }, drinkIcon(d.id),
      h('div', { class: 'energy-drink-text' }, h('strong', { text: `${d.name} ×${player.bebidas[d.id]}` }), h('small', { text: `+${d.energia} de energia${extra}` })), b));
  }
  body.replaceChildren(
    h('div', { class: 'energy-top' }, h('span', { class: 'energy-number', text: `${energy}` }), h('span', { text: ` / ${STAT_MAX}` })),
    meter, lines, h('h3', { text: 'Mochila' }), bag,
  );
}

export function openEnergyPanel(): void {
  if (dialog?.open) return;
  const title = h('h2', { id: 'energy-title', text: 'Energia' });
  const body = h('div', { class: 'energy-body' });
  const status = h('p', { class: 'notice', role: 'status', 'aria-live': 'polite' });
  const close = h('button', { type: 'button', text: 'Fechar' });
  dialog = h('dialog', { class: 'room-info energy-panel', 'aria-labelledby': title.id }, title, body, status, h('div', { class: 'room-info-actions' }, close));
  close.onclick = () => dialog?.close();
  const refresh = (): void => render(body, status);
  dialog.onclose = () => { clearInterval(timer); removeEventListener(PLAYER_CHANGED, refresh); dialog?.remove(); dialog = null; };
  addEventListener(PLAYER_CHANGED, refresh);
  timer = window.setInterval(refresh, 1000);
  document.body.append(dialog);
  refresh();
  dialog.showModal();
  close.focus();
}

// Clique (ou Enter) na barra de energia de qualquer HUD abre o painel.
document.addEventListener('click', (e) => {
  if ((e.target as Element | null)?.closest?.('.hud-energia')) openEnergyPanel();
});
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && (e.target as Element | null)?.closest?.('.hud-energia')) { e.preventDefault(); openEnergyPanel(); }
});
