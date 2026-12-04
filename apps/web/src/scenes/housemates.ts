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
import { smoothIfShrinking } from './sprite-smooth';

const WALK_CYCLE = (ROOM.walkSpeed * ANIMATIONS.walk.frames) / ANIMATIONS.walk.fps;
/** Parado, manda onde está de tempos em tempos (para quem chega depois e para não sumir). */
const HEARTBEAT_MS = 2000;
/** Andando, manda no máximo a cada… */
const MOVE_MS = 90;
/** Até que distância dá para abraçar ou bater a mão (pixels do quarto). */
const REACH = 340;
/** Tempos da dança: 4 de passinho para os lados, 4 de giro e balanço, 4 de pulos. */
const BEAT_COUNT = 12;
/** Altura do peito e da cabeça na tela do quarto (o quadro de 256 começa em ROOM.spriteTop). */
const CHEST_Y = ROOM.spriteTop + 118;
const HEAD_Y = ROOM.spriteTop + 30;

export const HOUSE_ACTS: readonly { id: HouseAct; label: string; icon: string; near: boolean }[] = [
  { id: 'acenar', label: 'Acenar', icon: '👋', near: false },
  { id: 'abracar', label: 'Abraçar', icon: '🤗', near: true },
  { id: 'tocaaqui', label: 'Toca aqui', icon: '✋', near: true },
  { id: 'dancar', label: 'Dançar junto', icon: '💃', near: false },
];
const DURATION: Record<HouseAct, number> = { acenar: 2.4, abracar: 3.4, tocaaqui: 1.7, dancar: BEAT_COUNT * 0.4 };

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

/**
 * Como desenhar um personagem durante um gesto: deslocamento, para onde olha, esticar/achatar (`sx`,
 * `sy`, presos nos pés), inclinação (`rot`, girando nos pés) e qual quadro usar (`walk` = quadros de
 * andar; `step` = índice do quadro, fracionário).
 */
export interface Pose { dx: number; dy: number; dir: number; sx: number; sy: number; rot: number; walk: boolean; step: number }

/** Altura dos pés dentro do quadro desenhado (o personagem gira e achata a partir daqui). */
const FEET = ROOM.floorY - ROOM.spriteTop;

/** Desenha um quadro do personagem em `x` com a pose de um gesto (pés no chão do quarto). */
export function drawPosed(ctx: CanvasRenderingContext2D, frames: Frames, x: number, pose: Pose): void {
  const list = pose.walk ? frames.walk : frames.idle;
  ctx.save();
  ctx.translate(Math.round(x + pose.dx), ROOM.spriteTop + FEET + pose.dy);
  if (pose.rot) ctx.rotate(pose.rot);
  ctx.scale(pose.dir * pose.sx, pose.sy);
  smoothIfShrinking(ctx);
  ctx.drawImage(list[Math.floor(pose.step) % list.length]!, -ROOM.spriteDrawSize / 2, -FEET, ROOM.spriteDrawSize, ROOM.spriteDrawSize);
  ctx.restore();
}

/** Batida da dança (s): oito tempos de passinho, giro e pulos. */
const BEAT = 0.4;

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
    const idleStep = (t / 1000) * ANIMATIONS.idle.fps;
    // Entra e sai suave nos primeiros e últimos 0,35 s.
    const k = ease(Math.min(1, e / 0.35, (d - e) / 0.35));
    const pose: Pose = { dx: 0, dy: 0, dir: toward, sx: 1, sy: 1, rot: 0, walk: false, step: idleStep };
    switch (a.act) {
      case 'acenar':
        if (id === a.from) pose.dy = -Math.abs(Math.sin(e * 7)) * 5 * k;
        break;
      case 'abracar': {
        // Vai andando até encostar (0–0,5 s), abraça balançando de um lado para o outro com dois
        // apertos, e solta voltando de costas (últimos 0,5 s).
        const reach = gap < REACH * 1.6 ? Math.max(0, (gap - 58) / 2) : 0;
        const inOut = Math.min(1, e / 0.5, (d - e) / 0.5);
        pose.dx = toward * reach * ease(inOut);
        if (inOut < 1 && reach > 4) { pose.walk = true; pose.step = (e * ANIMATIONS.walk.fps) % ANIMATIONS.walk.frames; }
        const hold = ease(Math.min(1, Math.max(0, (e - 0.45) / 0.3), Math.max(0, (d - 0.5 - e) / 0.3)));
        // Inclinam um para o outro e balançam juntos (os dois para o mesmo lado ao mesmo tempo).
        pose.rot = (toward * 0.09 + Math.sin((e - 0.45) * 3.4) * 0.05) * hold;
        // Apertos: achatam um pouco e encolhem para dentro.
        const squeeze = Math.max(0, Math.sin(((e - 0.8) / 0.8) * Math.PI)) ** 2 * (e > 0.8 && e < 2.4 ? 1 : 0);
        pose.sx = 1 - 0.07 * squeeze * hold;
        pose.sy = 1 - 0.035 * squeeze * hold;
        pose.dy = 2 * hold;
        break;
      }
      case 'tocaaqui': {
        if (gap < REACH * 1.6) pose.dx = toward * Math.max(0, (gap - 96) / 2) * k;
        const jump = Math.max(0, Math.sin(Math.min(1, Math.max(0, (e - 0.25) / 0.45)) * Math.PI));
        pose.dy = -jump * 26;
        break;
      }
      case 'dancar': {
        // Coreografia no ritmo (BEAT): 4 tempos de passinho, 4 de giro e balanço, 4 de pulos. Quem
        // recebeu o convite dança espelhado, os dois virados um para o outro no fim.
        const mirror = id === a.from ? 1 : -1;
        const b = Math.min(BEAT_COUNT - 1, Math.floor(e / BEAT));
        const p = (e % BEAT) / BEAT;
        const hop = Math.sin(p * Math.PI);
        // Pulinho em cada tempo, com achatada ao cair e esticada no ar.
        const land = p < 0.18 ? 1 - p / 0.18 : 0;
        pose.sy = 1 - 0.07 * land + 0.04 * hop;
        pose.sx = 1 + 0.06 * land - 0.03 * hop;
        if (b < 4) {
          // Passinho: vai e volta de lado (um passo por tempo), olhando para onde vai.
          const phase = (e / BEAT) * Math.PI;
          pose.dx = mirror * 20 * Math.sin(phase);
          pose.dir = mirror * (Math.cos(phase) >= 0 ? 1 : -1);
          pose.walk = true;
          pose.step = (b * 3 + p * 3) % ANIMATIONS.walk.frames;
          pose.dy = -hop * 8;
        } else if (b < 6) {
          // Giro: vira de um lado para o outro bem rápido, subindo.
          pose.dir = Math.floor(p * 4) % 2 ? -1 : 1;
          pose.dy = -hop * 14;
          pose.sx *= 0.9 + 0.1 * Math.abs(Math.cos(p * Math.PI * 4));
        } else if (b < 8) {
          // Balanço: inclina para um lado e para o outro.
          pose.rot = (b % 2 ? 0.16 : -0.16) * mirror * Math.sin(p * Math.PI);
          pose.dy = -hop * 6;
        } else {
          // Pulos grandes, um pouco de lado, e no último tempo a pose final virado para o parceiro.
          pose.dy = -hop * 28;
          pose.rot = (b % 2 ? 0.08 : -0.08) * mirror * hop;
          if (b === BEAT_COUNT - 1) { pose.dir = toward; pose.dy = -hop * 10; pose.rot = -toward * 0.12 * hop; }
        }
        break;
      }
    }
    if (!k && a.act !== 'acenar' && a.act !== 'abracar') pose.dir = baseDir;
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
      // Pista de dança: luzes coloridas no chão embaixo de quem está dançando (antes dos personagens).
      for (const a of active.values()) {
        if (a.act !== 'dancar') continue;
        const e = elapsed(a, t);
        if (e > DURATION.dancar) continue;
        const k = ease(Math.min(1, e / 0.4, (DURATION.dancar - e) / 0.4));
        for (const id of [a.from, a.to]) {
          const px = xOf(id);
          if (px !== null) drawDiscoFloor(ctx, px, e, k);
        }
      }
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
        const walking = o.gait > 0.05;
        const pose = poseOf(o.id, o.dir, t) ?? {
          dx: 0, dy: 0, dir: o.dir, sx: 1, sy: 1, rot: 0, walk: walking,
          step: walking ? o.stride * ANIMATIONS.walk.frames : (t / 1000) * ANIMATIONS.idle.fps,
        };
        const x = Math.round(o.shownX + pose.dx);
        drawShadow(ctx, x, pose.dy, o.gait);
        drawPosed(ctx, o.frames, o.shownX, pose);
        drawName(ctx, o.name, x, HEAD_Y - 26 + Math.min(0, pose.dy));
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
            // Abraço de verdade: cada um passa os braços pelas costas do outro (um por cima, nos
            // ombros; outro por baixo, na cintura), acompanhando a inclinação e o balanço.
            const hold = ease(Math.min(1, Math.max(0, (e - 0.5) / 0.25), Math.max(0, (d - 0.55 - e) / 0.25)));
            // Só com os dois encostados (longe demais, ninguém estica o braço pela sala).
            if (hold > 0.05 && Math.abs(fx - tx) < 130) {
              ctx.globalAlpha = Math.min(1, hold * 1.5);
              drawHugArm(ctx, fx, tx, CHEST_Y + 6, pf, pt, colorsFrom, hold);
              drawHugArm(ctx, tx, fx, CHEST_Y + 34, pt, pf, colorsTo, hold);
              ctx.globalAlpha = 1;
            }
            // Coraçõezinhos subindo e um coração grande que pula a cada aperto.
            const mx = (fx + tx) / 2;
            for (let i = 0; i < 6; i++) {
              const life = (e * 0.7 + i / 6) % 1;
              ctx.globalAlpha = (1 - life) * hold;
              drawIcon(ctx, HEART, mx + Math.sin(i * 2.3 + e * 2.6) * 34, HEAD_Y - 4 - life * 110, 3, i % 2 ? '#ff6b88' : '#e8344a');
            }
            const pop = Math.max(0, Math.sin(((e - 0.8) / 0.8) * Math.PI)) * (e > 0.8 && e < 2.4 ? 1 : 0);
            ctx.globalAlpha = Math.min(1, pop * 1.6);
            if (pop > 0.02) drawIcon(ctx, HEART, mx, HEAD_Y - 44 - pop * 10, 4 + Math.round(pop * 3), '#e8344a');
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
          case 'dancar': {
            // Notas saindo no ritmo e brilhos quando caem dos pulos grandes.
            const b = Math.floor(e / BEAT), p = (e % BEAT) / BEAT;
            for (const [x, ps] of [[fx, pf], [tx, pt]] as const) {
              for (let i = 0; i < 3; i++) {
                const life = (e * 0.7 + i / 3) % 1;
                ctx.globalAlpha = (1 - life) * k;
                drawIcon(ctx, NOTE, x + Math.sin(i * 2 + e * 2) * 46 + (i - 1) * 26, HEAD_Y - 24 - life * 90 + Math.min(0, ps.dy), 3, DISCO[(i + b) % DISCO.length]!);
              }
              if (b >= 8 && p < 0.3) {
                ctx.globalAlpha = (1 - p / 0.3) * k;
                for (let s = 0; s < 6; s++) {
                  const ang = (s / 6) * Math.PI * 2 + b;
                  const r = 30 + p * 120;
                  ctx.fillStyle = s % 2 ? '#fff6c2' : DISCO[(s + b) % DISCO.length]!;
                  ctx.fillRect(Math.round(x + Math.cos(ang) * r) - 3, Math.round(ROOM.floorY - 10 + Math.sin(ang) * r * 0.25) - 3, 6, 6);
                }
              }
            }
            ctx.globalAlpha = 1;
            break;
          }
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
/**
 * Braço do abraço: sai do ombro de quem abraça, faz a curva por cima do outro e termina com a mão
 * espalmada nas costas dele. Acompanha a inclinação (`rot`) e o balanço das duas poses; `hold` (0–1)
 * faz o braço "chegar" até as costas no começo e voltar no fim.
 */
function drawHugArm(ctx: CanvasRenderingContext2D, from: number, to: number, y: number, pf: Pose, pt: Pose, c: Colors | null, hold: number): void {
  const dir = to >= from ? 1 : -1;
  const lift = FEET - (y - ROOM.spriteTop);
  // A inclinação gira o corpo nos pés: na altura do braço o ombro anda sin(rot) × altura.
  const sx = from + dir * 14 + Math.sin(pf.rot) * lift, sy = y + pf.dy;
  const fullX = to + dir * 30 + Math.sin(pt.rot) * lift, fullY = y + 6 + pt.dy;
  const hx = sx + (fullX - sx) * hold, hy = sy + (fullY - sy) * hold;
  // Cotovelo um pouco acima da linha: o braço faz a curva por cima das costas.
  const ex = (sx + hx) / 2, ey = Math.min(sy, hy) - 4 * hold;
  const stroke = (w: number, color: string, oy = 0): void => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(sx, sy + oy);
    ctx.quadraticCurveTo(ex, ey + oy, hx, hy + oy);
    ctx.stroke();
  };
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  stroke(15, c?.outline ?? '#24181d');
  stroke(10, c?.sleeve ?? '#3b3440');
  stroke(3, 'rgba(255, 255, 255, 0.22)', -3);
  // Mão espalmada nas costas: palma e os dedos marcados.
  const px = Math.round(hx), py = Math.round(hy);
  ctx.fillStyle = c?.outline ?? '#24181d';
  ctx.fillRect(px - 9, py - 8, 18, 19);
  ctx.fillStyle = c?.skin ?? '#f2c29b';
  ctx.fillRect(px - 7, py - 6, 14, 15);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  for (const f of [-3, 1]) ctx.fillRect(px + f, py + 2, 1, 7);
  ctx.restore();
}

/** Sombra no chão: menor e mais clara quando o personagem está no ar. */
export function drawShadow(ctx: CanvasRenderingContext2D, x: number, dy: number, gait: number): void {
  const air = Math.min(1, Math.max(0, -dy) / 40);
  ctx.save();
  ctx.fillStyle = `rgba(56, 37, 31, ${0.27 * (1 - air * 0.5)})`;
  ctx.beginPath();
  ctx.ellipse(x, ROOM.floorY, (34 + 8 * gait) * (1 - air * 0.3), 7 * (1 - air * 0.3), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

const DISCO = ['#ff4b9b', '#7c4dff', '#2bb3ff', '#3ddc84', '#ffd24a'] as const;

/** Luzes de pista no chão, trocando de cor a cada tempo da dança. */
function drawDiscoFloor(ctx: CanvasRenderingContext2D, x: number, e: number, k: number): void {
  const b = Math.floor(e / BEAT), p = (e % BEAT) / BEAT;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = -2; i <= 2; i++) {
    const color = DISCO[(b + i + 5) % DISCO.length]!;
    const pulse = 1 - p * 0.5;
    ctx.globalAlpha = 0.28 * k * pulse * (i === 0 ? 1 : 0.6);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x + i * 46 + Math.sin(e * 3 + i) * 8, ROOM.floorY + 4, 26, 8, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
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
