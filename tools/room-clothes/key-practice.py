"""Troca por transparência o fundo magenta das folhas de teclado e vocal nos cortes de roupa.

Uso: PRACTICE_KEY=1 node tools/build-keyboard.mjs && PRACTICE_KEY=1 node tools/build-vocal.mjs
     && .venv-art/bin/python tools/room-clothes/key-practice.py
Camadas: o mesmo com PRACTICE_LAYERS=1 e `key-practice.py --camadas`.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

LAYERS = tuple(f'l-{n}' for n in ('cargo', 'boots', 'bolt', 'jacket', 'hoodie', 'hoodie-preto'))
ASSETS = Path(__file__).resolve().parents[2] / 'apps/web/public/assets/room'
for s in 'mf':
    for inst in ('teclado', 'vocal'):
        for cut in LAYERS if '--camadas' in sys.argv else ('jshort', 'tee', 'teeshort', 'tank', 'tankshort'):
            path = ASSETS / f'play_{s}_{inst}.{cut}.png'
            img = np.array(Image.open(path).convert('RGBA'))
            key = (img[..., 0] == 255) & (img[..., 1] == 0) & (img[..., 2] == 255)
            img[key] = 0
            Image.fromarray(img, 'RGBA').save(path)
            print('ok', path.name, f'{key.mean():.0%} fundo')
