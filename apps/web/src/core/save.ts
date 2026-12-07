import {
  ENERGY, initialHouse, initialPlayerState, tickDecay, parseCharacterConfig, parseHouse, parsePlayerState, secondsToRecharge, settleAway, tickRecharge, trackMission,
  type AwayReport, type CharacterConfig, type HouseState, type MissionEvent, type PlayerState,
} from '@vida-musical/shared';
import { ApiError, LEGACY_TOKEN_KEY, TRIP_STARTED, activeCharacterId, fetchCharacterData, pushHouse, pushProgress, serverNow, updateCharacter, type ProgressCorrection } from './net';

// Dados do personagem em jogo. O servidor guarda tudo por personagem (core/net); aqui fica a cópia em memória
// que as cenas leem e alteram, enviada de volta ao servidor.

let player: PlayerState = parsePlayerState(null);
let house: HouseState = parseHouse(null);
/**
 * De qual personagem é o progresso em memória. Até o progresso do personagem em jogo chegar do
 * servidor, o que está em memória é o vazio do começo (ou o do personagem anterior): nada é enviado,
 * senão o progresso de verdade seria apagado (foi o que zerou o nível de jogadores ao abrir o jogo).
 */
let loadedFor = '';
const ready = (): boolean => Boolean(activeCharacterId()) && loadedFor === activeCharacterId();

/** Troca os dados em memória pelos do personagem que acabou de entrar. */
export function useCharacterData(data: { progress: PlayerState; house: HouseState }): void {
  flushPlayer();
  clearTimeout(pushTimer);
  dirty = false;
  player = parsePlayerState(data.progress);
  house = parseHouse(data.house);
  loadedFor = activeCharacterId();
  // Jogo ocioso: o sono ou a prática automática seguiram com o jogo fechado; acerta pelo relógio.
  awayReport = settleAway(player, serverNow());
  if (awayReport) { dirty = true; pushTimer = window.setTimeout(flushPlayer, 1000); }
}

let awayReport: AwayReport | null = null;
/** Resumo do que rendeu enquanto o jogo esteve fechado; o quarto mostra uma vez e ele some. */
export function takeAwayReport(): AwayReport | null {
  const report = awayReport?.show ? awayReport : null;
  awayReport = null;
  return report;
}

/**
 * Progresso do personagem (recursos, afinidades, carreira, energia, missões). Todas as cenas recebem
 * o MESMO objeto: a recarga de energia em segundo plano e as missões alteram esse objeto, e a cena que
 * estiver aberta vê a mudança na hora (em vez de sobrescrever com uma cópia antiga).
 */
export const loadPlayer = (): PlayerState => player;

let pushTimer = 0;
let dirty = false;
export function savePlayer(next: PlayerState): void {
  if (next !== player) player = parsePlayerState(structuredClone(next));
  dirty = true;
  clearTimeout(pushTimer);
  pushTimer = window.setTimeout(flushPlayer, 3000);
  window.dispatchEvent(new Event(PLAYER_CHANGED));
}

/** Avisado sempre que o progresso muda (energia, dinheiro, missões): as cenas refazem o HUD. */
export const PLAYER_CHANGED = 'rockvita:player';

/** Conta um evento nas missões do dia (viagem, local visitado...) e salva. */
export function recordMission(event: MissionEvent, amount = 1): void {
  if (!ready()) return;
  if (trackMission(player, event, amount).length) savePlayer(player);
  else { dirty = true; clearTimeout(pushTimer); pushTimer = window.setTimeout(flushPlayer, 3000); }
}
addEventListener(TRIP_STARTED, () => recordMission('viagem'));

// Recarga de energia: só enquanto o jogo está aberto (GDD 05), um passo por segundo.
let lastTick = performance.now();
window.setInterval(() => {
  const now = performance.now();
  // Em segundo plano o navegador atrasa os timers: conta o tempo que passou de verdade (até 1 min por vez).
  const seconds = Math.min(60, (now - lastTick) / 1000);
  lastTick = now;
  if (!ready()) return;
  // Recarga de energia e queda de fama, carisma e criatividade (só com o jogo aberto).
  const recharged = tickRecharge(player, seconds);
  const dropped = Object.keys(tickDecay(player, seconds)).length > 0;
  if (recharged || dropped) savePlayer(player);
  updateEnergyTimers();
}, 1000);

/** Atualiza o contador "+1 em 04:32" ao lado da barra de energia, onde ela estiver na tela. */
export function updateEnergyTimers(): void {
  const left = secondsToRecharge(player);
  const text = left === null ? '' : `+${ENERGY.regenAmount} em ${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
  document.querySelectorAll<HTMLElement>('.hud-energy-timer').forEach((el) => {
    if (el.textContent !== text) el.textContent = text;
    el.hidden = !text;
  });
}

/** Envia já o progresso pendente (ao trocar de personagem ou fechar a página). */
export function flushPlayer(): void {
  clearTimeout(pushTimer);
  if (!dirty) return;
  // Progresso ainda não carregado (ou de outro personagem): não envia nada.
  if (!ready()) { dirty = false; return; }
  dirty = false;
  pushProgress(player).then(adoptCorrection).catch((err: unknown) => {
    if (isStale(err)) void reloadProgress();
    else dirty = true;
  });
}

/** O servidor recusou porque o aparelho está com o progresso atrasado (nível menor que o salvo). */
const isStale = (err: unknown): boolean => err instanceof ApiError && err.status === 409;

/** Troca o progresso em memória pelo que está salvo no servidor (depois de um envio recusado). */
async function reloadProgress(): Promise<void> {
  const id = activeCharacterId();
  try {
    const data = await fetchCharacterData();
    if (id !== activeCharacterId()) return;
    player = parsePlayerState(data.progress);
    dirty = false;
    window.dispatchEvent(new Event(PLAYER_CHANGED));
  } catch { /* sem conexão: tenta de novo no próximo envio */ }
}

/** O servidor cortou um ganho acima do limite: a tela passa a mostrar o que ficou salvo. */
function adoptCorrection(r: { corrected?: ProgressCorrection }): void {
  const c = r.corrected;
  if (!c) return;
  player.dinheiro = c.dinheiro;
  player.especial = c.especial;
  player.nivel = c.nivel;
  player.stats.xp = c.xp;
  player.stats.fama = c.fama;
  window.dispatchEvent(new Event(PLAYER_CHANGED));
}
addEventListener('pagehide', flushPlayer);

/** Envia o progresso e espera o servidor guardar (antes de compras que o servidor confere). */
export async function flushPlayerNow(): Promise<void> {
  clearTimeout(pushTimer);
  if (!ready()) throw new Error('Personagem ainda carregando. Tente de novo em instantes.');
  dirty = false;
  try { adoptCorrection(await pushProgress(player)); } catch (err) {
    if (isStale(err)) await reloadProgress();
    else dirty = true;
    throw err;
  }
}

/** Casa do personagem: móveis no quarto e itens no baú. A cópia do servidor é atualizada com pushHouse (core/net). */
export const loadHouse = (): HouseState => parseHouse(structuredClone(house));
export const saveHouse = (next: HouseState): void => { house = parseHouse(structuredClone(next)); };

/** Visual do personagem em jogo (ex.: roupa ou instrumento equipados numa loja). */
export function saveCharacter(config: CharacterConfig): void {
  const id = activeCharacterId();
  if (id) updateCharacter(id, config).catch(() => undefined);
}

// ------------------------------------------------------------------ preferências deste aparelho

const AUTO_COLLECT_KEY = 'vidaMusicalColetaAutomatica';

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Armazenamento indisponível (modo privado, cota): o jogo segue sem persistir.
  }
}

/** Coleta automática de orbes na prática: preferência do aparelho, não do personagem. */
export const loadAutoCollect = (): boolean => read(AUTO_COLLECT_KEY) === true;
export const saveAutoCollect = (enabled: boolean): void => write(AUTO_COLLECT_KEY, enabled);

/** Prévia de desenvolvimento: volta o personagem em jogo ao estado inicial (progresso, carreira e casa). */
export function resetLocalGame(): void {
  player = initialPlayerState();
  house = initialHouse();
  clearTimeout(pushTimer);
  dirty = false;
  // O servidor só aceita o nível voltar a 1 com o pedido de reset (e só na prévia local).
  void pushProgress(player, true).catch(() => undefined);
  pushHouse(house);
  // As preferências do aparelho (coleta automática, som, dicas) ficam: são do jogador, não da partida.
  window.setTimeout(() => location.reload(), 500);
}

// ------------------------------------------------------------------ versão antiga (sem contas)

const LEGACY = { character: 'vidaMusicalPersonagem', player: 'vidaMusicalJogador', house: 'vidaMusicalCasa' } as const;

/** Jogo salvo neste navegador antes das contas existirem, para virar o primeiro personagem da conta. */
export function legacySave(): { token: string; look: CharacterConfig | null; progress: unknown; house: unknown } | null {
  let token = '';
  try { token = localStorage.getItem(LEGACY_TOKEN_KEY) ?? ''; } catch { /* sem armazenamento */ }
  if (!token) return null;
  return {
    token,
    look: parseCharacterConfig(read(LEGACY.character)),
    progress: read(LEGACY.player) ?? undefined,
    house: read(LEGACY.house) ?? undefined,
  };
}

/** Depois de levar o jogo antigo para a conta, limpa as cópias locais. */
export function clearLegacySave(): void {
  try { for (const key of Object.values(LEGACY)) localStorage.removeItem(key); } catch { /* sem armazenamento */ }
}
