import { HEAD_POSES, STAGE_JACKETS, baseCut, bodyCut, bodyLayers, classicLook, type CharacterLook } from '@vida-musical/shared';
import { loadImage } from '../core/assets';
import { ctx2d } from '../core/dom';
import { headLayers, loadHeadLayers, LAYER_SIZE } from './compose';
import { loadRecolored, type Palette } from './recolor';

// Arte do quarto com o visual do criador: as cores vêm de avatar/recolor e, quando o cabelo ou o
// rosto não são os originais, cada quadro é desenhado careca (arquivos .bald.png, gerados por
// tools/room-hair) com o cabelo e o rosto escolhidos encaixados na cabeça (HEAD_POSES). Os cortes de
// roupa diferentes do clássico (sem jaqueta, regata, shorts) têm arte própria, sempre careca
// (arquivos .tee.png, .tank.png..., gerados por tools/room-clothes).

/** O visual pede outra cabeça além da original? */
export const hasCustomHead = (look: CharacterLook): boolean => look.hair !== 'original' || look.face !== 'original';

/**
 * Visual usado para escolher a arte: a cabeça e as roupas salvas. Jaqueta de palco em uso conta
 * como jaqueta, mesmo que o personagem salvo esteja sem nenhuma.
 */
export function artLookOf(saved: CharacterLook | null | undefined, stageJacket?: string): CharacterLook {
  const look = { ...classicLook(saved?.sex ?? 'masculina'), mirror: saved?.mirror ?? false };
  if (!saved) return look;
  const outer = stageJacket && STAGE_JACKETS[stageJacket] ? 'jaqueta_couro' : saved.outer;
  return { ...look, hair: saved.hair, hairColor: saved.hairColor, face: saved.face, skin: saved.skin, top: saved.top, outer, bottom: saved.bottom, shoes: saved.shoes };
}

type LookArt = Awaited<ReturnType<typeof loadRecolored>>;
const cache = new Map<string, Promise<LookArt>>();

/**
 * Bordas duras: cada pixel fica cheio ou vazio. As peças encaixadas por cima do quadro (cabelo e
 * rosto do criador, que ainda são reduzidos para caber na cabeça, e as camadas de roupa) têm bordas
 * meio transparentes; misturadas com a pele e a roupa de baixo, viravam pontinhos claros ao longo do
 * contorno (serrilhado) e um quadrado claro em volta do rosto. A arte original não tem meio-termo.
 */
function hardEdges(source: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0);
  const data = ctx.getImageData(0, 0, width, height);
  const px = data.data;
  for (let i = 3; i < px.length; i += 4) px[i] = px[i]! >= 128 ? 255 : 0;
  ctx.putImageData(data, 0, 0);
  return canvas;
}

const lum = (d: Uint8ClampedArray, i: number): number => 0.3 * d[i]! + 0.59 * d[i + 1]! + 0.11 * d[i + 2]!;
const near = (d: Uint8ClampedArray, i: number, e: Uint8ClampedArray, j: number, tol: number): boolean =>
  Math.abs(d[i]! - e[j]!) + Math.abs(d[i + 1]! - e[j + 1]!) + Math.abs(d[i + 2]! - e[j + 2]!) < tol;

/** Cor mais comum entre os pixels escolhidos (chave exata). */
function modeColor(d: Uint8ClampedArray, indices: Iterable<number>): number | null {
  const count = new Map<number, number>();
  for (const i of indices) {
    const key = (d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!;
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  let best: number | null = null, n = 0;
  for (const [k, c] of count) if (c > n) { n = c; best = k; }
  return best;
}

/**
 * O rosto do criador traz remendos de pele em volta dos olhos (para cobrir os do quadro); o tom
 * deles não é exatamente o da pele do quadro e aparecia um quadrado claro. Os pixels do remendo
 * passam a ter a cor da pele que está embaixo, célula por célula.
 */
function matchFaceSkin(face: HTMLCanvasElement, frame: HTMLCanvasElement): void {
  const fctx = face.getContext('2d', { willReadFrequently: true })!;
  const bctx = frame.getContext('2d', { willReadFrequently: true })!;
  for (let x0 = 0; x0 < face.width; x0 += LAYER_SIZE) {
    const w = Math.min(LAYER_SIZE, face.width - x0);
    const fd = fctx.getImageData(x0, 0, w, face.height);
    const bd = bctx.getImageData(x0, 0, w, face.height).data;
    const f = fd.data;
    const light: number[] = [], under: number[] = [];
    for (let i = 0; i < f.length; i += 4) {
      if (f[i + 3]! < FULL || lum(f, i) < 95) continue;
      light.push(i);
      if (bd[i + 3]! >= FULL && lum(bd, i) >= 95) under.push(i);
    }
    // A pele do quadro embaixo do rosto: a referência de cor.
    const skinKey = modeColor(bd, under);
    if (skinKey === null) continue;
    const skin = new Uint8ClampedArray([skinKey >> 16, (skinKey >> 8) & 255, skinKey & 255]);
    for (const i of light) {
      // Só o que é remendo de pele (tom perto da pele de baixo); sardas, boca e outros detalhes,
      // bem diferentes da pele, ficam como estão.
      if (!near(f, i, skin, 0, 70)) continue;
      f[i] = skin[0]!; f[i + 1] = skin[1]!; f[i + 2] = skin[2]!;
    }
    fctx.putImageData(fd, x0, 0);
  }
}

/** Pixel "cheio": a arte do quarto usa alfa 253–255 no desenho. */
const FULL = 250;

/** Marca na máscara (com 2 pontos de folga) onde uma camada encaixada tem desenho. */
function markMask(mask: Uint8Array, layer: HTMLCanvasElement): void {
  const d = layer.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, layer.width, layer.height).data;
  const W = layer.width, H = layer.height;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (d[(y * W + x) * 4 + 3]! < FULL) continue;
    for (let dy = -2; dy <= 2; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= H) continue;
      for (let dx = -2; dx <= 2; dx++) { const xx = x + dx; if (xx >= 0 && xx < W) mask[yy * W + xx] = 1; }
    }
  }
}

/**
 * Tira pixels soltos (de 1 ou 2 pontos) que sobram onde as camadas se encontram: um ponto de pele ou
 * de cor clara grudado no contorno vira a cor da vizinhança; um ponto perdido fora do desenho some.
 * Só age em `mask` (onde cabelo, rosto e roupa foram encaixados): instrumentos, cama e abajur têm
 * detalhes de 1–2 pontos (cordas, trastes, teclas) que não podem ser mexidos.
 */
function despeckle(canvas: HTMLCanvasElement, mask: Uint8Array): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const W = canvas.width, H = canvas.height;
  const data = ctx.getImageData(0, 0, W, H);
  const px = data.data;
  const src = new Uint8ClampedArray(px);
  const offsets = [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1].map((o) => o * 4);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = (y * W + x) * 4;
    if (!mask[y * W + x] || src[i + 3]! < FULL) continue;
    let similar = 0, opaque = 0;
    for (const o of offsets) {
      const j = i + o;
      // A borda da arte tem pixels com alfa 200–249: contam como desenho (senão o contorno vira furo).
      if (src[j + 3]! < 128) continue;
      opaque++;
      if (near(src, i, src, j, 48)) similar++;
    }
    if (similar > 1) continue;
    if (opaque <= 1) { px[i + 3] = 0; continue; }
    // A cor que mais se repete em volta.
    let best = -1, bestCount = -1;
    for (const o of offsets) {
      const j = i + o;
      if (src[j + 3]! < FULL) continue;
      let c = 0;
      for (const p of offsets) { const k = i + p; if (src[k + 3]! >= FULL && near(src, j, src, k, 48)) c++; }
      if (c > bestCount) { bestCount = c; best = j; }
    }
    if (best >= 0) { px[i] = src[best]!; px[i + 1] = src[best + 1]!; px[i + 2] = src[best + 2]!; }
  }
  // Linhas finas (1–2 pontos) de tom parecido com o da volta, como o contorno claro dos remendos de
  // pele em volta do rosto (já vêm na arte careca/de roupa): nos tons claros, o ponto que quase não
  // se repete numa janela 5×5 recebe a cor do meio da vizinhança (mediana canal a canal, que segue o
  // degradê da pele). Contorno escuro e áreas maiores (sombras, brilhos) ficam como estão.
  const pass = new Uint8ClampedArray(px);
  const rs: number[] = [], gs: number[] = [], bs: number[] = [];
  const median = (a: number[]): number => { a.sort((p, q) => p - q); return a[a.length >> 1]!; };
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
    const i = (y * W + x) * 4;
    if (!mask[y * W + x] || pass[i + 3]! < FULL || lum(pass, i) < 95) continue;
    rs.length = gs.length = bs.length = 0;
    let own = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const j = ((y + dy) * W + x + dx) * 4;
      if (pass[j + 3]! < FULL || lum(pass, j) < 95) continue;
      if (near(pass, i, pass, j, 12)) own++;
      rs.push(pass[j]!); gs.push(pass[j + 1]!); bs.push(pass[j + 2]!);
    }
    if (own > 6 || rs.length < 14) continue;
    const m = new Uint8ClampedArray([median(rs), median(gs), median(bs)]);
    // Só tons quase iguais em claridade (as linhas dos remendos); sardas e sombras, mais escuras, ficam.
    if (!near(pass, i, m, 0, 90) || Math.abs(lum(pass, i) - lum(m, 0)) > 22) continue;
    px[i] = m[0]!; px[i + 1] = m[1]!; px[i + 2] = m[2]!;
  }
  ctx.putImageData(data, 0, 0);
}

/** Carrega um quadro ou uma folha de quadros do personagem já com o visual escolhido. */
export function loadLookArt(path: string, look: CharacterLook, palette: Palette): Promise<LookArt> {
  const poses = HEAD_POSES[look.sex][path.replace(/\.png$/, '')];
  // Os outros cortes de roupa só existem carecas: o cabelo (mesmo o original) vem do criador.
  // Moletom, cargo, coturno e estampa são camadas desenhadas por cima do corte sem jaqueta.
  const layers = poses ? bodyLayers(look) : [];
  const cut = !poses ? '' : layers.length ? baseCut(look) : bodyCut(look);
  if (!poses || (!cut && !hasCustomHead(look))) return loadRecolored(path, look.sex, palette);
  const layerArt = layers.map((layer) => {
    const file = path.replace(/\.png$/, `.l-${layer}.png`);
    return layer === 'jacket' ? loadRecolored(file, look.sex, palette) : loadImage(file);
  });

  const key = `${path}|${cut}|${layers.join('+')}|${look.hair}|${look.hairColor}|${look.face}|${look.skin}|${palette.map((c) => (c ? c.join(',') : '-')).join('|')}`;
  let result = cache.get(key);
  if (!result) {
    result = Promise.all([loadRecolored(path.replace(/\.png$/, `.${cut || 'bald'}.png`), look.sex, palette), Promise.all(layerArt), loadHeadLayers(look)])
      .then(([bald, pieces]) => {
        const { hair, face } = headLayers(look);
        const canvas = document.createElement('canvas');
        canvas.width = bald.width;
        canvas.height = bald.height;
        const ctx = ctx2d(canvas);
        ctx.drawImage(bald, 0, 0);
        // Onde há peças encaixadas: só ali a limpeza do fim pode mexer.
        const mask = new Uint8Array(canvas.width * canvas.height);
        for (const piece of pieces) {
          const w = 'naturalWidth' in piece ? piece.naturalWidth : piece.width;
          const hgt = 'naturalHeight' in piece ? piece.naturalHeight : piece.height;
          const hard = hardEdges(piece, w, hgt);
          if (w === canvas.width && hgt === canvas.height) markMask(mask, hard);
          ctx.drawImage(hard, 0, 0);
        }
        // Cabelo e rosto: cada um desenhado (reduzido, com suavização) numa camada à parte, que ganha
        // bordas duras antes de ir para o quadro.
        const placed = (art: CanvasImageSource, isFace: boolean): HTMLCanvasElement => {
          const layer = document.createElement('canvas');
          layer.width = canvas.width;
          layer.height = canvas.height;
          const lctx = ctx2d(layer);
          lctx.imageSmoothingEnabled = true;
          lctx.imageSmoothingQuality = 'high';
          poses.forEach((pose, cell) => {
            if (isFace && !pose.face) return;
            const [a, b, c, d, e, f] = pose.m;
            lctx.save();
            // Cada célula da folha tem 512 px; a matriz leva o boneco do criador até a cabeça do quadro.
            lctx.beginPath();
            lctx.rect(cell * LAYER_SIZE, 0, LAYER_SIZE, LAYER_SIZE);
            lctx.clip();
            lctx.setTransform(a, b, c, d, e + cell * LAYER_SIZE, f);
            lctx.drawImage(art, 0, 0, LAYER_SIZE, LAYER_SIZE);
            lctx.restore();
          });
          return hardEdges(layer, layer.width, layer.height);
        };
        if (face) {
          const faceLayer = placed(face, true);
          matchFaceSkin(faceLayer, canvas);
          markMask(mask, faceLayer);
          ctx.drawImage(faceLayer, 0, 0);
        }
        if (hair) {
          const hairLayer = placed(hair, false);
          markMask(mask, hairLayer);
          ctx.drawImage(hairLayer, 0, 0);
        }
        despeckle(canvas, mask);
        return canvas;
      });
    cache.set(key, result);
  }
  return result;
}
