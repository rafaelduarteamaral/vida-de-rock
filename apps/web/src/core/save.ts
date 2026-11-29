import {
  initialHouse, initialPlayerState, parseCharacterConfig, parseHouse, parsePlayerState, type CharacterConfig, type HouseState, type PlayerState,
} from '@vida-musical/shared';
import { LEGACY_TOKEN_KEY, activeCharacterId, pushHouse, pushProgress, updateCharacter } from './net';

// Dados do personagem em jogo. O servidor guarda tudo por personagem (core/net); aqui fica a cópia em memória
// que as cenas leem e alteram, enviada de volta ao servidor.

let player: PlayerState = parsePlayerState(null);
let house: HouseState = parseHouse(null);

/** Troca os dados em memória pelos do personagem que acabou de entrar. */
export function useCharacterData(data: { progress: PlayerState; house: HouseState }): void {
  flushPlayer();
  player = parsePlayerState(data.progress);
  house = parseHouse(data.house);
}

/** Progresso do personagem (recursos, afinidades e carreira). Cada chamada devolve uma cópia. */
export const loadPlayer = (): PlayerState => parsePlayerState(structuredClone(player));

let pushTimer = 0;
let dirty = false;
export function savePlayer(next: PlayerState): void {
  player = parsePlayerState(structuredClone(next));
  dirty = true;
  clearTimeout(pushTimer);
  pushTimer = window.setTimeout(flushPlayer, 3000);
}

/** Envia já o progresso pendente (ao trocar de personagem ou fechar a página). */
export function flushPlayer(): void {
  clearTimeout(pushTimer);
  if (!dirty) return;
  dirty = false;
  pushProgress(player).catch(() => { dirty = true; });
}
addEventListener('pagehide', flushPlayer);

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
  dirty = true;
  flushPlayer();
  pushHouse(house);
  try { localStorage.removeItem(AUTO_COLLECT_KEY); } catch { /* sem armazenamento */ }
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
