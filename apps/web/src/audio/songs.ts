// Partituras das músicas do jogo. Cada música é descrita pelo tom, pelos acordes e pelo estilo de cada
// parte; as notas são geradas a partir disso (music.ts), com uma melodia própria de cada música.
import type { DrumName, VoiceName } from './voices';

export type Scale = 'major' | 'minor' | 'dorian' | 'mixolydian';
export type DrumStyle = 'lofi' | 'bossa' | 'rock' | 'punk' | 'four' | 'synthwave' | 'brushes' | 'swing' | 'none';
export type BassStyle = 'roots' | 'walk' | 'octaves' | 'bossa' | 'punk' | 'none';
export type CompStyle = 'sustain' | 'stab' | 'arp' | 'bossa' | 'strum' | 'power' | 'none';

export interface Song {
  title: string;
  bpm: number;
  /** Atraso das colcheias fora do tempo (0 = reto, 0.25 = bem suingado). */
  swing: number;
  /** Tônica (nota MIDI, oitava do baixo + 24). */
  key: number;
  scale: Scale;
  /** Graus dos acordes (0 = I), um por compasso. */
  chords: number[];
  drums: DrumStyle;
  bass: BassStyle;
  bassVoice?: VoiceName;
  comp: CompStyle;
  compVoice: VoiceName;
  pad?: VoiceName;
  lead: VoiceName | null;
  /** 0–1: quantas notas a melodia toca. */
  density: number;
  /** Oitava da melodia em relação à tônica. */
  leadOctave: number;
  /** Semente da melodia. */
  seed: number;
  volume?: number;
}

export const SONGS = {
  tema: { title: 'Primeiro acorde', bpm: 112, swing: 0, key: 60, scale: 'major', chords: [0, 4, 5, 3], drums: 'rock', bass: 'roots', comp: 'strum', compVoice: 'pluck', pad: 'pad', lead: 'lead', density: 0.55, leadOctave: 12, seed: 7, volume: 0.85 },
  quarto: { title: 'Tarde no quarto', bpm: 78, swing: 0.18, key: 53, scale: 'major', chords: [1, 4, 0, 5], drums: 'lofi', bass: 'roots', comp: 'sustain', compVoice: 'epiano', lead: 'epiano', density: 0.35, leadOctave: 12, seed: 21 },
  quartoNoite: { title: 'Abajur aceso', bpm: 70, swing: 0.2, key: 50, scale: 'dorian', chords: [0, 3, 0, 6], drums: 'brushes', bass: 'roots', comp: 'sustain', compVoice: 'epiano', pad: 'pad', lead: 'musicbox', density: 0.28, leadOctave: 24, seed: 33 },
  sono: { title: 'Canção de ninar', bpm: 62, swing: 0, key: 55, scale: 'major', chords: [0, 5, 3, 4], drums: 'none', bass: 'none', comp: 'arp', compVoice: 'musicbox', pad: 'pad', lead: null, density: 0, leadOctave: 24, seed: 3, volume: 0.95 },
  cidade: { title: 'Paulista ao sol', bpm: 126, swing: 0, key: 57, scale: 'minor', chords: [0, 3, 6, 2], drums: 'bossa', bass: 'bossa', comp: 'bossa', compVoice: 'pluck', lead: 'marimba', density: 0.5, leadOctave: 12, seed: 45, volume: 1.35 },
  cidadeNoite: { title: 'Avenida de neon', bpm: 96, swing: 0, key: 57, scale: 'minor', chords: [0, 5, 2, 6], drums: 'synthwave', bass: 'octaves', bassVoice: 'synthbass', comp: 'sustain', compVoice: 'pad', lead: 'lead', density: 0.45, leadOctave: 12, seed: 58, volume: 1.25 },
  loja: { title: 'Vitrine', bpm: 100, swing: 0.1, key: 63, scale: 'major', chords: [0, 5, 1, 4], drums: 'brushes', bass: 'roots', comp: 'stab', compVoice: 'organ', lead: 'marimba', density: 0.4, leadOctave: 12, seed: 61 },
  lanchonete: { title: 'Pão de queijo swing', bpm: 132, swing: 0.28, key: 55, scale: 'major', chords: [1, 4, 0, 5], drums: 'swing', bass: 'walk', comp: 'stab', compVoice: 'epiano', lead: 'brass', density: 0.45, leadOctave: 12, seed: 72, volume: 0.9 },
  academia: { title: 'Mais uma série', bpm: 126, swing: 0, key: 50, scale: 'minor', chords: [0, 0, 5, 6], drums: 'four', bass: 'octaves', bassVoice: 'synthbass', comp: 'stab', compVoice: 'brass', lead: 'lead', density: 0.5, leadOctave: 12, seed: 84 },
  skate: { title: 'Rampa da Roosevelt', bpm: 176, swing: 0, key: 52, scale: 'minor', chords: [0, 5, 2, 6], drums: 'punk', bass: 'punk', comp: 'power', compVoice: 'guitar', lead: null, density: 0, leadOctave: 12, seed: 95, volume: 0.6 },
  show: { title: 'Hino da Praça', bpm: 132, swing: 0, key: 52, scale: 'major', chords: [0, 4, 5, 3], drums: 'rock', bass: 'punk', comp: 'power', compVoice: 'guitar', lead: 'guitar', density: 0.5, leadOctave: 12, seed: 104, volume: 0.6 },
  estudio: { title: 'Tomada 3', bpm: 86, swing: 0.15, key: 58, scale: 'dorian', chords: [0, 3, 0, 4], drums: 'lofi', bass: 'roots', comp: 'stab', compVoice: 'epiano', pad: 'pad', lead: 'vocal', density: 0.3, leadOctave: 12, seed: 117 },
  pets: { title: 'Rabinho abanando', bpm: 108, swing: 0.12, key: 65, scale: 'major', chords: [0, 3, 4, 0], drums: 'brushes', bass: 'roots', comp: 'arp', compVoice: 'marimba', lead: 'musicbox', density: 0.45, leadOctave: 12, seed: 128 },
  garagem: { title: 'Motor ligado', bpm: 118, swing: 0, key: 57, scale: 'mixolydian', chords: [0, 6, 3, 0], drums: 'rock', bass: 'roots', comp: 'power', compVoice: 'guitar', lead: 'organ', density: 0.35, leadOctave: 12, seed: 139, volume: 1.3 },
} satisfies Record<string, Song>;

export type SongId = keyof typeof SONGS;

/** Padrões de bateria: 16 passos por compasso; x = forte, o = fraco. */
export const DRUMS: Record<DrumStyle, Partial<Record<DrumName, string>>> = {
  lofi: { kick: 'x-----x---x-----', snare: '----x-------x---', hat: 'o-o-o-o-o-o-o-oo' },
  bossa: { kick: 'x--x--x-x--x--x-', rim: 'x--x--x---x--x--', shaker: 'oooooooooooooooo' },
  rock: { kick: 'x-----x-x-------', snare: '----x-------x---', hat: 'x-o-x-o-x-o-x-o-' },
  punk: { kick: 'x---x---x---x---', snare: '--x---x---x---x-', hat: 'x-x-x-x-x-x-x-x-' },
  four: { kick: 'x---x---x---x---', clap: '----x-------x---', openhat: '--x---x---x---x-', hat: 'o-o-o-o-o-o-o-o-' },
  synthwave: { kick: 'x---x---x---x---', snare: '----x-------x---', hat: 'o-o-o-o-o-o-o-o-' },
  brushes: { shaker: 'o-o-o-o-o-o-o-o-', rim: '----x-------x---', kick: 'o-------o-------' },
  swing: { hat: 'x--o-x--x--o-x--', kick: 'o-------o-------', rim: '----o-------o--o' },
  none: {},
};

const SCALES: Record<Scale, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
};

/** Nota do grau `deg` da escala (graus podem passar de 6: sobem de oitava). */
export function degree(song: Song, deg: number): number {
  const sc = SCALES[song.scale];
  const oct = Math.floor(deg / 7);
  return song.key + sc[((deg % 7) + 7) % 7]! + 12 * oct;
}

/** Acorde de sétima diatônico do grau, a partir da tônica do acorde. */
export const chordTones = (song: Song, root: number): number[] => [0, 2, 4, 6].map((k) => degree(song, root + k));
