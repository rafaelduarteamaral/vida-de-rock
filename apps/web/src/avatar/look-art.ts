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
        for (const piece of pieces) ctx.drawImage(piece, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        poses.forEach((pose, cell) => {
          const [a, b, c, d, e, f] = pose.m;
          ctx.save();
          // Cada célula da folha tem 512 px; a matriz leva o boneco do criador até a cabeça do quadro.
          ctx.beginPath();
          ctx.rect(cell * LAYER_SIZE, 0, LAYER_SIZE, LAYER_SIZE);
          ctx.clip();
          ctx.setTransform(a, b, c, d, e + cell * LAYER_SIZE, f);
          if (face && pose.face) ctx.drawImage(face, 0, 0, LAYER_SIZE, LAYER_SIZE);
          if (hair) ctx.drawImage(hair, 0, 0, LAYER_SIZE, LAYER_SIZE);
          ctx.restore();
        });
        return canvas;
      });
    cache.set(key, result);
  }
  return result;
}
