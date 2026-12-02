import { PLACE_KIND_LABEL, SIDE_QUESTS, questStatus,

  MISSION_BONUS, claimMission, claimMissionBonus, missionById, missionComplete, msToNextMissionDay, syncMissions, type MissionDef,
} from '@vida-musical/shared';
import { h } from '../core/dom';
import { PLAYER_CHANGED, loadPlayer, savePlayer } from '../core/save';

// Missões diárias: 4 objetivos por dia (data de Brasília), cada um com XP e dinheiro; bônus ao
// resgatar todos. Renovam à meia-noite; as não feitas somem sem penalidade (GDD 16).

const amountText = (def: MissionDef, value: number): string =>
  def.unit === 'min' ? `${Math.floor(value / 60)}/${def.goal / 60} min` : `${Math.floor(value)}/${def.goal}`;

const countdown = (ms: number): string => {
  const total = Math.ceil(ms / 1000);
  return `${Math.floor(total / 3600)}h ${String(Math.floor((total % 3600) / 60)).padStart(2, '0')}min`;
};

let dialog: HTMLDialogElement | null = null;

export function openMissions(): void {
  if (dialog?.open) return;
  const title = h('h2', { id: 'missions-title', text: 'Missões de hoje' });
  const sub = h('p', { class: 'missions-sub' });
  const list = h('ul', { class: 'missions-list' });
  const bonus = h('div', { class: 'missions-bonus' });
  // Missões da cidade (side quests): onde estão e quanto falta. São entregues no lugar, com o morador.
  const city = h('div', { class: 'missions-city' });
  const status = h('p', { class: 'notice', role: 'status', 'aria-live': 'polite' });
  const close = h('button', { type: 'button', text: 'Fechar' });
  dialog = h('dialog', { class: 'room-info missions-panel', 'aria-labelledby': title.id }, title, sub, list, bonus, city, status, h('div', { class: 'room-info-actions' }, close));

  const render = (): void => {
    const player = loadPlayer();
    const m = syncMissions(player);
    sub.textContent = `Renovam em ${countdown(msToNextMissionDay())} (meia-noite de Brasília). Não feitas somem sem penalidade.`;
    list.replaceChildren(...m.ids.map((id) => {
      const def = missionById(id)!;
      const value = m.progresso[id] ?? 0;
      const done = missionComplete(m, id);
      const claimed = m.resgatadas.includes(id);
      const bar = h('div', { class: 'mission-bar', role: 'progressbar', 'aria-valuenow': Math.floor(value), 'aria-valuemin': 0, 'aria-valuemax': def.goal, 'aria-label': def.label },
        h('div', { class: 'mission-fill' }));
      bar.style.setProperty('--p', `${Math.min(100, (value / def.goal) * 100)}%`);
      const button = h('button', { type: 'button', class: done && !claimed ? 'room-info-confirm' : '', text: claimed ? 'Resgatada ✓' : done ? 'Resgatar' : amountText(def, value) });
      button.disabled = claimed || !done;
      button.onclick = () => {
        const err = claimMission(player, id);
        status.textContent = err ?? `+${def.xp} XP e $ ${def.dinheiro}!`;
        if (!err) savePlayer(player);
        render();
      };
      return h('li', { class: 'mission' + (claimed ? ' claimed' : done ? ' done' : '') },
        h('div', { class: 'mission-text' }, h('strong', { text: def.label }), h('small', { text: `Recompensa: ${def.xp} XP · $ ${def.dinheiro}` }), bar),
        button);
    }));
    const all = m.resgatadas.length === m.ids.length;
    const b = h('button', { type: 'button', class: all && !m.bonus ? 'room-info-confirm' : '', text: m.bonus ? 'Bônus resgatado ✓' : 'Resgatar bônus' });
    b.disabled = m.bonus || !all;
    b.onclick = () => {
      const err = claimMissionBonus(player);
      status.textContent = err ?? `Bônus do dia: +${MISSION_BONUS.xp} XP e $ ${MISSION_BONUS.dinheiro}!`;
      if (!err) savePlayer(player);
      render();
    };
    bonus.replaceChildren(h('span', { text: `Complete as ${m.ids.length}: bônus de ${MISSION_BONUS.xp} XP e $ ${MISSION_BONUS.dinheiro}` }), b);
    const open = SIDE_QUESTS.filter((q) => ['active', 'ready'].includes(questStatus(player, q)));
    const done = SIDE_QUESTS.filter((q) => questStatus(player, q) === 'done').length;
    city.replaceChildren(
      h('h3', { text: `Missões da cidade · ${done} de ${SIDE_QUESTS.length} entregues` }),
      h('ul', { class: 'missions-city-list' }, ...open.map((q) => {
        const st = questStatus(player, q);
        const prog = player.cidade.progresso[q.id] ?? {};
        const total = Object.values(q.needs).reduce((a, n) => a + n, 0);
        const have = Object.entries(q.needs).reduce((a, [k, n]) => a + Math.min(n, prog[k] ?? 0), 0);
        return h('li', { class: st },
          h('strong', { text: q.title }),
          h('small', { text: `${q.giver} · ${PLACE_KIND_LABEL[q.place]} · ${st === 'ready' ? 'pronta para entregar!' : `${have}/${total}`}` }));
      })));
  };

  close.onclick = () => dialog?.close();
  const timer = window.setInterval(render, 15_000);
  addEventListener(PLAYER_CHANGED, render);
  dialog.onclose = () => { clearInterval(timer); removeEventListener(PLAYER_CHANGED, render); dialog?.remove(); dialog = null; };
  document.body.append(dialog);
  render();
  dialog.showModal();
  close.focus();
}
