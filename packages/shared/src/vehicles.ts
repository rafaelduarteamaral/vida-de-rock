// Veículos do jogador: bicicletas, motos e carros que andam pela cidade. O `index` de cada um é a
// coluna dele na folha de arte (assets/city/cars.png) e o número guardado no servidor (players.car).
// Todo mundo começa de bicicleta. As bikes são baratas (bicicletaria); moto e carro são conquistas
// caras, para mais tarde na carreira (concessionária). A ordem da lista nunca muda: só cresce no fim.

export type VehicleKind = 'bike' | 'moto' | 'carro';

export interface Vehicle {
  index: number;
  id: string;
  name: string;
  kind: VehicleKind;
  /** Preço em moeda padrão. */
  price: number;
  about: string;
}

const list: readonly (readonly [id: string, name: string, kind: VehicleKind, price: number, about: string])[] = [
  ['hatch-vermelho', 'Hatch vermelho', 'carro', 7200, 'Compacto e valente, cabe em qualquer vaga da Augusta.'],
  ['sedan-azul', 'Sedã azul', 'carro', 9000, 'Porta-malas grande: cabem o amplificador e as malas da turnê.'],
  ['popular-amarelo', 'Popular amarelo', 'carro', 6000, 'O clássico das ruas. Simples e cheio de história.'],
  ['kombi-creme', 'Kombi creme', 'carro', 11000, 'A van da banda: leva o equipamento inteiro e ainda sobra banco.'],
  ['sedan-roxo', 'Sedã roxo', 'carro', 9500, 'Elegante e discreto, com pintura cor de show.'],
  ['compacto-laranja', 'Compacto laranja', 'carro', 6500, 'Pequeno, econômico e impossível de perder no estacionamento.'],
  ['scooter-vermelha', 'Scooter vermelha', 'moto', 1800, 'A primeira moto de muito músico: leve e econômica.'],
  ['moto-street', 'Moto street preta', 'moto', 3200, 'Motor cromado e ronco firme para cortar a cidade.'],
  ['chopper-laranja', 'Chopper laranja', 'moto', 4800, 'Garfo longo e pose de estrada: para chegar ao show com estilo.'],
  ['esportivo-prata', 'Esportivo prata', 'carro', 30000, 'Cupê baixo com aerofólio. Para quando a fama chegar.'],
  ['picape-preta', 'Picape preta', 'carro', 16000, 'Caçamba aberta para os cases das guitarras e o amplificador.'],
  ['conversivel-rosa', 'Conversível rosa', 'carro', 22000, 'Capota arriada, bancos brancos e cromados brilhando.'],
  ['bike-simples', 'Bicicleta simples', 'bike', 40, 'A bike de quem está começando: meio surrada, mas nunca deixa na mão.'],
  ['bike-bmx', 'BMX vermelha', 'bike', 90, 'Pequena e resistente, boa de manobra na pista de skate.'],
  ['bike-cruiser', 'Cruiser creme', 'bike', 130, 'Guidão largo e cestinha de vime para passear sem pressa.'],
  ['bike-mountain', 'Mountain bike laranja', 'bike', 220, 'Suspensão e pneu cravado para qualquer ladeira da cidade.'],
  ['bike-cargueira', 'Cargueira amarela', 'bike', 260, 'Caixote de madeira na frente: o amplificador vai junto para o ensaio.'],
  ['bike-speed', 'Speed de corrida', 'bike', 380, 'Pneu fino e guidão baixo: a bike mais rápida da cidade.'],
];

export const VEHICLES: readonly Vehicle[] = list.map(([id, name, kind, price, about], index) => ({ index, id, name, kind, price, about }));

/** Veículo de um número guardado no servidor; números desconhecidos caem no primeiro carro. */
export const vehicleAt = (index: number): Vehicle => VEHICLES[index] ?? VEHICLES[0]!;
export const vehicleById = (id: string | undefined): Vehicle | undefined => VEHICLES.find((v) => v.id === id);
export const isVehicleIndex = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < VEHICLES.length;

/** Veículo com que todo personagem começa o jogo. */
export const STARTER_VEHICLE = VEHICLES.findIndex((v) => v.id === 'bike-simples');

/**
 * Velocidade na rua, em pixels do mapa por segundo: quanto mais caro, mais rápido. A escala é
 * logarítmica entre o veículo mais barato e o mais caro, para cada degrau de preço contar (as bikes
 * custam centenas e os carros dezenas de milhares). Servidor e cliente usam a mesma conta: o servidor
 * para a duração da viagem, o cliente para desenhar o veículo na rua.
 */
export const SPEED_MIN = 100;
export const SPEED_MAX = 280;
const PRICES = VEHICLES.map((v) => v.price);
const LOG_MIN = Math.log(Math.min(...PRICES));
const LOG_MAX = Math.log(Math.max(...PRICES));
export const vehicleSpeed = (index: number): number => {
  const t = (Math.log(vehicleAt(index).price) - LOG_MIN) / (LOG_MAX - LOG_MIN);
  return Math.round(SPEED_MIN + (SPEED_MAX - SPEED_MIN) * t);
};
