"""Mapas de regiões dos quadros de carinho (character/{m,f}/care_1..5.png).

O classificador geral (tools/build-color-maps.mjs) foi feito para o boneco de pé e erra no boneco
agachado: corta o cabelo numa linha, marca rosto e mão como camiseta. Aqui cada quadro agachado é
rotulado pela cor, usando como gabarito o care_0 (o mesmo boneco de pé, cujo mapa é bom):
1. cada pixel recebe a região da cor mais parecida no gabarito;
2. calçado só vale perto do chão; branco solto no rosto ou na mão não é camiseta nem calçado;
   em volta e acima do rosto tudo é cabelo; cabelo longe da cabeça é sombra de roupa;
3. manchas pequenas viram a região que as cerca.
Uso: uv run --with pillow --with numpy --with scipy python tools/build-care-maps.py
Depois: tools/room-hair/assemble-bald.py care_frames.json e fit-head-poses.py care_frames.json.
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

ASSETS = Path(__file__).resolve().parents[1] / 'apps/web/public/assets/character'
NONE, SKIN, HAIR, JACKET, SHIRT, PANTS, SHOES = range(7)
SPECK = 140  # manchas menores que isso são absorvidas pela vizinhança


def load(s, i):
    art = np.asarray(Image.open(ASSETS / s / f'care_{i}.png').convert('RGBA')).astype(int)
    return art


def palette(s):
    """Cores do gabarito (care_0) e a região mais comum de cada uma."""
    art = load(s, 0)
    mp = np.asarray(Image.open(ASSETS / s / 'care_0.map.png').convert('L'))
    solid = art[..., 3] > 128
    colors = (art[..., :3][solid] // 4) * 4
    labels = mp[solid]
    uniq, inv = np.unique(colors, axis=0, return_inverse=True)
    votes = np.zeros((len(uniq), 7), int)
    np.add.at(votes, (inv.ravel(), labels), 1)
    # Linha de cima do calçado (ignora pontinhos soltos de calçado perdidos pelo corpo).
    shoe_top = np.where((mp == SHOES).sum(1) >= 12)[0].min()
    rgb = art[..., :3]
    luma = rgb[..., 0] * .299 + rgb[..., 1] * .587 + rgb[..., 2] * .114
    # Quão clara a jaqueta chega a ser no gabarito: acima disso, "jaqueta" esbranquiçada é cordão/camiseta.
    jacket_max = float(np.percentile(luma[solid & (mp == JACKET)], 98))
    return cKDTree(uniq), votes.argmax(1), shoe_top, jacket_max


def ring_label(labels, comp, solid, allow_none=True, reach=3):
    """Região mais comum em volta de uma mancha."""
    ring = ndi.binary_dilation(comp, iterations=reach) & ~comp & solid
    if not ring.any():
        return NONE
    counts = np.bincount(labels[ring], minlength=7)
    if not allow_none:
        counts[NONE] = 0
    return int(counts.argmax())


def fill_holes(labels, solid, luma):
    """Pedaços claros da arte que ficaram sem região (dedos, dobras do capuz) entram na região vizinha."""
    for _ in range(3):
        # Claro sem região é sempre buraco; escuro só conta se for mais largo que um traço de contorno.
        light = solid & (labels == NONE) & (luma >= 95)
        dark = ndi.binary_opening(solid & (labels == NONE) & (luma >= 50), np.ones((3, 3), bool))
        comps, n = ndi.label(light | dark)
        for k in range(1, n + 1):
            comp = comps == k
            # Peça toda cercada de contorno (cordão do capuz): olha mais longe para achar a vizinha.
            labels[comp] = ring_label(labels, comp, solid, allow_none=False, reach=3) or ring_label(labels, comp, solid, allow_none=False, reach=8)
    return labels


def despeckle(labels, solid, luma, passes=3):
    for _ in range(passes):
        for lab in range(7):
            comps, n = ndi.label((labels == lab) & solid)
            if not n:
                continue
            sizes = ndi.sum(np.ones_like(comps), comps, range(1, n + 1))
            for k in np.where(sizes < SPECK)[0]:
                comp = comps == k + 1
                # Contorno (NONE) fino entre duas regiões é normal: só mancha de região é absorvida.
                if lab == NONE:
                    continue
                # Mancha clara nunca vira "sem região": só o que é escuro como contorno.
                labels[comp] = ring_label(labels, comp, solid, allow_none=luma[comp].mean() < 70)
    return labels


def tidy_cords(labels, solid, art, jacket_max):
    """Cordões do capuz e pontos da camiseta: branco marcado como jaqueta ou pele vira camiseta."""
    rgb = art[..., :3]
    luma = rgb[..., 0] * .299 + rgb[..., 1] * .587 + rgb[..., 2] * .114
    pale = (rgb.max(-1) - rgb.min(-1) < 70) & (luma > jacket_max + 45)
    labels[(labels == JACKET) & pale] = SHIRT
    comps, n = ndi.label(labels == SKIN)
    for k in range(1, n + 1):
        comp = comps == k
        if comp.sum() < 60 and ring_label(labels, comp, solid, allow_none=False) == SHIRT:
            labels[comp] = SHIRT
    return labels


def build(s, i, tree, votes, shoe_top, jacket_max):
    art = load(s, i)
    solid = art[..., 3] > 128
    _, idx = tree.query((art[..., :3][solid] // 4) * 4)
    labels = np.zeros(art.shape[:2], np.uint8)
    labels[solid] = votes[idx]
    ys = np.arange(labels.shape[0])[:, None] * np.ones((1, labels.shape[1]), int)
    rgb = art[..., :3]
    luma = rgb[..., 0] * .299 + rgb[..., 1] * .587 + rgb[..., 2] * .114
    # Calçado só existe perto do chão; acima disso, branco é camiseta (ou sujeira, resolvida abaixo).
    labels[(labels == SHOES) & (ys < shoe_top - 24)] = SHIRT
    # Camiseta creme na sombra fica com tom de pele: abaixo do rosto, "pele" pouco avermelhada é camiseta
    # (a pele tem bem mais vermelho que azul; o creme da camiseta, não).
    creamy = (rgb[..., 0] - rgb[..., 2] < 86) & (rgb[..., 2] > 140)
    # A camiseta é sempre clara: cinza médio com rótulo de camiseta é dobra da jaqueta junto dos cordões.
    labels[(labels == SHIRT) & (luma < 150)] = JACKET
    # Camiseta fica no tronco: pedaços brancos cercados de pele (olho, dente, brilho da mão) não são roupa.
    comps, n = ndi.label(labels == SHIRT)
    for k in range(1, n + 1):
        comp = comps == k
        around = ring_label(labels, comp, solid, allow_none=False)
        if around == SKIN and comp.sum() < 900:
            labels[comp] = NONE if comp.sum() < 60 else SKIN
    # Cabelo só existe na cabeça: longe do rosto, tom de cabelo é sombra de roupa.
    skin = labels == SKIN
    comps, n = ndi.label(skin)
    if n:
        sizes = ndi.sum(skin, comps, range(1, n + 1))
        cy = np.array(ndi.center_of_mass(skin, comps, range(1, n + 1)))
        # O rosto é a maior mancha de pele da metade de cima do boneco.
        top = np.where(solid.any(1))[0].min()
        height = np.where(solid.any(1))[0].max() - top
        upper = [k for k in range(n) if cy[k][0] < top + height * 0.45]
        if upper:
            face = max(upper, key=lambda k: sizes[k])
            fy, fx = cy[face]
            dist = np.hypot(ys - fy, np.arange(labels.shape[1])[None, :] - fx)
            # Cabelo curto (m) fica bem junto da cabeça; o comprido (f) desce até o ombro.
            far = dist > (100 if s == 'm' else 140)
            # Em volta e acima do rosto só há cabelo: tom de roupa ali é mecha clara ou sombra do cabelo.
            crown = (dist < 105) & (ys < fy + 4) & np.isin(labels, (JACKET, SHIRT, PANTS))
            labels[crown] = HAIR
            labels[(labels == SKIN) & creamy & (ys > fy + 48)] = SHIRT
            # Abaixo do queixo (m) ou do ombro (f) não há cabelo: é sombra de roupa.
            far |= ys > fy + (58 if s == 'm' else 115)
            hair_far = (labels == HAIR) & far
            comps2, m = ndi.label(hair_far)
            for k in range(1, m + 1):
                comp = comps2 == k
                labels[comp] = ring_label(np.where(labels == HAIR, NONE, labels), comp, solid, allow_none=False) or JACKET
    # Junto do chão só há calça e calçado: o que não é calça nem contorno escuro é calçado
    # (cano escuro, faixas e sola incluídos).
    labels[(ys >= shoe_top - 6) & solid & (labels != PANTS) & (luma >= 70)] = SHOES
    labels[(ys >= shoe_top - 24) & (ys < shoe_top - 6) & np.isin(labels, (JACKET, HAIR, SHIRT))] = NONE
    labels = fill_holes(labels, solid, luma)
    labels = despeckle(labels, solid, luma)
    labels = fill_holes(labels, solid, luma)
    labels = tidy_cords(labels, solid, art, jacket_max)
    labels[~solid] = NONE
    Image.fromarray(labels).save(ASSETS / s / f'care_{i}.map.png')
    return np.bincount(labels.ravel(), minlength=7)[1:]


for s in 'mf':
    tree, votes, shoe_top, jacket_max = palette(s)
    for i in range(1, 6):
        print(s, i, build(s, i, tree, votes, shoe_top, jacket_max))
    # O care_0 vem do classificador geral; só o retoque dos cordões é refeito aqui.
    art0 = load(s, 0)
    path0 = ASSETS / s / 'care_0.map.png'
    mp0 = np.asarray(Image.open(path0).convert('L')).copy()
    Image.fromarray(tidy_cords(mp0, art0[..., 3] > 128, art0, jacket_max)).save(path0)
