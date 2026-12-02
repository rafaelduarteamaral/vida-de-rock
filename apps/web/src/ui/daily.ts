// Prêmio diário (abre sozinho na primeira entrada do dia no quarto, na cidade ou num lugar) e conquistas
// (conferidas sempre que o progresso muda; as novas pagam o prêmio e aparecem num aviso).
import { ACHIEVEMENTS, DAILY_REWARDS, checkAchievements, claimDaily, dailyStatus, grantXp } from '@vida-musical/shared';
import { h } from '../core/dom';
import { serverNow } from '../core/net';
import { PLAYER_CHANGED, loadPlayer, savePlayer } from '../core/save';
import type { SceneName } from '../core/scene';
import { toast } from './inbox';
import { askNotifications, notificationsAsked } from './notify';

const money = new Intl.NumberFormat('pt-BR');
let dialog: HTMLDialogElement | null = null;
let shownFor = '';

/** Abre a janela do prêmio diário (também pelo perfil). */
export function openDaily(): void {
  if (dialog?.open) return;
  const p = loadPlayer();
  const st = dailyStatus(p, serverNow());
  const title = h('h2', { id: 'daily-title', text: 'Prêmio do dia' });
  const sub = h('p', { class: 'daily-sub', text: st.claimed
    ? `Você já pegou o prêmio de hoje. Sequência: ${st.seq} ${st.seq === 1 ? 'dia' : 'dias'}. Volte amanhã!`
    : st.seq > 1 ? `Você está há ${st.seq} dias seguidos no RockVita! Não perca a sequência.` : 'Volte todo dia: o prêmio cresce a cada dia seguido. Faltou um dia, a sequência recomeça.' });
  const tiles = h('ol', { class: 'daily-tiles' }, ...DAILY_REWARDS.map((r, i) => {
    const state = i < st.index || (st.claimed && i === st.index) ? 'got' : i === st.index ? 'today' : '';
    return h('li', { class: `daily-tile ${state}` },
      h('small', { text: `Dia ${i + 1}` }),
      h('strong', { text: `$ ${money.format(r.dinheiro)}` }),
      h('span', { text: `+${r.xp} XP${r.especial ? ` · ✦ ${r.especial}` : ''}` }),
      state === 'got' ? h('em', { text: '✓' }) : '');
  }));
  const status = h('p', { class: 'notice', role: 'status', 'aria-live': 'polite' });
  const claim = h('button', { type: 'button', class: 'room-info-confirm', text: st.claimed ? 'Já resgatado ✓' : 'Pegar prêmio' });
  claim.disabled = st.claimed;
  const close = h('button', { type: 'button', text: 'Fechar' });
  const extra: HTMLElement[] = [];
  if (!notificationsAsked() && 'Notification' in window) {
    const notif = h('button', { type: 'button', class: 'daily-notif', text: '🔔 Me avisar quando a energia encher ou um amigo fizer show' });
    notif.onclick = async () => { notif.disabled = true; notif.textContent = (await askNotifications()) ? '🔔 Avisos ligados!' : 'Avisos não liberados no navegador.'; };
    extra.push(notif);
  }
  dialog = h('dialog', { class: 'room-info daily-panel', 'aria-labelledby': title.id }, title, sub, tiles, ...extra, status,
    h('div', { class: 'room-info-actions' }, close, claim));
  claim.onclick = () => {
    const player = loadPlayer();
    const r = claimDaily(player, serverNow(), grantXp);
    if (typeof r === 'string') { status.textContent = r; return; }
    savePlayer(player);
    claim.disabled = true;
    claim.textContent = 'Resgatado ✓';
    status.textContent = `Dia ${r.seq}: +$ ${money.format(r.reward.dinheiro)} e +${r.reward.xp} XP${r.reward.especial ? ` e ✦ ${r.reward.especial}` : ''}!`;
    tiles.children[(r.seq - 1) % 7]?.classList.replace('today', 'got');
  };
  close.onclick = () => dialog?.close();
  dialog.onclose = () => { dialog?.remove(); dialog = null; };
  document.body.append(dialog);
  dialog.showModal();
  (st.claimed ? close : claim).focus();
}

/** Primeira entrada do dia numa cena de jogo: oferece o prêmio (uma vez por dia por aparelho). */
export function dailySceneChanged(scene: SceneName): void {
  if (scene !== 'room' && scene !== 'city' && scene !== 'place' && scene !== 'shop') return;
  window.setTimeout(() => {
    const p = loadPlayer();
    const now = serverNow();
    const st = dailyStatus(p, now);
    const key = new Date(now).toISOString().slice(0, 10);
    // O tutorial vem antes: quem acabou de chegar não recebe duas janelas de uma vez.
    if (st.claimed || shownFor === key || !p.tutorial.fim || document.querySelector('dialog[open]')) return;
    shownFor = key;
    openDaily();
  }, 1800);
}

// ---------------------------------------------------------------- conquistas

let checking = false;
addEventListener(PLAYER_CHANGED, () => {
  if (checking) return;
  checking = true;
  try {
    const p = loadPlayer();
    const first = !p.extras.iniciado;
    const fresh = checkAchievements(p, serverNow());
    if (first || fresh.length) savePlayer(p);
    if (first) {
      if (fresh.length) toast(`🏆 ${fresh.length} ${fresh.length === 1 ? 'conquista registrada' : 'conquistas registradas'} no seu perfil!`);
    } else {
      for (const a of fresh) {
        const r = a.def.reward;
        toast(`🏆 Conquista: ${a.def.name}! ${r.dinheiro ? `+$ ${money.format(r.dinheiro)}` : ''}${r.especial ? ` · ✦ ${r.especial}` : ''}`);
      }
    }
  } finally {
    checking = false;
  }
});

export const achievementCount = (): [number, number] => [Object.keys(loadPlayer().extras.conquistas).length, ACHIEVEMENTS.length];
