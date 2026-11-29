// Portas da casa. Cada cômodo é um ambiente fechado: a câmera e o personagem ficam dentro dele e
// não existe travessia a pé de um cômodo para o outro. Todo cômodo tem uma porta; ao usá-la o jogo
// pergunta para onde ir e leva direto, com a tela fechando em círculo sobre o personagem e abrindo
// de novo já no cômodo escolhido, ao lado da porta de lá, com o nome do cômodo numa faixa.
import { ROOM, type HouseLayout, type HouseRoomId, type RoomObject } from '@vida-musical/shared';
import { loadImage } from '../core/assets';
import { h } from '../core/dom';

/** Tempo para a tela fechar e para abrir de novo, em segundos. */
const CLOSE_TIME = 0.38;
const OPEN_TIME = 0.46;
/** Altura do peito do personagem, onde o círculo fecha. */
const IRIS_Y = 610;

/** Porta do quarto na arte do quarto vazio: [x, y, largura, altura]. É copiada para a cozinha. */
const BEDROOM_DOOR = [27, 314, 186, 285] as const;
/** Folha da porta entreaberta (house/door.png): quadro, tamanho e linhas do topo que não são folha. */
const LEAF = { frame: 1, w: 105, h: 286, skip: 96, hinge: 90 } as const;

/**
 * Onde fica a porta de cada cômodo, em medidas locais ao cômodo: `x` é onde o personagem para,
 * `box` a área clicável. O quarto usa a porta da própria arte (a mesma que leva à rua).
 */
const DOORS: Record<HouseRoomId, { x: number; box: readonly [number, number, number, number] }> = {
  quarto: { x: 120, box: [26, 310, 187, 294] },
  // Porta copiada do quarto para o trecho livre de parede, à esquerda da geladeira.
  cozinha: { x: 150, box: [56, 351, 186, 285] },
  // Porta dos fundos: uma folha entreaberta na parede da casa, debaixo do telhadinho.
  jardim: { x: 150, box: [70, 400, 80, 200] },
};

export interface RoomDoors {
  /** Faixa de nome do cômodo, para pôr por cima do cenário. */
  banner: HTMLElement;
  /** Portas dos cômodos comprados, como objetos de interação (o quarto já tem a sua em ROOM.objects). */
  objects: readonly RoomObject[];
  /** Cômodos para onde dá para ir a partir de `x`. */
  choices(x: number): { id: HouseRoomId; name: string }[];
  /** Vai para o cômodo: fecha a tela, chama `place` com o X ao lado da porta de lá e abre de novo. */
  travel(to: HouseRoomId, place: (x: number) => void): void;
  /** Troca de cômodo em andamento: o personagem não anda nem interage. */
  readonly busy: boolean;
  /** Limites do personagem no cômodo em que ele está: [mínimo, máximo]. */
  walkRange(x: number): [number, number];
  /** Limites da câmera no cômodo em que o personagem está: [mínimo, máximo] do canto esquerdo. */
  cameraRange(x: number, viewW: number): [number, number];
  /** Portas que não vêm na arte do cômodo: desenhar logo depois dos fundos. */
  drawBack(ctx: CanvasRenderingContext2D): void;
  /** Círculo da troca de cômodo: desenhar por último. `view` é a parte do cenário à vista. */
  draw(ctx: CanvasRenderingContext2D, dt: number, x: number, view: { x: number; y: number; w: number; h: number }): void;
}

export function createRoomDoors(layout: HouseLayout): RoomDoors {
  const rooms = layout.rooms;
  let bedroom: HTMLImageElement | null = null;
  let leaf: HTMLImageElement | null = null;
  void loadImage('room/quarto_vazio.png').then((img) => { bedroom = img; }).catch(() => undefined);
  void loadImage('house/door.png').then((img) => { leaf = img; }).catch(() => undefined);

  /** Troca em andamento: fechando (`out`) até `time` chegar a 1, depois abrindo (`in`). */
  let trip: { phase: 'out' | 'in'; time: number; to: HouseRoomId; place: (x: number) => void } | null = null;

  const banner = h('div', { class: 'room-banner', role: 'status', 'aria-live': 'polite', hidden: true });
  let bannerTimer = 0;
  function announce(name: string): void {
    banner.textContent = name;
    banner.hidden = false;
    // Reinicia a animação de entrada mesmo se o jogador voltar depressa.
    banner.classList.remove('show');
    void banner.offsetWidth;
    banner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => { banner.hidden = true; }, 2200);
  }

  const roomAt = (x: number) => rooms.reduce((found, room) => (x >= room.x ? room : found), rooms[0]!);
  const ease = (t: number): number => t * t * (3 - 2 * t);

  return {
    banner,
    objects: rooms.filter((room) => room.id !== 'quarto').map((room): RoomObject => {
      const door = DOORS[room.id];
      return {
        id: 'porta', name: 'Porta', action: 'Entrar', msg: 'A porta leva aos outros cômodos da casa.',
        x: room.x + door.x, box: [room.x + door.box[0], door.box[1], door.box[2], door.box[3]],
      };
    }),
    choices: (x) => rooms.filter((room) => room !== roomAt(x)).map(({ id, name }) => ({ id, name })),
    travel(to, place) {
      if (!trip && rooms.some((room) => room.id === to)) trip = { phase: 'out', time: 0, to, place };
    },
    get busy() { return trip !== null; },
    walkRange(x) {
      const room = roomAt(x);
      return [room.x + ROOM.minX, room.x + ROOM.maxX];
    },
    cameraRange(x, viewW) {
      const room = roomAt(x);
      return [room.x, Math.max(room.x, room.x + room.width - viewW)];
    },
    drawBack(ctx) {
      for (const room of rooms) {
        if (room.id === 'cozinha' && bedroom) {
          const [sx, sy, w, hgt] = BEDROOM_DOOR;
          const [dx, dy] = DOORS.cozinha.box;
          ctx.drawImage(bedroom, sx, sy, w, hgt, room.x + dx, dy, w, hgt);
        } else if (room.id === 'jardim' && leaf) {
          // A folha é espelhada: abre para o jardim, presa na quina da parede da casa.
          const rows = LEAF.h - LEAF.skip;
          ctx.save();
          ctx.translate(room.x + 82 + LEAF.hinge, 596 - rows);
          ctx.scale(-1, 1);
          ctx.drawImage(leaf, LEAF.frame * LEAF.w, LEAF.skip, LEAF.w, rows, 0, 0, LEAF.w, rows);
          ctx.restore();
        }
      }
    },
    draw(ctx, dt, x, view) {
      if (!trip) return;
      trip.time += dt / (trip.phase === 'out' ? CLOSE_TIME : OPEN_TIME);
      if (trip.phase === 'out' && trip.time >= 1) {
        const room = rooms.find((r) => r.id === trip!.to)!;
        trip.place(room.x + DOORS[room.id].x);
        announce(room.name);
        trip = { ...trip, phase: 'in', time: 0 };
        // Neste quadro a tela fica toda fechada: a câmera pula para o cômodo novo sem ninguém ver.
        ctx.fillStyle = '#120a12';
        ctx.fillRect(view.x - 4, view.y - 4, view.w + 8, view.h + 8);
        return;
      }
      if (trip.phase === 'in' && trip.time >= 1) { trip = null; return; }
      const full = Math.hypot(view.w, view.h);
      const t = ease(Math.min(1, trip.time));
      const radius = full * (trip.phase === 'out' ? 1 - t : t);
      ctx.save();
      ctx.fillStyle = '#120a12';
      ctx.beginPath();
      ctx.rect(view.x - 4, view.y - 4, view.w + 8, view.h + 8);
      ctx.arc(x, IRIS_Y, Math.max(0, radius), 0, Math.PI * 2, true);
      ctx.fill('evenodd');
      // Aro claro na borda do círculo, no traço grosso da arte.
      if (radius > 6) {
        ctx.strokeStyle = '#ffd27f';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(x, IRIS_Y, radius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    },
  };
}
