import { parseCharacterConfig, parseHouse, parsePlayerState, type CharacterConfig, type HouseState, type PlayerState } from '@vida-musical/shared';

// Mesma chave usada pelo protótipo do criador.
const CHARACTER_KEY = 'vidaMusicalPersonagem';
const PLAYER_KEY = 'vidaMusicalJogador';
const HOUSE_KEY = 'vidaMusicalCasa';

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export const loadCharacter = (): CharacterConfig | null => parseCharacterConfig(read(CHARACTER_KEY));

export function saveCharacter(config: CharacterConfig): void {
  try {
    localStorage.setItem(CHARACTER_KEY, JSON.stringify(config));
  } catch {
    // Armazenamento indisponível (modo privado, cota): o jogo segue sem persistir.
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Armazenamento indisponível (modo privado, cota): o jogo segue sem persistir.
  }
}

/** Progresso do jogador (recursos e afinidades). Por enquanto fica só neste navegador. */
export const loadPlayer = (): PlayerState => parsePlayerState(read(PLAYER_KEY));
export const savePlayer = (player: PlayerState): void => write(PLAYER_KEY, player);

/** Casa do jogador: móveis no quarto e itens no baú. Uma cópia vai para o servidor (core/net). */
export const loadHouse = (): HouseState => parseHouse(read(HOUSE_KEY));
export const saveHouse = (house: HouseState): void => write(HOUSE_KEY, house);
