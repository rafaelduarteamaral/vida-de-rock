// Avisos do navegador (energia cheia, amigo fazendo show), só quando o jogador liberou e o jogo está
// em outra aba ou minimizado. Avisos com o navegador fechado (push) precisariam de um servidor de push.
import { PLAYER_CHANGED, loadPlayer } from '../core/save';

const KEY = 'rockvita:avisos';

export const notificationsAsked = (): boolean => {
  try { return localStorage.getItem(KEY) !== null; } catch { return true; }
};

export async function askNotifications(): Promise<boolean> {
  if (!('Notification' in window)) return false;
  let ok = Notification.permission === 'granted';
  if (!ok && Notification.permission !== 'denied') ok = (await Notification.requestPermission()) === 'granted';
  try { localStorage.setItem(KEY, ok ? 'sim' : 'nao'); } catch { /* sem armazenamento */ }
  return ok;
}

/** Mostra um aviso do sistema se o jogo não está na frente e o jogador deixou. */
export function notify(title: string, body: string, tag?: string): void {
  if (!('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
  try {
    const n = new Notification(title, { body, icon: '/icon-180.png', ...(tag ? { tag } : {}) });
    n.onclick = () => { window.focus(); n.close(); };
  } catch { /* alguns celulares só aceitam pelo service worker */ }
}

// Energia cheia: avisa uma vez cada vez que ela enche com o jogo em segundo plano.
let lastEnergy: number | null = null;
addEventListener(PLAYER_CHANGED, () => {
  const e = loadPlayer().stats.energia;
  if (lastEnergy !== null && lastEnergy < 100 && e >= 100) notify('RockVita · Energia cheia ⚡', 'Sua energia encheu! Hora de praticar, fazer um bico ou subir ao palco.', 'energia');
  lastEnergy = e;
});
