"""Calcula, para cada quadro do quarto, onde a cabeça está em relação ao boneco do criador.

Compara a cabeça careca do corpo base do criador com a de cada quadro careca, pela cor, e acha escala, rotação e deslocamento. O jogo usa essa
transformação para desenhar o cabelo e o rosto escolhidos por cima do quadro careca.

O rosto escolhido só é desenhado nos quadros em que o boneco está acordado (não deitado na cama).

Grava packages/shared/src/head-poses.ts.
Uso: python3 tools/room-hair/fit-head-poses.py [lista.json]
Com uma lista própria (ex.: care_frames.json), calcula só os quadros dela e junta ao arquivo existente.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / 'apps/web/public/assets'
SRC = Path(__file__).resolve().parent / 'src'
OUT = ROOT / 'packages/shared/src/head-poses.ts'
HAIR, SKIN = 2, 1
NECK = 10  # linhas de pescoço acima da gola que ficam fora da referência
WIDE_RETRY = 120  # diferença média de cor acima da qual o encaixe é considerado ruim
SCALP_RETRY = 140  # acima disso o rosto não serve de referência: usa só o topo da cabeça
SCALP_ROWS = 30
SCENE_SCALE = 256 / 384  # boneco 512 desenhado a 256 px num recorte de 384 px mostrado em 512


def load_mask(path, cell):
    m = np.asarray(Image.open(ASSETS / path.replace('.png', '.map.png')).crop((cell * 512, 0, cell * 512 + 512, 512)))
    return m


def load_rgb(path, cell):
    """Quadro careca (gerado por assemble-bald.py): a cabeça sem cabelo é rígida e fácil de achar."""
    img = Image.open(ASSETS / path.replace('.png', '.bald.png')).convert('RGBA').crop((cell * 512, 0, cell * 512 + 512, 512))
    return np.asarray(img).astype(np.float32)


SEXES = {'m': 'masculina', 'f': 'feminina'}


def head_reference(s):
    """Cabeça careca do corpo base do criador, acima da gola da roupa do idle_0."""
    rgba = np.asarray(Image.open(ASSETS / f'avatar/{SEXES[s]}/base/corpo.png').convert('RGBA')).astype(np.float32)
    mp = load_mask(f'character/{s}/idle_0.png', 0)
    # Primeira linha com roupa de verdade: o mapa pode ter pixels soltos de roupa no meio do
    # cabelo, e um deles já cortou a referência a uma fatia do topo da careca (giro errado).
    clothes = np.isin(mp, [3, 4]).sum(1)
    clothes_top = int(np.where(clothes >= 20)[0][0])
    mask = rgba[..., 3] > 0
    # Fica só a cabeça: o pescoço acompanha o tronco, não o giro da cabeça.
    mask[clothes_top - NECK:] = False
    return rgba[..., :3], mask


def centroid(m):
    ys, xs = np.where(m)
    return np.array([xs.mean(), ys.mean()])


class Matcher:
    """Compara a cabeça de referência transformada com o quadro (diferença média de cor)."""

    def __init__(self, ref_rgb, ref_mask, frame_rgb):
        self.ref, self.rm, self.frame = ref_rgb, ref_mask, frame_rgb
        self.c0 = centroid(ref_mask)

        ys, xs = np.where(ref_mask)
        self.full = (ys, xs)
        self.sparse = (ys[::7], xs[::7])

    def score(self, s, t, c1, coarse=False):
        ys, xs = self.sparse if coarse else self.full
        cos, sin = math.cos(t), math.sin(t)
        dx, dy = xs - self.c0[0], ys - self.c0[1]
        px = np.rint(s * (cos * dx - sin * dy) + c1[0]).astype(int)
        py = np.rint(s * (sin * dx + cos * dy) + c1[1]).astype(int)
        ok = (px >= 0) & (px < 512) & (py >= 0) & (py < 512)
        if ok.sum() < 0.7 * len(xs):
            return 1e9
        diff = np.abs(self.frame[py[ok], px[ok], :3] - self.ref[ys[ok], xs[ok]]).sum(-1)
        return float(diff.mean())


def fit(ref_rgb, ref_mask, frame_rgb, hf, scales, angles_deg):
    m = Matcher(ref_rgb, ref_mask, frame_rgb)
    # Ponto de partida: o centro da cabeça fica um pouco abaixo do centro do cabelo.
    cf = centroid(hf)
    angles = np.radians(angles_deg)
    best = (1e9, None)
    span = 24 if scales[0] < 0.9 else 40
    coarse = []
    for s in scales:
        for t in angles:
            for dx in range(-span, span + 1, 6):
                for dy in range(-span, span + 1, 6):
                    c1 = cf + [dx, dy]
                    coarse.append((m.score(s, t, c1, coarse=True), (s, t, c1)))
    coarse.sort(key=lambda x: x[0])
    for _, cand in coarse[:8]:
        sc = m.score(*cand)
        if sc < best[0]:
            best = (sc, cand)
    for step_t, step_s, step_xy in ((3, 0.02, 3), (2, 0.01, 2), (1, 0.005, 1), (1, 0.005, 1)):
        s, t, c1 = best[1]
        for ds in (-step_s, 0, step_s):
            for dt in np.radians([-step_t, 0, step_t]):
                for dx in (-step_xy, 0, step_xy):
                    for dy in (-step_xy, 0, step_xy):
                        cand = (float(np.clip(s + ds, scales.min(), scales.max())), t + dt, c1 + [dx, dy])
                        sc = m.score(*cand)
                        if sc < best[0]:
                            best = (sc, cand)
    s, t, c1 = best[1]
    return best[0], s, t, m.c0, c1


def matrix(s, t, c0, c1):
    """Matriz [a, b, c, d, e, f] do canvas: x' = a·x + c·y + e, y' = b·x + d·y + f."""
    cos, sin = math.cos(t), math.sin(t)
    a, b, c, d = s * cos, s * sin, -s * sin, s * cos
    e = c1[0] - (a * c0[0] + c * c0[1])
    f = c1[1] - (b * c0[0] + d * c0[1])
    return [round(v, 4) for v in (a, b, c, d, e, f)]


def angle_range(path, cell):
    """Inclinação plausível da cabeça: deitado na cama gira bastante; no resto, pouco."""
    if 'bed_sleep' in path:
        return np.arange(-20, 21, 4) if cell < 5 else np.arange(-60, 11, 4)
    return np.arange(-15, 16, 3)


def station_poses(base, instrument, frames):
    """Os geradores de teclado e vocal posicionam a cabeça a partir do idle_0."""
    result = []
    for i in range(frames):
        phase = 2 * math.pi * i / frames
        if instrument == 'teclado':
            dx = dy = 5 * (1 - math.cos(phase)) / 2 * SCENE_SCALE
        else:
            dx = 5 + 8 * math.sin(phase - .22)
            dy = 1.5 - 2.1 * math.cos(phase * 2 - .3)
        m = [v * SCENE_SCALE for v in base]
        m[4] += (700 - 128 - 568) / .75 + dx
        m[5] += (480 - 372) / .75 + dy
        result.append({'m': [round(v, 4) for v in m], 'face': True})
    return result


def main():
    only = sys.argv[1] if len(sys.argv) > 1 else None
    meta = json.loads((SRC / (only or 'frames.json')).read_text())
    poses = {}
    # Lista própria: parte das poses que já existem e só acrescenta as novas.
    known = json.loads(OUT.read_text().split('= ', 1)[1].rsplit(';', 1)[0]) if only else {}
    report = []
    for s, sex in (('m', 'masculina'), ('f', 'feminina')):
        ref_rgb, ref_mask = head_reference(s)
        poses[sex] = known.get(sex, {})
        for cell in ([c for sheet in meta[s] for c in sheet['cells']] if only else []):
            poses[sex].pop(cell['file'].removesuffix('.png'), None)
        cells = [cell for sheet in meta[s] for cell in sheet['cells']
                 if not cell['file'].endswith(('_teclado.png', '_vocal.png'))]
        # 1ª passada: escala livre. Cada folha foi desenhada numa escala só: fica a mediana.
        first = {}
        for cell in cells:
            path, c = cell['file'], cell['cell']
            if cell['zoom'] != 2:
                continue
            hf = load_mask(path, c) == HAIR
            r = fit(ref_rgb, ref_mask, load_rgb(path, c), hf, np.arange(0.42, 0.70, 0.03), angle_range(path, c))
            first.setdefault(path, []).append(r[1])
        for cell in cells:
            path, c = cell['file'], cell['cell']
            hf = load_mask(path, c) == HAIR
            key = path.removesuffix('.png')
            med = float(np.median(first[path])) if path in first else 1.0
            score, sc, t, c0, c1 = fit(ref_rgb, ref_mask, load_rgb(path, c), hf,
                                       np.array([med - 0.02, med, med + 0.02]), angle_range(path, c))
            lying = 'bed_sleep' in path
            # Encaixe ruim fora da cama: a cabeça pode estar mais inclinada que o normal (rindo
            # para trás no teclado). Tenta giros maiores e só troca se melhorar bastante.
            if score > WIDE_RETRY and not lying:
                wide = fit(ref_rgb, ref_mask, load_rgb(path, c), hf,
                           np.array([med - 0.02, med, med + 0.02]), np.arange(-33, 34, 3))
                if wide[0] < 0.85 * score:
                    score, sc, t, c0, c1 = wide
            # Ainda muito ruim: o rosto do quadro não parece o da referência (cabeça jogada para
            # trás, boca aberta). Encaixa só pelo topo da careca, que não muda com a expressão.
            # Esse encaixe erra o giro em cabeças normais, por isso só vale como último recurso.
            if score > SCALP_RETRY and not lying:
                scalp = ref_mask.copy()
                scalp[np.where(ref_mask.any(1))[0].min() + SCALP_ROWS:] = False
                _, sc, t, c0, c1 = fit(ref_rgb, scalp, load_rgb(path, c), hf,
                                       np.array([med - 0.04, med - 0.02, med]), np.arange(-33, 34, 3))
                report.append(f'  {key}#{c}: encaixe pelo topo da cabeça')
            poses[sex].setdefault(key, [])
            while len(poses[sex][key]) <= c:
                poses[sex][key].append(None)
            # Rosto escolhido só com o boneco acordado (não deitado na cama).
            poses[sex][key][c] = {'m': matrix(sc, t, c0, c1), 'face': not lying or c < 5}
            report.append(f'{sex} {key}#{c} dif={score:.0f} s={sc:.2f} rot={math.degrees(t):.0f}')
        base = poses[sex][f'character/{s}/idle_0'][0]['m']
        for instrument in () if only else ('teclado', 'vocal'):
            key = f'room/play_{s}_{instrument}'
            with Image.open(ASSETS / (key + '.png')) as sheet:
                poses[sex][key] = station_poses(base, instrument, sheet.width // 512)
    print('\n'.join(report))
    ts = ('// Gerado por tools/room-hair/fit-head-poses.py — não editar à mão.\n'
          '// Onde fica a cabeça do boneco em cada quadro do quarto, em relação ao boneco 512 do criador:\n'
          '// matriz de canvas [a, b, c, d, e, f] e se o rosto escolhido pode ser desenhado nesse quadro.\n'
          "import type { Sex } from './character';\n\n"
          'export interface HeadPose { m: readonly [number, number, number, number, number, number]; face: boolean }\n\n'
          'export const HEAD_POSES: Record<Sex, Record<string, readonly HeadPose[]>> = '
          + json.dumps(poses, indent=2) + ';\n')
    OUT.write_text(ts)


if __name__ == '__main__':
    main()
