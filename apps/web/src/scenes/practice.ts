import { orbNote } from '../audio/music';
import { sfx } from '../audio/sfx';
import {
  ORB_COLORS, ORB_KINDS, PRACTICE, ROOM, addPractice, applyReward, instrumentLabel, rollOrb,
  type InstrumentId, type OrbReward, type PlayerState,
} from '@vida-musical/shared';

// Sessão de prática (GDD seção 06): o personagem toca sozinho, orbes caem do topo da tela e o
// jogador pode coletar por clique ou automaticamente durante a queda.

interface Orb extends OrbReward {
  x: number;
  y: number;
  speed: number;
  sway: number;
}

interface Popup {
  x: number;
  y: number;
  text: string;
  color: string;
  edge: string;
  phase: number;
  age: number;
}

/** Área visível do cenário, em pixels do mundo. */
export interface View { x: number; y: number; w: number; h: number }

export interface Practice {
  /** Avança a queda das orbes (`dt` limitado) e a afinidade (`elapsed` = tempo real, mesmo com a aba em segundo plano). */
  update(dt: number, elapsed: number, view: View, autoCollect: boolean): void;
  draw(ctx: CanvasRenderingContext2D, time: number): void;
  /** Tenta coletar a orbe na posição clicada (em pixels do mundo). */
  click(x: number, y: number): boolean;
}

const rand = ([min, max]: readonly [number, number]): number => min + Math.random() * (max - min);
const SYMBOLS: Record<Exclude<OrbReward['kind'], 'energia'>, string> = {
  xp: '★', criatividade: '♫', fama: '★', carisma: '♥', dinheiro: '$', especial: '✦',
};
export const ORB_LABELS: Record<OrbReward['kind'], string> = {
  xp: 'XP', energia: 'energia', criatividade: 'criatividade', fama: 'fama', carisma: 'carisma', dinheiro: '$', especial: 'moeda especial',
};

export function createPractice(player: PlayerState, instrument: InstrumentId,
  onChange: (message?: string) => void): Practice {
  const orbs: Orb[] = [];
  const popups: Popup[] = [];
  let nextSpawn = 0.6;

  const radius = (orb: OrbReward): number => (orb.special ? 25 : 18);
  const centerX = (orb: Orb): number => orb.x + Math.sin(orb.sway) * 7;

  function collect(index: number): void {
    const orb = orbs[index]!;
    orbs.splice(index, 1);
    const leveled = applyReward(player, orb);
    // Cada orbe faz um "plim" e o instrumento responde com uma nota no tom da música.
    sfx(orb.special ? 'orbSpecial' : 'orb', ORB_KINDS.indexOf(orb.kind));
    orbNote();
    const { color, light } = ORB_COLORS[orb.kind];
    popups.push({ x: centerX(orb), y: orb.y, text: `+${orb.value} ${ORB_LABELS[orb.kind]}`,
      color: light, edge: color, phase: orb.sway, age: 0 });
    onChange(leveled ? `Você chegou ao nível ${player.nivel}!` : undefined);
  }

  return {
    update(dt, elapsed, view, autoCollect) {
      const level = addPractice(player, instrument, elapsed);
      if (level) onChange(`Afinidade com ${instrumentLabel(instrument)} subiu para o nível ${level}!`);

      nextSpawn -= dt;
      if (nextSpawn <= 0) {
        nextSpawn = rand(PRACTICE.spawnInterval);
        const reward = rollOrb(player.afinidade[instrument].nivel);
        orbs.push({
          ...reward,
          x: view.x + 60 + Math.random() * Math.max(1, view.w - 120),
          // Nasce logo abaixo do HUD, no topo da tela.
          y: view.y + view.h * 0.13,
          speed: rand(PRACTICE.fallSpeed),
          sway: Math.random() * Math.PI * 2,
        });
      }
      const collectY = Math.min(view.y + view.h * 0.58, ROOM.floorY);
      for (let i = orbs.length - 1; i >= 0; i--) {
        const orb = orbs[i]!;
        orb.y += orb.speed * dt;
        orb.sway += 2.2 * dt;
        if (autoCollect && orb.y >= collectY) collect(i);
        else if (orb.y > ROOM.floorY + 110) orbs.splice(i, 1);
      }
      for (const popup of popups) popup.age += dt;
      for (let i = popups.length - 1; i >= 0; i--) if (popups[i]!.age > 0.9) popups.splice(i, 1);
    },

    draw(ctx, time) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const orb of orbs) {
        const { color, light } = ORB_COLORS[orb.kind];
        const r = radius(orb);
        const x = centerX(orb);
        if (orb.special) {
          // Halo pulsante marca as orbes especiais.
          ctx.globalAlpha = 0.3 + 0.2 * Math.sin(time * 7 + orb.sway);
          ctx.fillStyle = light;
          ctx.beginPath();
          ctx.arc(x, orb.y, r + 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = '#3a1c28';
        ctx.beginPath();
        ctx.arc(x, orb.y, r + 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, orb.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = light;
        ctx.beginPath();
        ctx.arc(x - r * 0.3, orb.y - r * 0.32, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
        if (orb.kind === 'energia') {
          ctx.save();
          ctx.translate(x, orb.y);
          ctx.scale(r, r);
          ctx.beginPath();
          ctx.moveTo(.08, -.75);
          ctx.lineTo(-.48, .12);
          ctx.lineTo(-.1, .12);
          ctx.lineTo(-.25, .75);
          ctx.lineTo(.53, -.18);
          ctx.lineTo(.13, -.18);
          ctx.lineTo(.36, -.75);
          ctx.closePath();
          ctx.lineJoin = 'round';
          ctx.lineWidth = .12;
          ctx.strokeStyle = '#634122';
          ctx.stroke();
          ctx.fillStyle = '#fff4be';
          ctx.fill();
          ctx.restore();
          continue;
        }
        ctx.font = `900 ${Math.round(r * 1.1)}px system-ui, sans-serif`;
        ctx.fillStyle = '#3a1c28';
        ctx.fillText(SYMBOLS[orb.kind], x + 1, orb.y + 2);
        ctx.fillStyle = '#fff6e8';
        ctx.fillText(SYMBOLS[orb.kind], x, orb.y + 1);
      }
      ctx.font = '900 22px system-ui, sans-serif';
      ctx.lineWidth = 5;
      ctx.lineJoin = 'round';
      for (const popup of popups) {
        const burst = popup.age / .45;
        if (burst < 1) {
          ctx.globalAlpha = 1 - burst;
          for (let i = 0; i < 10; i++) {
            const angle = popup.phase + i * Math.PI / 5;
            const distance = 6 + (1 - (1 - burst) ** 2) * (i % 2 ? 38 : 27);
            const size = (i % 2 ? 6 : 4) * (1 - burst * .6);
            ctx.fillStyle = i % 2 ? popup.edge : popup.color;
            ctx.fillRect(popup.x + Math.cos(angle) * distance - size / 2,
              popup.y + Math.sin(angle) * distance + 14 * burst ** 2 - size / 2, size, size);
          }
        }
        const textY = popup.y - 38 * popup.age;
        ctx.globalAlpha = Math.max(0, 1 - popup.age / 0.9);
        ctx.strokeStyle = '#3a1c28';
        ctx.strokeText(popup.text, popup.x, textY);
        ctx.fillStyle = popup.color;
        ctx.fillText(popup.text, popup.x, textY);
      }
      ctx.restore();
    },

    click(x, y) {
      // A mais baixa (mais perto de sumir) tem prioridade quando duas se sobrepõem.
      let hit = -1;
      for (let i = 0; i < orbs.length; i++) {
        const orb = orbs[i]!;
        if (Math.hypot(x - centerX(orb), y - orb.y) <= radius(orb) + 16 && (hit < 0 || orb.y > orbs[hit]!.y)) hit = i;
      }
      if (hit < 0) return false;
      collect(hit);
      return true;
    },
  };
}
