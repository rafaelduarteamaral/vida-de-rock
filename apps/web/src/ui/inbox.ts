// Caixa de entrada: créditos que outros jogadores geraram para você (bilheteria dos seus shows,
// inspiração de shows que você assistiu, reembolsos). Conferida ao entrar no jogo e a cada minuto.
import { STAT_MAX, grantXp, type EarningsClaim } from '@vida-musical/shared';
import { h } from '../core/dom';
import { activeCharacterId, claimEarnings } from '../core/net';
import { flushPlayer, loadPlayer, savePlayer } from '../core/save';

const recent: { at: number; text: string }[] = [];
/** Últimos avisos (para a tela inicial do computador). */
export const inboxMessages = (): readonly { at: number; text: string }[] => recent;

const stack = h('div', { class: 'toast-stack', role: 'status', 'aria-live': 'polite' });
document.body.append(stack);

/** Aviso que aparece no topo da tela por alguns segundos. */
export function toast(text: string): void {
  const el = h('div', { class: 'toast', text });
  stack.append(el);
  window.setTimeout(() => el.classList.add('out'), 5200);
  window.setTimeout(() => el.remove(), 5700);
  while (stack.childElementCount > 4) stack.firstElementChild?.remove();
}

let busy = false;
export async function claimInbox(): Promise<EarningsClaim | null> {
  if (busy || !activeCharacterId()) return null;
  busy = true;
  try {
    const c = await claimEarnings();
    if (!c.messages.length) return c;
    const p = loadPlayer();
    p.dinheiro += c.dinheiro;
    p.especial += c.especial;
    for (const stat of ['fama', 'criatividade', 'carisma'] as const) p.stats[stat] = Math.min(STAT_MAX, p.stats[stat] + c[stat]);
    grantXp(p, c.xp ?? 0);
    savePlayer(p);
    flushPlayer();
    const now = Date.now();
    for (const m of c.messages) recent.unshift({ at: now, text: m });
    recent.splice(20);
    c.messages.slice(-3).forEach(toast);
    if (c.messages.length > 3) toast(`E mais ${c.messages.length - 3} novidades no computador.`);
    return c;
  } catch {
    return null;
  } finally {
    busy = false;
  }
}

window.setInterval(() => { if (!document.hidden) void claimInbox(); }, 60_000);
