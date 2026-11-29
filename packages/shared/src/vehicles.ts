// Veículos do jogador: carros e motos que andam pela cidade. O `index` de cada um é a coluna dele na
// folha de arte (assets/city/cars.png) e o número guardado no servidor (players.car).
// Os seis primeiros são os carros de quem começa o jogo: cada personagem ganha um deles.

export type VehicleKind = 'carro' | 'moto';

export interface Vehicle {
  index: number;
  id: string;
  name: string;
  kind: VehicleKind;
  /** Preço em moeda padrão na concessionária. */
  price: number;
  about: string;
}

const list: readonly (readonly [id: string, name: string, kind: VehicleKind, price: number, about: string])[] = [
  ['hatch-vermelho', 'Hatch vermelho', 'carro', 620, 'Compacto e valente, cabe em qualquer vaga da Augusta.'],
  ['sedan-azul', 'Sedã azul', 'carro', 780, 'Porta-malas grande: cabem o amplificador e as malas da turnê.'],
  ['popular-amarelo', 'Popular amarelo', 'carro', 540, 'O clássico das ruas. Simples, barato e cheio de história.'],
  ['kombi-creme', 'Kombi creme', 'carro', 950, 'A van da banda: leva o equipamento inteiro e ainda sobra banco.'],
  ['sedan-roxo', 'Sedã roxo', 'carro', 820, 'Elegante e discreto, com pintura cor de show.'],
  ['compacto-laranja', 'Compacto laranja', 'carro', 580, 'Pequeno, econômico e impossível de perder no estacionamento.'],
  ['scooter-vermelha', 'Scooter vermelha', 'moto', 280, 'Leve e econômica, ótima para os primeiros cachês.'],
  ['moto-street', 'Moto street preta', 'moto', 520, 'Motor cromado e ronco firme para cortar a cidade.'],
  ['chopper-laranja', 'Chopper laranja', 'moto', 780, 'Garfo longo e pose de estrada: para chegar ao show com estilo.'],
  ['esportivo-prata', 'Esportivo prata', 'carro', 2200, 'Cupê baixo com aerofólio. Para quando a fama chegar.'],
  ['picape-preta', 'Picape preta', 'carro', 1300, 'Caçamba aberta para os cases das guitarras e o amplificador.'],
  ['conversivel-rosa', 'Conversível rosa', 'carro', 1600, 'Capota arriada, bancos brancos e cromados brilhando.'],
];

export const VEHICLES: readonly Vehicle[] = list.map(([id, name, kind, price, about], index) => ({ index, id, name, kind, price, about }));

/** Veículo de um número guardado no servidor; números desconhecidos caem no primeiro carro. */
export const vehicleAt = (index: number): Vehicle => VEHICLES[index] ?? VEHICLES[0]!;
export const vehicleById = (id: string | undefined): Vehicle | undefined => VEHICLES.find((v) => v.id === id);
export const isVehicleIndex = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < VEHICLES.length;
