// Sons de ambiente em laço: trânsito, passarinhos de dia e grilos à noite na cidade; chiado de vinil
// e lá fora pela janela no quarto; burburinho de gente nos locais cheios.
import { whenAudio, type Engine } from './engine';

export type Ambience = 'cidade' | 'quarto' | 'gente' | 'calmo' | null;

let active: { kind: Ambience; night: boolean; stop: () => void } | null = null;

function loopNoise(e: Engine, type: BiquadFilterType, freq: number, q: number, vol: number, lfoRate = 0, lfoDepth = 0): () => void {
  const src = e.ctx.createBufferSource(); src.buffer = e.noise; src.loop = true;
  const f = e.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = e.ctx.createGain(); g.gain.value = 0.0001;
  g.gain.setTargetAtTime(vol, e.ctx.currentTime, 1);
  src.connect(f).connect(g).connect(e.bus.ambience);
  src.start();
  let lfo: OscillatorNode | null = null;
  if (lfoRate) {
    lfo = e.ctx.createOscillator(); lfo.frequency.value = lfoRate;
    const lg = e.ctx.createGain(); lg.gain.value = lfoDepth; lfo.connect(lg).connect(g.gain); lfo.start();
  }
  return () => {
    g.gain.setTargetAtTime(0.0001, e.ctx.currentTime, 0.5);
    window.setTimeout(() => { src.stop(); lfo?.stop(); g.disconnect(); }, 2500);
  };
}

/** Repete `fn` em intervalos aleatórios entre `min` e `max` segundos. */
function every(min: number, max: number, fn: () => void): () => void {
  let id = 0;
  const go = (): void => { id = window.setTimeout(() => { fn(); go(); }, (min + Math.random() * (max - min)) * 1000); };
  go();
  return () => clearTimeout(id);
}

function bird(e: Engine, vol: number): void {
  const t = e.ctx.currentTime;
  const base = 2200 + Math.random() * 1800;
  const pan = e.ctx.createStereoPanner(); pan.pan.value = Math.random() * 1.6 - 0.8; pan.connect(e.bus.ambience);
  const n = 2 + Math.floor(Math.random() * 4);
  for (let i = 0; i < n; i++) {
    const s = t + i * (0.09 + Math.random() * 0.05);
    const o = e.ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(base, s); o.frequency.exponentialRampToValueAtTime(base * (1.3 + Math.random() * 0.4), s + 0.05);
    o.frequency.exponentialRampToValueAtTime(base * 0.9, s + 0.08);
    const g = e.ctx.createGain(); g.gain.setValueAtTime(0.0001, s); g.gain.linearRampToValueAtTime(vol, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.08);
    o.connect(g).connect(pan); o.start(s); o.stop(s + 0.1);
  }
}

function crickets(e: Engine, vol: number): void {
  const t = e.ctx.currentTime;
  const pan = e.ctx.createStereoPanner(); pan.pan.value = Math.random() * 1.4 - 0.7; pan.connect(e.bus.ambience);
  const f = 4200 + Math.random() * 600;
  for (let i = 0; i < 3; i++) {
    const s = t + i * 0.12;
    const o = e.ctx.createOscillator(); o.frequency.value = f;
    const am = e.ctx.createOscillator(); am.frequency.value = 55; const ag = e.ctx.createGain(); ag.gain.value = vol;
    const g = e.ctx.createGain(); g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(vol, s + 0.01); g.gain.linearRampToValueAtTime(0, s + 0.08);
    am.connect(ag).connect(g.gain);
    o.connect(g).connect(pan); o.start(s); o.stop(s + 0.09); am.start(s); am.stop(s + 0.09);
  }
}

function horn(e: Engine): void {
  const t = e.ctx.currentTime;
  const g = e.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.025, t + 0.02); g.gain.setTargetAtTime(0.0001, t + 0.25, 0.05);
  const lp = e.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
  const pan = e.ctx.createStereoPanner(); pan.pan.value = Math.random() * 1.6 - 0.8;
  g.connect(lp).connect(pan).connect(e.bus.ambience);
  for (const f of [370, 466]) { const o = e.ctx.createOscillator(); o.type = 'square'; o.frequency.value = f; o.connect(g); o.start(t); o.stop(t + 0.5); }
}

function crackle(e: Engine): void {
  const t = e.ctx.currentTime;
  for (let i = 0; i < 6; i++) {
    const s = t + Math.random() * 0.9;
    const src = e.ctx.createBufferSource(); src.buffer = e.noise;
    const f = e.ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 3000;
    const g = e.ctx.createGain(); g.gain.setValueAtTime(0.02 + Math.random() * 0.03, s); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.004);
    src.connect(f).connect(g).connect(e.bus.ambience); src.start(s, Math.random()); src.stop(s + 0.01);
  }
}

/** Troca o ambiente. `night` muda os bichos (passarinhos ↔ grilos). */
export function setAmbience(kind: Ambience, night: boolean): void {
  if (active?.kind === kind && active.night === night) return;
  active?.stop();
  active = null;
  if (!kind) return;
  const entry = { kind, night, stop: () => {} };
  active = entry;
  whenAudio((e) => {
    if (active !== entry) return;
    const stops: (() => void)[] = [];
    if (kind === 'cidade') {
      stops.push(loopNoise(e, 'lowpass', 260, 0.6, night ? 0.1 : 0.18, 0.07, 0.05));
      stops.push(loopNoise(e, 'bandpass', 900, 0.8, 0.012, 0.13, 0.008));
      if (night) stops.push(every(0.8, 2.5, () => crickets(e, 0.02)));
      else { stops.push(every(1.5, 5, () => bird(e, 0.035))); stops.push(every(12, 30, () => horn(e))); }
    } else if (kind === 'quarto') {
      stops.push(every(0.6, 1.4, () => crackle(e)));
      if (night) stops.push(every(2, 5, () => crickets(e, 0.008)));
      else stops.push(every(4, 11, () => bird(e, 0.012)));
    } else if (kind === 'gente') {
      stops.push(loopNoise(e, 'bandpass', 520, 0.9, 0.05, 0.3, 0.025));
      stops.push(loopNoise(e, 'bandpass', 1300, 1.5, 0.015, 0.21, 0.01));
    } else if (kind === 'calmo') {
      stops.push(loopNoise(e, 'lowpass', 400, 0.5, 0.02));
    }
    entry.stop = () => stops.forEach((s) => s());
  });
}
