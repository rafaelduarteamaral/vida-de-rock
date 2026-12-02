// Show ao vivo no computador: as músicas que o artista gravou no estúdio tocam no timbre do
// instrumento dele, com bateria de acompanhamento e a plateia ao fundo. A música do lugar abaixa.
import type { InstrumentId, SetlistSong } from '@vida-musical/shared';
import { audio } from './engine';
import { duckMusic } from './music';
import { drum, voice, type VoiceName } from './voices';

/** As 8 teclas do estúdio (dó maior). */
const SCALE = [60, 62, 64, 65, 67, 69, 71, 72];
const VOICE: Record<InstrumentId, VoiceName> = { guitarra: 'guitar', violao: 'pluck', baixo: 'bass', teclado: 'epiano', vocal: 'vocal', bateria: 'marimba' };
const BPM = 112;

/** Sem músicas gravadas, o artista improvisa uma frase na pentatônica. */
const JAM: SetlistSong = { name: 'Improviso', notes: [0, 2, 4, 7, 4, 2, 4, 5, 4, 2, 0, 2, 4, 2, 0, 0], times: Array.from({ length: 16 }, (_, i) => i * 0.27) };

/** Toca o repertório. `crowd: false` = só a faixa (prévia na biblioteca e rádio); `bpm` = andamento da bateria. */
export function playLiveSet(setlist: readonly SetlistSong[], instrument: InstrumentId, onSong: (name: string, index: number) => void,
  opts: { crowd?: boolean; bpm?: number } = {}): () => void {
  const e = audio();
  if (!e) return () => {};
  duckMusic(true);
  const out = e.ctx.createGain();
  out.gain.value = opts.crowd === false ? 0.55 : 0.9;
  out.connect(e.bus.sfx);
  // Plateia: burburinho constante.
  const crowd = e.ctx.createBufferSource(); crowd.buffer = e.noise; crowd.loop = true;
  const cf = e.ctx.createBiquadFilter(); cf.type = 'bandpass'; cf.frequency.value = 600; cf.Q.value = 0.8;
  const cg = e.ctx.createGain(); cg.gain.value = opts.crowd === false ? 0 : 0.035;
  crowd.connect(cf).connect(cg).connect(e.bus.ambience); crowd.start();

  const songs = setlist.length ? setlist : [JAM];
  const beat = 60 / (opts.bpm ?? BPM);
  // A primeira música começa depois da contagem de 4 nas baquetas.
  let t = e.ctx.currentTime + 0.3 + 4 * beat;
  let stopped = false;
  const timers: number[] = [];
  songs.forEach((song, k) => {
    const times = song.times?.length === song.notes.length ? song.times : song.notes.map((_, i) => i * 0.3);
    const length = Math.max(4 * beat, (times[times.length - 1] ?? 0) + beat * 2);
    const start = t;
    timers.push(window.setTimeout(() => { if (!stopped) onSong(song.name, k); }, Math.max(0, (start - e.ctx.currentTime) * 1000)));
    // Contagem nas baquetas e depois a bateria acompanha.
    for (let i = 0; i < 4; i++) drum(e, out, 'rim', start - (4 - i) * beat, 0.5);
    for (let b = 0; b * beat < length; b++) {
      const at = start + b * beat;
      drum(e, out, b % 2 ? 'snare' : 'kick', at, 0.7);
      drum(e, out, 'hat', at + beat / 2, 0.35);
    }
    song.notes.forEach((n, i) => {
      const midi = SCALE[n] ?? 60;
      if (instrument === 'bateria') drum(e, out, (['kick', 'snare', 'hat', 'openhat', 'tom', 'clap', 'rim', 'crash'] as const)[n] ?? 'tom', start + times[i]!, 0.9);
      else voice(e, out, VOICE[instrument], { t: start + times[i]!, midi: midi - (instrument === 'baixo' ? 24 : 0), dur: 0.4, vel: 0.85 });
    });
    drum(e, out, 'crash', start + length, 0.6);
    t = start + length + 2.5;
  });
  const end = t;
  timers.push(window.setTimeout(() => { if (!stopped) onSong('', -1); }, (end - e.ctx.currentTime) * 1000));

  return () => {
    if (stopped) return;
    stopped = true;
    timers.forEach(clearTimeout);
    out.gain.setTargetAtTime(0.0001, e.ctx.currentTime, 0.15);
    cg.gain.setTargetAtTime(0.0001, e.ctx.currentTime, 0.3);
    window.setTimeout(() => { out.disconnect(); crowd.stop(); }, 1500);
    duckMusic(false);
  };
}

/** Aplausos: palmas espalhadas e uns gritinhos. */
export function applause(intensity = 1): void {
  const e = audio();
  if (!e) return;
  const t = e.ctx.currentTime;
  const n = Math.round(14 * intensity);
  for (let i = 0; i < n; i++) drum(e, e.bus.sfx, 'clap', t + Math.random() * 1.1, 0.25 + Math.random() * 0.3);
  const o = e.ctx.createOscillator(); o.type = 'sawtooth';
  const f = e.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1200; f.Q.value = 4;
  const g = e.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.05 * intensity, t + 0.1); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
  o.frequency.setValueAtTime(500, t); o.frequency.linearRampToValueAtTime(820, t + 0.3); o.frequency.linearRampToValueAtTime(600, t + 0.7);
  o.connect(f).connect(g).connect(e.bus.sfx); o.start(t); o.stop(t + 0.8);
}
