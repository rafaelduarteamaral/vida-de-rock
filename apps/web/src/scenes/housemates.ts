// Outros jogadores dentro da mesma casa: o dono no quarto dele e os amigos de visita se veem andando.
// Cada um manda pela conexão ao vivo onde está (x, para onde olha, se está andando); o servidor repassa
// para quem está na mesma casa, com o nome e o visual de cada um.
import { ANIMATIONS, ROOM, classicLook } from '@vida-musical/shared';
import { artLookOf } from '../avatar/look-art';
import { lookPalette } from '../avatar/recolor';
import { connectLive, type Housemate } from '../core/net';
import { loadFrames, type Frames } from './room';

const WALK_CYCLE = (ROOM.walkSpeed * ANIMATIONS.walk.frames) / ANIMATIONS.walk.fps;
/** Parado, manda onde está de tempos em tempos (para quem chega depois e para não sumir). */
const HEARTBEAT_MS = 2000;
/** Andando, manda no máximo a cada… */
const MOVE_MS = 90;

interface Other extends Housemate {
  /** Posição desenhada (vai suavemente até `x`, que é a última recebida). */
  shownX: number;
  stride: number;
  gait: number;
  frames: Frames | null;
  lookKey: string;
}

export interface Housemates {
  /** Onde o próprio jogador está agora (chamar a cada quadro). */
  update(x: number, dir: number, walking: boolean): void;
  /** Desenha os outros (no mesmo sistema de coordenadas do quarto). */
  draw(ctx: CanvasRenderingContext2D, dt: number, t: number): void;
  stop(): void;
}

/** Entra na casa do lote `lotId` (ou na que a promessa devolver) e passa a ver quem mais está nela. */
export function createHousemates(lotId: string | Promise<string | null>): Housemates {
  const others = new Map<string, Other>();
  let house: string | null = typeof lotId === 'string' ? lotId : null;
  let stopped = false;
  let me = { x: 0, dir: 1, walk: false };
  let sentAt = 0;
  let sent = { x: NaN, dir: 0, walk: false };

  const send = (): void => {
    if (!house) return;
    live.send({ type: 'house', lotId: house, x: Math.round(me.x), dir: me.dir, walk: me.walk });
    sentAt = performance.now();
    sent = { ...me };
  };

  const live = connectLive((e) => {
    if (e.type === 'housemate') {
      const prev = others.get(e.id);
      const lookKey = JSON.stringify([e.look, e.outer]);
      const o: Other = prev
        ? { ...prev, ...e, frames: prev.lookKey === lookKey ? prev.frames : null, lookKey }
        : { ...e, shownX: e.x, stride: 0, gait: 0, frames: null, lookKey };
      others.set(e.id, o);
      if (!o.frames) {
        const look = e.look ?? classicLook('masculina');
        loadFrames(artLookOf(e.look, e.outer ?? undefined), lookPalette(look, e.outer ?? undefined))
          .then((f) => { const cur = others.get(e.id); if (cur && cur.lookKey === lookKey) cur.frames = f; })
          .catch(() => undefined);
      }
    } else if (e.type === 'housemate-left') others.delete(e.id);
  }, (online) => {
    // Conectou (ou reconectou): avisa logo que está aqui. Caiu: quem estava some até voltar.
    if (online) send();
    else others.clear();
  });

  if (typeof lotId !== 'string') lotId.then((id) => { if (!stopped && id) { house = id; send(); } }).catch(() => undefined);

  return {
    update(x, dir, walking) {
      me = { x, dir: dir < 0 ? -1 : 1, walk: walking };
      const now = performance.now();
      const changed = Math.abs(me.x - sent.x) > 1 || me.dir !== sent.dir || me.walk !== sent.walk;
      if ((changed && now - sentAt >= MOVE_MS) || now - sentAt >= HEARTBEAT_MS) send();
    },
    draw(ctx, dt, t) {
      for (const o of others.values()) {
        const before = o.shownX;
        // Segue a posição recebida sem pular (as mensagens chegam a cada ~0,1 s).
        o.shownX += (o.x - o.shownX) * (1 - Math.exp(-dt * 12));
        if (Math.abs(o.x - o.shownX) > 600) o.shownX = o.x;
        const moved = Math.abs(o.shownX - before);
        o.stride = (o.stride + moved / WALK_CYCLE) % 1;
        const target = o.walk || moved > 0.4 ? 1 : 0;
        o.gait += (target - o.gait) * (1 - Math.exp(-dt * 16));
        if (!o.frames) continue;
        const x = Math.round(o.shownX);
        ctx.save();
        ctx.fillStyle = '#38251f45';
        ctx.beginPath();
        ctx.ellipse(x, ROOM.floorY, 34 + 8 * o.gait, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        const walking = o.gait > 0.05;
        const list = walking ? o.frames.walk : o.frames.idle;
        const index = walking ? o.stride * list.length : (t / 1000) * ANIMATIONS.idle.fps;
        ctx.translate(x, ROOM.spriteTop);
        ctx.scale(o.dir, 1);
        ctx.drawImage(list[Math.floor(index) % list.length]!, -ROOM.spriteDrawSize / 2, 0, ROOM.spriteDrawSize, ROOM.spriteDrawSize);
        ctx.restore();
        drawName(ctx, o.name, x, ROOM.spriteTop + 4);
      }
    },
    stop() {
      stopped = true;
      live.send({ type: 'house', lotId: null });
      live();
      others.clear();
    },
  };
}

/** Etiqueta com o nome em cima da cabeça. */
function drawName(ctx: CanvasRenderingContext2D, name: string, x: number, y: number): void {
  ctx.save();
  ctx.font = '800 20px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = Math.ceil(ctx.measureText(name).width) + 18;
  ctx.fillStyle = '#281a20';
  ctx.fillRect(Math.round(x - w / 2) - 2, y - 16, w + 4, 32);
  ctx.fillStyle = '#423038';
  ctx.fillRect(Math.round(x - w / 2), y - 14, w, 28);
  ctx.fillStyle = '#ffebbf';
  ctx.fillText(name, x, y + 1);
  ctx.restore();
}
