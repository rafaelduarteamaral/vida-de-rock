import type { ArcOption, RoomObjectId, VenueKind } from '@vida-musical/shared';
import { ctx2d, h } from '../core/dom';

// Miniaturas da caixa de instrumentos. Os espaços deixam o fundo da madeira aparecer.
const inks: Record<string, string> = {
  k: '#39252b', w: '#ffe8b9', y: '#f6bd61', o: '#c07948', b: '#834938',
  r: '#de6654', v: '#97473d', a: '#80c2c2', t: '#44878b', n: '#48536b',
  g: '#94b988',
};
const guitar = [
  '           yy', '          ywy', '          ok', '         wo', '        wo',
  '      rko', '    rrroo', '   rwwkoo', '   rrkyo', ' rrrkyr', 'rwrkyrr',
  'rwroorr', 'rrrkkrv', ' vrrrv', '  vvv',
];
const sprites = {
  decoracao: [
    '   oooooooo', '  owggggggyo', '  ogggttgggo', '  ogggttgggo', 'wyooggggggooyw',
    'ogggyyyyyygggo', 'otggaaaaaaggt o', ' otttttttttto', ' obbbbbbbbbbo', ' oo        oo',
  ],
  instrumentos: [
    '   oooooo', '  oywwwwwyo', '  oaaaaaato', '  oaktatako', '  oaaaaaato', '  oyyyyyyyo',
    '  okkkkkkko', '  onnnnnnno', '  onnkkknno', '  onktttkno', '  onnkkknno', '  obbbbbbbo',
  ],
  roupas: [
    '      yyy', '     y  wy', '        y', '       y', '     aa ya', '   aawaaaata',
    '  awwaaaaaata', '  tattaaatttt', '    aaayaat', '    aaywyaa', '    aaayaaa', '    ttttttt',
  ],
  agencia: [
    '  yyyyyyyyy', '  ywwwwwwyo', '  ywnnnwwyo', '  ywwwwwwyo', '  ywobbbwy o',
    '  ywwwwwryo', '  ywnnwrvyo', '  ywwwrvwyo', '  yyyvyy y o',
  ],
  estudio: [
    '      ooo', '     awawa', '     atata', '     awata', '    t tat t', '    t ata t',
    '     ttttt', '       t', '      ooo', '  nnnnnnnnnnn', '  nawywrwggan', '  ntttttttttn',
  ],
  pets: [
    '  kk    kk', ' kook  kook', ' kook  kook', 'kk kk  kk kk', 'kok  kk  kok', 'kok koook kok', ' kk kooook kk', '   koooooook', '   koowwoook', '    kkkkkkk',
  ],
  bicicletas: [
    '       kk', '   kk   k', '    kttttk', '    k  tk', '  aaa t kaaa', ' a k a ka k a', ' a  ka  a  ka', ' a   a  a   a', '  aaa    aaa',
  ],
  veiculos: [
    '    ooooooo', '   oaaaoaaao', '  oaaaaoaaaao', ' orrrrrrrrrrro', 'orwrrrrrrrryro',
    'orrrrrrrrrrrro', 'okkkorrrrokkko', ' kwk      kwk', '  k        k',
  ],
  Lojas: [
    '   oooooooo', '  rrwwrrwwrr', ' rrwwrrwwrrww', ' vvbbvvbbvvbb',
    '  owwwwwwwwo', '  oaattkbbbo', '  oaatakbybo', '  ottttkbwbo', '  ooooookbbo',
    '  obbbbokbbo', ' wwwwwwwwwwww', ' oooooooooooo',
  ],
  Baú: [
    '   oyyyyyyyo', '  oworrrroyyo', ' oyobbbbbooyyo', ' oyoorrrrooyyo',
    ' yyyyyyyyyyyyy', ' obbbbywybbbbo', ' orrrrykyrrrro', ' oyorrbybrroyo',
    ' oyobbbbbbboyo', ' oyyyyyyyyyyyo',
  ],
  Música: [
    '       aaaaaa', '    aaaaawwaa', '    aatttttta', '    aa     ta', '    aa     ta',
    '    aa     ta', '    aa   aata', '    aa  awaat', '  aaaa  ttaat', ' awaat   tt',
    ' aaaat', '  ttt',
  ],
  Personalização: [
    '   aa     aa', '  awwattatwwa', ' awwaaatttaawa', ' awaaaataataaa', ' ttattaaaattat',
    '    aaayaaa', '    aaywyaa', '    aaayaaa', '    aaataaa',
    '    aaataat', '    ttttttt',
  ],
  Agentes: [
    '   ta    ta', '    ta  ta', '     taat', '      yy', ' oyyyyyyyyyyo',
    ' ywwwwwwwwwyo', ' ywobowwwwwyo', ' ywyoywbbbwyo', ' ywwywwwwwwyo',
    ' ywnynnwbbwyo', ' ywnnnnwwwwyo', ' ywwwwwwwwwyo', ' oyyyyyyyyyyo',
  ],
  Shows: [
    '         aaa', '        awawa', '       awatwa', '       tatat', '       ntat',
    '      nyyn', '     nnyn', '    nann', '   nann', '  nann', '  nnn',
    '  k', '  kk   tt', '   kkkkt',
  ],
  Praticar: guitar,
  Missões: [
    '     yyy', '   oyywyyo', '  oykkkkkyo', '  owwwwwwwo', '  owgwwwbwo',
    '  owggwbwwo', '  owwwwwwwo', '  owgwwbbwo', '  owggwwwwo', '  owwwwwwwo',
    '  owowwbbwo', '  owwwwwwwo', '  oyyyyyyyo', '  bbbbbbbbb',
  ],
  guitarra: guitar,
  porta: [' oooooooo', ' oywwwwyo', ' oybbbbyo', ' oyrorryo', ' oyrorryo', ' oyrrrwyo', ' oyrrryyo', ' oyrorryo', ' oyrorryo', ' oyyyyyyo', 'bbbbbbbbbb'],
  cama: [' oo', ' oy', ' oywwwaa', ' oywwwaaaaaaa', ' oyaaattttttaa', ' oyyyyyyyyyyyyo', ' obbbbbbbbbbbo', ' oo         oo'],
  abajur: ['    yyyy', '   ywwyyy', '   ywwyoy', '  ywwyyoyy', '  ywyyyoyy', ' yyyyoyyyyy', '    woo', '     yo', '     yo', '   oyyyy', '  obbbbbo'],
  horta: ['   g    g', '  ggg  ggg', ' ggggggggg', '  gg rr gg', '   g rr g', ' oooooooooo', ' obbbbbbbbo', ' obgbbgbbgo', ' obbbbbbbbo', ' oooooooooo'],
  fogao: ['   r    r', '  r    r', '   r    r', ' oooooooooo', ' owkkwwkkwo', ' oyyyyyyyyo', ' onnnnnnnno', ' onaaaaaano', ' onaaaaaano', ' onnnnnnnno', ' oo      oo'],
  computador: ['  kkkkkkkkkk', '  knnnnnnnnk', '  knaayyrrnk', '  knaayyrrnk', '  knwwwwwwnk', '  knnnnnnnnk', '  kkkkkkkkkk', ' kwwwwwwwwwwk', 'kwkwkwkwkwkwk', 'kkkkkkkkkkkkkk'],
  // Ícones das janelas (sair de um local).
  casa: [
    '      rr', '     rrrr  oo', '    rrrrrr ob', '   rrrrrrrrrb', '  rrrrrrrrrrrr', ' vvvvvvvvvvvvvv',
    '   wwwwwwwwww', '   waawwwobbw', '   wtawwwobbw', '   wwwwwwobyw', '   wwwwwwobbw', '  ggggggggggggg',
  ],
} satisfies Record<ArcOption | RoomObjectId | VenueKind | WindowIcon, string[]>;

/** Ícones usados só nas janelas, fora do menu do quarto e dos locais. */
export type WindowIcon = 'casa';

export function interactionIcon(name: ArcOption | RoomObjectId | VenueKind | WindowIcon): HTMLCanvasElement {
  const rows = sprites[name];
  const size = 18;
  const icon = h('canvas', { class: 'arc-icon', width: size, height: size, 'aria-hidden': 'true' });
  const ctx = ctx2d(icon);
  const left = Math.floor((size - Math.max(...rows.map(row => row.length))) / 2);
  const top = Math.floor((size - rows.length) / 2);
  rows.forEach((row, y) => Array.from(row).forEach((ink, x) => {
    if (ink !== ' ') {
      ctx.fillStyle = '#39252b';
      ctx.fillRect(left + x - 1, top + y, 3, 1);
      ctx.fillRect(left + x, top + y - 1, 1, 3);
    }
  }));
  rows.forEach((row, y) => Array.from(row).forEach((ink, x) => {
    if (ink !== ' ') {
      ctx.fillStyle = inks[ink]!;
      ctx.fillRect(left + x, top + y, 1, 1);
    }
  }));
  return icon;
}
