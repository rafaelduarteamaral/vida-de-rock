import { SEASON_LABEL, WEATHER_LABEL, brasiliaHour, dayPeriod, daysToNextSeason, forecast, formatClock, skyTint, type Weather } from '@vida-musical/shared';
import { h } from './dom';
import { fetchOnline, serverNow, type OnlineInfo } from './net';
import { toast } from '../ui/inbox';
import { notify } from '../ui/notify';
import { currentWeather } from './weather';

// Luz do dia nas cenas, pela hora de Brasília do relógio do servidor (o mesmo para todo mundo).

/** Na prévia de desenvolvimento, `?hora=21.5` fixa a hora para testar a luz sem esperar o dia passar. */
const forced = ((): number | null => {
  if (!import.meta.env.DEV) return null;
  const v = new URLSearchParams(location.search).get('hora');
  const n = v === null ? NaN : Number(v.replace(',', '.'));
  return Number.isFinite(n) ? ((n % 24) + 24) % 24 : null;
})();

/** Hora do jogo agora (0–24, com fração). */
export const gameHour = (): number => forced ?? brasiliaHour(serverNow());

/**
 * Filtro do céu por cima da cena inteira. `strength` 1 = ao ar livre; menos que isso para lugares
 * fechados, onde a hora do dia pesa pouco. Desenha em coordenadas da tela (sem a câmera).
 */
export function drawDaylight(ctx: CanvasRenderingContext2D, width: number, height: number, hour: number, strength = 1): void {
  const tint = skyTint(hour);
  const a = tint.a * strength;
  if (a <= 0.005) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = `rgba(${tint.r | 0}, ${tint.g | 0}, ${tint.b | 0}, ${a})`;
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'source-over';
  // À noite um véu escuro leve, para o "multiply" não deixar as cores claras brilhando demais.
  ctx.fillStyle = `rgba(10, 14, 36, ${a * 0.25})`;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

/** Céu visto por uma janela (retângulo nas coordenadas atuais do contexto). */
export function drawWindowSky(ctx: CanvasRenderingContext2D, rect: readonly [number, number, number, number], hour: number): void {
  const tint = skyTint(hour);
  if (tint.a <= 0.005) return;
  const [x, y, w, hgt] = rect;
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = `rgba(${tint.r | 0}, ${tint.g | 0}, ${tint.b | 0}, ${Math.min(1, tint.a * 1.45)})`;
  ctx.fillRect(x, y, w, hgt);
  ctx.restore();
}

const PERIOD_ICON = { madrugada: '☾', manhã: '☀', tarde: '☀', noite: '☾' } as const;
const WEATHER_ICON: Record<Weather, string> = { sol: '☀', nublado: '☁', chuva: '🌧', tempestade: '⛈', vento: '🌬', neve: '❄' };
const weatherIcon = (w: Weather, night: boolean): string => (w === 'sol' && night ? '☾' : WEATHER_ICON[w]);

/** Amigos já vistos online e shows já avisados (o aviso sai uma vez por pessoa/show na sessão). */
const friendsSeen = new Set<string>();
const showsSeen = new Set<string>();
let firstPing = true;
function friendNotices(r: OnlineInfo): void {
  if (!r.friends) return;
  const fresh = r.friends.filter((f) => !friendsSeen.has(f.id));
  for (const f of r.friends) friendsSeen.add(f.id);
  for (const id of [...friendsSeen]) if (!r.friends.some((f) => f.id === id)) friendsSeen.delete(id);
  if (firstPing) {
    if (fresh.length) toast(fresh.length === 1 ? `${fresh[0]!.name} está online agora.` : `${fresh.length} amigos online: ${fresh.map((f) => f.name).join(', ')}.`);
  } else for (const f of fresh) { toast(`${f.name} entrou no RockVita!`); notify('RockVita', `${f.name} entrou no RockVita!`, `amigo-${f.id}`); }
  for (const s of r.live ?? []) {
    if (showsSeen.has(s.id)) continue;
    showsSeen.add(s.id);
    toast(`🎤 ${s.performer} está fazendo show agora: "${s.title}". Abra o computador (Shows) para assistir!`);
    notify(`🎤 ${s.performer} está fazendo show`, `"${s.title}" começou. Abra o RockVita para assistir!`, `show-${s.id}`);
  }
  firstPing = false;
}

/** Relógio do canto da tela: hora de Brasília e período do dia. Devolve o elemento e a função que para. */
export function createClock(): { el: HTMLElement; stop: () => void } {
  const icon = h('span', { class: 'game-clock-icon', 'aria-hidden': 'true' });
  const time = h('span', { class: 'game-clock-time' });
  const label = h('span', { class: 'game-clock-period' });
  // Jogadores online: só contas de verdade com o jogo aberto agora.
  const online = h('span', { class: 'game-online', title: 'Jogadores de verdade com o jogo aberto agora' });
  online.hidden = true;
  // Clima e estação (iguais para todo mundo); o título traz a previsão das próximas horas.
  const sky = h('span', { class: 'game-weather' });
  const el = h('div', { class: 'game-clock', role: 'timer', title: 'Horário de Brasília' }, icon, time, label, sky, online);
  const ping = (): void => {
    if (document.hidden) return;
    fetchOnline().then((r) => {
      friendNotices(r);
      online.hidden = false;
      online.textContent = `${r.online} online`;
      online.setAttribute('aria-label', `${r.online} ${r.online === 1 ? 'jogador' : 'jogadores'} online`);
    }).catch(() => undefined);
  };
  const update = (): void => {
    const hour = gameHour();
    const period = dayPeriod(hour);
    icon.textContent = PERIOD_ICON[period];
    time.textContent = formatClock(hour);
    label.textContent = period;
    el.dataset.period = period;
    el.setAttribute('aria-label', `${formatClock(hour)}, ${period}, horário de Brasília`);
    // O tempo usa o mesmo relógio que o desenho (com os atalhos de teste da prévia).
    {
      const w = currentWeather();
      const night = period === 'noite' || period === 'madrugada';
      sky.textContent = `${weatherIcon(w.weather, night)} ${WEATHER_LABEL[w.weather]} · ${SEASON_LABEL[w.season]}`;
      const now = serverNow();
      const next = forecast(now, 3).map((f) => `${formatClock(brasiliaHour(f.at))} ${WEATHER_LABEL[f.weather]}`).join(' · ');
      const days = daysToNextSeason(now);
      sky.title = `${SEASON_LABEL[w.season]}: ${days === 1 ? 'a estação muda amanhã' : `faltam ${days} dias para a próxima estação`}. Previsão: ${next}.`;
      el.dataset.weather = w.weather;
    }
  };
  update();
  ping();
  const timer = window.setInterval(update, 10_000);
  const pinger = window.setInterval(ping, 30_000);
  return { el, stop: () => { clearInterval(timer); clearInterval(pinger); } };
}
