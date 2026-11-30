"""Separa os móveis do quarto em peças soltas e gera o quarto vazio.

A casa é customizável: nada fica pintado no fundo. A partir da arte original do quarto
(tools/art-src/house/quarto_original.png) este script grava:
- apps/web/public/assets/room/quarto_vazio.png   o quarto só com paredes, piso e porta;
- apps/web/public/assets/house/<peça>.png        cada móvel recortado, com transparência;
- apps/web/public/assets/house/instrumento_<id>.png  o instrumento (com amplificador) de cada tipo;
- packages/shared/src/furniture-art.ts           posição e tamanho originais de cada peça.
Também abre transparência nas folhas de animação (cama, abajur, tocar) para sobrar só o
personagem e o móvel da animação — assim a animação pode ser desenhada onde o móvel estiver.

Uso: /usr/bin/python3 tools/build-room-pieces.py [--debug <pasta>] [--sem-folhas]
(--sem-folhas pula as folhas de animação, que são a parte demorada.)
"""
import json
from multiprocessing import Pool
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'apps/web/public/assets'
SRC = ROOT / 'tools/art-src/house'
OUT = ASSETS / 'house'
DEBUG = Path(sys.argv[sys.argv.index('--debug') + 1]) if '--debug' in sys.argv else None
INSTRUMENTS = ['guitarra', 'violao', 'baixo', 'bateria', 'teclado', 'vocal']

# Linha em que a parede termina e começa o rodapé; abaixo dela o fundo é reconstruído com tábuas.
WALL_END = 566
# Faixas de piso sem emendas verticais, usadas para reconstruir o chão atrás dos móveis: (y inicial, x0, x1).
FLOOR_STRIPS = [(WALL_END, 580, 710), (690, 200, 500)]
DARK = 45  # luminância máxima do contorno
TOL_BG = 40  # nas folhas de animação: até aqui o pixel ainda "parece fundo" (o Codex redesenha o fundo um pouco diferente)
# Linhas da célula 512 que mostram parede (acima do rodapé), onde a pele se confunde com o fundo.
WALL_ROWS = (566 - 372) * 512 // 384
TOL = 12  # diferença de cor (por canal) abaixo da qual dois pixels são o mesmo

# Caixa generosa em volta de cada móvel na arte original: (x0, y0, x1, y1).
PIECES = {
    'planta': (206, 418, 360, 634),
    'estante': (360, 330, 576, 646),
    'quadro': (706, 172, 848, 352),
    'guitarra': (716, 444, 802, 660),
    'amplificador': (818, 508, 960, 656),
    'janela': (1092, 230, 1364, 428),
    'cama': (1024, 438, 1380, 668),
    'criado': (1414, 440, 1572, 660),
    'prateleira': (1422, 258, 1568, 282),
    'tapete': (534, 720, 1086, 862),
}
# Vãos de piso presos entre pés e travessas, que o contorno fecha mas não fazem parte do móvel: peça -> retângulos.
CLEAR = {
    'planta': [(206, 558, 254, 634)],
    'estante': [(398, 618, 531, 646)],
    'tapete': [(530, 720, 566, 800)],
    'guitarra': [(789, 598, 803, 634)],
}
# Restos de emenda que ficavam meio escondidos atrás de um móvel e sobrariam soltos no quarto vazio.
LEFTOVERS = [(520, 612, 536, 640), (822, 624, 842, 640)]
# Áreas do cenário cobertas pelas folhas: [x, y, largura, altura] (iguais às de room.ts e instruments.ts).
BED_REGION = (1008, 372, 384, 384)
LAMP_REGION = (1216, 372, 384, 384)
INSTRUMENT_REGION = (568, 372, 384, 384)
CELL = 512
# Móveis novos da loja, desenhados pelo Codex sobre um molde do quarto vazio (tools/art-src/house):
# folha -> (área do cenário usada em cada célula, peça de cada célula).
NEW_ITEMS = {
    'itens_a': ([(580, 372)] * 6, ['sofa', 'mesa_centro', 'suporte_cds', 'luminaria', 'puff', 'planta_grande']),
    'itens_b': ([(600, 120)] * 3 + [(600, 516)] * 3, ['poster_banda', None, None, 'tapete_redondo', None, None]),
    # Móveis de pet do pet shop (não entram no catálogo da casa; quem usa é packages/shared/src/pets.ts).
    'itens_c': ([(580, 372)] * 6, ['caminha', 'comedouro', 'arranhador', 'poleiro', 'casinha', 'brinquedos']),
}


def luma(a):
    return a[..., 0] * .299 + a[..., 1] * .587 + a[..., 2] * .114


def flood(passable, seeds):
    """Pixels de `passable` alcançáveis a partir de `seeds` (vizinhança de 4)."""
    h, w = passable.shape
    seen = np.zeros_like(passable)
    queue = deque()
    for y, x in zip(*np.nonzero(seeds & passable)):
        seen[y, x] = True
        queue.append((y, x))
    while queue:
        y, x = queue.popleft()
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and passable[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                queue.append((ny, nx))
    return seen


def border(shape):
    b = np.zeros(shape, bool)
    b[0, :] = b[-1, :] = b[:, 0] = b[:, -1] = True
    return b


def dilate(mask, k):
    out = mask.copy()
    for _ in range(k):
        grown = out.copy()
        grown[1:, :] |= out[:-1, :]; grown[:-1, :] |= out[1:, :]
        grown[:, 1:] |= out[:, :-1]; grown[:, :-1] |= out[:, 1:]
        out = grown
    return out


def components(mask):
    """Lista de (tamanho, máscara) das manchas conectadas de `mask`."""
    left = mask.copy()
    out = []
    while left.any():
        y, x = np.argwhere(left)[0]
        seed = np.zeros_like(mask); seed[y, x] = True
        comp = flood(left, seed)
        left &= ~comp
        out.append((int(comp.sum()), comp))
    return out


def segment(img, box, clear=(), grow=4, bg=None, strip=False):
    """Máscara do móvel dentro da caixa: tudo o que o contorno escuro fecha, mais o próprio contorno."""
    x0, y0, x1, y1 = box
    sub = img[y0:y1, x0:x1].astype(int)
    dark = luma(sub) < DARK
    outside = flood(~dark, border(dark.shape))
    inside = ~dark & ~outside
    for cx0, cy0, cx1, cy1 in clear:
        inside[max(0, cy0 - y0):max(0, cy1 - y0), max(0, cx0 - x0):max(0, cx1 - x0)] = False
    if bg is not None:
        # Piso e rodapé presos entre o móvel e as emendas das tábuas não fazem parte dele: são as
        # manchas que repetem, linha a linha, as cores do fundo.
        ref = np.median(bg[y0:y1].astype(int), axis=1)[:, None, :]
        like = np.abs(sub - ref).max(axis=2) <= 16
        for size, comp in components(inside):
            if like[comp].mean() > .8:
                inside &= ~comp
        if strip:
            # Nas folhas de instrumento o fundo é conhecido: o que for igual a ele é fundo.
            exact = inside & (np.abs(sub - bg[y0:y1, x0:x1].astype(int)).max(axis=2) <= TOL)
            for size, comp in components(exact):
                if size >= 60:
                    inside &= ~comp
    # Fica só a mancha principal e o que estiver colado nela; sobras pequenas são emendas do piso.
    piece = inside | (dark & dilate(inside, grow))
    parts = sorted(components(piece), key=lambda c: -c[0])
    keep = np.zeros_like(piece)
    for size, comp in parts:
        if size >= max(60, parts[0][0] * .01):
            keep |= comp
    full = np.zeros(img.shape[:2], bool)
    full[y0:y1, x0:x1] = keep
    return full


def with_edge(img, vazio, mask):
    """Junta à máscara a borda suave do contorno (pixels vizinhos bem mais escuros que o fundo)."""
    ring = dilate(mask, 2) & ~mask
    return mask | (ring & (luma(img.astype(int)) < luma(vazio.astype(int)) * .8))


def reflect_fill(row, mask_row, usable):
    """Preenche os trechos mascarados de uma linha espelhando a textura dos dois lados."""
    w = len(mask_row)
    x = 0
    while x < w:
        if not mask_row[x]:
            x += 1
            continue
        a = x
        while x < w and mask_row[x]:
            x += 1
        b = x  # trecho [a, b)
        n = b - a
        left_len = 0
        while a - 1 - left_len >= 0 and usable[a - 1 - left_len] and left_len < n:
            left_len += 1
        right_len = 0
        while b + right_len < w and usable[b + right_len] and right_len < n:
            right_len += 1
        # Um lado curto demais (colado na porta ou no canto) só repetiria meia dúzia de pixels.
        if left_len < 12 and right_len >= 12: left_len = 0
        if right_len < 12 and left_len >= 12: right_len = 0
        for i in range(n):
            lv = row[a - 1 - (i % left_len)] if left_len else None
            rv = row[b + ((n - 1 - i) % right_len)] if right_len else None
            if lv is None: row[a + i] = rv
            elif rv is None: row[a + i] = lv
            else:
                t = np.clip((i - n / 2) / 24 + .5, 0, 1)
                row[a + i] = lv if t <= 0 else rv if t >= 1 else np.round(lv * (1 - t) + rv * t)


def empty_room(img, mask):
    out = img.astype(float).copy()
    door = np.zeros(mask.shape, bool)
    door[:, :22] = door[:, 1578:] = True
    door[300:, :216] = True
    for y in range(img.shape[0]):
        if not mask[y].any():
            continue
        if y < WALL_END:
            reflect_fill(out[y], mask[y], ~mask[y] & (luma(img[y].astype(int)) > 120) & ~door[y])
            continue
        _, sx0, sx1 = [s for s in FLOOR_STRIPS if y >= s[0]][-1]
        n = sx1 - sx0
        xs = np.nonzero(mask[y])[0]
        phase = xs % (2 * n)
        out[y, xs] = img[y, sx0 + np.where(phase < n, phase, 2 * n - 1 - phase)]
    return out.astype(np.uint8)


def cut(img, mask):
    """RGBA recortado na caixa justa da máscara. Devolve (imagem, x, y)."""
    ys, xs = np.nonzero(mask)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    rgba = np.dstack([img[y0:y1, x0:x1], np.where(mask[y0:y1, x0:x1], 255, 0)]).astype(np.uint8)
    return Image.fromarray(rgba), int(x0), int(y0)


def up(a):
    """Amplia um recorte do cenário (384) para o tamanho da célula das folhas (512), sem suavizar."""
    return np.array(Image.fromarray(a.astype(np.uint8) * (255 if a.dtype == bool else 1)).resize((CELL, CELL), Image.NEAREST))


def crop(a, region):
    x, y, w, h = region
    return a[y:y + h, x:x + w]


def tidy(keep):
    """Tira pontinhos soltos e fecha furos pequenos da máscara."""
    for size, comp in components(keep):
        if size < 40:
            keep = keep & ~comp
    holes = ~keep & ~flood(~keep, border(keep.shape))
    for size, comp in components(holes):
        if size < 600:
            keep = keep | comp
    return keep


def gray_mask(cell, empty, amp_from, fill=True):
    """Máscara de instrumento cinza (teclado, microfone com cabo) sobre o cenário redesenhado.

    Nessas folhas o piso foi repintado e o cabo é fino demais para o recorte por contorno; como o
    instrumento é todo em tons neutros e o cenário é alaranjado, a cor separa melhor.
    """
    c, e = cell.astype(int), empty.astype(int)
    sat = c.max(axis=2) - c.min(axis=2)
    # As linhas do rodapé são escuras mas bem vermelhas; o cabo é cinza arroxeado.
    line = (c[..., 0] < 90) & (c[..., 0] >= 1.6 * c[..., 1:].max(axis=2))
    changed = np.abs(c - e).max(axis=2) > TOL
    m = (sat < 40) & ~line & changed
    m[:, amp_from:] = False
    m[465:] = False  # o tapete, que não existe no quarto vazio
    m = ~dilate(~dilate(m, 2), 2)
    # Teclas claras e espelho da tomada: fechados pelo contorno e diferentes do fundo.
    far = np.abs(c - e).max(axis=2) > 40
    for size, comp in components(~m & ~flood(~m, border(m.shape))) if fill else ():
        # O espelho da tomada tem quase a cor da parede: furo pequeno fecha de qualquer jeito.
        if far[comp].mean() > .5 or size < 200:
            m |= comp
    for size, comp in components(m):
        if size < 40:
            m &= ~comp
    return m


def open_sheet(path, orig, vazio, owner, drop_from=None, debug=None, gray=None):
    """Deixa transparente, em cada quadro, tudo o que é cenário e não é o móvel da animação.

    `orig`, `vazio` e `owner` são células 512: o cenário mobiliado, o vazio e a máscara do móvel.
    A pele tem quase a cor da parede, então a cor sozinha não separa o rosto do fundo: primeiro sai
    tudo o que parece fundo, menos o que o mapa de regiões diz ser personagem, e depois voltam as
    áreas fechadas pelo contorno do desenho (roupa clara, corpo do violão, cabeça careca).
    """
    sheet = np.array(Image.open(path).convert('RGBA'))
    map_path = Path(str(path).replace('.png', '.map.png'))
    regions = np.array(Image.open(map_path).convert('L')) if map_path.exists() else np.zeros(sheet.shape[:2], np.uint8)
    # Nas folhas carecas o mapa marca como pele a área onde ficava o cabelo e um anel em volta, que
    # hoje são parede. Ali o mapa não vale: só é corpo o que o mapa com cabelo já dizia ser corpo,
    # e o couro cabeludo volta pelo contorno fechado da cabeça.
    body = regions > 0
    haired = Path(str(path).replace('.bald.png', '.map.png'))
    if '.bald' in path.name and haired.exists():
        before = np.array(Image.open(haired).convert('L'))
        body &= (before > 0) & (before != 2)
    o, e = orig.astype(int), vazio.astype(int)
    rows = np.arange(CELL)[:, None] * np.ones((1, CELL), int)
    for c in range(sheet.shape[1] // CELL):
        cell = sheet[:, c * CELL:(c + 1) * CELL]
        marked = regions[:, c * CELL:(c + 1) * CELL] > 0
        f = cell[..., :3].astype(int)
        from_orig = np.abs(f - o).max(axis=2)
        from_empty = np.abs(f - e).max(axis=2)
        furniture = (from_orig <= TOL) & owner
        trusted = body[:, c * CELL:(c + 1) * CELL]
        keep = furniture | trusted | ((from_empty > TOL_BG) & ((from_orig > TOL_BG) | owner))
        # Fora do desenho: o que se alcança a partir da borda sem atravessar o contorno. A passagem
        # exige 7 px de largura, para uma falha de poucos pixels no contorno não deixar o fundo "vazar".
        outside = dilate(flood(~dilate(keep, 3), border(keep.shape)), 3) & ~keep
        strict = flood(~keep, border(keep.shape))
        for size, comp in components(~keep & ~outside):
            # Nas folhas de cenário repintado (teclado, vocal) o piso não bate com o quarto vazio, mas
            # bate com o quadro do instrumento parado: fora do móvel, isso também é fundo.
            same = np.minimum(from_empty, from_orig) if gray is not None else from_empty
            background = (same[comp] <= TOL).mean() >= .6
            # Encosta em pele de verdade (o rosto)? Então é o couro cabeludo da cabeça careca.
            touches = (dilate(comp, 1) & trusted).sum() >= 8
            if (marked & ~trusted)[comp].mean() > .5 and not touches:
                # Onde ficava o cabelo: bolso do halo (parede) ou pedaço fechado do boneco (orelha)?
                # É do boneco se o contorno o fecha de verdade e ele não faz divisa com o móvel.
                edge = dilate(comp, 2) & keep
                gap = background and furniture[edge].mean() > .1
                if not (comp & strict).any() and not gap and (size < 600 or not background):
                    keep |= comp
                continue
            face = marked[comp].mean() > .5 and rows[comp].mean() < WALL_ROWS and touches
            # Furo pequeno é detalhe do desenho; nas folhas repintadas só os bem pequenos (ali o
            # piso preso entre as pernas e o suporte também é pequeno, e tem de sair).
            if not background or face or size < (60 if gray is not None else 600):
                keep |= comp
        # Frestas de 1-2 px dentro do desenho fecham; risquinhos finos com cor de fundo, fora dele, saem.
        keep |= ~dilate(~dilate(keep, 1), 1)
        thick = dilate(~dilate(~keep, 1), 1)
        keep &= ~((from_empty <= 90) & ~furniture & ~trusted & ~owner & ~thick)
        # Ilhas pequenas longe do desenho são emendas do piso ou ruído do fundo redesenhado.
        for size, comp in components(keep):
            if size < 120 and furniture[comp].mean() < .5:
                keep &= ~comp
        if gray is not None:
            # Lasca de pele que o mapa marca e ficou de fora (nuca das carecas): pequena e quase toda
            # cercada pelo desenho, ao contrário do anel de parede em volta da cabeça.
            for size, comp in components(marked & ~keep):
                ring = dilate(comp, 2) & ~comp
                if size < 150 and (keep[ring]).mean() >= .6:
                    keep |= comp
            # Cabo e pedestal mexem de um quadro para o outro: valem pela cor, não pelo quadro parado.
            keep |= gray_mask(cell[..., :3], vazio, gray, fill=False)
        if drop_from is not None:
            # O amplificador é uma peça à parte: sai da folha de tocar.
            for size, comp in components(keep):
                if np.nonzero(comp)[1].mean() >= drop_from:
                    keep &= ~comp
        cell[..., 3] = np.where(keep, 255, 0)
    Image.fromarray(sheet).save(path)
    if debug:
        show = np.full(sheet.shape[:2] + (3,), (255, 0, 255), np.uint8)
        show[sheet[..., 3] > 0] = sheet[..., :3][sheet[..., 3] > 0]
        Image.fromarray(show).save(debug)


def main():
    img = np.array(Image.open(SRC / 'quarto_original.png').convert('RGB'))
    OUT.mkdir(parents=True, exist_ok=True)
    grow = {'tapete': 7}
    masks = {name: segment(img, box, CLEAR.get(name, ()), grow.get(name, 4)) for name, box in PIECES.items()}
    vazio = empty_room(img, dilate(np.any(list(masks.values()), axis=0), 3))
    masks = {name: segment(img, box, CLEAR.get(name, ()), grow.get(name, 4), vazio) for name, box in PIECES.items()}
    grown = dilate(np.any(list(masks.values()), axis=0), 3)
    grown[WALL_END:] = dilate(grown, 2)[WALL_END:]
    for x0, y0, x1, y1 in LEFTOVERS:
        grown[y0:y1, x0:x1] = True
    vazio = empty_room(img, grown)
    masks = {name: with_edge(img, vazio, m) for name, m in masks.items()}
    Image.fromarray(vazio).save(ASSETS / 'room/quarto_vazio.png')

    art = {}
    for name, m in masks.items():
        if name == 'guitarra':
            continue
        piece, x, y = cut(img, m)
        piece.save(OUT / f'{name}.png')
        art[name] = [x, y, piece.width, piece.height]

    # Instrumentos: um quadro por tipo, com o amplificador ao lado (que já saiu como peça própria).
    sheet = np.array(Image.open(ASSETS / 'room/instruments.png').convert('RGB'))
    empty_cell = up(crop(vazio, INSTRUMENT_REGION))
    rx, ry = INSTRUMENT_REGION[:2]
    amp_from = (art['amplificador'][0] - rx - 6) * CELL // INSTRUMENT_REGION[2]
    owners = {}
    for i, inst in enumerate(INSTRUMENTS):
        cell = sheet[:, i * CELL:(i + 1) * CELL]
        if i == 0:
            mask = up(crop(masks['guitarra'], INSTRUMENT_REGION)) > 0
        elif inst in ('teclado', 'vocal'):
            mask = gray_mask(cell, empty_cell, amp_from)
        else:
            changed = tidy(np.abs(cell.astype(int) - empty_cell.astype(int)).max(axis=2) > TOL)
            changed[:, amp_from:] = False
            ys, xs = np.nonzero(changed)
            box = (max(0, xs.min() - 8), max(0, ys.min() - 8), min(amp_from, xs.max() + 9), min(CELL, ys.max() + 9))
            mask = with_edge(cell, empty_cell, segment(cell, box, grow=5, bg=empty_cell, strip=True))
        owners[inst] = mask
        small = Image.fromarray(np.dstack([cell, np.where(mask, 255, 0)]).astype(np.uint8)).resize(INSTRUMENT_REGION[2:], Image.NEAREST)
        a = np.array(small)
        ys, xs = np.nonzero(a[..., 3])
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        Image.fromarray(a[y0:y1, x0:x1]).save(OUT / f'instrumento_{inst}.png')
        art[f'instrumento_{inst}'] = [int(rx + x0), int(ry + y0), int(x1 - x0), int(y1 - y0)]

    # Móveis da loja: o que mudou em cada célula em relação ao molde é a peça.
    for name, (origins, ids) in NEW_ITEMS.items():
        if not (SRC / f'{name}.png').exists():
            continue
        drawn = np.array(Image.open(SRC / f'{name}.png').convert('RGB'))
        mold = np.array(Image.open(SRC / f'{name}_tpl.png').convert('RGB'))
        for i, (item, (ox, oy)) in enumerate(zip(ids, origins)):
            if not item:
                continue
            cy, cx = (i // 3) * CELL, (i % 3) * CELL
            cell, back = drawn[cy:cy + CELL, cx:cx + CELL], mold[cy:cy + CELL, cx:cx + CELL]
            changed = np.abs(cell.astype(int) - back.astype(int)).max(axis=2) > 30
            parts = sorted(components(changed), key=lambda c: -c[0])
            changed = np.any([comp for size, comp in parts if size >= max(40, parts[0][0] * .01)], axis=0)
            ys, xs = np.nonzero(changed)
            box = (max(0, xs.min() - 8), max(0, ys.min() - 8), min(CELL, xs.max() + 9), min(CELL, ys.max() + 9))
            mask = with_edge(cell, back, tidy(changed | segment(cell, box, grow=5, bg=back, strip=True)))
            a = np.array(Image.fromarray(np.dstack([cell, np.where(mask, 255, 0)]).astype(np.uint8)).resize((384, 384), Image.NEAREST))
            ys, xs = np.nonzero(a[..., 3])
            x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
            Image.fromarray(a[y0:y1, x0:x1]).save(OUT / f'{item}.png')
            art[item] = [int(ox + x0), int(oy + y0), int(x1 - x0), int(y1 - y0)]

    # Folhas de animação: sobra só o personagem e o móvel da ação.
    sheets_too = '--sem-folhas' not in sys.argv
    # `--folhas teclado,vocal` abre só as folhas de tocar desses instrumentos (arte nova ou refeita).
    only = sys.argv[sys.argv.index('--folhas') + 1].split(',') if '--folhas' in sys.argv else None
    dbg = (lambda n: DEBUG / f'{n}.png') if DEBUG else (lambda n: None)
    for kind, region, owner in (('bed_sleep', BED_REGION, 'cama'), ('lamp_switch', LAMP_REGION, 'criado')):
        o, e, m = up(crop(img, region)), up(crop(vazio, region)), up(crop(masks[owner], region)) > 0
        for s in ('m', 'f') if sheets_too and not only else ():
            for bald in ('', '.bald'):
                open_sheet(ASSETS / f'room/{kind}_{s}{bald}.png', o, e, m, debug=dbg(f'{kind}_{s}{bald}'))
    jobs = []
    for i, inst in enumerate(INSTRUMENTS):
        o = sheet[:, i * CELL:(i + 1) * CELL]
        for s in ('m', 'f') if sheets_too and (not only or inst in only) else ():
            for bald in ('', '.bald'):
                jobs.append((ASSETS / f'room/play_{s}_{inst}{bald}.png', o, empty_cell, owners[inst], amp_from + 20, dbg(f'play_{s}_{inst}{bald}'),
                             amp_from if inst in ('teclado', 'vocal') else None))
    if DEBUG:
        DEBUG.mkdir(parents=True, exist_ok=True)
    # Cada folha é independente e o recorte é lento: uma por processo.
    with Pool() as pool:
        pool.starmap(open_sheet, jobs)

    lines = ['// Gerado por tools/build-room-pieces.py — não editar à mão.',
             '// Lugar e tamanho de cada peça na arte original do quarto: [x, y, largura, altura].',
             'export const FURNITURE_ART = {']
    lines += [f"  {name}: [{', '.join(map(str, box))}]," for name, box in art.items()]
    lines += ['} as const;', '']
    (ROOT / 'packages/shared/src/furniture-art.ts').write_text('\n'.join(lines))

    if DEBUG:
        DEBUG.mkdir(parents=True, exist_ok=True)
        Image.fromarray(vazio).save(DEBUG / 'vazio.png')
        everything = np.any(list(masks.values()), axis=0)
        show = np.full(img.shape, (255, 0, 255), np.uint8)
        show[everything] = img[everything]
        Image.fromarray(show).save(DEBUG / 'pecas.png')
        back = vazio.copy()
        back[everything] = img[everything]
        print('pixels diferentes do original com tudo no lugar:', int((np.abs(back.astype(int) - img).max(axis=2) > 12).sum()))
        Image.fromarray(back).save(DEBUG / 'remontado.png')
    print(json.dumps(art))


if __name__ == '__main__':
    main()
