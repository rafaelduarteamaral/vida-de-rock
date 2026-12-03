// Tocador das músicas: sequenciador de semicolcheias com agendamento adiantado (relógio do Web Audio),
// arranjo que muda a cada volta (introdução, melodia, variação, respiro) e troca suave entre músicas.
// Durante a prática, o instrumento do personagem entra tocando junto, no tom e nos acordes da música.
import type { InstrumentId } from '@vida-musical/shared';
import { audio, route, whenAudio, type Engine } from './engine';
import { DRUMS, SONGS, chordTones, degree, type Song, type SongId } from './songs';
import { drum, voice, type DrumName, type VoiceName } from './voices';

const BARS = 8;
const STEPS = 16;

interface MelodyNote { step: number; deg: number; len: number }

/** Gerador determinístico (mulberry32): a mesma música sempre tem a mesma melodia. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Melodia de 8 compassos em frases de 2: A, A', B, A. Passeia pelos graus da escala, com saltos
 * pequenos, pausas e notas longas no fim das frases.
 */
function compose(song: Song, seed: number): MelodyNote[] {
  const r = rng(seed);
  const phrase = (): MelodyNote[] => {
    const out: MelodyNote[] = [];
    let deg = 2 + Math.floor(r() * 4);
    for (let s = 0; s < 2 * STEPS; s += 2) {
      const strong = s % 8 === 0;
      const ending = s >= 2 * STEPS - 6;
      if (ending) { if (s === 2 * STEPS - 6) out.push({ step: s, deg: [0, 2, 4][Math.floor(r() * 3)]!, len: 6 }); continue; }
      if (r() > song.density * (strong ? 1.5 : 1)) continue;
      const leap = r() < 0.2 ? (r() < 0.5 ? -3 : 3) : Math.round((r() - 0.5) * 3);
      deg = Math.max(-1, Math.min(9, deg + leap));
      const sixteenth = song.density > 0.45 && r() < 0.25 && !strong;
      out.push({ step: s, deg, len: sixteenth ? 1 : r() < 0.3 ? 4 : 2 });
      if (sixteenth) out.push({ step: s + 1, deg: deg + (r() < 0.5 ? 1 : -1), len: 1 });
    }
    return out;
  };
  const a = phrase(), b = phrase();
  // A' = A com o final trocado.
  const a2 = a.map((n) => (n.step >= STEPS ? { ...n, deg: n.deg + (n.deg % 2 ? 1 : -1) } : n));
  return [a, a2, b, a].flatMap((p, k) => p.map((n) => ({ ...n, step: n.step + k * 2 * STEPS })));
}

class SongPlayer {
  readonly out: GainNode;
  private next = 0;
  private step = 0;
  private loop = 0;
  private melody: MelodyNote[];
  private melodyAt = new Map<number, MelodyNote>();
  private timer = 0;
  private stopped = false;
  /** Notas das orbes esperando a próxima colcheia. */
  orbQueue = 0;
  practice: InstrumentId | null = null;

  constructor(private readonly e: Engine, readonly id: SongId, readonly song: Song) {
    this.out = e.ctx.createGain();
    this.out.gain.value = 0.0001;
    route(e, this.out, 'music');
    this.out.gain.setTargetAtTime(song.volume ?? 1, e.ctx.currentTime, 0.6);
    this.melody = compose(song, song.seed);
    this.index();
    this.next = e.ctx.currentTime + 0.08;
    this.timer = window.setInterval(() => this.schedule(), 25);
  }

  private index(): void {
    this.melodyAt = new Map(this.melody.map((n) => [n.step, n]));
  }

  private get stepDur(): number { return 60 / this.song.bpm / 4; }

  stop(fade = 1.2): void {
    if (this.stopped) return;
    this.stopped = true;
    clearInterval(this.timer);
    const t = this.e.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setValueAtTime(this.out.gain.value, t);
    this.out.gain.setTargetAtTime(0.0001, t, fade / 4);
    window.setTimeout(() => this.out.disconnect(), fade * 1000 + 600);
  }

  private schedule(): void {
    // Agenda 300 ms à frente: aguenta a página travar um pouco (carregar arte, trocar de tela) sem
    // o som picotar. Se travou mais que isso, as notas que já passaram são puladas, não emboladas.
    const now = this.e.ctx.currentTime;
    const ahead = now + 0.3;
    while (this.next < ahead) {
      if (this.next >= now - 0.05) this.play(this.step, this.next);
      this.next += this.stepDur;
      this.step++;
      if (this.step >= BARS * STEPS) {
        this.step = 0;
        this.loop++;
        // Na terceira volta a melodia ganha variação; depois as duas se alternam.
        this.melody = compose(this.song, this.song.seed + (this.loop % 3 === 2 ? 1 : 0));
        this.index();
      }
    }
  }

  private play(step: number, at: number): void {
    const { e, song, out } = this;
    const s = step % STEPS;
    const bar = Math.floor(step / STEPS);
    const swing = s % 4 === 2 ? song.swing * this.stepDur * 2 : s % 2 === 1 ? song.swing * this.stepDur * 0.5 : 0;
    const t = at + swing;
    const root = song.chords[bar % song.chords.length]!;
    const tones = chordTones(song, root);
    const bass = degree(song, root) - 24;
    // Arranjo: 0 = introdução sem melodia; 1, 2 = completo; 3 = respiro (bateria leve).
    const part = this.loop === 0 ? 0 : ((this.loop - 1) % 3) + 1;
    const breath = part === 3;

    // Bateria (cala quando o personagem está tocando bateria: a levada dele assume)
    const pattern = this.practice === 'bateria' ? {} : DRUMS[song.drums];
    for (const [name, row] of Object.entries(pattern) as [DrumName, string][]) {
      if (breath && name !== 'hat' && name !== 'shaker' && name !== 'rim') continue;
      const c = row[s];
      if (c === 'x') drum(e, out, name, t, 0.85 + Math.random() * 0.1);
      else if (c === 'o') drum(e, out, name, t, 0.4 + Math.random() * 0.1);
    }
    // Prato no começo de cada volta nos estilos de banda.
    if (this.practice !== 'bateria' && step === 0 && this.loop > 0 && (song.drums === 'rock' || song.drums === 'punk' || song.drums === 'synthwave')) drum(e, out, 'crash', t, 0.7);
    // Virada no fim da volta.
    if (this.practice !== 'bateria' && bar === BARS - 1 && s >= 12 && (song.drums === 'rock' || song.drums === 'punk') && !breath) drum(e, out, 'tom', t, 0.6 - (s - 12) * 0.05);

    // Baixo
    const bv: VoiceName = song.bassVoice ?? 'bass';
    const d = this.stepDur;
    switch (song.bass) {
      case 'roots':
        if (s === 0) voice(e, out, bv, { t, midi: bass, dur: d * 6 });
        if (s === 8) voice(e, out, bv, { t, midi: bass + 7, dur: d * 4, vel: 0.6 });
        if (s === 14) voice(e, out, bv, { t, midi: bass + 12, dur: d, vel: 0.45 });
        break;
      case 'walk':
        if (s % 4 === 0) voice(e, out, bv, { t, midi: [bass, tones[1]! - 24, tones[2]! - 24, bass + 11][s / 4]!, dur: d * 3.5, vel: 0.65 });
        break;
      case 'octaves':
        if (s % 2 === 0) voice(e, out, bv, { t, midi: bass + (s % 4 === 2 ? 12 : 0), dur: d * 1.6, vel: 0.7 });
        break;
      case 'bossa':
        if (s === 0 || s === 8) voice(e, out, bv, { t, midi: bass, dur: d * 2.5 });
        if (s === 6 || s === 14) voice(e, out, bv, { t, midi: bass + 7, dur: d * 2, vel: 0.6 });
        break;
      case 'punk':
        if (s % 2 === 0) voice(e, out, bv, { t, midi: bass, dur: d * 1.5, vel: 0.75 });
        break;
      case 'none': break;
    }

    // Acordes
    const cv = song.compVoice;
    const chord = tones.map((n) => n - 12);
    const hitChord = (len: number, vel: number): void => chord.forEach((n, i) => voice(e, out, cv, { t: t + i * 0.008, midi: n, dur: len, vel, pan: (i - 1.5) * 0.15 }));
    switch (song.comp) {
      case 'sustain': if (s === 0) hitChord(d * 15, 0.5); break;
      case 'stab': if (s === 2 || s === 6 || s === 10 || s === 14) hitChord(d * 0.9, 0.55); break;
      case 'arp': if (s % 2 === 0) voice(e, out, cv, { t, midi: chord[[0, 1, 2, 3, 2, 1, 0, 2][s / 2]!]! + 12, dur: d * 3, vel: 0.5 }); break;
      case 'bossa': if ([0, 3, 6, 10, 12].includes(s)) hitChord(d * 1.4, 0.45); break;
      case 'strum': if (s % 2 === 0) hitChord(d * 1.8, s % 4 === 0 ? 0.5 : 0.32); break;
      case 'power':
        if (s % 2 === 0) {
          const r = degree(song, root) - 12;
          for (const n of [r, r + 7, r + 12]) voice(e, out, cv, { t, midi: n, dur: s === 0 ? d * 3 : d * 0.9, vel: s % 4 === 0 ? 0.8 : 0.5 });
        }
        break;
      case 'none': break;
    }
    if (song.pad && song.pad !== cv && s === 0 && part !== 0) chord.forEach((n) => voice(e, out, song.pad!, { t, midi: n, dur: d * 15, vel: 0.5 }));

    // Melodia
    if (song.lead && part !== 0 && !this.practice) {
      const n = this.melodyAt.get(step);
      if (n) {
        let midi = degree(song, n.deg) + song.leadOctave;
        // Nos tempos fortes a melodia cai numa nota do acorde.
        if (s % 8 === 0) midi = nearest(tones.map((x) => x + song.leadOctave), midi);
        voice(e, out, song.lead, { t, midi, dur: d * n.len * 0.95, vel: 0.62, pan: 0.1 });
      }
    }

    // Prática: o instrumento do personagem toca junto.
    if (this.practice) this.jam(this.practice, s, t, tones, root, bar);
    if (this.orbQueue > 0 && s % 2 === 0) {
      this.orbQueue--;
      this.orbNote(this.practice, t, tones);
    }
  }

  private jam(inst: InstrumentId, s: number, t: number, tones: number[], root: number, bar = 0): void {
    const { e, song } = this;
    const d = this.stepDur;
    // Toca junto com a faixa: sai pelo canal de música (desligou a música, o instrumento cala junto).
    const out = e.bus.music;
    const r = Math.random();
    switch (inst) {
      case 'guitarra':
        if (s % 2 === 0 && r < 0.55) voice(e, out, 'guitar', { t, midi: tones[Math.floor(r * 8) % 4]! + 12, dur: d * 1.8, vel: 0.5 });
        break;
      case 'violao':
        if (s % 2 === 0) voice(e, out, 'pluck', { t, midi: tones[[0, 2, 1, 3, 2, 1, 3, 2][s / 2]!]!, dur: d * 3, vel: 0.5 });
        break;
      case 'baixo':
        if (s % 2 === 0 && (s % 4 === 0 || r < 0.5)) voice(e, out, 'bass', { t, midi: degree(song, root) - 24 + (r < 0.3 ? 7 : r < 0.4 ? 12 : 0), dur: d * 1.8, vel: 0.85 });
        break;
      case 'teclado':
        if (s === 0 || s === 6 || s === 10) tones.forEach((n, i) => voice(e, out, 'epiano', { t: t + i * 0.01, midi: n, dur: d * 3, vel: 0.5 }));
        if (s % 4 === 2 && r < 0.4) voice(e, out, 'epiano', { t, midi: tones[Math.floor(r * 10) % 4]! + 12, dur: d * 2, vel: 0.55 });
        break;
      case 'vocal':
        if (s === 0 || (s === 8 && r < 0.6)) voice(e, out, 'vocal', { t, midi: tones[Math.floor(r * 3)]!, dur: d * 7, vel: 0.55 });
        break;
      case 'bateria': {
        // Levada completa de rock: bumbo, caixa, chimbal em colcheias, prato no começo da frase e
        // virada nos tons a cada 4 compassos.
        if (bar % 4 === 3 && s >= 8) {
          drum(e, out, s % 2 === 0 ? 'tom' : 'snare', t, s % 2 === 0 ? 1 : 0.7);
          if (s === 15) drum(e, out, 'kick', t, 0.9);
          break;
        }
        if (s === 0 && bar % 4 === 0) drum(e, out, 'crash', t, 0.95);
        if (s === 0 || s === 7 || s === 8 || (s === 10 && r < 0.6)) drum(e, out, 'kick', t, 1);
        if (s === 4 || s === 12) drum(e, out, 'snare', t, 1);
        else if (s === 15 && r < 0.4) drum(e, out, 'snare', t, 0.35);
        if (s === 14) drum(e, out, 'openhat', t, 0.85);
        else if (s % 2 === 0) drum(e, out, 'hat', t, s % 4 === 0 ? 0.9 : 0.6);
        break;
      }
    }
  }

  /** Orbe coletada: uma nota no tom, no timbre do instrumento (ou um prato, na bateria). */
  private orbNote(inst: InstrumentId | null, t: number, tones: number[]): void {
    const { e } = this;
    const out = e.bus.sfx;
    const midi = tones[Math.floor(Math.random() * 4)]! + 24;
    switch (inst) {
      case 'bateria': drum(e, out, Math.random() < 0.5 ? 'tom' : 'crash', t, 0.95); break;
      case 'guitarra': voice(e, out, 'guitar', { t, midi: midi - 12, dur: 0.3, vel: 0.6 }); break;
      case 'baixo': voice(e, out, 'bass', { t, midi: midi - 24, dur: 0.3, vel: 0.9 }); break;
      case 'vocal': voice(e, out, 'vocal', { t, midi: midi - 12, dur: 0.4, vel: 0.6 }); break;
      case 'violao': voice(e, out, 'pluck', { t, midi: midi - 12, dur: 0.4, vel: 0.6 }); break;
      default: voice(e, out, 'musicbox', { t, midi, dur: 0.4, vel: 0.6 });
    }
  }
}

const nearest = (options: number[], target: number): number =>
  options.flatMap((n) => [n - 12, n, n + 12]).reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));

let current: SongPlayer | null = null;
let wanted: SongId | null = null;
let practice: InstrumentId | null = null;

/** Troca a música (com fade). `null` silencia. */
export function playSong(id: SongId | null): void {
  wanted = id;
  whenAudio((e) => {
    if (wanted !== id) return;
    if (current?.id === id) return;
    current?.stop();
    current = id ? new SongPlayer(e, id, SONGS[id]) : null;
    if (current) current.practice = practice;
    if (current && ducked) { current.out.gain.cancelScheduledValues(e.ctx.currentTime); current.out.gain.setTargetAtTime(duckLevel, e.ctx.currentTime, 0.3); }
  });
}

export const currentSong = (): { id: SongId; title: string } | null => (wanted ? { id: wanted, title: SONGS[wanted].title } : null);

/** Liga ou desliga o instrumento do personagem tocando junto com a música. */
export function setPractice(inst: InstrumentId | null): void {
  practice = inst;
  if (current) current.practice = inst;
}

/** Nota de orbe coletada, encaixada na próxima colcheia da música. */
export function orbNote(): void {
  if (current && audio()) current.orbQueue = Math.min(4, current.orbQueue + 1);
}

let ducked = false;
let duckLevel = 0.08;
/** Abaixa a música (estúdio, gravação, prévia de faixa) sem trocar de faixa. `level` = quanto sobra. */
export function duckMusic(on: boolean, level = 0.08): void {
  if (ducked === on && (!on || duckLevel === level)) return;
  ducked = on;
  duckLevel = level;
  const e = audio();
  if (!e || !current) return;
  const g = current.out.gain;
  g.cancelScheduledValues(e.ctx.currentTime);
  g.setValueAtTime(g.value, e.ctx.currentTime);
  g.setTargetAtTime(on ? level : current.song.volume ?? 1, e.ctx.currentTime, 0.3);
}
