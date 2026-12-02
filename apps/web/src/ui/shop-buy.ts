// Compra e uso de produtos (loja online do laptop e Loja ✦): paga em $ (com frete) ou em ✦,
// guarda na carreira e veste/aplica na hora. Itens em ✦ são só aparência (GDD 15).
import { PRODUCTS, isInstrument, trackMission, type PlayerState, type Product } from '@vida-musical/shared';
import { loadPlayer, saveCharacter, savePlayer } from '../core/save';
import type { Game } from '../core/scene';

let game: Game | null = null;
/** main.ts entrega o jogo, para a compra vestir o personagem em qualquer tela. */
export const bindGame = (g: Game): void => { game = g; };
/** O jogo, para outras telas globais (dicas) abrirem o laptop. */
export const boundGame = (): Game | null => game;

let visualChange = false;
/**
 * Depois de comprar parede, piso, roupa ou instrumento: se o quarto está aberto, ele é redesenhado
 * (o quarto aplica a aparência ao abrir). Chamado quando a janela da loja fecha.
 */
export function refreshRoomIfNeeded(): void {
  if (!visualChange) return;
  visualChange = false;
  if (game && document.querySelector('.room-screen')) game.go('room');
}

/**
 * As peças que o músico veste (vindas do criador) contam como dele e "em uso" nas lojas, desde que
 * nenhuma outra esteja equipada naquele lugar — é o que a loja de roupas da cidade já fazia.
 */
export function adoptWornClothes(career: PlayerState['career']): void {
  const character = game?.character;
  if (!character) return;
  for (const item of PRODUCTS) {
    const slot = item.slot;
    if (slot !== 'top' && slot !== 'outer' && slot !== 'bottom' && slot !== 'shoes') continue;
    if (item.value !== character[slot] || career.equipped[slot]) continue;
    if (!career.owned.includes(item.id)) career.owned.push(item.id);
    career.equipped[slot] = item.value;
  }
}

/** Frete da loja online (os itens em ✦ não pagam frete). */
export const freightOf = (item: Product): number => (item.especial ? 0 : Math.max(5, Math.round(item.price * 0.1)));

export function canAfford(item: Product): boolean {
  const p = loadPlayer();
  return item.especial ? p.especial >= item.especial : p.dinheiro >= item.price + freightOf(item);
}

/** Compra (se ainda não tem) e põe em uso. Devolve a mensagem para o jogador. */
export function buyOrEquip(item: Product): string {
  const p = loadPlayer();
  const career = p.career;
  const owned = career.owned.includes(item.id);
  if (!owned) {
    if (!canAfford(item)) return item.especial ? `Faltam ✦ ${item.especial - p.especial}.` : 'Saldo insuficiente.';
    if (item.especial) p.especial -= item.especial; else p.dinheiro -= item.price + freightOf(item);
    career.owned.push(item.id);
    trackMission(p, 'compra', 1);
  }
  career.equipped[item.slot] = item.value;
  const character = game?.character;
  if (character) {
    const instrument = item.value === 'guitarra-rubi' ? 'guitarra' : item.value;
    if (item.slot === 'instrumento' && isInstrument(instrument)) character.instrumento = instrument;
    if (item.slot === 'top' || item.slot === 'outer' || item.slot === 'bottom' || item.slot === 'shoes')
      character[item.slot] = item.value.startsWith('jaqueta-') ? 'jaqueta_couro' : item.value;
    saveCharacter(character);
  }
  savePlayer(p);
  if (['parede', 'piso', 'instrumento', 'top', 'outer', 'bottom', 'shoes'].includes(item.slot)) visualChange = true;
  const where = item.slot === 'parede' || item.slot === 'piso' ? ' Aparece no seu quarto.' : '';
  return owned ? `${item.name} em uso.${where}` : `${item.name} é seu e já está em uso!${where}`;
}
