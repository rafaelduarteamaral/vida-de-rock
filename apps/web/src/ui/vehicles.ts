// Garagem do jogador: quais veículos ele tem, qual está em uso e a miniatura de cada um.
// A compra fica no progresso (career.owned); o veículo em uso fica no servidor, que é quem põe o
// carro ou a moto na rua para todo mundo ver.
import { VEHICLES, trackMission, vehicleAt, type PlayerState, type Vehicle } from '@vida-musical/shared';
import { assetUrl, loadImage } from '../core/assets';
import { h } from '../core/dom';
import { currentMe, setVehicle } from '../core/net';
import { savePlayer } from '../core/save';

const productId = (v: Vehicle): string => `veiculo-${v.id}`;

/** Veículo em uso. Quem começa o jogo já tem um carro, sorteado pelo servidor. */
export const currentVehicle = (): Vehicle => vehicleAt(currentMe()?.car ?? 0);

/** Veículos do jogador. O que está em uso sempre conta como dele (é assim que o primeiro carro entra na garagem). */
export function ownedVehicles(player: PlayerState): Vehicle[] {
  const current = currentVehicle();
  if (currentMe() && !player.career.owned.includes(productId(current))) {
    player.career.owned.push(productId(current));
    player.career.equipped.veiculo = current.id;
    savePlayer(player);
  }
  return VEHICLES.filter((v) => player.career.owned.includes(productId(v)));
}

export const ownsVehicle = (player: PlayerState, v: Vehicle): boolean => ownedVehicles(player).includes(v);

/** Compra (se ainda não tem) e põe em uso. Devolve a mensagem para o jogador; lança erro se o servidor recusar. */
export async function takeVehicle(player: PlayerState, v: Vehicle): Promise<string> {
  const owned = ownsVehicle(player, v);
  if (!owned && player.dinheiro < v.price) return 'Saldo insuficiente.';
  // Primeiro o servidor: se a troca falhar, o dinheiro não sai.
  await setVehicle(v.index);
  if (!owned) {
    player.dinheiro -= v.price;
    trackMission(player, 'compra', 1);
    player.career.owned.push(productId(v));
  }
  player.career.equipped.veiculo = v.id;
  savePlayer(player);
  return owned ? `${v.name} em uso.` : `${v.name} comprado e pronto para sair.`;
}

let sheet: Promise<{ img: HTMLImageElement; w: number; h: number }> | null = null;
function loadSheet(): Promise<{ img: HTMLImageElement; w: number; h: number }> {
  sheet ??= Promise.all([
    loadImage('city/cars.png'),
    fetch(assetUrl('city/cars.json')).then((r) => r.json() as Promise<{ frameWidth: number; frameHeight: number }>),
  ]).then(([img, meta]) => ({ img, w: meta.frameWidth, h: meta.frameHeight }));
  return sheet;
}

/** Miniatura do veículo visto de lado, tirada da mesma arte que anda na cidade. */
export function vehicleThumb(v: Vehicle): HTMLCanvasElement {
  const canvas = h('canvas', { class: 'vehicle-thumb', width: 1, height: 1, 'aria-hidden': true });
  void loadSheet().then(({ img, w, h: fh }) => {
    canvas.width = w;
    canvas.height = fh;
    canvas.getContext('2d')!.drawImage(img, v.index * w, 0, w, fh, 0, 0, w, fh);
  }).catch(() => { /* sem a arte, fica só o nome */ });
  return canvas;
}
