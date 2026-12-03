"""Recorta as peças de roupa (camadas) dos quadros do quarto a partir das folhas do Codex.

Cada peça foi desenhada pelo Codex por cima do corte de camiseta e calça (*.tee.png). Aqui sobra só
o que mudou: a peça, com o seu contorno, em PNG transparente do tamanho do quadro/folha:
- X.l-hoodie.png / X.l-hoodie-preto.png  moletom cinza e a versão preta (escurecida aqui);
- X.l-cargo.png, X.l-boots.png, X.l-bolt.png  calça cargo, coturno e estampa de raio;
- X.l-jacket.png + X.l-jacket.map.png  a jaqueta do quadro clássico (região 3, para recolorir).
O jogo empilha as camadas sobre o corte sem jaqueta (avatar/look-art.ts).

Uso: .venv-art/bin/python tools/room-clothes/layers.py [--debug <pasta>] [filtro]
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / 'apps/web/public/assets'
SRC = Path(__file__).resolve().parent / 'src'
ITEMS = ('hoodie', 'cargo', 'boots', 'bolt')
JACKET = 3

args = sys.argv[1:]
debug = Path(args[args.index('--debug') + 1]) if '--debug' in args else None
only = next((a for i, a in enumerate(args) if not a.startswith('--') and (i == 0 or args[i - 1] != '--debug')), '')


def green(rgb):
    rgb = rgb.astype(int)
    return (rgb[..., 1] > rgb[..., 0] + 60) & (rgb[..., 1] > rgb[..., 2] + 60)


def dark(rgb):
    return rgb.astype(int).max(-1) < 70


def best_shift(new, old, mask, reach=6):
    best, arg = None, (0, 0)
    for dy in range(-reach, reach + 1):
        for dx in range(-reach, reach + 1):
            s = np.roll(np.roll(new, dy, 0), dx, 1)
            score = np.abs(s.astype(int) - old.astype(int))[mask].sum()
            if best is None or score < best:
                best, arg = score, (dy, dx)
    return arg


def drop_small(mask, minimum):
    lbl, n = ndi.label(mask, structure=np.ones((3, 3)))
    if not n:
        return mask
    sizes = ndi.sum(mask, lbl, range(1, n + 1))
    return np.isin(lbl, [i for i, size in enumerate(sizes, 1) if size >= minimum])


def layer_cell(base, tpl, gen, minimum):
    """A peça numa célula: o que o Codex mudou perto do corpo, mais o contorno escuro em volta."""
    body = base[..., 3] > 0
    if not body.any():
        return np.zeros_like(base)
    region = ndi.binary_dilation(body, iterations=16)
    dy, dx = best_shift(gen, tpl, body)
    gen = np.roll(np.roll(gen, dy, 0), dx, 1)
    changed = (np.abs(gen.astype(int) - tpl.astype(int)).sum(-1) > 48) & region & ~green(gen)
    changed = drop_small(changed, minimum)
    mask = changed | (dark(gen) & ndi.binary_dilation(changed, iterations=2) & region)
    out = np.zeros_like(base)
    out[mask, :3] = gen[mask]
    out[mask, 3] = 255
    return out


def darken(img):
    """Moletom preto a partir do cinza: mesma arte, tons mais escuros; cordões claros ficam como estão."""
    out = img.copy()
    rgb = out[..., :3].astype(float)
    lum = rgb.mean(-1)
    grey = (out[..., 3] > 0) & (np.ptp(rgb, -1) < 28) & (lum > 60) & (lum < 200)
    rgb[grey] = rgb[grey] * .42 + np.array([6, 4, 10])
    out[..., :3] = rgb.clip(0, 255).astype(np.uint8)
    return out


def save_debug(tag, base, layer):
    if not debug:
        return
    debug.mkdir(parents=True, exist_ok=True)
    w, h = base.shape[1], base.shape[0]
    both = Image.new('RGBA', (w, h * 2), (90, 90, 110, 255))
    both.alpha_composite(Image.fromarray(base, 'RGBA'))
    both.alpha_composite(Image.fromarray(layer, 'RGBA'))
    both.alpha_composite(Image.fromarray(layer, 'RGBA'), (0, h))
    both.convert('RGB').save(debug / f'{tag}.png')


def main():
    meta = json.loads((SRC / 'frames.json').read_text())
    files = {}
    for s in 'mf':
        for sheet in meta[s]:
            if only and only not in sheet['name']:
                continue
            tpl_sheet = np.asarray(Image.open(SRC / f"l{sheet['name']}_tpl.png").convert('RGB'))
            gens = {}
            for item in ITEMS:
                f = SRC / f"{item}_{sheet['name']}.png"
                if not f.exists():
                    print('faltando', f.name)
                    continue
                im = Image.open(f).convert('RGB')
                gens[item] = np.asarray(im if im.size == (1536, 1024) else im.resize((1536, 1024), Image.NEAREST))
            for i, cell in enumerate(sheet['cells']):
                path, c = cell['file'], cell['cell']
                if path not in files:
                    files[path] = {
                        'tee': np.asarray(Image.open(ASSETS / path.replace('.png', '.tee.png')).convert('RGBA')),
                        'classic': np.asarray(Image.open(ASSETS / path.replace('.png', '.bald.png')).convert('RGBA')),
                        'map': np.asarray(Image.open(ASSETS / path.replace('.png', '.bald.map.png')).convert('L')),
                        'out': {},
                    }
                f = files[path]
                X = slice(c * 512, c * 512 + 512)
                box = (slice((i // 3) * 512, (i // 3 + 1) * 512), slice((i % 3) * 512, (i % 3 + 1) * 512))
                base = f['tee'][:, X]
                for item, gen in gens.items():
                    layer = layer_cell(base, tpl_sheet[box], gen[box], 12 if item == 'bolt' else 40)
                    f['out'].setdefault(item, np.zeros_like(f['tee']))[:, X] = layer
                # Jaqueta do quadro clássico: a região 3 do mapa e o contorno escuro colado nela.
                classic, cmap = f['classic'][:, X], f['map'][:, X]
                # Pedacinhos soltos de "jaqueta" no mapa careca (anel do cabelo, respingos) não são jaqueta.
                # ... e jaqueta de verdade some no corte de camiseta: o que ficou igual lá (borda do baixo,
                # tênis, mecha de cabelo com rótulo errado no mapa careca) não é jaqueta.
                gone = np.abs(classic[..., :3].astype(int) - base[..., :3].astype(int)).sum(-1) > 40
                jacket = drop_small((cmap == JACKET) & (gone | (base[..., 3] == 0)), 150)
                mask = jacket | (dark(classic[..., :3]) & (classic[..., 3] > 0) & ndi.binary_dilation(jacket, iterations=3))
                layer = np.zeros_like(classic)
                layer[mask] = classic[mask]
                f['out'].setdefault('jacket', np.zeros_like(f['tee']))[:, X] = layer
                f['out'].setdefault('jacket.map', np.zeros_like(f['map']))[:, X] = np.where(jacket, JACKET, 0)
    for path, f in files.items():
        base = ASSETS / path
        for name, img in f['out'].items():
            if name == 'jacket.map':
                Image.fromarray(img).save(base.with_suffix('.l-jacket.map.png'))
                continue
            Image.fromarray(img, 'RGBA').save(base.with_suffix(f'.l-{name}.png'))
            save_debug(f"{path.replace('/', '_').replace('.png', '')}.l-{name}", f['tee'], img)
            if name == 'hoodie':
                black = darken(img)
                Image.fromarray(black, 'RGBA').save(base.with_suffix('.l-hoodie-preto.png'))
                save_debug(f"{path.replace('/', '_').replace('.png', '')}.l-hoodie-preto", f['tee'], black)
        print('ok', path, sorted(f['out']))


if __name__ == '__main__':
    main()
