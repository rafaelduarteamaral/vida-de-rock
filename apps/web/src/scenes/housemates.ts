// Outros jogadores dentro da mesma casa: o dono no quarto dele e os amigos de visita se veem andando.
// Cada um manda pela conexão ao vivo onde está (x, para onde olha, se está andando); o servidor repassa
// para quem está na mesma casa, com o nome e o visual de cada um.
//
// Clicando em alguém abre o menu de gestos (acenar, abraçar, toca aqui, dançar). O gesto vai pelo
// servidor e volta para todos na casa ao mesmo tempo; cada aparelho anima os dois envolvidos: os
// quadros do personagem ganham movimento (aproximar, apertar, pular, dançar) e efeitos em pixel art
// (balões, corações, estrelas, notas).
import { ANIMATIONS, ROOM, classicLook } from '@vida-musical/shared';
import { artLookOf } from '../avatar/look-art';
import { lookPalette } from '../avatar/recolor';
import { connectLive, currentMe, ensureSession, hasSession, type HouseAct, type Housemate } from '../core/net';
import { h } from '../core/dom';
import { loadFrames, type Frames } from './room';

const WALK_CYCLE = (ROOM.walkSpeed * ANIMATIONS.walk.frames) / ANIMATIONS.walk.fps;
/** Parado, manda onde está de tempos em tempos (para quem chega depois e para não sumir). */
const HEARTBEAT_MS = 2000;
/** Andando, manda no máximo a cada… */
const MOVE_MS = 90;
/** Até que distância dá para abraçar ou bater a mão (pixels do quarto). */
const REACH = 340;
/** Altura do peito e da cabeça na tela do quarto (o quadro de 256 começa em ROOM.spriteTop). */
const CHEST_Y = ROOM.spriteTop + 118;
const HEAD_Y = ROOM.spriteTop + 30;

export const HOUSE_ACTS: readonly { id: HouseAct; label: string; icon: string; near: boolean }[] = [
  { id: 'acenar', label: 'Acenar', icon: '👋', near: false },
  { id: 'abracar', label: 'Abraçar', icon: '🤗', near: true },
  { id: 'tocaaqui', label: 'Toca aqui', icon: '✋', near: true },
  { id: 'dancar', label: 'Dançar junto', icon: '💃', near: false },
];
const DURATION: Record<HouseAct, number> = { acenar: 2.4, abracar: 2.8, tocaaqui: 1.7, dancar: 4 };

interface Other extends Housemate {
  /** Posição desenhada (vai suavemente até `x`, que é a última recebida). */
  shownX: number;
  stride: number;
  gait: number;
  frames: Frames | null;
  lookKey: string;
  colors: Colors | null;
}
interface Colors { skin: string; sleeve: string; outline: string }
interface Active { act: HouseAct; from: string; to: string; start: number }

/** Como desenhar um personagem agora: deslocamento, para onde olha, aperto e se usa os quadros de andar. */
export interface Pose { dx: number; dy: number; dir: number; sx: number; dance: boolean }

export interface Housemates {
  /** Onde o próprio jogador está agora (chamar a cada quadro). */
  update(x: number, dir: number, walking: boolean): void;
  /** Desenha os outros (no mesmo sistema de coordenadas do quarto). */
  draw(ctx: CanvasRenderingContext2D, dt: number, t: number): void;
  /** Gesto em andamento do próprio personagem (null = desenhar normal). */
  selfPose(t: number): Pose | null;
  /** Balões, corações, braços do abraço: por cima de todos (chamar depois do próprio personagem). */
  drawEffects(ctx: CanvasRenderingContext2D, t: number, selfFrames: Frames | null): void;
  /** Clique no quarto: abre o menu de gestos se acertou alguém. `client*`: posição do clique na tela. */
  click(px: number, py: number, clientX: number, clientY: number): boolean;
  /** Tem alguém debaixo do ponteiro (para trocar o cursor). */
  hit(px: number, py: number): boolean;
  stop(): void;
}

const ease = (k: number): number => k * k * (3 - 2 * k);

/** Entra na casa do lote `lotId` (ou na que a promessa devolver) e passa a ver quem mais está nela. */
export function createHousemates(lotId: string | Promise<string | null>): Housemates {
  const others = new Map<string, Other>();
  let house: string | null = typeof lotId === 'string' ? lotId : null;
  let stopped = false;
  let me = { x: 0, dir: 1, walk: false };
  let myId = currentMe()?.id ?? '';
  if (!myId && hasSession()) ensureSession().then((m) => { myId = m.id; }).catch(() => undefined);
  let sentAt = 0;
  let sent = { x: NaN, dir: 0, walk: false };
  const active = new Map<string, Active>();
  let selfColors: Colors | null = null;
  let menu: HTMLElement | null = null;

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
      const same = prev?.lookKey === lookKey;
      const o: Other = prev
        ? { ...prev, ...e, frames: same ? prev.frames : null, colors: same ? prev.colors : null, lookKey }
        : { ...e, shownX: e.x, stride: 0, gait: 0, frames: null, colors: null, lookKey };
      others.set(e.id, o);
      if (!o.frames) {
        const look = e.look ?? classicLook('masculina');
        loadFrames(artLookOf(e.look, e.outer ?? undefined), lookPalette(look, e.outer ?? undefined))
          .then((f) => { const cur = others.get(e.id); if (cur && cur.lookKey === lookKey) { cur.frames = f; cur.colors = colorsOf(f.idle[0]!); } })
          .catch(() => undefined);
      }
    } else if (e.type === 'housemate-left') {
      others.delete(e.id);
      for (const [k, a] of active) if (a.from === e.id || a.to === e.id) active.delete(k);
    } else if (e.type === 'housemate-act') {
      const a: Active = { act: e.act, from: e.from, to: e.to, start: performance.now() };
      // Um gesto por vez para cada um: o novo substitui o anterior dos dois envolvidos.
      for (const [k, b] of active) if ([b.from, b.to].some((id) => id === e.from || id === e.to)) active.delete(k);
      active.set(`${e.from}>${e.to}`, a);
    }
  }, (online) => {
    // Conectou (ou reconectou): avisa logo que está aqui. Caiu: quem estava some até voltar.
    if (online) send();
    else others.clear();
  });

  if (typeof lotId !== 'string') lotId.then((id) => { if (!stopped && id) { house = id; send(); } }).catch(() => undefined);

  /** Posição (x) de alguém na casa, incluindo o próprio jogador. */
  const xOf = (id: string): number | null => id === myId ? me.x : others.get(id)?.shownX ?? null;
  const elapsed = (a: Active, t: number): number => (t - a.start) / 1000;
  const activeOf = (id: string, t: number): Active | null => {
    for (const [k, a] of active) {
      if (elapsed(a, t) > DURATION[a.act]) { active.delete(k); continue; }
      if (a.from === id || a.to === id) return a;
    }
    return null;
  };

  /** Pose de alguém durante um gesto. */
  function poseOf(id: string, baseDir: number, t: number): Pose | null {
    const a = activeOf(id, t);
    if (!a) return null;
    const partner = id === a.from ? a.to : a.from;
    const x = xOf(id), px = xOf(partner);
    if (x === null || px === null) return null;
    const e = elapsed(a, t), d = DURATION[a.act];
    const toward = px >= x ? 1 : -1;
    const gap = Math.abs(px - x);
    // Entra e sai suave nos primeiros e últimos 0,35 s.
    const k = ease(Math.min(1, e / 0.35, (d - e) / 0.35));
    const pose: Pose = { dx: 0, dy: 0, dir: toward, sx: 1, dance: false };
    switch (a.act) {
      case 'acenar':
        if (id === a.from) pose.dy = -Math.abs(Math.sin(e * 7)) * 5 * k;
        break;
      case 'abracar':
        if (gap < REACH * 1.6) pose.dx = toward * Math.max(0, (gap - 70) / 2) * k;
        pose.sx = 1 - 0.06 * k * (0.5 + 0.5 * Math.sin(e * 7));
        pose.dy = -2 * k;
        break;
      case 'tocaaqui': {
        if (gap < REACH * 1.6) pose.dx = toward * Math.max(0, (gap - 96) / 2) * k;
        const jump = Math.max(0, Math.sin(Math.min(1, Math.max(0, (e - 0.25) / 0.45)) * Math.PI));
        pose.dy = -jump * 26;
        break;
      }
      case 'dancar':
        pose.dance = true;
        pose.dy = -Math.abs(Math.sin(e * Math.PI * 2.4)) * 12 * k;
        pose.dir = Math.floor(e / 0.5) % 2 ? -toward : toward;
        pose.sx = 1 + 0.04 * Math.sin(e * Math.PI * 4.8) * k;
        break;
    }
    if (!k && a.act !== 'acenar') pose.dir = baseDir;
    return pose;
  }

  function closeMenu(): void {
    menu?.remove();
    menu = null;
  }
  function openMenu(o: Other, clientX: number, clientY: number): void {
    closeMenu();
    const near = Math.abs(o.shownX - me.x) <= REACH;
    const note = h('small', { class: 'mate-menu-note', text: '' });
    const buttons = HOUSE_ACTS.map((a) => {
      const b = h('button', { type: 'button', class: 'mate-menu-btn' }, h('span', { 'aria-hidden': true, text: a.icon }), h('span', { text: a.label }));
      b.onclick = () => {
        if (a.near && !near) { note.textContent = `Chegue mais perto de ${o.name}`; return; }
        live.send({ type: 'house-act', to: o.id, act: a.id });
        closeMenu();
      };
      return b;
    });
    menu = h('div', { class: 'mate-menu', role: 'menu', 'aria-label': `Gestos para ${o.name}` },
      h('strong', { class: 'mate-menu-title', text: o.name }), ...buttons, note);
    menu.style.left = `${Math.max(8, Math.min(window.innerWidth - 190, clientX - 90))}px`;
    menu.style.top = `${Math.max(8, Math.min(window.innerHeight - 260, clientY - 220))}px`;
    document.body.append(menu);
    (buttons[0] as HTMLButtonElement).focus({ preventScroll: true });
    const away = (ev: Event): void => {
      if (menu && ev.target instanceof Node && menu.contains(ev.target)) return;
      if (ev instanceof KeyboardEvent && ev.key !== 'Escape') return;
      closeMenu();
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', away, true);
    };
    setTimeout(() => { window.addEventListener('pointerdown', away, true); window.addEventListener('keydown', away, true); });
  }

  const hitOther = (px: number, py: number): Other | null => {
    for (const o of others.values()) if (o.frames && Math.abs(px - o.shownX) < 48 && py > ROOM.spriteTop + 10 && py < ROOM.floorY + 10) return o;
    return null;
  };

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
        const pose = poseOf(o.id, o.dir, t);
        const x = Math.round(o.shownX + (pose?.dx ?? 0));
        ctx.save();
        ctx.fillStyle = '#38251f45';
        ctx.beginPath();
        ctx.ellipse(x, ROOM.floorY, 34 + 8 * o.gait, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        const walking = pose ? pose.dance : o.gait > 0.05;
        const list = walking ? o.frames.walk : o.frames.idle;
        const index = pose?.dance ? (t / 1000) * 10 : walking ? o.stride * list.length : (t / 1000) * ANIMATIONS.idle.fps;
        ctx.translate(x, ROOM.spriteTop + (pose?.dy ?? 0));
        ctx.scale((pose?.dir ?? o.dir) * (pose?.sx ?? 1), 1);
        ctx.drawImage(list[Math.floor(index) % list.length]!, -ROOM.spriteDrawSize / 2, 0, ROOM.spriteDrawSize, ROOM.spriteDrawSize);
        ctx.restore();
        drawName(ctx, o.name, x, HEAD_Y - 26 + (pose?.dy ?? 0));
      }
    },
    selfPose(t) {
      return myId ? poseOf(myId, me.dir, t) : null;
    },
    drawEffects(ctx, t, selfFrames) {
      if (selfFrames && !selfColors) selfColors = colorsOf(selfFrames.idle[0]!);
      for (const a of active.values()) {
        const e = elapsed(a, t), d = DURATION[a.act];
        if (e > d) continue;
        const pf = poseOf(a.from, 1, t), pt = poseOf(a.to, 1, t);
        const xf = xOf(a.from), xt = xOf(a.to);
        if (xf === null || xt === null || !pf || !pt) continue;
        const fx = xf + pf.dx, tx = xt + pt.dx;
        const colorsFrom = a.from === myId ? selfColors : others.get(a.from)?.colors ?? null;
        const colorsTo = a.to === myId ? selfColors : others.get(a.to)?.colors ?? null;
        const k = ease(Math.min(1, e / 0.3, (d - e) / 0.3));
        switch (a.act) {
          case 'acenar':
            drawBubble(ctx, fx + pf.dir * 52, HEAD_Y - 40 + pf.dy, k, (cx, cy) =>
              drawIcon(ctx, HAND, cx, cy, 4, colorsFrom?.skin ?? '#f2c29b', Math.sin(e * 9) * 0.45));
            break;
          case 'abracar': {
            // Braços cruzando as costas um do outro, na altura do peito, e corações subindo.
            if (k > 0.6) {
              drawHugArm(ctx, fx, tx, CHEST_Y + pf.dy, colorsFrom);
              drawHugArm(ctx, tx, fx, CHEST_Y + 10 + pt.dy, colorsTo);
            }
            for (let i = 0; i < 5; i++) {
              const life = (e * 0.8 + i / 5) % 1;
              const mx = (fx + tx) / 2 + Math.sin(i * 2.3 + e * 3) * 26;
              ctx.globalAlpha = (1 - life) * k;
              drawIcon(ctx, HEART, mx, HEAD_Y - 10 - life * 90, 3, '#e8344a');
            }
            ctx.globalAlpha = 1;
            break;
          }
          case 'tocaaqui': {
            const hit = e > 0.45 && e < 1.2;
            const mx = (fx + tx) / 2, my = HEAD_Y + 20 + Math.min(pf.dy, pt.dy);
            if (e < 0.5) {
              drawIcon(ctx, HAND, fx + pf.dir * 40, my, 3, colorsFrom?.skin ?? '#f2c29b', -0.3 * pf.dir);
              drawIcon(ctx, HAND, tx + pt.dir * 40, my, 3, colorsTo?.skin ?? '#f2c29b', -0.3 * pt.dir);
            }
            if (hit) {
              const s = Math.min(1, (e - 0.45) / 0.15) * (1 - Math.max(0, (e - 0.9) / 0.3));
              drawBurst(ctx, mx, my, s, e);
              ctx.globalAlpha = s;
              drawLabel(ctx, 'Toca aqui!', mx, my - 70);
              ctx.globalAlpha = 1;
            }
            break;
          }
          case 'dancar':
            for (const [x, p] of [[fx, pf], [tx, pt]] as const) {
              for (let i = 0; i < 3; i++) {
                const life = (e * 0.7 + i / 3) % 1;
                ctx.globalAlpha = (1 - life) * k;
                drawIcon(ctx, NOTE, x + Math.sin(i * 2 + e * 2) * 40 + (i - 1) * 24, HEAD_Y - 20 - life * 80 + p.dy, 3, ['#7c4dff', '#ff4b9b', '#2bb3ff'][i]!);
              }
            }
            ctx.globalAlpha = 1;
            break;
        }
      }
    },
    click(px, py, clientX, clientY) {
      const o = hitOther(px, py);
      if (!o) return false;
      openMenu(o, clientX, clientY);
      return true;
    },
    hit(px, py) {
      return Boolean(hitOther(px, py));
    },
    stop() {
      stopped = true;
      closeMenu();
      live.send({ type: 'house', lotId: null });
      live();
      others.clear();
      active.clear();
    },
  };
}

// ---------------------------------------------------------------- desenho

/** Cores do personagem tiradas do próprio quadro: pele (rosto), manga (braço da frente) e contorno. */
function colorsOf(frame: CanvasImageSource): Colors | null {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(frame, 0, 0, 512, 512);
    /** Cor mais comum numa caixa do quadro, sem contorno nem fundo. */
    const common = (x: number, y: number, w: number, hh: number): string => {
      const d = g.getImageData(x, y, w, hh).data;
      const count = new Map<number, number>();
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3]! < 200 || 0.3 * d[i]! + 0.59 * d[i + 1]! + 0.11 * d[i + 2]! < 70) continue;
        const key = (d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!;
        count.set(key, (count.get(key) ?? 0) + 1);
      }
      let best = -1, n = 0;
      for (const [key, c] of count) if (c > n) { n = c; best = key; }
      return best < 0 ? '' : `#${best.toString(16).padStart(6, '0')}`;
    };
    // Rosto e braço da frente, nos quadros de 512 do personagem parado (igual nos dois sexos).
    return { skin: common(250, 140, 66, 50) || '#f2c29b', sleeve: common(300, 236, 26, 56) || '#3b3440', outline: '#24181d' };
  } catch {
    return null;
  }
}

/** Braço do abraço: sai do ombro de quem abraça e passa pelas costas do outro, com a mão aparecendo. */
function drawHugArm(ctx: CanvasRenderingContext2D, from: number, to: number, y: number, c: Colors | null): void {
  const dir = to >= from ? 1 : -1;
  const x0 = from + dir * 14, x1 = to + dir * 30;
  const left = Math.min(x0, x1), w = Math.abs(x1 - x0);
  ctx.fillStyle = c?.outline ?? '#24181d';
  ctx.fillRect(Math.round(left) - 2, Math.round(y) - 9, Math.round(w) + 4, 18);
  ctx.fillStyle = c?.sleeve ?? '#3b3440';
  ctx.fillRect(Math.round(left), Math.round(y) - 7, Math.round(w), 14);
  ctx.fillStyle = '#ffffff30';
  ctx.fillRect(Math.round(left), Math.round(y) - 7, Math.round(w), 3);
  // Mão nas costas do outro.
  const hx = Math.round(x1 - dir * 4);
  ctx.fillStyle = c?.outline ?? '#24181d';
  ctx.fillRect(hx - 10, Math.round(y) - 11, 20, 22);
  ctx.fillStyle = c?.skin ?? '#f2c29b';
  ctx.fillRect(hx - 8, Math.round(y) - 9, 16, 18);
}

// Ícones em pixel art (cada caractere é um pixel; espaço = transparente; K = contorno, S = cor dada).
const HAND = [
  '  K K K   ',
  ' KSKSKSK  ',
  ' KSKSKSK K',
  ' KSKSKSKKSK',
  ' KSSSSSKSK ',
  ' KSSSSSSSK ',
  ' KSSSSSSK  ',
  '  KSSSSSK  ',
  '   KSSSK   ',
  '   KKKKK   ',
];
const HEART = [
  ' KK KK ',
  'KSSKSSK',
  'KSSSSSK',
  ' KSSSK ',
  '  KSK  ',
  '   K   ',
];
const NOTE = [
  '   KKK',
  '   KSK',
  '   K K',
  '   K  ',
  ' KKK  ',
  'KSSK  ',
  ' KK   ',
];

function drawIcon(ctx: CanvasRenderingContext2D, rows: readonly string[], cx: number, cy: number, px: number, color: string, angle = 0): void {
  const w = Math.max(...rows.map((r) => r.length));
  ctx.save();
  ctx.translate(Math.round(cx), Math.round(cy));
  if (angle) ctx.rotate(angle);
  rows.forEach((line, j) => {
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === ' ') continue;
      ctx.fillStyle = ch === 'K' ? '#24181d' : color;
      ctx.fillRect((i - w / 2) * px, (j - rows.length / 2) * px, px, px);
    }
  });
  ctx.restore();
}

/** Balão branco (pixel art) que cresce, com um desenho dentro. */
function drawBubble(ctx: CanvasRenderingContext2D, x: number, y: number, k: number, inside: (cx: number, cy: number) => void): void {
  if (k <= 0.02) return;
  const s = 0.6 + 0.4 * k;
  ctx.save();
  ctx.globalAlpha = Math.min(1, k * 1.4);
  ctx.translate(Math.round(x), Math.round(y));
  ctx.scale(s, s);
  ctx.fillStyle = '#24181d';
  ctx.fillRect(-34, -30, 68, 56);
  ctx.fillRect(-30, -34, 60, 64);
  ctx.fillRect(-6, 26, 12, 14);
  ctx.fillStyle = '#fffaf0';
  ctx.fillRect(-30, -30, 60, 56);
  ctx.fillRect(-2, 26, 4, 8);
  ctx.fillStyle = '#e6dccb';
  ctx.fillRect(-30, 20, 60, 6);
  inside(0, -3);
  ctx.restore();
}

/** Estrela de impacto do "toca aqui". */
function drawBurst(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, e: number): void {
  if (s <= 0.02) return;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.globalAlpha = s;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + e;
    const r0 = 18 * s, r1 = (40 + (i % 2) * 18) * s;
    ctx.fillStyle = i % 2 ? '#ffd24a' : '#ffffff';
    for (let r = r0; r < r1; r += 6) ctx.fillRect(Math.round(Math.cos(a) * r) - 3, Math.round(Math.sin(a) * r) - 3, 6, 6);
  }
  ctx.fillStyle = '#ffd24a';
  ctx.fillRect(-12 * s, -12 * s, 24 * s, 24 * s);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-6 * s, -6 * s, 12 * s, 12 * s);
  ctx.restore();
}

function drawLabel(ctx: CanvasRenderingContext2D, text: string, x: number, y: number): void {
  ctx.save();
  ctx.font = '900 24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#24181d';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = '#ffd24a';
  ctx.fillText(text, x, y);
  ctx.restore();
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
