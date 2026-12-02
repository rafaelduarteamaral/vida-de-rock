"""Separa os objetos dos cômodos comprados (jardim e cozinha) em peças soltas.

A casa é customizável: nada fica pintado no fundo. A partir do cômodo completo e do cômodo vazio
(tools/art-src/house/<pasta>/, o mesmo cenário com e sem os objetos) este script grava, por cômodo:
- apps/web/public/assets/house/rooms/<cômodo>.png   o cômodo só com paredes, piso e o que é fixo;
- apps/web/public/assets/house/<peça>.png           cada objeto recortado, com transparência;
- packages/shared/src/<cômodo>-art.ts               posição e tamanho originais de cada peça.
Um pixel é do objeto quando difere entre o cômodo completo e o vazio.

Uso: uv run -q --with pillow --with numpy python tools/build-house-rooms.py [jardim|cozinha] [--debug <pasta>]
"""
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'apps/web/public/assets'
SRC = ROOT / 'tools/art-src/house'
DEBUG = Path(sys.argv[sys.argv.index('--debug') + 1]) if '--debug' in sys.argv else None
TOL = 30   # diferença de cor (por canal) acima da qual o pixel mudou (abaixo disso é franja da reconstrução do fundo)
SPECK = 100  # manchas soltas menores que isto (em pixels) são ruído da reconstrução do fundo
SAME = 4  # vão fechado cuja diferença média fica abaixo disto é fundo visto por entre a peça (cerca entre as pernas da mesa)

# Por cômodo: os dois cenários, o nome da constante gerada e a caixa (ou caixas) em volta de cada
# objeto no cenário completo: (x0, y0, x1, y1). A ordem importa: quando duas caixas se cruzam, o
# pixel fica com a primeira (as flores vêm antes do que está atrás delas).
ROOMS = {
    'jardim': {
        'full': 'jardim_vazio/jardim_cheio.png', 'empty': 'jardim_vazio/jardim_vazio.png',
        'file': 'garden-art.ts', 'const': 'GARDEN_ART', 'label': 'do jardim',
        'pieces': {
            'flores_rede': (354, 549, 544, 598),
            'flores_poste': (571, 545, 612, 598),
            'flores_mesa': (1407, 530, 1453, 598),
            'flores_canto': [(1576, 545, 1600, 566), (1569, 566, 1600, 598)],
            'vaso_flores': (272, 500, 322, 598),
            'rede': (318, 398, 580, 598),
            # A copa da laranjeira passa por cima do canto da horta: cada uma fica com duas caixas.
            'horta': [(612, 400, 972, 598), (972, 480, 983, 598)],
            'varal_luzes': (1163, 350, 1434, 458),
            # A laranjeira leva junto as flores do pé dela: ficam na frente do tronco.
            'laranjeira': [(972, 290, 1176, 480), (983, 480, 1176, 598)],
            'mesa_jardim': (1176, 478, 1408, 598),
            'churrasqueira': (1448, 398, 1582, 598),
        },
    },
    'cozinha': {
        'full': 'cozinha_vazia/cozinha_cheia.png', 'empty': 'cozinha_vazia/cozinha_vazia.png',
        'file': 'kitchen-art.ts', 'const': 'KITCHEN_ART', 'label': 'da cozinha',
        'pieces': {
        },
    },
}


def components(mask):
    """Rótulos das manchas ligadas (vizinhança de 8) e o tamanho de cada uma."""
    h, w = mask.shape
    labels = np.zeros((h, w), dtype=np.int32)
    sizes = [0]
    for sy, sx in zip(*np.nonzero(mask)):
        if labels[sy, sx]:
            continue
        n = len(sizes)
        labels[sy, sx] = n
        queue = deque([(sy, sx)])
        count = 0
        while queue:
            y, x = queue.popleft()
            count += 1
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < h and 0 <= xx < w and mask[yy, xx] and not labels[yy, xx]:
                        labels[yy, xx] = n
                        queue.append((yy, xx))
        sizes.append(count)
    return labels, sizes


def fill_holes(mask, diff):
    """Fecha os buracos: pixel fora da máscara que não alcança a borda da caixa vira peça.

    Um vão fechado só é da peça se a cor ali mudou um pouco (madeira da peça parecida com a da cerca);
    se ficou igual ao jardim vazio, é o fundo aparecendo por entre a peça e continua transparente.
    """
    h, w = mask.shape
    outside = np.zeros((h, w), dtype=bool)
    queue = deque()
    for y in range(h):
        for x in (0, w - 1):
            if not mask[y, x] and not outside[y, x]:
                outside[y, x] = True
                queue.append((y, x))
    for x in range(w):
        for y in (0, h - 1):
            if not mask[y, x] and not outside[y, x]:
                outside[y, x] = True
                queue.append((y, x))
    while queue:
        y, x = queue.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            yy, xx = y + dy, x + dx
            if 0 <= yy < h and 0 <= xx < w and not mask[yy, xx] and not outside[yy, xx]:
                outside[yy, xx] = True
                queue.append((yy, xx))
    holes = ~outside & ~mask
    labels, sizes = components(holes)
    for n in range(1, len(sizes)):
        region = labels == n
        if diff[region].mean() < SAME:
            holes[region] = False
    return mask | holes


def build(room, debug):
    cfg = ROOMS[room]
    print(f'== {room}')
    full = np.asarray(Image.open(SRC / cfg['full']).convert('RGB')).astype(np.int16)
    empty_img = Image.open(SRC / cfg['empty']).convert('RGB')
    empty = np.asarray(empty_img).astype(np.int16)
    assert full.shape == empty.shape == (900, 1600, 3), (full.shape, empty.shape)
    diff = np.abs(full - empty).max(axis=2)
    changed = diff > TOL
    taken = np.zeros_like(changed)
    rects = {}
    for name, boxes in cfg['pieces'].items():
        boxes = boxes if isinstance(boxes, list) else [boxes]
        x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
        x1, y1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
        inside = np.zeros((y1 - y0, x1 - x0), dtype=bool)
        for bx0, by0, bx1, by1 in boxes:
            inside[by0 - y0:by1 - y0, bx0 - x0:bx1 - x0] = True
        free = inside & ~taken[y0:y1, x0:x1]
        mask = changed[y0:y1, x0:x1] & free
        labels, sizes = components(mask)
        keep = np.array([size >= SPECK for size in sizes])
        keep[0] = False
        mask = fill_holes(keep[labels], diff[y0:y1, x0:x1]) & free
        ys, xs = np.nonzero(mask)
        assert len(ys), f'{name}: nada mudou dentro da caixa'
        top, bottom, left, right = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        taken[y0:y1, x0:x1] |= mask
        rgba = np.dstack([full[y0:y1, x0:x1].astype(np.uint8), (mask * 255).astype(np.uint8)])[top:bottom, left:right]
        Image.fromarray(rgba, 'RGBA').save(ASSETS / 'house' / f'{name}.png')
        rects[name] = (x0 + int(left), y0 + int(top), int(right - left), int(bottom - top))
        print(f'{name}: {rects[name]}')
    left_over = changed & ~taken
    labels, sizes = components(left_over)
    big = [(n, size) for n, size in enumerate(sizes) if n and size >= SPECK]
    for n, size in big:
        ys, xs = np.nonzero(labels == n)
        print(f'  sem dono: {size} px em x {xs.min()}-{xs.max()}, y {ys.min()}-{ys.max()}')
    empty_img.save(ASSETS / f'house/rooms/{room}.png')
    lines = ['// Gerado por tools/build-house-rooms.py — não editar à mão.',
             f"// Lugar e tamanho de cada peça na arte original {cfg['label']}: [x, y, largura, altura].",
             f"export const {cfg['const']} = {{"]
    lines += [f'  {name}: [{x}, {y}, {w}, {h}],' for name, (x, y, w, h) in rects.items()]
    lines += ['} as const satisfies Record<string, readonly [number, number, number, number]>;', '']
    (ROOT / 'packages/shared/src' / cfg['file']).write_text('\n'.join(lines), encoding='utf-8')
    if debug:
        debug.mkdir(parents=True, exist_ok=True)
        Image.fromarray((changed * 255).astype(np.uint8)).save(debug / 'mudou.png')
        Image.fromarray((left_over * 255).astype(np.uint8)).save(debug / 'sem_dono.png')
        # Volta a montar o jardim com as peças no lugar: tem de ficar igual ao jardim completo.
        back = empty_img.convert('RGBA')
        for name, (x, y, _, _) in rects.items():
            piece = Image.open(ASSETS / 'house' / f'{name}.png')
            back.alpha_composite(piece, (x, y))
        back.convert('RGB').save(debug / 'remontado.png')


if __name__ == '__main__':
    chosen = [room for room in ROOMS if room in sys.argv[1:]] or list(ROOMS)
    for room in chosen:
        if ROOMS[room]['pieces']:
            build(room, DEBUG / room if DEBUG else None)
