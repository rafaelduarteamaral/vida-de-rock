import type { CharacterConfig, Place, Trip } from '@vida-musical/shared';

export interface Game {
  character: CharacterConfig | null;
  /** Viagem recém-confirmada, entregue do quarto para a cena da cidade. */
  trip?: Trip;
  /** Local onde o jogador acabou de chegar, entregue da cidade para a cena do local. */
  place?: Place;
  /** Onde o personagem estava no quarto, para voltar ao mesmo ponto depois de decorar. */
  roomX?: number;
  go(scene: SceneName): void;
}

export type SceneName = 'creator' | 'room' | 'city' | 'place' | 'shop';

/** Uma cena monta sua interface em `root` e devolve a função de limpeza. */
export type Scene = (root: HTMLElement, game: Game) => () => void;
