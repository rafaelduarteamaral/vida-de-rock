// Biblioteca musical (GDD 12 a 14): criar uma faixa no laptop por 50 de criatividade (título, gênero e
// uma ideia sorteada do catálogo do jogo, sem editor complexo), produção profissional no estúdio
// (paga em dinheiro padrão, sem gastar criatividade de novo) e singles publicados para a cidade ouvir.
import type { Song } from './career';
import { trackMission } from './missions';
import { XP_GAINS, grantXp, type PlayerState } from './player';

export const GENRES = [
  ['rock', 'Rock', 120], ['pop', 'Pop', 112], ['punk', 'Punk', 170], ['bossa', 'Bossa nova', 128], ['lofi', 'Lo-fi', 80],
  ['synthwave', 'Synthwave', 96], ['jazz', 'Jazz', 132], ['sertanejo', 'Sertanejo', 104], ['balada', 'Balada', 72],
  ['gospel', 'Gospel', 88], ['reggae', 'Reggae', 76], ['rap', 'Rap', 90],
] as const;
export type GenreId = (typeof GENRES)[number][0];
export const genreLabel = (id: string | undefined): string => GENRES.find(([g]) => g === id)?.[1] ?? 'Gravação de estúdio';
export const genreBpm = (id: string | undefined): number => GENRES.find(([g]) => g === id)?.[2] ?? 112;
export const isGenre = (v: unknown): v is GenreId => GENRES.some(([g]) => g === v);

export const LIBRARY = {
  /** Custo de criar uma faixa no laptop (GDD 12). */
  createCost: 50,
  maxSongs: 40,
  /** Produção profissional no estúdio (GDD 14). */
  proPrice: 450,
  /** Produtores do estúdio só atendem a partir deste nível. */
  proMinLevel: 4,
  /** Streaming e shows: quanto uma faixa profissional rende a mais. */
  proStream: 1.5,
  proShowBonus: 0.05,
  proShowMax: 0.2,
  /** Cada reprodução válida de um single publicado (1 por ouvinte por dia, de outra conta). */
  payPerPlay: 3,
  payPerPlayPro: 5,
  famePerPlay: 0.1,
} as const;

/** Gerador determinístico (mulberry32). */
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
 * "Ideia" de música: uma melodia de 4 frases (A A' B A) nas 8 teclas, no ritmo do gênero.
 * A mesma semente sempre dá a mesma ideia, para a prévia ser igual à faixa salva.
 */
export function songIdea(genre: GenreId, seed: number): Pick<Song, 'notes' | 'times'> {
  const r = rng(seed);
  const eighth = 60 / genreBpm(genre) / 2;
  const swing = genre === 'jazz' || genre === 'bossa' ? 0.12 : genre === 'lofi' || genre === 'rap' ? 0.08 : genre === 'reggae' || genre === 'gospel' ? 0.06 : 0;
  // Rap: fraseado falado, denso e em poucas notas (pulos pequenos); reggae: mais respiro entre as notas.
  const rest = genre === 'punk' ? 0.1 : genre === 'rap' ? 0.14 : genre === 'balada' ? 0.4 : genre === 'reggae' ? 0.35 : 0.25;
  const leap = genre === 'rap' ? 1.3 : 3.2;
  const phrase = (): [number, number][] => {
    const out: [number, number][] = [];
    let n = 2 + Math.floor(r() * 3);
    for (let step = 0; step < 14; step++) {
      if (step > 0 && r() < rest) continue;
      n = Math.max(0, Math.min(7, n + Math.round((r() - 0.5) * leap)));
      out.push([step, n]);
    }
    out.push([14, [0, 2, 4, 7][Math.floor(r() * 4)]!]);
    return out;
  };
  const a = phrase(), b = phrase();
  const a2 = a.map(([s, n]): [number, number] => [s, s >= 10 ? Math.max(0, Math.min(7, n + (r() < 0.5 ? 1 : -1))) : n]);
  const notes: number[] = [];
  const times: number[] = [];
  [a, a2, b, a].forEach((p, k) => {
    for (const [s, n] of p) {
      notes.push(n);
      times.push(Math.round(((k * 16 + s) * eighth + (s % 2 ? swing : 0)) * 1000) / 1000);
    }
  });
  return { notes, times };
}

/** Cria a faixa no laptop. Devolve a faixa, ou a mensagem de erro. */
export function createSong(player: PlayerState, title: string, genre: GenreId, seed: number, now = Date.now()): Song | string {
  const name = title.trim().replace(/\s+/g, ' ').slice(0, 48);
  if (name.length < 2) return 'Dê um título para a música.';
  if (player.career.songs.some((s) => s.name.toLowerCase() === name.toLowerCase())) return 'Você já tem uma música com esse nome.';
  if (player.career.songs.length >= LIBRARY.maxSongs) return `A biblioteca comporta ${LIBRARY.maxSongs} músicas.`;
  if (player.stats.criatividade < LIBRARY.createCost) return `Criar uma música pede ${LIBRARY.createCost} de criatividade. Você tem ${Math.floor(player.stats.criatividade)}.`;
  player.stats.criatividade -= LIBRARY.createCost;
  const song: Song = { id: `m${now.toString(36)}${Math.floor(seed % 1296).toString(36)}`, name, genre, createdAt: now, ...songIdea(genre, seed) };
  player.career.songs.push(song);
  trackMission(player, 'compor', 1, now);
  grantXp(player, XP_GAINS.createSong);
  return song;
}

/** Produção profissional no estúdio: paga em dinheiro padrão; a faixa mantém título e histórico. */
export function produceSong(player: PlayerState, id: string): string | null {
  const song = player.career.songs.find((s) => s.id === id);
  if (!song) return 'Música não encontrada.';
  if (song.quality === 'pro') return 'Essa música já tem produção profissional.';
  if (player.nivel < LIBRARY.proMinLevel) return `Os produtores só atendem artistas a partir do nível ${LIBRARY.proMinLevel}.`;
  if (player.dinheiro < LIBRARY.proPrice) return `A produção custa $ ${LIBRARY.proPrice}.`;
  player.dinheiro -= LIBRARY.proPrice;
  song.quality = 'pro';
  grantXp(player, XP_GAINS.produceSong);
  return null;
}

/** Bônus de cachê pelos singles profissionais do repertório (GDD 10: qualidade da música). */
export const proShowBonus = (player: PlayerState): number =>
  Math.min(LIBRARY.proShowMax, player.career.songs.filter((s) => s.quality === 'pro').length * LIBRARY.proShowBonus);

/** Peso da faixa no streaming. */
export const streamWeight = (song: Song): number => (song.quality === 'pro' ? LIBRARY.proStream : 1);

/** Single publicado, como a cidade vê. */
export interface PublicSingle {
  id: string;
  songId: string;
  title: string;
  genre: string;
  quality: 'pro' | 'independente';
  artist: string;
  instrument: string;
  plays: number;
  weekPlays: number;
  notes: number[];
  times?: number[];
  mine?: boolean;
  /** Música de morador da cidade (NPC): não conta no ranking nem paga ninguém. */
  npc?: boolean;
}
