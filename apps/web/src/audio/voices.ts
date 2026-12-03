// Instrumentos sintetizados. Cada voz agenda uma nota no instante `t` (relógio do AudioContext) e se
// desliga sozinha. `out` é o canal (música ou efeitos); `wet` é quanto vai para o reverb.
import { hz, reverbFor, type Engine } from './engine';

export type VoiceName =
  | 'epiano' | 'pad' | 'pluck' | 'guitar' | 'bass' | 'synthbass' | 'lead' | 'musicbox' | 'marimba' | 'vocal' | 'organ' | 'brass';
export type DrumName = 'kick' | 'snare' | 'hat' | 'openhat' | 'clap' | 'shaker' | 'rim' | 'crash' | 'tom';

interface Note { t: number; midi: number; dur: number; vel?: number; wet?: number; pan?: number }

/** Saída com volume, pan e envio para o reverb; devolve o nó de entrada. */
function strip(e: Engine, out: AudioNode, vel: number, wet: number, pan: number): GainNode {
  const g = e.ctx.createGain();
  g.gain.value = vel;
  let node: AudioNode = g;
  if (pan) {
    const p = e.ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p);
    node = p;
  }
  node.connect(out);
  if (wet > 0) {
    const s = e.ctx.createGain();
    s.gain.value = wet;
    node.connect(s).connect(reverbFor(e, out));
  }
  return g;
}

function osc(e: Engine, type: OscillatorType, freq: number, t: number, end: number, dest: AudioNode, detune = 0): OscillatorNode {
  const o = e.ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.detune.value = detune;
  o.connect(dest);
  o.start(t);
  o.stop(end);
  return o;
}

/** Envelope ADSR simples num ganho. */
function env(g: GainNode, t: number, a: number, peak: number, d: number, s: number, dur: number, r: number): number {
  const p = g.gain;
  p.setValueAtTime(0.0001, t);
  p.linearRampToValueAtTime(peak, t + a);
  p.setTargetAtTime(peak * s, t + a, d / 3);
  p.setTargetAtTime(0.0001, t + Math.max(a, dur), r / 4);
  return t + Math.max(a, dur) + r;
}

let curve: Float32Array<ArrayBuffer> | null = null;
function distortion(e: Engine): WaveShaperNode {
  const w = e.ctx.createWaveShaper();
  if (!curve) {
    curve = new Float32Array(new ArrayBuffer(1024 * 4));
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 6) * 0.8;
    }
  }
  w.curve = curve;
  w.oversample = '2x';
  return w;
}

export function voice(e: Engine, out: AudioNode, name: VoiceName, n: Note): void {
  const { t, midi, dur } = n;
  const vel = n.vel ?? 0.7;
  const f = hz(midi);
  const ctx = e.ctx;
  switch (name) {
    case 'epiano': {
      // Rhodes: fundamental redonda + "tine" metálico que some rápido + tremolo leve.
      const s = strip(e, out, vel * 0.32, n.wet ?? 0.35, n.pan ?? 0);
      const g = ctx.createGain(); g.connect(s);
      const end = env(g, t, 0.006, 1, 1.4, 0.35, dur, 0.5);
      osc(e, 'sine', f, t, end, g);
      const tine = ctx.createGain(); tine.connect(s);
      env(tine, t, 0.002, 0.35, 0.25, 0.0, 0.05, 0.2);
      osc(e, 'sine', f * 4, t, t + 0.6, tine);
      const trem = ctx.createOscillator(); const tg = ctx.createGain();
      trem.frequency.value = 4.5; tg.gain.value = 0.12; trem.connect(tg).connect(g.gain);
      trem.start(t); trem.stop(end);
      break;
    }
    case 'pad': {
      const s = strip(e, out, vel * 0.12, n.wet ?? 0.6, n.pan ?? 0);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.5; lp.connect(s);
      const g = ctx.createGain(); g.connect(lp);
      const end = env(g, t, Math.min(0.8, dur * 0.4), 1, 0.5, 0.8, dur, 1.2);
      osc(e, 'sawtooth', f, t, end, g, -9); osc(e, 'sawtooth', f, t, end, g, 9); osc(e, 'triangle', f / 2, t, end, g);
      break;
    }
    case 'pluck': {
      // Violão: corda beliscada (brilho que fecha rápido no filtro).
      const s = strip(e, out, vel * 0.38, n.wet ?? 0.25, n.pan ?? 0);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.5; lp.connect(s);
      lp.frequency.setValueAtTime(Math.min(9000, f * 9), t); lp.frequency.exponentialRampToValueAtTime(Math.max(200, f * 1.5), t + 0.35);
      const g = ctx.createGain(); g.connect(lp);
      const end = env(g, t, 0.003, 1, 0.9, 0.15, dur, 0.25);
      osc(e, 'triangle', f, t, end, g); osc(e, 'sawtooth', f, t, end, g, 4);
      break;
    }
    case 'guitar': {
      // Guitarra com drive: duas serras levemente desafinadas, distorção e "caixa" (passa-baixa).
      const s = strip(e, out, vel * 0.16, n.wet ?? 0.25, n.pan ?? 0);
      const cab = ctx.createBiquadFilter(); cab.type = 'lowpass'; cab.frequency.value = 2800; cab.Q.value = 0.9; cab.connect(s);
      const mid = ctx.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 900; mid.gain.value = 5; mid.connect(cab);
      const dist = distortion(e); dist.connect(mid);
      const g = ctx.createGain(); g.connect(dist);
      const end = env(g, t, 0.004, 1, 0.6, 0.6, dur, 0.15);
      osc(e, 'sawtooth', f, t, end, g, -6); osc(e, 'sawtooth', f, t, end, g, 7); osc(e, 'square', f / 2, t, end, g);
      break;
    }
    case 'bass': {
      const s = strip(e, out, vel * 0.5, n.wet ?? 0.05, 0);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; lp.connect(s);
      const g = ctx.createGain(); g.connect(lp);
      const end = env(g, t, 0.005, 1, 0.4, 0.55, dur, 0.08);
      osc(e, 'triangle', f, t, end, g); osc(e, 'sine', f / 2, t, end, g);
      break;
    }
    case 'synthbass': {
      const s = strip(e, out, vel * 0.26, n.wet ?? 0.05, 0);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 8; lp.connect(s);
      lp.frequency.setValueAtTime(2200, t); lp.frequency.exponentialRampToValueAtTime(260, t + 0.18);
      const g = ctx.createGain(); g.connect(lp);
      const end = env(g, t, 0.003, 1, 0.2, 0.5, dur, 0.06);
      osc(e, 'sawtooth', f, t, end, g); osc(e, 'square', f / 2, t, end, g, 5);
      break;
    }
    case 'lead': {
      // Lead de chiptune com vibrato que entra depois do ataque.
      const s = strip(e, out, vel * 0.13, n.wet ?? 0.3, n.pan ?? 0);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3600; lp.connect(s);
      const g = ctx.createGain(); g.connect(lp);
      const end = env(g, t, 0.01, 1, 0.3, 0.7, dur, 0.12);
      const o = osc(e, 'square', f, t, end, g);
      const vib = ctx.createOscillator(); const vg = ctx.createGain();
      vib.frequency.value = 5.5; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(f * 0.012, t + 0.25);
      vib.connect(vg).connect(o.frequency); vib.start(t); vib.stop(end);
      break;
    }
    case 'musicbox': {
      const s = strip(e, out, vel * 0.22, n.wet ?? 0.55, n.pan ?? 0);
      const g = ctx.createGain(); g.connect(s);
      const end = env(g, t, 0.002, 1, 1.2, 0.0, 0.01, 1.6);
      osc(e, 'sine', f, t, end, g); osc(e, 'sine', f * 3.01, t, t + 0.4, g);
      const h = ctx.createGain(); h.gain.value = 0.25; h.connect(s);
      env(h, t, 0.001, 0.25, 0.2, 0, 0.01, 0.3); osc(e, 'sine', f * 5.4, t, t + 0.4, h);
      break;
    }
    case 'marimba': {
      const s = strip(e, out, vel * 0.34, n.wet ?? 0.3, n.pan ?? 0);
      const g = ctx.createGain(); g.connect(s);
      const end = env(g, t, 0.002, 1, 0.35, 0, 0.01, 0.4);
      osc(e, 'sine', f, t, end, g);
      const h = ctx.createGain(); h.connect(s); env(h, t, 0.001, 0.4, 0.06, 0, 0.01, 0.08);
      osc(e, 'sine', f * 4, t, t + 0.2, h);
      break;
    }
    case 'vocal': {
      // "Aaah": serra com vibrato passando por dois formantes da vogal a.
      const s = strip(e, out, vel * 0.5, n.wet ?? 0.45, n.pan ?? 0);
      const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 780; f1.Q.value = 6;
      const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1180; f2.Q.value = 8;
      f1.connect(s); f2.connect(s);
      const g = ctx.createGain(); g.connect(f1); g.connect(f2);
      const end = env(g, t, 0.06, 1, 0.3, 0.85, dur, 0.25);
      const o = osc(e, 'sawtooth', f, t, end, g);
      const vib = ctx.createOscillator(); const vg = ctx.createGain();
      vib.frequency.value = 5.2; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(f * 0.02, t + 0.3);
      vib.connect(vg).connect(o.frequency); vib.start(t); vib.stop(end);
      break;
    }
    case 'organ': {
      const s = strip(e, out, vel * 0.1, n.wet ?? 0.35, n.pan ?? 0);
      const g = ctx.createGain(); g.connect(s);
      const end = env(g, t, 0.01, 1, 0.1, 0.9, dur, 0.08);
      for (const m of [0.5, 1, 2, 3]) osc(e, 'sine', f * m, t, end, g);
      break;
    }
    case 'brass': {
      const s = strip(e, out, vel * 0.14, n.wet ?? 0.3, n.pan ?? 0);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2; lp.connect(s);
      lp.frequency.setValueAtTime(400, t); lp.frequency.linearRampToValueAtTime(2600, t + 0.08); lp.frequency.setTargetAtTime(1400, t + 0.1, 0.2);
      const g = ctx.createGain(); g.connect(lp);
      const end = env(g, t, 0.03, 1, 0.2, 0.8, dur, 0.1);
      osc(e, 'sawtooth', f, t, end, g, -5); osc(e, 'sawtooth', f, t, end, g, 5);
      break;
    }
  }
}

function noiseHit(e: Engine, out: AudioNode, t: number, vel: number, type: BiquadFilterType, freq: number, q: number, decay: number, wet = 0.1, pan = 0): void {
  const src = e.ctx.createBufferSource();
  src.buffer = e.noise;
  src.playbackRate.value = 0.9 + Math.random() * 0.2;
  const f = e.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = e.ctx.createGain();
  g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  src.connect(f).connect(g).connect(strip(e, out, 1, wet, pan));
  src.start(t, Math.random() * 1.5); src.stop(t + decay + 0.02);
}

export function drum(e: Engine, out: AudioNode, name: DrumName, t: number, vel = 0.8): void {
  const ctx = e.ctx;
  switch (name) {
    case 'kick': {
      const g = ctx.createGain(); g.connect(strip(e, out, vel * 0.9, 0, 0));
      g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
      const o = osc(e, 'sine', 150, t, t + 0.42, g);
      o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      noiseHit(e, out, t, vel * 0.15, 'lowpass', 1800, 0.7, 0.02, 0);
      break;
    }
    case 'snare': {
      noiseHit(e, out, t, vel * 0.5, 'highpass', 1400, 0.7, 0.18, 0.25);
      const g = ctx.createGain(); g.connect(strip(e, out, vel * 0.35, 0.15, 0));
      g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      const o = osc(e, 'triangle', 220, t, t + 0.12, g); o.frequency.exponentialRampToValueAtTime(160, t + 0.08);
      break;
    }
    case 'clap':
      for (const d of [0, 0.011, 0.023]) noiseHit(e, out, t + d, vel * 0.4, 'bandpass', 1300, 1.2, d === 0.023 ? 0.16 : 0.03, 0.3);
      break;
    case 'hat': noiseHit(e, out, t, vel * 0.22, 'highpass', 8000, 0.8, 0.045, 0.05, 0.25); break;
    case 'openhat': noiseHit(e, out, t, vel * 0.18, 'highpass', 7500, 0.8, 0.28, 0.1, 0.25); break;
    case 'shaker': noiseHit(e, out, t, vel * 0.14, 'bandpass', 6000, 1.5, 0.07, 0.05, -0.3); break;
    case 'rim': {
      const g = ctx.createGain(); g.connect(strip(e, out, vel * 0.25, 0.2, -0.2));
      g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      osc(e, 'square', 1700, t, t + 0.06, g);
      break;
    }
    case 'crash': noiseHit(e, out, t, vel * 0.25, 'highpass', 5000, 0.5, 1.4, 0.4, 0.15); break;
    case 'tom': {
      const g = ctx.createGain(); g.connect(strip(e, out, vel * 0.6, 0.2, 0));
      g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      const o = osc(e, 'sine', 180, t, t + 0.32, g); o.frequency.exponentialRampToValueAtTime(90, t + 0.25);
      break;
    }
  }
}
