"""Monta os moldes para o Codex redesenhar a roupa do boneco em todos os quadros do quarto.

Cada célula 512×512 de um molde 1536×1024 (grade 3×2) é um quadro careca inteiro (*.bald.png):
os do personagem (parado, andando, carinho) sobre verde puro; os de cenário (cama, abajur, tocar)
com o próprio cenário. Teclado e vocal não entram: são montados do idle (build-keyboard/vocal).

Grava tools/room-clothes/src/{m,f}_N_tpl.png, {m,f}_ref.png (corpo do criador, para o formato de
braços e pernas) e frames.json (de onde veio cada célula).
Uso: .venv-art/bin/python tools/room-clothes/build-templates.py
"""
import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / 'apps/web/public/assets'
OUT = Path(__file__).resolve().parent / 'src'
SCENES = ['bed_sleep_{s}', 'lamp_switch_{s}', 'play_{s}_guitarra', 'play_{s}_violao', 'play_{s}_baixo', 'play_{s}_bateria']
GREEN = (0, 255, 0)


def frames_of(s):
    out = [(f'character/{s}/{a}_{i}.png', 0, False) for a, n in (('idle', 4), ('walk', 6), ('care', 6)) for i in range(n)]
    for name in SCENES:
        sheet = f'room/{name.format(s=s)}.png'
        out += [(sheet, c, True) for c in range(Image.open(ASSETS / sheet).width // 512)]
    return out


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    # `--camadas`: moldes para as peças (moletom, cargo, coturno, estampa), desenhadas sobre o corte
    # de camiseta e calça comprida já montado (*.tee.png). Mesma grade e frames.json dos cortes.
    layers = '--camadas' in sys.argv
    suffix, prefix = ('.tee.png', 'l') if layers else ('.bald.png', '')
    meta = {}
    for s in 'mf':
        cells = []
        for path, c, scene in frames_of(s):
            img = Image.open(ASSETS / path.replace('.png', suffix)).convert('RGBA').crop((c * 512, 0, c * 512 + 512, 512))
            bg = Image.new('RGBA', (512, 512), GREEN + (255,))
            bg.alpha_composite(img)
            cells.append((bg.convert('RGB'), {'file': path, 'cell': c, 'scene': scene}))
        sheets = []
        for n in range(0, len(cells), 6):
            tpl = Image.new('RGB', (1536, 1024), GREEN)
            group = cells[n:n + 6]
            for i, (im, _) in enumerate(group):
                tpl.paste(im, ((i % 3) * 512, (i // 3) * 512))
            name = f'{s}_{n // 6 + 1}'
            tpl.save(OUT / f'{prefix}{name}_tpl.png')
            sheets.append({'name': name, 'cells': [m for _, m in group]})
        meta[s] = sheets
        if layers:
            continue
        body = Image.open(ASSETS / f"avatar/{'masculina' if s == 'm' else 'feminina'}/base/corpo.png").convert('RGBA')
        ref = Image.new('RGBA', body.size, GREEN + (255,))
        ref.alpha_composite(body)
        ref.convert('RGB').save(OUT / f'{s}_ref.png')
    if not layers:
        (OUT / 'frames.json').write_text(json.dumps(meta, indent=1))
    print({s: [(x['name'], len(x['cells'])) for x in v] for s, v in meta.items()})


if __name__ == '__main__':
    main()
