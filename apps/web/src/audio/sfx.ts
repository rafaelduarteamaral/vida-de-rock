// Efeitos sonoros curtos: moedas, caixa registradora, subir de nível, portas, motor, orbes...
import { audio, hz, type Engine } from './engine';
import { drum, voice } from './voices';

export type Sfx =
  | 'click' | 'open' | 'coin' | 'cash' | 'sparkle' | 'levelup' | 'door' | 'engine' | 'arrive'
  | 'gulp' | 'error' | 'mission' | 'lamp' | 'orb' | 'orbSpecial' | 'yawn';

/** Evita a mesma batida repetida em sequência (ex.: várias moedas no mesmo instante). */
const last = new Map<Sfx, number>();

function tone(e: Engine, type: OscillatorType, from: number, to: number, t: number, dur: number, vol: number, wet = 0.15): void {
  const o = e.ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = e.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(e.bus.sfx);
  if (wet) { const w = e.ctx.createGain(); w.gain.value = wet; g.connect(w).connect(e.wet.sfx); }
  o.start(t); o.stop(t + dur + 0.05);
}

function whoosh(e: Engine, t: number, from: number, to: number, dur: number, vol: number): void {
  const src = e.ctx.createBufferSource(); src.buffer = e.noise;
  const f = e.ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
  f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = e.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(e.bus.sfx);
  src.start(t, Math.random()); src.stop(t + dur + 0.05);
}

export function sfx(name: Sfx, pitch = 0): void {
  const e = audio();
  if (!e || e.ctx.state !== 'running') return;
  const now = performance.now();
  if (now - (last.get(name) ?? 0) < (name === 'click' ? 40 : 90)) return;
  last.set(name, now);
  const t = e.ctx.currentTime + 0.005;
  const out = e.bus.sfx;
  switch (name) {
    case 'click': tone(e, 'triangle', 1400, 900, t, 0.035, 0.07, 0); break;
    case 'open': whoosh(e, t, 400, 2400, 0.22, 0.12); voice(e, out, 'marimba', { t: t + 0.05, midi: 79, dur: 0.2, vel: 0.35 }); break;
    case 'coin':
      voice(e, out, 'musicbox', { t, midi: 83, dur: 0.1, vel: 0.5, wet: 0.2 });
      voice(e, out, 'musicbox', { t: t + 0.07, midi: 88, dur: 0.3, vel: 0.55, wet: 0.2 });
      tone(e, 'square', hz(83), hz(83), t, 0.06, 0.05, 0); tone(e, 'square', hz(88), hz(88), t + 0.07, 0.14, 0.05, 0);
      break;
    case 'cash':
      // Caixa registradora: "trim" + gaveta + moedinhas.
      for (const [d, m] of [[0, 96], [0.03, 100], [0.06, 96]] as const) tone(e, 'sine', hz(m), hz(m), t + d, 0.5, 0.12, 0.3);
      whoosh(e, t + 0.12, 2500, 600, 0.18, 0.15);
      for (let i = 0; i < 4; i++) voice(e, out, 'musicbox', { t: t + 0.25 + i * 0.05, midi: 86 + ((i * 5) % 9), dur: 0.1, vel: 0.3 });
      break;
    case 'sparkle':
      for (let i = 0; i < 6; i++) voice(e, out, 'musicbox', { t: t + i * 0.055, midi: 84 + [0, 4, 7, 11, 14, 19][i]!, dur: 0.3, vel: 0.4, wet: 0.6 });
      break;
    case 'levelup':
      for (const [i, m] of [72, 76, 79, 84].entries()) voice(e, out, 'brass', { t: t + i * 0.11, midi: m, dur: i === 3 ? 0.9 : 0.12, vel: 0.8 });
      for (const m of [60, 67, 72]) voice(e, out, 'pad', { t: t + 0.33, midi: m, dur: 1.2, vel: 0.9 });
      drum(e, out, 'crash', t + 0.33, 0.6);
      for (let i = 0; i < 5; i++) voice(e, out, 'musicbox', { t: t + 0.4 + i * 0.07, midi: 91 + i * 2, dur: 0.3, vel: 0.3 });
      break;
    case 'door':
      whoosh(e, t, 300, 900, 0.35, 0.08);
      tone(e, 'sawtooth', 180, 140, t + 0.02, 0.28, 0.025, 0.1);
      drum(e, out, 'tom', t + 0.32, 0.45);
      break;
    case 'engine': {
      // Partida: motor de arranque e o ronco subindo.
      const o = e.ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(38, t); o.frequency.linearRampToValueAtTime(30, t + 0.4); o.frequency.exponentialRampToValueAtTime(95, t + 1.1); o.frequency.exponentialRampToValueAtTime(55, t + 1.8);
      const lp = e.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
      const g = e.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.16, t + 0.15); g.gain.setTargetAtTime(0.0001, t + 1.5, 0.25);
      const am = e.ctx.createOscillator(); const ag = e.ctx.createGain(); am.frequency.value = 18; ag.gain.value = 0.06;
      am.connect(ag).connect(g.gain);
      o.connect(lp).connect(g).connect(out); o.start(t); o.stop(t + 2.6); am.start(t); am.stop(t + 2.6);
      whoosh(e, t, 200, 400, 0.5, 0.05);
      break;
    }
    case 'arrive':
      for (const [i, m] of [76, 79, 84].entries()) voice(e, out, 'marimba', { t: t + i * 0.09, midi: m, dur: 0.3, vel: 0.6 });
      break;
    case 'gulp':
      for (let i = 0; i < 3; i++) tone(e, 'sine', 300 + i * 40, 600 + i * 60, t + i * 0.16, 0.09, 0.18, 0.05);
      tone(e, 'sine', 900, 1500, t + 0.55, 0.12, 0.08, 0.2);
      break;
    case 'error': tone(e, 'square', 180, 160, t, 0.09, 0.06, 0); tone(e, 'square', 150, 130, t + 0.11, 0.12, 0.06, 0); break;
    case 'mission':
      for (const [i, m] of [72, 76, 79, 83, 84].entries()) voice(e, out, 'marimba', { t: t + i * 0.07, midi: m + 7, dur: 0.25, vel: 0.55 });
      break;
    case 'lamp': tone(e, 'square', 2400, 1800, t, 0.02, 0.08, 0); tone(e, 'square', 1600, 1200, t + 0.05, 0.02, 0.06, 0); break;
    case 'orb': tone(e, 'sine', 500 + pitch * 90, 1000 + pitch * 160, t, 0.12, 0.12, 0.2); break;
    case 'orbSpecial': voice(e, out, 'musicbox', { t, midi: 96, dur: 0.5, vel: 0.5, wet: 0.6 }); sfx('sparkle'); break;
    case 'yawn': {
      const v = e.ctx.createOscillator(); v.type = 'sawtooth';
      v.frequency.setValueAtTime(260, t); v.frequency.linearRampToValueAtTime(330, t + 0.4); v.frequency.exponentialRampToValueAtTime(150, t + 1.3);
      const f = e.ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 5;
      f.frequency.setValueAtTime(700, t); f.frequency.linearRampToValueAtTime(1000, t + 0.5); f.frequency.linearRampToValueAtTime(500, t + 1.3);
      const g = e.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.25, t + 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      v.connect(f).connect(g).connect(out); v.start(t); v.stop(t + 1.5);
      break;
    }
  }
}
