import { parseCharacterConfig, parseHouse, parsePlayerState, type CharacterConfig, type HouseState, type PlayerState } from '@vida-musical/shared';
import { LEGACY_TOKEN_KEY, pushProgress } from './net';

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

/** Progresso do personagem (recursos e afinidades). Cada chamada devolve uma cópia. */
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

// ------------------------------------------------------------------ versão antiga (sem contas)

const LEGACY = { character: 'vidaMusicalPersonagem', player: 'vidaMusicalJogador', house: 'vidaMusicalCasa' } as const;

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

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
