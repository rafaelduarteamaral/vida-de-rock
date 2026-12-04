// Os quadros do personagem têm 512 px e aparecem bem menores no palco (256 px do palco vezes a
// escala da tela). Reduzir pixel art "pixel a pixel" (sem suavizar) pula linhas da arte em intervalos
// irregulares e deixa os contornos serrilhados, principalmente no cabelo e na roupa do criador, que
// são encaixados por cima do quadro. Reduzindo com suavização de qualidade, o contorno fica limpo;
// ampliando, continua sem suavizar (pixels nítidos).
import { ROOM } from '@vida-musical/shared';

/** Tamanho da arte de cada quadro do personagem. */
export const FRAME_ART = 512;

/**
 * Liga a suavização de qualidade se, com a transformação atual do contexto, o quadro de `art` px
 * desenhado em `drawn` unidades vai sair menor que a arte. Chamar entre save() e restore().
 */
export function smoothIfShrinking(ctx: CanvasRenderingContext2D, drawn: number = ROOM.spriteDrawSize, art: number = FRAME_ART): void {
  const m = ctx.getTransform();
  const shrinking = Math.hypot(m.a, m.b) * drawn < art * 0.999;
  ctx.imageSmoothingEnabled = shrinking;
  if (shrinking) ctx.imageSmoothingQuality = 'high';
}
