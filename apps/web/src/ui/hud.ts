import { BAR_STATS, CURRENCY_DEFS, ENERGY, STAT_DEFS, STAT_MAX, secondsToRecharge, xpForNextLevel, type BarStat, type PlayerState } from '@vida-musical/shared';
import { h } from '../core/dom';

const fmt = new Intl.NumberFormat('pt-BR');

const OUTLINE = '#3a1c28';
const svg = (body: string): string =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" stroke="${OUTLINE}" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;
const STAR = '12,1.5 15.1,8.3 22.5,9.1 17,14.1 18.6,21.5 12,17.7 5.4,21.5 7,14.1 1.5,9.1 8.9,8.3';

/** Ícones do HUD, desenhados em SVG com o mesmo contorno escuro das barras. */
const ICONS: Record<BarStat | 'dinheiro' | 'especial', string> = {
  xp: svg(`<polygon points="${STAR}" fill="#2a9df4"/><polygon points="12,4.6 13.9,8.9 9.2,9.6" fill="#8fd4ff" stroke="none"/>`
    + '<path d="m5.2 10.4 2.5-.3" stroke="#bdeaff" stroke-width=".9"/>'),
  energia: svg('<polygon points="14.5,1.5 4,13.6 10.6,13.6 8.6,22.5 20,9.6 13.2,9.6" fill="#ffd21f"/>'
    + '<polygon points="13,4.6 7.4,11.6 10.4,11.6" fill="#fff38a" stroke="none"/>'),
  criatividade: svg('<path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z" fill="#ffd95a"/>'
    + '<rect x="8.6" y="17" width="6.8" height="4.6" rx="1.2" fill="#c9bfc8"/><path d="M8.8 19.3h6.4" fill="none"/>'
    + '<path d="M9 7.5a3.6 3.6 0 0 1 2.6-2.3" fill="none" stroke="#fff6c2" stroke-width="1.5"/>'),
  fama: svg(`<polygon points="${STAR}" fill="#a35cf0"/><polygon points="12,4.6 13.9,8.9 9.2,9.6" fill="#d3aaff" stroke="none"/>`),
  carisma: svg('<path d="M12 21.5C4.5 15.8 1.8 12.3 1.8 8.3A5.3 5.3 0 0 1 12 6.2a5.3 5.3 0 0 1 10.2 2.1c0 4-2.7 7.5-10.2 13.2z" fill="#ff4fa3"/>'
    + '<path d="M5.2 8.2a2.6 2.6 0 0 1 2.4-2.5" fill="none" stroke="#ffb0d6" stroke-width="1.6"/>'),
  dinheiro: svg('<rect x="2" y="8.5" width="20" height="11" rx="1.6" fill="#3f9a32" transform="rotate(-14 12 14)"/>'
    + '<rect x="2" y="6" width="20" height="11" rx="1.6" fill="#5fc447" transform="rotate(-14 12 11.5)"/>'
    + '<circle cx="12" cy="11.5" r="2.8" fill="#c8f2a0" transform="rotate(-14 12 11.5)"/>'),
  especial: svg('<circle cx="12" cy="12" r="10" fill="#ffc928"/><circle cx="12" cy="12" r="6.8" fill="#ffe27a" stroke="#c98a12" stroke-width="1.2"/>'
    + '<polygon points="12,7.2 13.5,10.4 17,10.8 14.4,13.2 15.1,16.6 12,14.9 8.9,16.6 9.6,13.2 7,10.8 10.5,10.4" fill="#f5a623" stroke="#b9770e" stroke-width=".8"/>'),
};

function icon(name: keyof typeof ICONS, cls = 'hud-icon'): HTMLElement {
  const el = h('span', { class: cls });
  el.innerHTML = ICONS[name];
  return el;
}

function bar(stat: BarStat, value: number, max: number): HTMLElement {
  const def = STAT_DEFS[stat];
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  const track = h('div', {
    class: 'hud-track', role: 'progressbar', 'aria-label': def.label,
    'aria-valuenow': value, 'aria-valuemin': 0, 'aria-valuemax': max,
  }, h('div', { class: 'hud-fill' }));
  track.style.setProperty('--p', `${pct}%`);
  return track;
}

/** "+5 em 04:32" embaixo da energia; o relógio de core/save atualiza a cada segundo. */
function energyTimer(player: PlayerState): HTMLElement {
  const left = secondsToRecharge(player);
  const text = left === null ? '' : `+${ENERGY.regenAmount} em ${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
  return h('span', { class: 'hud-energy-timer', hidden: !text, text });
}

/** HUD superior: retrato, nível com XP, quatro atributos e os dois saldos. */
export function createHud(portraitUrl: string | null, player: PlayerState): HTMLElement {
  const portrait = h('div', { class: 'hud-portrait' });
  if (portraitUrl) portrait.append(h('img', { src: portraitUrl, alt: 'Retrato do personagem' }));
  const hud = h('div', { class: 'hud' }, portrait);

  for (const stat of BAR_STATS) {
    const def = STAT_DEFS[stat];
    const value = player.stats[stat];
    const max = stat === 'xp' ? xpForNextLevel(player.nivel) : STAT_MAX;
    const amount = `${fmt.format(value)} / ${fmt.format(max)}`;
    const head = stat === 'xp'
      ? h('div', { class: 'hud-head' }, h('span', { class: 'hud-level', text: `Nv. ${player.nivel}` }), h('span', { text: `${amount} XP` }))
      : h('div', { class: 'hud-head' }, h('span', { text: amount }));
    // A energia abre o painel de energia (recarga, sono e bebidas da mochila).
    const energy = stat === 'energia';
    const el = h('div', {
      class: `hud-stat hud-${stat}`,
      title: energy ? 'Energia · clique para ver a recarga e as bebidas da mochila' : def.label,
      role: energy ? 'button' : undefined, tabindex: energy ? 0 : undefined,
      'aria-label': energy ? `Energia ${amount}. Abrir painel de energia` : undefined,
    }, icon(stat), h('div', { class: 'hud-body' }, head, bar(stat, value, max), energy ? energyTimer(player) : ''));
    el.style.setProperty('--color', def.color);
    el.style.setProperty('--light', def.light);
    hud.append(el);
  }

  const cash = h('div', { class: 'hud-cash' });
  for (const key of ['dinheiro', 'especial'] as const) {
    const def = CURRENCY_DEFS[key];
    const text = key === 'dinheiro' ? `$ ${fmt.format(player[key])}` : fmt.format(player[key]);
    // Dinheiro abre a carteira (streaming e bicos); ✦ abre a loja de moeda especial.
    const el = h('div', {
      class: `hud-money hud-${key}`, role: 'button', tabindex: 0,
      title: key === 'dinheiro' ? 'Carteira · streaming e bicos' : 'Loja ✦',
      'aria-label': key === 'dinheiro' ? `Dinheiro ${text}. Abrir carteira` : `Moeda especial ${text}. Abrir loja ✦`,
    }, icon(key), h('span', { text }));
    el.style.setProperty('--color', def.color);
    el.style.setProperty('--light', def.light);
    cash.append(el);
  }
  hud.append(cash);
  showDeltas(player);
  return hud;
}

// ---------------------------------------------------------------- ganhos e perdas no HUD

type Tracked = BarStat | 'dinheiro' | 'especial';
interface Snap { owner: PlayerState; nivel: number; values: Record<Tracked, number> }
let last: Snap | null = null;
/** Mudanças pequenas acumuladas (ex.: orbe a orbe) até virar um número inteiro para mostrar. */
const pending: Partial<Record<Tracked, number>> = {};

const snapshot = (p: PlayerState): Snap => ({
  owner: p, nivel: p.nivel,
  values: { ...p.stats, dinheiro: p.dinheiro, especial: p.especial },
});

/**
 * Compara com o HUD anterior e solta um "+3" (verde) ou "−1" (vermelho) saindo da barra que mudou.
 * Na troca de personagem só guarda; no nível novo o XP volta a zero, então ele não aparece.
 */
function showDeltas(player: PlayerState): void {
  const now = snapshot(player);
  const before = last;
  last = now;
  if (!before || before.owner !== player) return;
  for (const key of Object.keys(now.values) as Tracked[]) {
    if (key === 'xp' && now.nivel !== before.nivel) continue;
    const d = (pending[key] ?? 0) + now.values[key] - before.values[key];
    if (Math.abs(d) < 1) { pending[key] = d; continue; }
    pending[key] = 0;
    const shown = Math.trunc(d);
    requestAnimationFrame(() => popAt(key, shown));
  }
}

function popAt(key: Tracked, d: number): void {
  const target = document.querySelector<HTMLElement>(`.hud .hud-${key}`);
  if (!target) return;
  const r = target.getBoundingClientRect();
  const label = key === 'dinheiro' ? `$ ${fmt.format(Math.abs(d))}` : key === 'especial' ? `✦ ${fmt.format(Math.abs(d))}` : key === 'xp' ? `${fmt.format(Math.abs(d))} XP` : fmt.format(Math.abs(d));
  const el = h('span', { class: `hud-pop ${d > 0 ? 'up' : 'down'}`, 'aria-hidden': true, text: `${d > 0 ? '+' : '−'}${label}` });
  el.style.left = `${r.left + r.width * 0.55}px`;
  el.style.top = `${r.top + r.height * 0.9}px`;
  document.body.append(el);
  window.setTimeout(() => el.remove(), 1600);
}
