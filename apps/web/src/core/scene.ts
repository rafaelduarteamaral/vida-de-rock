import type { CharacterConfig, FriendVisit, Place, Trip } from '@vida-musical/shared';

export interface Game {
  /** Visual do personagem em jogo; null enquanto nenhum foi escolhido (ou falta montar o visual). */
  character: CharacterConfig | null;
  /** Personagem da conta que está em jogo; null na criação de um personagem novo. */
  characterId: string | null;
  /** Viagem recém-confirmada, entregue do quarto para a cena da cidade. */
  trip?: Trip;
  /** Local onde o jogador acabou de chegar, entregue da cidade para a cena do local. */
  place?: Place;
  /** Casa de amigo onde o jogador acabou de chegar, entregue da cidade para a cena da visita. */
  visit?: FriendVisit;
  /** Onde o personagem estava no quarto, para voltar ao mesmo ponto depois de decorar. */
  roomX?: number;
  go(scene: SceneName): void;
}

export type SceneName = 'account' | 'characters' | 'creator' | 'room' | 'city' | 'place' | 'visit' | 'shop';

/** Uma cena monta sua interface em `root` e devolve a função de limpeza. */
export type Scene = (root: HTMLElement, game: Game) => () => void;
