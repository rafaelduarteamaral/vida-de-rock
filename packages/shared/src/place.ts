// Locais da cidade vistos por dentro. O cenário tem o mesmo tamanho e a mesma linha de chão do quarto
// (1600×900, ver room.ts), então o personagem anda neles com as mesmas medidas.
import type { PlaceKind } from './city';

export interface PlaceInterior {
  background: string;
  /** Onde o personagem aparece ao entrar (logo depois da saída). */
  spawnX: number;
  minX: number;
  maxX: number;
  exit: {
    name: string;
    /** Posição X em que o personagem usa a saída. */
    x: number;
    /** Área clicável: [x, y, largura, altura]. */
    box: readonly [number, number, number, number];
  };
}

const venue = (id: string): PlaceInterior => ({ background: `places/${id}.png`, spawnX: 320, minX: 80, maxX: 1520,
  exit: { name: 'Saída', x: 125, box: [0, 260, 240, 430] } });

export const PLACE_INTERIORS: Record<PlaceKind, PlaceInterior> = {
  decoracao: venue('decoracao'),
  instrumentos: venue('instrumentos'),
  roupas: venue('roupas'),
  agencia: venue('agencia'),
  estudio: venue('estudio'),
  veiculos: venue('veiculos'),
  bicicletas: venue('bicicletas'),
  pets: venue('pets'),
  academia: { background: 'places/academia.png', spawnX: 320, minX: 80, maxX: 1520, exit: { name: 'Porta', x: 137, box: [26, 293, 221, 307] } },
  lanchonete: { background: 'places/lanchonete.png', spawnX: 310, minX: 80, maxX: 1520, exit: { name: 'Porta', x: 130, box: [36, 263, 186, 337] } },
  skate: { background: 'places/skate.png', spawnX: 330, minX: 80, maxX: 1520, exit: { name: 'Portão', x: 142, box: [44, 391, 196, 209] } },
  show: { background: 'places/show.png', spawnX: 290, minX: 80, maxX: 1520, exit: { name: 'Saída', x: 105, box: [29, 319, 150, 281] } },
};
