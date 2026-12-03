// Som do clima: chuva (chiado com gotas), tempestade (chuva forte e trovões no relâmpago), ventania
// (rajadas) e a brisa fria da neve. `exposure` = quanto do lado de fora se ouve: 1 na rua, menos e
// mais abafado dentro de casa.
import type { Weather } from '@vida-musical/shared';
import { LIGHTNING } from '../core/weather';
import { whenAudio, type Engine } from './engine';

let active: { key: string; stop: () => void } | null = null;
let exposureNow = 0;

function layer(e: Engine, out: AudioNode, type: BiquadFilterType, freq: number, q: number, vol: number, lfoRate = 0, lfoDepth = 0): () => void {
  const src = e.ctx.createBufferSource(); src.buffer = e.noise; src.loop = true;
  const f = e.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = e.ctx.createGain(); g.gain.value = 0.0001;
  g.gain.setTargetAtTime(vol, e.ctx.currentTime, 2);
  src.connect(f).connect(g).connect(out);
  src.start(0, Math.random() * 1.5);
  let lfo: OscillatorNode | null = null;
  if (lfoRate) {
    lfo = e.ctx.createOscillator(); lfo.frequency.value = lfoRate;
    const lg = e.ctx.createGain(); lg.gain.value = lfoDepth; lfo.connect(lg).connect(g.gain); lfo.start();
    // Segunda onda lenta: rajadas irregulares.
    const lfo2 = e.ctx.createOscillator(); lfo2.frequency.value = lfoRate * 0.37;
    const lg2 = e.ctx.createGain(); lg2.gain.value = lfoDepth * 0.6; lfo2.connect(lg2).connect(g.gain); lfo2.start();
    const stop0 = (): void => lfo2.stop(e.ctx.currentTime + 3);
    return () => { g.gain.setTargetAtTime(0.0001, e.ctx.currentTime, 0.8); window.setTimeout(() => { src.stop(); lfo?.stop(); stop0(); g.disconnect(); }, 3500); };
  }
  return () => { g.gain.setTargetAtTime(0.0001, e.ctx.currentTime, 0.8); window.setTimeout(() => { src.stop(); g.disconnect(); }, 3500); };
}

function thunder(e: Engine, out: AudioNode, distance: number): void {
  const t = e.ctx.currentTime + 0.25 + distance * 1.8;
  const src = e.ctx.createBufferSource(); src.buffer = e.noise;
  const f = e.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(900 - distance * 500, t); f.frequency.exponentialRampToValueAtTime(90, t + 2.8);
  const g = e.ctx.createGain();
  const peak = 0.55 * (1 - distance * 0.5);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + 0.06 + distance * 0.25);
  g.gain.setTargetAtTime(peak * 0.5, t + 0.4, 0.3); g.gain.setTargetAtTime(0.0001, t + 1.2, 0.7);
  src.connect(f).connect(g).connect(out);
  const rv = e.ctx.createGain(); rv.gain.value = 0.4; g.connect(rv).connect(e.wet.ambience);
  src.start(t, Math.random()); src.stop(t + 4.5);
}

let thunderOut: { e: Engine; out: AudioNode } | null = null;
addEventListener(LIGHTNING, (ev) => {
  if (!thunderOut || exposureNow <= 0) return;
  thunder(thunderOut.e, thunderOut.out, (ev as CustomEvent<{ distance: number }>).detail?.distance ?? 0.5);
});

/** Liga o som do tempo `weather` com `exposure` (0 = nada; 1 = na rua). */
export function setWeatherSound(weather: Weather | null, exposure: number): void {
  const level = Math.round(exposure * 10) / 10;
  const key = `${weather}:${level}`;
  if (active?.key === key) return;
  active?.stop();
  active = null;
  exposureNow = weather ? level : 0;
  thunderOut = null;
  if (!weather || level <= 0 || weather === 'sol' || weather === 'nublado') return;
  const entry = { key, stop: () => {} };
  active = entry;
  whenAudio((e) => {
    if (active !== entry) return;
    // Dentro de casa o som passa abafado (corta os agudos).
    const out = e.ctx.createBiquadFilter(); out.type = 'lowpass'; out.frequency.value = level >= 1 ? 16000 : 900 + level * 2500;
    const g = e.ctx.createGain(); g.gain.value = Math.min(1, 0.35 + level * 0.65);
    out.connect(g).connect(e.bus.ambience);
    const stops: (() => void)[] = [];
    if (weather === 'chuva' || weather === 'tempestade') {
      const heavy = weather === 'tempestade';
      stops.push(layer(e, out, 'highpass', 2600, 0.4, heavy ? 0.16 : 0.09));
      stops.push(layer(e, out, 'bandpass', 1100, 0.7, heavy ? 0.12 : 0.06));
      stops.push(layer(e, out, 'lowpass', 350, 0.5, heavy ? 0.09 : 0.03));
      if (heavy) stops.push(layer(e, out, 'lowpass', 500, 0.8, 0.06, 0.18, 0.05));
      thunderOut = { e, out: g };
    } else if (weather === 'vento') {
      stops.push(layer(e, out, 'bandpass', 420, 2.2, 0.08, 0.16, 0.07));
      stops.push(layer(e, out, 'bandpass', 950, 3, 0.03, 0.27, 0.025));
    } else if (weather === 'neve') {
      stops.push(layer(e, out, 'bandpass', 520, 1.6, 0.035, 0.1, 0.025));
    }
    entry.stop = () => { stops.forEach((s) => s()); window.setTimeout(() => g.disconnect(), 4000); };
  });
}
