"""Monta os cortes de roupa dos quadros do quarto a partir das folhas do Codex.

O Codex desenha dois cortes sobre os quadros carecas, ambos de shorts: `tee` (camiseta) e `tank`
(regata). Daqui saem, ao lado de cada quadro/folha original, cinco cortes com o seu mapa de cores:
- .teeshort / .tankshort  o desenho do Codex;
- .tee / .tank            o mesmo tronco com as pernas (calça comprida) do quadro clássico;
- .jshort                 o quadro clássico (jaqueta) com as pernas de shorts.

Só entram no quadro os pixels do corpo que o Codex mudou; cabeça, móveis e instrumentos ficam
como no original. Uso: .venv-art/bin/python tools/room-clothes/assemble.py [--debug <pasta>] [filtro]
"""
import colorsys
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / 'apps/web/public/assets'
SRC = Path(__file__).resolve().parent / 'src'
NONE, SKIN, HAIR, JACKET, SHIRT, PANTS, SHOES = range(7)
UNKNOWN = 9
DEBUG_COLORS = np.array([[0, 0, 0], [255, 170, 120], [150, 80, 40], [230, 60, 60], [250, 250, 90], [60, 110, 240], [60, 220, 120]], np.uint8)

args = sys.argv[1:]
debug = Path(args[args.index('--debug') + 1]) if '--debug' in args else None
only = next((a for i, a in enumerate(args) if not a.startswith('--') and (i == 0 or args[i - 1] != '--debug')), '')


def green(rgb):
    rgb = rgb.astype(int)
    return (rgb[..., 1] > rgb[..., 0] + 60) & (rgb[..., 1] > rgb[..., 2] + 60)


def best_shift(new, old, mask, reach=6):
    """O Codex às vezes desloca a folha inteira alguns pixels; acha o deslocamento que melhor encaixa."""
    best, arg = None, (0, 0)
    for dy in range(-reach, reach + 1):
        for dx in range(-reach, reach + 1):
            s = np.roll(np.roll(new, dy, 0), dx, 1)
            score = np.abs(s.astype(int) - old.astype(int))[mask].sum()
            if best is None or score < best:
                best, arg = score, (dy, dx)
    return arg


def classify(rgb):
    """Rótulo de cada pixel só pela cor; o que for meio-tom fica UNKNOWN para os vizinhos decidirem."""
    r, g, b = (rgb[..., i].astype(int) for i in range(3))
    mx, mn = np.maximum(np.maximum(r, g), b), np.minimum(np.minimum(r, g), b)
    l = (mx + mn) / 510
    d = (mx - mn).astype(float)
    s = np.where(d == 0, 0, d / np.where(l > .5, 510 - mx - mn, mx + mn).clip(1))
    out = np.full(rgb.shape[:2], UNKNOWN, np.uint8)
    out[l < .2] = NONE  # contorno
    # Pele (248,192,128; sombra 208,136,88) é bem mais alaranjada que a camiseta creme e a sua
    # sombra (248,224,192; 208,184,152; até 248,208,176): a distância vermelho–azul separa as duas.
    out[(l >= .2) & (r >= 150) & (r > g) & (g > b) & (r - b >= 100) & (r - g >= 44)] = SKIN
    out[(l >= .84) & (r - b < 85)] = SHIRT
    out[(s < .28) & (l >= .58)] = SHIRT
    # Sombra creme da camiseta e da regata (232,204,176): quente, mas longe do alaranjado da pele.
    out[(r >= 190) & (b >= 140) & (r - b <= 75) & (r >= g) & (g >= b)] = SHIRT
    # Jeans, inclusive o brilho claro da barra (144,176,192), que é azulado e não creme.
    out[(b > r + 15) & (b >= g) & (l >= .2)] = PANTS
    return out


def absorb(labels, area, minimum=12):
    """Pedacinhos de uma região colados em outra (borda de braço e perna) assumem a região vizinha."""
    for k in (SKIN, SHIRT, PANTS, SHOES):
        lbl, n = ndi.label(labels == k)
        if not n:
            continue
        sizes = ndi.sum(labels == k, lbl, range(1, n + 1))
        small = np.isin(lbl, [i for i, size in enumerate(sizes, 1) if size < minimum]) & area
        if not small.any():
            continue
        others = [o for o in (SKIN, SHIRT, PANTS, SHOES) if o != k]
        counts = np.stack([ndi.uniform_filter(((labels == o) & ~small).astype(float), 7) for o in others])
        best = np.array(others, np.uint8)[counts.argmax(0)]
        labels[small] = np.where(counts.max(0) > 0, best, NONE)[small]


def thin_strokes(labels, area):
    """Traços de 1–2 px de uma região (contorno azulado ou creme) sem parte grossa ligada seguem o vizinho."""
    for k in (SKIN, SHIRT, PANTS, SHOES):
        mask = labels == k
        thick = ndi.binary_opening(mask, structure=np.ones((3, 3)))
        lbl, n = ndi.label(mask, structure=np.ones((3, 3)))
        if not n:
            continue
        has_thick = ndi.maximum(thick, lbl, range(1, n + 1))
        thin = np.isin(lbl, [i for i, t in enumerate(has_thick, 1) if not t]) & area
        if not thin.any():
            continue
        others = [o for o in (SKIN, SHIRT, PANTS, SHOES) if o != k]
        counts = np.stack([ndi.uniform_filter(((labels == o) & ~thin).astype(float), 7) for o in others])
        best = np.array(others, np.uint8)[counts.argmax(0)]
        labels[thin] = np.where(counts.max(0) > 0, best, NONE)[thin]


def bins(rgb):
    rgb = rgb.astype(int) >> 4
    return (rgb[..., 0] << 8) | (rgb[..., 1] << 4) | rgb[..., 2]


def shirt_shading(labels, relabel, classic_skin):
    """
    O Codex às vezes sombreia a camiseta com tom de pele. "Pele" nova cercada de camiseta, sem ligação
    com a pele que já existia (mãos, pescoço, rosto), é sombra da camiseta.
    """
    lbl, n = ndi.label((labels == SKIN) & relabel)
    old = ndi.binary_dilation(classic_skin, iterations=2)
    for i in range(1, n + 1):
        piece = lbl == i
        if (piece & old).any():
            continue
        ring = ndi.binary_dilation(piece, iterations=3) & ~piece
        if (labels[ring] == SHIRT).sum() >= .45 * ring.sum():
            labels[piece] = SHIRT


def detached_shirt(labels, relabel, limit=130):
    """
    Claro solto ao lado do tronco (cordas, escudo do instrumento, lençol revelados onde a jaqueta saiu)
    não é camiseta. Na dúvida fica sem rótulo: um pedaço pequeno de camiseta que não muda de cor é
    menos grave que um instrumento mudando de cor junto com a roupa.
    """
    lbl, n = ndi.label(labels == SHIRT, structure=np.ones((3, 3)))
    if n < 2:
        return
    sizes = ndi.sum(labels == SHIRT, lbl, range(1, n + 1))
    main = int(np.argmax(sizes)) + 1
    for i, size in enumerate(sizes, 1):
        piece = (lbl == i) & relabel
        if i == main or size >= limit or not piece.any():
            continue
        labels[piece] = NONE


def scene_shirt(labels, relabel):
    """
    Em quadro com cenário, o que aparece onde a jaqueta saiu (travesseiro, lençol) tem cor de
    camiseta mas fica fora do contorno do corpo. Vale o tronco (o maior pedaço, sem atravessar
    contorno) e os pedaços colados num braço (mangas); o resto perde o rótulo.
    """
    lbl, n = ndi.label(labels == SHIRT)
    if n < 2:
        return
    sizes = ndi.sum(labels == SHIRT, lbl, range(1, n + 1))
    main = int(np.argmax(sizes)) + 1
    for i in range(1, n + 1):
        piece = lbl == i
        if i == main or not (piece & relabel).any():
            continue
        ring = ndi.binary_dilation(piece, iterations=4) & ~piece
        if (labels[ring] == SKIN).sum() < .12 * ring.sum():
            labels[piece & relabel] = NONE


def grow_shirt(labels, colors, allowed):
    """
    A camiseta entre as abas da jaqueta antiga, sem rótulo no mapa careca, entra na região da camiseta.
    Cresce só a partir do tronco (o maior pedaço) e dentro da altura e da largura dele: o escudo claro
    do baixo, logo abaixo, e respingos de rótulo herdados em cima do instrumento não servem de semente.
    """
    lbl, n = ndi.label(labels == SHIRT, structure=np.ones((3, 3)))
    if not n:
        return
    seed = lbl == int(np.argmax(ndi.sum(labels == SHIRT, lbl, range(1, n + 1)))) + 1
    ys, xs = np.nonzero(seed)
    box = np.zeros(labels.shape, bool)
    box[max(0, ys.min() - 3):ys.max() + 4, max(0, xs.min() - 3):xs.max() + 4] = True
    candidates = (labels == NONE) & (colors == SHIRT) & allowed & box
    cross = ndi.generate_binary_structure(2, 1)
    for _ in range(30):
        grown = ndi.binary_dilation(seed, structure=cross) & candidates
        if not grown.any():
            break
        labels[grown] = SHIRT
        seed |= grown
        candidates &= ~grown


def stray_shirt(labels, area, shoes_near, legs):
    """Só o tronco é camiseta: claro solto perto do sapato é meia (calçado); o resto segue o vizinho."""
    lbl, n = ndi.label(labels == SHIRT, structure=np.ones((3, 3)))
    if n < 2:
        return
    sizes = ndi.sum(labels == SHIRT, lbl, range(1, n + 1))
    main = int(np.argmax(sizes)) + 1
    for i, size in enumerate(sizes, 1):
        piece = (lbl == i) & area
        if i == main or size > .35 * sizes[main - 1] or not piece.any():
            continue
        if (piece & shoes_near).sum() > .3 * piece.sum():
            labels[piece] = SHOES
            continue
        if (piece & legs).sum() < .5 * piece.sum():
            continue  # pedaço da camiseta separado por braço, alça ou instrumento
        ring = ndi.binary_dilation(piece, iterations=4) & ~piece
        around = [int(((labels == o) & ring).sum()) for o in (SKIN, PANTS, SHOES)]
        labels[piece] = (SKIN, PANTS, SHOES)[int(np.argmax(around))] if max(around) else NONE


def vote(labels, mask, rgb, passes=12):
    """
    Resolve os UNKNOWN de `mask` pelo rótulo mais comum na vizinhança 5×5. As dobras sombreadas da
    camiseta (até 219,165,133) são meio-tons quentes pouco alaranjados: nelas a camiseta vizinha
    pesa o triplo; nos mais alaranjados, pesa a pele.
    """
    r, b = rgb[..., 0].astype(int), rgb[..., 2].astype(int)
    shirtish = (r - b <= 96)
    order = np.array([SKIN, SHIRT, PANTS, SHOES], np.uint8)
    for _ in range(passes):
        todo = (labels == UNKNOWN) & mask
        if not todo.any():
            break
        counts = np.stack([ndi.uniform_filter((labels == k).astype(float), 5) for k in order])
        counts[1] *= np.where(shirtish, 3, 1)
        counts[0] *= np.where(shirtish, 1, 3)
        best = order[counts.argmax(0)]
        ok = todo & (counts.max(0) > 0)
        labels[ok] = best[ok]
    labels[labels == UNKNOWN] = NONE


def lower_zone(mp):
    """Onde ficam as pernas e os pés do quadro clássico (com o contorno), fora mãos e tronco."""
    low = np.isin(mp, (PANTS, SHOES))
    up = np.isin(mp, (SKIN, JACKET, SHIRT, HAIR))
    if not low.any():
        return low
    d_low = ndi.distance_transform_edt(~low)
    d_up = ndi.distance_transform_edt(~up) if up.any() else np.full(mp.shape, 1e9)
    return (d_low <= 12) & (d_low <= d_up)


def cut_cell(orig, omap, tpl, gen, scene, zone, furniture=False):
    """Devolve (imagem, mapa) do corte de shorts desenhado pelo Codex para uma célula 512×512."""
    body = np.isin(omap, (JACKET, SHIRT, PANTS))
    if not body.any():
        return orig.copy(), omap.copy()
    region = ndi.binary_dilation(body, iterations=12)
    anchor = (orig[..., 3] > 0) & ~ndi.binary_dilation(region, iterations=6)
    if anchor.sum() > 500:
        dy, dx = best_shift(gen, tpl, anchor)
        gen = np.roll(np.roll(gen, dy, 0), dx, 1)
    changed = np.abs(gen.astype(int) - tpl.astype(int)).sum(-1) > 40
    # Quadro solto (fundo verde): a área do corpo inteira vem do desenho novo, sem restos do contorno
    # e do halo antigos. Com cenário, só o que o Codex mudou, para não mexer em móvel e instrumento.
    area = region & (changed | body) if scene else region
    img = orig.copy()
    img[area, :3] = gen[area]
    img[area, 3] = np.where(green(gen[area]), 0, 255)
    img[img[..., 3] == 0] = 0
    # O mapa só muda onde havia roupa ou onde o Codex redesenhou: rosto, mãos, móvel e instrumento
    # que ficaram como estavam mantêm o rótulo (ou a falta dele) do quadro clássico.
    relabel = region & changed
    mp = omap.copy()
    # Roupa que o Codex não tocou: jaqueta "intacta" é rótulo errado do mapa careca (borda do baixo,
    # tênis); camiseta, calça e calçado intactos ficam como estavam.
    mp[region & ~changed & (omap == JACKET)] = NONE
    lab = classify(img[..., :3])
    lab[img[..., 3] == 0] = NONE
    mp[relabel] = lab[relabel]
    # Sapato redesenhado: tons claros no lugar do sapato continuam sapato.
    shoes = ndi.binary_dilation(omap == SHOES, iterations=3)
    mp[relabel & shoes & (mp == SHIRT)] = SHOES
    # Madeira e instrumento revelados com cor parecida com pele: cores que só o cenário tinha.
    if scene:
        opaque = orig[..., 3] > 0
        props = bins(orig[..., :3][opaque & (omap == NONE) & (orig[..., :3].astype(int).max(-1) >= 70)])
        skin = bins(orig[..., :3][opaque & (omap == SKIN)])
        mp[relabel & (mp == SKIN) & np.isin(bins(img[..., :3]), np.setdiff1d(props, skin))] = NONE
    vote(mp, relabel, img[..., :3])
    stray_shirt(mp, relabel, ndi.binary_dilation(omap == SHOES, iterations=14), zone)
    shirt_shading(mp, relabel, omap == SKIN)
    absorb(mp, relabel)
    thin_strokes(mp, relabel)
    detached_shirt(mp, relabel)
    if furniture:
        scene_shirt(mp, relabel)
    grow_shirt(mp, lab, region & (img[..., 3] > 0) & (omap == NONE) & ~changed)
    area = relabel
    # Só o maior conjunto ligado ao corpo antigo conta; respingos soltos saem do mapa.
    lbl, n = ndi.label(mp > 0, structure=np.ones((3, 3)))
    if n > 1:
        sizes = ndi.sum(mp > 0, lbl, range(1, n + 1))
        for i, size in enumerate(sizes, 1):
            piece = lbl == i
            if size < 40 and (piece & area).any():
                mp[piece] = NONE
    return img, mp


def despeckle(img, mp):
    """Tira pontinhos soltos (respingos do Codex) do quadro e do mapa."""
    lbl, n = ndi.label(img[..., 3] > 0, structure=np.ones((3, 3)))
    if n > 1:
        sizes = ndi.sum(img[..., 3] > 0, lbl, range(1, n + 1))
        small = np.isin(lbl, [i for i, size in enumerate(sizes, 1) if size < 80])
        img[small] = 0
        mp[small] = NONE
    return img, mp


def compose(base, bmap, legs, lmap, zone, keep_shirt):
    """`base` com as pernas (zona inferior do quadro clássico) trocadas pelas de `legs`."""
    take = zone.copy()
    if keep_shirt is not None:
        take &= ~(keep_shirt == SHIRT)
    img, mp = base.copy(), bmap.copy()
    img[take] = legs[take]
    mp[take] = lmap[take]
    return img, mp


def main():
    meta = json.loads((SRC / 'frames.json').read_text())
    files = {}
    for s in 'mf':
        for sheet in meta[s]:
            if only and only not in sheet['name']:
                continue
            tpl_sheet = np.asarray(Image.open(SRC / f"{sheet['name']}_tpl.png").convert('RGB'))
            gens = {}
            for v in ('tee', 'tank'):
                f = SRC / f"{v}_{sheet['name']}.png"
                if not f.exists():
                    print('faltando', f.name)
                    continue
                im = Image.open(f).convert('RGB')
                if im.size != (1536, 1024):
                    im = im.resize((1536, 1024), Image.NEAREST)
                gens[v] = np.asarray(im)
            for i, cell in enumerate(sheet['cells']):
                path, c = cell['file'], cell['cell']
                if path not in files:
                    files[path] = {
                        'orig': np.asarray(Image.open(ASSETS / path.replace('.png', '.bald.png')).convert('RGBA')),
                        'map': np.asarray(Image.open(ASSETS / path.replace('.png', '.bald.map.png')).convert('L')),
                        'out': {},
                    }
                f = files[path]
                X = slice(c * 512, c * 512 + 512)
                box = (slice((i // 3) * 512, (i // 3 + 1) * 512), slice((i % 3) * 512, (i % 3 + 1) * 512))
                orig, omap = f['orig'][:, X], f['map'][:, X]
                zone = lower_zone(omap)
                for v, gen in gens.items():
                    short, smap = cut_cell(orig, omap, tpl_sheet[box], gen[box], cell['scene'], zone, 'bed_sleep' in path or 'lamp_switch' in path)
                    longs = compose(short, smap, orig, omap, zone, smap)
                    cuts = {f'{v}short': (short, smap), v: longs}
                    if v == 'tee':
                        cuts['jshort'] = compose(orig, omap, short, smap, zone, None)
                    for name, (img, mp) in cuts.items():
                        if not cell['scene']:
                            despeckle(img, mp)
                        o = f['out'].setdefault(name, (np.zeros_like(f['orig']), np.zeros_like(f['map'])))
                        o[0][:, X], o[1][:, X] = img, mp
    for path, f in files.items():
        for name, (img, mp) in f['out'].items():
            base = ASSETS / path
            Image.fromarray(img, 'RGBA').save(base.with_suffix(f'.{name}.png'))
            Image.fromarray(mp).save(base.with_suffix(f'.{name}.map.png'))
            if debug:
                debug.mkdir(parents=True, exist_ok=True)
                tag = path.replace('/', '_').replace('.png', '')
                bg = Image.new('RGBA', (img.shape[1], img.shape[0]), (90, 90, 110, 255))
                bg.alpha_composite(Image.fromarray(img, 'RGBA'))
                both = Image.new('RGB', (img.shape[1], img.shape[0] * 2))
                both.paste(bg.convert('RGB'), (0, 0))
                both.paste(Image.fromarray(DEBUG_COLORS[mp]), (0, img.shape[0]))
                both.save(debug / f'{tag}.{name}.png')
        print('ok', path, sorted(f['out']))


if __name__ == '__main__':
    main()
