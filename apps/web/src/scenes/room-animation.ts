import { ROOM, STAGE_HEIGHT, STAGE_WIDTH } from '@vida-musical/shared';

// As ações do quarto são animadas quadro a quadro: cada quadro traz o personagem na pose e o móvel
// da ação (cama ou criado-mudo), com o resto transparente (tools/build-room-pieces.py). `dx` é o
// quanto o móvel foi deslocado do lugar original, para a animação acontecer onde ele estiver.

export const BED_ENTRY_X = ROOM.bedAnimation.entryX;
export const BED_DURATION = ROOM.bedAnimation.frames * ROOM.bedAnimation.frameTime;
export const LAMP_ENTRY_X = ROOM.lampAnimation.entryX;
export const LAMP_DURATION = ROOM.lampAnimation.sequence.length * ROOM.lampAnimation.frameTime;

function smooth(time: number, start: number, end: number): number {
  const t = Math.max(0, Math.min(1, (time - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

/** Abajur: toca os quadros desenhados do braço indo até o interruptor e voltando. */
export function drawLampReach(ctx: CanvasRenderingContext2D, sheet: CanvasImageSource, time: number, dx = 0): void {
  const { cell, region, sequence, frameTime } = ROOM.lampAnimation;
  const index = sequence[Math.max(0, Math.min(sequence.length - 1, Math.floor(time / frameTime)))]!;
  ctx.drawImage(sheet, index * cell, 0, cell, cell, region[0] + dx, region[1], region[2], region[3]);
}

/** Cama: toca os quadros desenhados (puxar o lençol, sentar, deitar, cobrir-se) por cima do cenário. */
export function drawBedPose(ctx: CanvasRenderingContext2D, sheet: CanvasImageSource, time: number, clock: number, dx = 0): void {
  const { cell, region, frames, sleep, frameTime, breathTime } = ROOM.bedAnimation;
  const asleep = time >= BED_DURATION;
  const index = asleep
    ? sleep[Math.floor(clock / breathTime) % sleep.length]!
    : Math.max(0, Math.min(frames - 1, Math.floor(time / frameTime)));
  ctx.drawImage(sheet, index * cell, 0, cell, cell, region[0] + dx, region[1], region[2], region[3]);
}

export function lampBrightness(time: number, wasOn: boolean): number {
  const click = ROOM.lampAnimation.clickAt * ROOM.lampAnimation.frameTime;
  const transition = smooth(time, click, click + .18);
  return wasOn ? 1 - transition : transition;
}

export function drawRoomLighting(ctx: CanvasRenderingContext2D, brightness: number): void {
  const darkness = 1 - brightness;
  if (darkness <= 0) return;

  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = `rgba(59, 66, 115, ${darkness * .82})`;
  ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = `rgba(12, 20, 47, ${darkness * .33})`;
  ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
  ctx.restore();
}
