// Show ao vivo no computador e prévia das músicas do estúdio: a melodia gravada toca no timbre do
// instrumento do artista, com uma banda de acompanhamento no estilo do gênero (bateria, baixo e acordes).
// A música de fundo abaixa enquanto toca.
//
// As notas são agendadas aos poucos (como no tocador de music.ts): criar a música inteira de uma vez
// gerava milhares de nós de áudio num instante e o som engasgava.
import type { GenreId, InstrumentId, SetlistSong } from '@vida-musical/shared';
import { audio, route } from './engine';
import { duckMusic } from './music';
import { DRUMS } from './songs';
import { drum, voice, type DrumName, type VoiceName } from './voices';

/** As 8 teclas do estúdio (dó maior). */
const SCALE = [60, 62, 64, 65, 67, 69, 71, 72];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const VOICE: Record<InstrumentId, VoiceName> = { guitarra: 'guitar', violao: 'pluck', baixo: 'bass', teclado: 'epiano', vocal: 'vocal', bateria: 'marimba' };
const BPM = 112;

/** Sem músicas gravadas, o artista improvisa uma frase na pentatônica. */
const JAM: SetlistSong = { name: 'Improviso', notes: [0, 2, 4, 7, 4, 2, 4, 5, 4, 2, 0, 2, 4, 2, 0, 0], times: Array.from({ length: 16 }, (_, i) => i * 0.27) };

type BassStyle = 'roots' | 'eighths' | 'octaves' | 'walk' | 'bossa' | 'fifths' | 'whole' | 'reggae' | 'none';
type CompStyle = 'power' | 'strum' | 'stab' | 'sustain' | 'arp' | 'bossa' | 'skank' | 'none';
interface Style {
  drums: Partial<Record<DrumName, string>>;
  swing: number;
  /** Graus (dó maior) de cada compasso. */
  chords: number[];
  /** Acordes com sétima (jazz, bossa, lo-fi). */
  sevenths?: boolean;
  bass: BassStyle;
  bassVoice?: VoiceName;
  comp: CompStyle;
  compVoice: VoiceName;
  pad?: VoiceName;
  /** Prato no começo e virada no fim de cada volta. */
  fills?: boolean;
}

/** Arranjo de cada gênero. 'live' = show sem gênero: só a bateria, como sempre foi. */
const STYLES: Record<GenreId | 'live', Style> = {
  rock: { drums: DRUMS.rock, swing: 0, chords: [0, 4, 5, 3], bass: 'eighths', comp: 'power', compVoice: 'guitar', fills: true },
  pop: { drums: DRUMS.four, swing: 0, chords: [0, 5, 3, 4], bass: 'roots', comp: 'stab', compVoice: 'pluck', pad: 'pad' },
  punk: { drums: DRUMS.punk, swing: 0, chords: [0, 3, 4, 3], bass: 'eighths', comp: 'power', compVoice: 'guitar', fills: true },
  bossa: { drums: DRUMS.bossa, swing: 0, chords: [1, 4, 0, 5], sevenths: true, bass: 'bossa', comp: 'bossa', compVoice: 'pluck' },
  lofi: { drums: DRUMS.lofi, swing: 0.18, chords: [3, 2, 1, 0], sevenths: true, bass: 'roots', comp: 'sustain', compVoice: 'epiano' },
  synthwave: { drums: DRUMS.synthwave, swing: 0, chords: [5, 3, 0, 4], bass: 'octaves', bassVoice: 'synthbass', comp: 'arp', compVoice: 'pluck', pad: 'pad', fills: true },
  jazz: { drums: DRUMS.swing, swing: 0.28, chords: [1, 4, 0, 5], sevenths: true, bass: 'walk', comp: 'stab', compVoice: 'epiano' },
  sertanejo: { drums: { kick: 'x---x---x---x---', snare: '----x-------x---', hat: '--x---x---x---x-', shaker: 'o-o-o-o-o-o-o-o-' }, swing: 0, chords: [0, 3, 4, 0], bass: 'fifths', comp: 'strum', compVoice: 'pluck', pad: 'organ' },
  balada: { drums: DRUMS.brushes, swing: 0, chords: [0, 5, 3, 4], bass: 'whole', comp: 'arp', compVoice: 'epiano', pad: 'pad' },
  // Gospel: palmas no 2 e no 4, piano com sétimas e órgão segurando os acordes.
  gospel: { drums: { kick: 'x-----x---x-----', snare: '----x-------x---', clap: '----x-------x---', hat: '--o---o---o---o-' }, swing: 0.1, chords: [0, 3, 5, 4], sevenths: true, bass: 'roots', comp: 'stab', compVoice: 'epiano', pad: 'organ', fills: true },
  // Reggae: "one drop" (bumbo e aro só no 3), guitarra cortando no contratempo e baixo cheio de groove.
  reggae: { drums: { kick: '--------x-------', rim: '--------x-------', hat: 'o-x-o-x-o-x-o-x-' }, swing: 0.12, chords: [0, 3, 4, 3], bass: 'reggae', comp: 'skank', compVoice: 'guitar', pad: 'organ' },
  // Rap: batida boom bap, baixo grave de sintetizador e um sample de piano elétrico em loop.
  rap: { drums: { kick: 'x------x--x-----', snare: '----x-------x---', hat: 'x-x-x-x-x-x-x-x-', openhat: '-------------o--' }, swing: 0.14, chords: [5, 5, 3, 4], sevenths: true, bass: 'roots', bassVoice: 'synthbass', comp: 'sustain', compVoice: 'epiano' },
  live: { drums: { kick: 'x-------x-------', snare: '----x-------x---', hat: '--x---x---x---x-' }, swing: 0, chords: [0], bass: 'none', comp: 'none', compVoice: 'pluck' },
};

/**
 * Arranjo de um show de banda: cada integrante toca a parte do seu instrumento (bateria a levada,
 * baixo a linha de baixo, guitarra/violão/teclado os acordes); quem não está na banda não toca.
 */
function bandStyle(members: readonly InstrumentId[], genre?: GenreId): Style {
  const base = STYLES[genre ?? 'rock'];
  const has = (i: InstrumentId): boolean => members.includes(i);
  const comp: Pick<Style, 'comp' | 'compVoice'> = has('guitarra') ? { comp: 'power', compVoice: 'guitar' }
    : has('violao') ? { comp: 'strum', compVoice: 'pluck' }
    : has('teclado') ? { comp: base.comp === 'none' ? 'sustain' : base.comp, compVoice: 'epiano' }
    : { comp: 'none', compVoice: 'pluck' };
  return {
    ...base,
    ...comp,
    drums: has('bateria') ? base.drums : { hat: '--x---x---x---x-' },
    bass: has('baixo') ? (base.bass === 'none' ? 'roots' : base.bass) : 'none',
    pad: has('teclado') && comp.compVoice !== 'epiano' ? 'pad' : undefined,
    fills: has('bateria') && base.fills,
  } as Style;
}

/** Nota do grau `d` de dó maior, a partir do dó grave (48). */
const tone = (d: number): number => 48 + MAJOR[((d % 7) + 7) % 7]! + 12 * Math.floor(d / 7);

interface Ev { t: number; run: (t: number) => void }

/** Toca o repertório. `crowd: false` = só a faixa (prévia na biblioteca e rádio); `bpm` = andamento; `genre` = estilo da banda. */
export function playLiveSet(setlist: readonly SetlistSong[], instrument: InstrumentId, onSong: (name: string, index: number) => void,
  opts: { crowd?: boolean; bpm?: number; genre?: GenreId; band?: readonly InstrumentId[] } = {}): () => void {
  const e = audio();
  if (!e) return () => {};
  const preview = opts.crowd === false;
  // Na prévia a música de fundo quase some, para dar para ouvir a faixa.
  duckMusic(true, preview ? 0.02 : 0.08);
  const out = e.ctx.createGain();
  out.gain.value = preview ? 1.1 : 0.9;
  // A banda é música: obedece ao volume de música (palmas e plateia seguem em efeitos e ambiente).
  route(e, out, 'music');
  // Plateia: burburinho constante.
  const crowd = e.ctx.createBufferSource(); crowd.buffer = e.noise; crowd.loop = true;
  const cf = e.ctx.createBiquadFilter(); cf.type = 'bandpass'; cf.frequency.value = 600; cf.Q.value = 0.8;
  const cg = e.ctx.createGain(); cg.gain.value = preview ? 0 : 0.035;
  crowd.connect(cf).connect(cg).connect(e.bus.ambience); crowd.start();

  const style = opts.band?.length ? bandStyle(opts.band, opts.genre) : STYLES[opts.genre ?? 'live'];
  const vocalDouble = Boolean(opts.band?.includes('vocal')) && instrument !== 'vocal';
  const songs = setlist.length ? setlist : [JAM];
  const beat = 60 / (opts.bpm ?? BPM);
  const sixteenth = beat / 4;
  const bar = beat * 4;
  // Banda (baixo e acordes) só quando há gênero e o artista não é o baixista/baterista tocando a mesma parte.
  const band = opts.genre !== undefined || Boolean(opts.band?.length);
  const melodyVoice = VOICE[instrument];

  // Lista dos eventos (só números e funções; os nós de áudio nascem na hora de tocar).
  const events: Ev[] = [];
  const at = (t: number, run: (t: number) => void): void => { events.push({ t, run }); };

  // A primeira música começa depois da contagem de 4 nas baquetas.
  let t = e.ctx.currentTime + 0.3 + 4 * beat;
  let stopped = false;
  const timers: number[] = [];
  songs.forEach((song, k) => {
    const times = song.times?.length === song.notes.length ? song.times : song.notes.map((_, i) => i * 0.3);
    // A música dura compassos inteiros, para a banda fechar junto.
    const length = Math.ceil(Math.max(4 * beat, (times[times.length - 1] ?? 0) + beat * 2) / bar) * bar;
    const start = t;
    timers.push(window.setTimeout(() => { if (!stopped) onSong(song.name, k); }, Math.max(0, (start - e.ctx.currentTime) * 1000)));
    for (let i = 0; i < 4; i++) at(start - (4 - i) * beat, (w) => drum(e, out, 'rim', w, 0.5));

    const steps = Math.round(length / sixteenth);
    for (let st = 0; st < steps; st++) {
      const s = st % 16;
      const b = Math.floor(st / 16);
      const swing = s % 4 === 2 ? style.swing * sixteenth * 2 : 0;
      const when = start + st * sixteenth + swing;
      const lastBar = b === Math.round(length / bar) - 1;
      // Bateria (o baterista toca a dele por cima da levada; fica igual).
      for (const [name, row] of Object.entries(style.drums) as [DrumName, string][]) {
        const c = row[s];
        if (c === 'x' || c === 'o') at(when, (w) => drum(e, out, name, w, (c === 'x' ? 0.78 : 0.38) + Math.random() * 0.08));
      }
      if (style.fills && lastBar && s >= 12) at(when, (w) => drum(e, out, 'tom', w, 0.55 - (s - 12) * 0.05));
      if (!band) continue;

      const deg = style.chords[b % style.chords.length]!;
      const root = tone(deg);
      const chord = (style.sevenths ? [0, 2, 4, 6] : [0, 2, 4]).map((x) => tone(deg + x) + 12);
      const next = tone(style.chords[(b + 1) % style.chords.length]!);
      const bv = style.bassVoice ?? 'bass';
      const bassNote = (midi: number, dur: number, vel = 0.8): void => {
        if (instrument !== 'baixo') at(when, (w) => voice(e, out, bv, { t: w, midi: midi - 12, dur, vel }));
      };
      // Baixo
      switch (style.bass) {
        case 'roots': if (s === 0 || s === 8) bassNote(root, beat * 1.6); break;
        case 'whole': if (s === 0) bassNote(root, bar * 0.9, 0.7); break;
        case 'eighths': if (s % 2 === 0) bassNote(root, sixteenth * 1.6, s % 8 === 0 ? 0.85 : 0.65); break;
        case 'octaves': if (s % 2 === 0) bassNote(root + (s % 4 === 2 ? 12 : 0), sixteenth * 1.6, 0.7); break;
        case 'fifths': if (s === 0 || s === 8) bassNote(s === 0 ? root : root + 7, beat * 1.2); break;
        case 'bossa': if (s === 0 || s === 6 || s === 8 || s === 14) bassNote(s < 8 ? root : root + 7, beat * 0.9); break;
        // Reggae: tônica, quinta e a terça subindo, com espaço no tempo 1 de cada meia volta.
        case 'reggae': if (s === 2 || s === 6 || s === 8 || s === 11 || s === 14) bassNote(s === 6 ? root + 7 : s === 11 ? tone(deg + 2) : root, sixteenth * 2.4, s === 8 ? 0.85 : 0.7); break;
        case 'walk': if (s % 4 === 0) {
          const walk = [root, tone(deg + 2), tone(deg + 4), next + (next > root ? -1 : 1)];
          bassNote(walk[s / 4]!, beat * 0.9, 0.75);
        } break;
        case 'none': break;
      }
      // Acordes
      const cv = style.compVoice;
      const hit = (dur: number, vel: number, spread = 0): void => {
        chord.forEach((m, i) => at(when + i * spread, (w) => voice(e, out, cv, { t: w, midi: m, dur, vel, wet: 0.25 })));
      };
      switch (style.comp) {
        case 'power': if (s % 2 === 0) {
          // Power chord: tônica e quinta, abafado nas colcheias.
          for (const m of [root + 12, root + 19]) at(when, (w) => voice(e, out, cv, { t: w, midi: m, dur: sixteenth * 1.7, vel: s % 4 === 0 ? 0.45 : 0.32 }));
        } break;
        case 'strum': if ([0, 6, 8, 12, 14].includes(s)) hit(beat * 0.9, 0.3, 0.012); break;
        case 'stab': if (s === 4 || s === 12 || (s === 10 && b % 2 === 1)) hit(sixteenth * 2, 0.32); break;
        case 'sustain': if (s === 0) hit(bar * 0.95, 0.3); break;
        case 'bossa': if ([0, 3, 6, 10, 13].includes(s)) hit(sixteenth * 2.2, 0.28); break;
        // Skank: acorde curtinho e abafado no contratempo (o "tchá" do reggae).
        case 'skank': if (s % 4 === 2) hit(sixteenth * 0.8, 0.3); break;
        case 'arp': if (s % 2 === 0) {
          const m = chord[(s / 2) % chord.length]! + (s >= 8 ? 12 : 0);
          at(when, (w) => voice(e, out, cv, { t: w, midi: m, dur: sixteenth * 2.5, vel: 0.26, wet: 0.35 }));
        } break;
        case 'none': break;
      }
      if (style.pad && s === 0) chord.forEach((m) => at(when, (w) => voice(e, out, style.pad!, { t: w, midi: m, dur: bar * 0.98, vel: 0.16 })));
    }
    // Melodia gravada, no instrumento do artista (bem na frente).
    song.notes.forEach((n, i) => {
      const midi = SCALE[n] ?? 60;
      const when = start + times[i]!;
      if (instrument === 'bateria') at(when, (w) => drum(e, out, (['kick', 'snare', 'hat', 'openhat', 'tom', 'clap', 'rim', 'crash'] as const)[n] ?? 'tom', w, 0.95));
      else at(when, (w) => voice(e, out, melodyVoice, { t: w, midi: midi - (instrument === 'baixo' ? 24 : 0), dur: 0.4, vel: 0.95 }));
      // Vocalista na banda: canta a melodia junto, uma oitava acima.
      if (vocalDouble) at(when, (w) => voice(e, out, 'vocal', { t: w, midi: midi + 12, dur: 0.45, vel: 0.5 }));
    });
    at(start + length, (w) => drum(e, out, 'crash', w, 0.6));
    t = start + length + 2.5;
  });
  const end = t;
  timers.push(window.setTimeout(() => { if (!stopped) onSong('', -1); }, (end - e.ctx.currentTime) * 1000));

  // Agendador: a cada 25 ms toca o que cai nos próximos 300 ms. Se a página travou e um evento já
  // passou faz tempo, ele é pulado (em vez de tudo sair de uma vez, embolado).
  events.sort((a, b) => a.t - b.t);
  let cursor = 0;
  const tick = (): void => {
    const now = e.ctx.currentTime;
    while (cursor < events.length && events[cursor]!.t < now + 0.3) {
      const ev = events[cursor++]!;
      if (ev.t >= now - 0.05) ev.run(Math.max(ev.t, now));
    }
    if (cursor >= events.length) clearInterval(timer);
  };
  const timer = window.setInterval(tick, 25);
  tick();

  return () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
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
