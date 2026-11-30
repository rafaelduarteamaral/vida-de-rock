"""Monta as versões carecas dos quadros do quarto a partir das folhas do Codex.

Para cada célula de tools/room-hair/src/{m,f}_baldN.png, devolve ao quadro original só os pixels
da área do cabelo (região 2 do .map.png, um pouco dilatada). Grava, ao lado de cada arquivo:
- <nome>.bald.png      quadro/folha sem cabelo;
- <nome>.bald.map.png  mapa de regiões com a antiga área do cabelo reclassificada (pele ou nada).

Uso: python3 tools/room-hair/assemble-bald.py [lista.json]
Com uma lista própria (ex.: care_frames.json, dos quadros de carinho), monta só os quadros dela.
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / 'apps/web/public/assets'
SRC = Path(__file__).resolve().parent / 'src'
HAIR, SKIN, NONE = 2, 1, 0


def is_skin(rgb):
    r, g, b = (rgb[..., i].astype(int) for i in range(3))
    return (r >= 150) & (r > g) & (g > b) & (r - b >= 50) & (r - g >= 25) & (r - g <= 110)


def green(rgb):
    rgb = rgb.astype(int)  # em uint8, "r + 60" estoura e a pele clara passaria por verde
    return (rgb[..., 1] > rgb[..., 0] + 60) & (rgb[..., 1] > rgb[..., 2] + 60)


def best_shift(new, old, mask, reach=3):
    """O Codex às vezes desloca a célula inteira; acha o deslocamento que melhor encaixa."""
    best, arg = None, (0, 0)
    for dy in range(-reach, reach + 1):
        for dx in range(-reach, reach + 1):
            s = np.roll(np.roll(new, dy, 0), dx, 1)
            score = np.abs(s.astype(int) - old.astype(int))[mask].sum()
            if best is None or score < best:
                best, arg = score, (dy, dx)
    return arg


def main():
    only = sys.argv[1] if len(sys.argv) > 1 else None
    meta = json.loads((SRC / (only or 'frames.json')).read_text())
    images, maps = {}, {}
    for s in 'mf':
        for sheet in meta[s]:
            gen = SRC / f"{sheet['name']}.png"
            if not gen.exists():
                print('faltando', gen.name)
                continue
            out = np.asarray(Image.open(gen).convert('RGB'))
            for i, cell in enumerate(sheet['cells']):
                path, c = cell['file'], cell['cell']
                if path.endswith(('_vocal.png', '_teclado.png')):
                    continue  # Estas estações usam o próprio idle careca, em todos os quadros.
                if path not in images:
                    images[path] = np.asarray(Image.open(ASSETS / path).convert('RGBA')).copy()
                    maps[path] = np.asarray(Image.open(ASSETS / path.replace('.png', '.map.png'))).copy()
                img, mp = images[path], maps[path]
                sub = out[(i // 3) * 512:(i // 3 + 1) * 512, (i % 3) * 512:(i % 3 + 1) * 512]
                x0, y0, size = cell['crop']
                X = c * 512 + x0
                if cell['zoom'] == 2:
                    sub = np.asarray(Image.fromarray(sub).resize((size, size), Image.NEAREST))
                orig = img[y0:y0 + size, X:X + size]
                omap = mp[y0:y0 + size, X:X + size]
                hair = omap == HAIR
                near = ndi.binary_dilation(hair, iterations=20 if cell['zoom'] == 1 else 8)  # o contorno do cabelo é grosso
                dy, dx = best_shift(sub, orig[..., :3], ~near & (orig[..., 3] > 0), 20 if cell['zoom'] == 1 else 4)
                sub = np.roll(np.roll(sub, dy, 0), dx, 1)
                # Cabelo + o que o Codex mudou em volta dele (o contorno escuro do cabelo).
                changed = np.abs(sub.astype(int) - orig[..., :3].astype(int)).sum(-1) > 40
                if cell['zoom'] == 1:
                    # O quadro tem um halo semitransparente; no molde ele virou verde-escuro.
                    changed |= green(sub) & (orig[..., 3] > 0)
                area = ndi.binary_dilation(hair, iterations=1) | (near & changed)
                if cell['zoom'] == 1:
                    area |= near & green(sub)
                patch = orig.copy()
                patch[area, :3] = sub[area]
                if cell['zoom'] == 1:  # quadro do personagem sobre fundo transparente
                    patch[area, 3] = np.where(green(sub[area]), 0, 255)
                    patch[area & (patch[..., 3] == 0)] = 0
                newmap = omap.copy()
                newmap[area & (omap == HAIR)] = NONE
                newmap[area & is_skin(patch[..., :3]) & (patch[..., 3] > 0)] = SKIN
                img[y0:y0 + size, X:X + size] = patch
                mp[y0:y0 + size, X:X + size] = newmap
    for path, img in images.items():
        base = ASSETS / path
        Image.fromarray(img, 'RGBA').save(base.with_suffix('.bald.png'))
        Image.fromarray(maps[path]).save(base.with_suffix('.bald.map.png'))
        print('ok', path)
    for builder in () if only else ('build-keyboard.mjs', 'build-vocal.mjs'):
        subprocess.run(['node', str(ROOT / 'tools' / builder)], check=True)


if __name__ == '__main__':
    main()
