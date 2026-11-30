// Gerado por tools/build-garden-pieces.py — não editar à mão.
// Lugar e tamanho de cada peça na arte original do jardim: [x, y, largura, altura].
export const GARDEN_ART = {
  flores_rede: [354, 549, 190, 49],
  flores_poste: [571, 545, 41, 53],
  flores_mesa: [1407, 545, 46, 53],
  flores_canto: [1569, 545, 31, 53],
  vaso_flores: [275, 516, 47, 82],
  rede: [322, 406, 252, 192],
  horta: [612, 408, 371, 190],
  varal_luzes: [1169, 361, 261, 86],
  laranjeira: [975, 295, 201, 303],
  mesa_jardim: [1176, 490, 231, 108],
  churrasqueira: [1452, 407, 126, 191],
} as const satisfies Record<string, readonly [number, number, number, number]>;
