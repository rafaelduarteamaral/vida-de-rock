import {
  HOUSE, clampPlacement, drawOrder, furnitureDef, placedRect,
  type FurnitureDef, type FurnitureId, type HouseRoomId, type HouseState, type InstrumentId, type PlacedFurniture,
} from '@vida-musical/shared';
import { assetUrl } from '../core/assets';
import { h } from '../core/dom';

// Modo de decorar: o baú abre numa faixa embaixo e os móveis do cômodo em que o personagem está
// podem ser arrastados (mouse ou toque), movidos pelo teclado, guardados no baú e colocados de volta.
// O baú é um só para a casa toda: guardar num cômodo e colocar em outro é como se muda um móvel de lugar.

/** Cômodo que está sendo decorado: onde começa na faixa da casa e o desnível do piso. */
export interface DecorRoom { id: HouseRoomId; name: string; x: number; width: number; floorDy: number }

export interface DecorHost {
  house: HouseState;
  instrument: InstrumentId;
  canvas: HTMLCanvasElement;
  /** Parte do cenário visível agora, em pixels do cenário, e a escala para pixels de tela. */
  view(): { x: number; y: number; w: number; h: number; scale: number };
  /** Carrega a imagem de uma peça que acabou de entrar no quarto. */
  ensureArt(id: FurnitureId): void;
  /** A casa mudou: hora de salvar. */
  changed(): void;
  /** O jogador terminou de decorar. */
  done(): void;
}

export interface Decor {
  el: HTMLElement;
  readonly active: boolean;
  /** Abre no cômodo dado, com a câmera centrada em `centerX` (x no cenário). */
  open(room: DecorRoom, centerX: number): void;
  close(): void;
  /** Centro da câmera pedido pelo modo de decorar (x no cenário). */
  cameraCenter(): number;
  update(dt: number): void;
  /** Realce da peça selecionada, desenhado por cima do quarto. */
  draw(ctx: CanvasRenderingContext2D, time: number): void;
  /** Trata uma tecla; devolve `true` se ela era do modo de decorar. */
  key(e: KeyboardEvent): boolean;
}

const HELP = 'Arraste os móveis · setas movem · Q/E trocam · G guarda · Enter conclui';
const STEP = 8;
const EDGE_PAN = 620; // pixels do cenário por segundo quando o móvel é arrastado até a borda

export function createDecor(host: DecorHost): Decor {
  const { house, canvas } = host;
  const def = (id: FurnitureId): FurnitureDef => furnitureDef(id, host.instrument);
  let active = false;
  let center = 0;
  let room: DecorRoom = { id: 'quarto', name: 'Quarto', x: 0, width: 1600, floorDy: 0 };
  /** Peças do cômodo que está sendo decorado (as posições delas são locais ao cômodo). */
  const here = (): PlacedFurniture[] => house.placed.filter((p) => (p.room ?? 'quarto') === room.id);
  /** Retângulo da peça no cenário, já no lugar do cômodo. */
  const rectOf = (p: PlacedFurniture): [number, number, number, number] => {
    const d = def(p.item);
    const [x, y, w, hgt] = placedRect(d, p);
    return [x + room.x, y + (d.slot === 'floor' ? room.floorDy : 0), w, hgt];
  };
  const where = (): string => (room.id === 'jardim' ? 'no jardim' : room.id === 'cozinha' ? 'na cozinha' : 'no quarto');
  let selected: PlacedFurniture | undefined;
  let events: AbortController | undefined;
  /** Arrasto em andamento: uma peça (com o ponto em que foi pega) ou a câmera. */
  let drag: { id: number; piece?: PlacedFurniture; grabX: number; grabY: number; lastX: number; lastY: number } | undefined;

  const title = h('strong', { class: 'decor-title', text: 'Baú' });
  const status = h('span', { class: 'decor-status', role: 'status', 'aria-live': 'polite', text: HELP });
  const storeButton = h('button', { type: 'button', class: 'decor-store', text: 'Guardar no baú', disabled: true });
  const doneButton = h('button', { type: 'button', class: 'decor-done', text: 'Concluir' });
  const items = h('div', { class: 'decor-items', role: 'list', 'aria-label': 'Itens guardados no baú' });
  const el = h('section', { class: 'decor', 'aria-label': 'Baú e decoração do quarto', hidden: true },
    h('div', { class: 'decor-head' }, title, status, storeButton, doneButton), items);

  const say = (text: string): void => { status.textContent = text; };

  function refresh(): void {
    const counts = new Map<FurnitureId, number>();
    for (const id of house.chest) counts.set(id, (counts.get(id) ?? 0) + 1);
    title.textContent = `Baú · ${house.chest.length} ${house.chest.length === 1 ? 'item' : 'itens'}`;
    items.replaceChildren(...(counts.size ? [...counts].map(([id, count]) => {
      const d = def(id);
      const button = h('button', { type: 'button', class: 'decor-item', role: 'listitem', title: `Colocar ${d.name} ${where()}` },
        h('img', { src: assetUrl(d.art), alt: '', draggable: 'false' }),
        h('span', { text: count > 1 ? `${d.name} ×${count}` : d.name }));
      button.onclick = () => place(id);
      return button;
    }) : [h('p', { class: 'decor-empty', text: `O baú está vazio. Compre móveis na loja ou guarde aqui os que estão ${where()}.` })]));
    const d = selected && def(selected.item);
    storeButton.disabled = !d || Boolean(d.fixed);
    storeButton.textContent = d && !d.fixed ? `Guardar ${d.name}` : 'Guardar no baú';
  }

  function select(piece: PlacedFurniture | undefined, announce = true): void {
    selected = piece;
    if (piece) {
      // A peça escolhida vem para a frente das outras da mesma camada.
      house.placed.splice(house.placed.indexOf(piece), 1);
      house.placed.push(piece);
      if (announce) say(`${def(piece.item).name} selecionado`);
    }
    refresh();
  }

  function focusOn(piece: PlacedFurniture): void {
    const [x, , w] = rectOf(piece);
    center = x + w / 2;
  }

  function place(id: FurnitureId): void {
    const index = house.chest.indexOf(id);
    if (index < 0) return;
    if (house.placed.length >= HOUSE.maxPlaced) return say('A casa está cheia. Guarde algum móvel antes.');
    const d = def(id);
    house.chest.splice(index, 1);
    const view = host.view();
    const y = d.slot === 'wall' ? view.y + view.h * .36 - d.rect[3] / 2 : d.slot === 'rug' ? HOUSE.rug.minY + 30 : d.rect[1];
    const local = center - room.x;
    const piece: PlacedFurniture = {
      item: id, ...clampPlacement(d, local - d.rect[2] / 2 - (d.rect[0] - d.originX), y),
      ...(room.id === 'quarto' ? {} : { room: room.id }),
    };
    house.placed.push(piece);
    host.ensureArt(id);
    select(piece, false);
    say(`${d.name} colocado ${where()}. Arraste para o lugar que quiser.`);
    host.changed();
  }

  function store(): void {
    if (!selected) return say('Escolha um móvel para guardar.');
    const d = def(selected.item);
    if (d.fixed) return say(`${d.name} fica sempre no quarto, mas pode mudar de lugar.`);
    if (house.chest.length >= HOUSE.maxChest) return say('O baú está cheio.');
    house.placed.splice(house.placed.indexOf(selected), 1);
    house.chest.push(selected.item);
    select(undefined);
    say(`${d.name} guardado no baú.`);
    host.changed();
  }

  function move(piece: PlacedFurniture, x: number, y: number): void {
    const next = clampPlacement(def(piece.item), x, y);
    if (next.x === piece.x && next.y === piece.y) return;
    piece.x = next.x;
    piece.y = next.y;
  }

  /** Ponto sob o ponteiro, em medidas locais ao cômodo. */
  function stagePoint(clientX: number, clientY: number): { x: number; y: number } {
    const r = canvas.getBoundingClientRect();
    const view = host.view();
    return { x: (clientX - r.left) / view.scale + view.x - room.x, y: (clientY - r.top) / view.scale + view.y };
  }

  function pieceAt(x: number, y: number): PlacedFurniture | undefined {
    return drawOrder(here()).reverse().find((p) => {
      const [gx, py, w, hgt] = rectOf(p);
      const px = gx - room.x;
      // Peças finas (a prateleira) ganham uma margem para dar para pegar com o dedo.
      const pad = Math.max(0, (28 - hgt) / 2);
      return x >= px && x <= px + w && y >= py - pad && y <= py + hgt + pad;
    });
  }

  function cycle(step: number): void {
    const order = drawOrder(here());
    if (!order.length) return say(`Nenhum móvel ${where()} ainda. Coloque um do baú.`);
    // Da esquerda para a direita, para a troca seguir o que se vê.
    order.sort((a, b) => rectOf(a)[0] - rectOf(b)[0]);
    const index = selected ? order.indexOf(selected) : step > 0 ? -1 : 0;
    const next = order[(index + step + order.length) % order.length]!;
    select(next);
    focusOn(next);
  }

  function onPointerDown(e: PointerEvent): void {
    if (drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const p = stagePoint(e.clientX, e.clientY);
    const piece = pieceAt(p.x, p.y);
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ponteiro já solto: o arrasto segue sem captura */ }
    drag = { id: e.pointerId, piece, grabX: piece ? p.x - piece.x : 0, grabY: piece ? p.y - piece.y : 0, lastX: e.clientX, lastY: e.clientY };
    if (piece) select(piece);
    else select(undefined, false);
    e.preventDefault();
  }

  function dragTo(clientX: number, clientY: number): void {
    if (!drag?.piece) return;
    const p = stagePoint(clientX, clientY);
    move(drag.piece, p.x - drag.grabX, p.y - drag.grabY);
  }

  function onPointerMove(e: PointerEvent): void {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.piece) dragTo(e.clientX, e.clientY);
    else center -= (e.clientX - drag.lastX) / host.view().scale; // arrastar o vazio move a câmera
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
  }

  function onPointerUp(e: PointerEvent): void {
    if (!drag || e.pointerId !== drag.id) return;
    const moved = drag.piece;
    drag = undefined;
    if (moved) host.changed();
  }

  function open(target: DecorRoom, centerX: number): void {
    if (active) return;
    active = true;
    room = target;
    center = centerX;
    el.setAttribute('aria-label', `Baú e decoração: ${room.name}`);
    selected = undefined;
    drag = undefined;
    el.hidden = false;
    say(HELP);
    refresh();
    events = new AbortController();
    const { signal } = events;
    canvas.addEventListener('pointerdown', onPointerDown, { signal });
    canvas.addEventListener('pointermove', onPointerMove, { signal });
    canvas.addEventListener('pointerup', onPointerUp, { signal });
    canvas.addEventListener('pointercancel', onPointerUp, { signal });
    canvas.style.touchAction = 'none';
    doneButton.focus({ preventScroll: true });
  }

  function close(): void {
    if (!active) return;
    active = false;
    events?.abort();
    drag = undefined;
    selected = undefined;
    canvas.style.touchAction = '';
    el.hidden = true;
  }

  storeButton.onclick = store;
  doneButton.onclick = () => host.done();

  return {
    el,
    get active() { return active; },
    open,
    close,
    cameraCenter: () => center,
    update(dt) {
      const view = host.view();
      // Móvel arrastado até a borda da tela: a câmera anda e ele acompanha o ponteiro.
      if (drag?.piece) {
        const r = canvas.getBoundingClientRect();
        const edge = Math.min(120, r.width * .12);
        const push = drag.lastX < r.left + edge ? -1 : drag.lastX > r.right - edge ? 1 : 0;
        if (push) {
          center += push * EDGE_PAN * dt;
          dragTo(drag.lastX, drag.lastY);
        }
      }
      center = Math.max(room.x + view.w / 2, Math.min(room.x + room.width - view.w / 2, center));
    },
    draw(ctx, time) {
      if (!active || !selected) return;
      const [x, y, w, hgt] = rectOf(selected);
      const pulse = 2 + Math.round((Math.sin(time * 5) + 1) * 1.5);
      ctx.save();
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#281a20';
      ctx.strokeRect(x - pulse - 3, y - pulse - 3, w + pulse * 2 + 6, hgt + pulse * 2 + 6);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffd27f';
      ctx.setLineDash([12, 8]);
      ctx.lineDashOffset = -time * 24;
      ctx.strokeRect(x - pulse - 3, y - pulse - 3, w + pulse * 2 + 6, hgt + pulse * 2 + 6);
      ctx.restore();
    },
    key(e) {
      if (!active) return false;
      const k = e.key.toLowerCase();
      // Nos botões do baú, Enter e espaço são do botão.
      const onButton = e.target instanceof HTMLButtonElement;
      if (k === 'escape' || (k === 'enter' && !onButton)) { e.preventDefault(); host.done(); return true; }
      if (k === 'q' || k === 'e') { e.preventDefault(); cycle(k === 'e' ? 1 : -1); return true; }
      if (k === 'g' || k === 'delete' || k === 'backspace') { e.preventDefault(); store(); return true; }
      const arrow = k === 'arrowleft' || k === 'a' ? [-1, 0] : k === 'arrowright' || k === 'd' ? [1, 0]
        : k === 'arrowup' || k === 'w' ? [0, -1] : k === 'arrowdown' || k === 's' ? [0, 1] : undefined;
      if (arrow) {
        e.preventDefault();
        if (!selected) { cycle(1); return true; }
        const amount = e.shiftKey ? STEP * 4 : STEP;
        const before = `${selected.x},${selected.y}`;
        move(selected, selected.x + arrow[0]! * amount, selected.y + arrow[1]! * amount);
        if (before !== `${selected.x},${selected.y}`) {
          focusOn(selected);
          host.changed();
        } else if (arrow[1] && def(selected.item).slot === 'floor') say('Móveis de chão só deslizam para os lados.');
        return true;
      }
      return true; // as outras teclas do quarto ficam paradas enquanto se decora
    },
  };
}
