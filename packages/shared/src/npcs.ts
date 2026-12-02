// Moradores da cidade (NPCs): personagens do jogo, sempre IDENTIFICADOS como NPC, que dão vida ao
// mundo — carros circulando, shows de entrada franca na agenda e músicas nos lançamentos da rádio.
// Não mexem com dinheiro real, não entram no Mercado nem no ranking da rádio. Tudo é gerado a partir
// do horário (determinístico), então todos os jogadores veem a mesma cidade.
import { lotAnchor, placeAnchor, planRoute, routeDurationMs, type City, type Trip } from './city';
import { songIdea, type GenreId } from './library';
import { missionDay } from './missions';
import type { InstrumentId } from './instruments';
import type { ShowCategory } from './agents';
import type { SetlistSong } from './shows';
import { VEHICLES, vehicleSpeed } from './vehicles';

export interface NpcArtist {
  id: string;
  name: string;
  instrument: InstrumentId;
  genre: GenreId;
  about: string;
  songs: readonly [string, string];
  showTitle: string;
}

export const NPC_ARTISTS: readonly NpcArtist[] = [
  { id: 'dona-cida', name: 'Dona Cida do Cavaco', instrument: 'violao', genre: 'bossa', about: 'Toca na praça desde os anos 80.', songs: ['Garoa de Domingo', 'Café com Pão de Queijo'], showTitle: 'Roda de Bossa na Praça' },
  { id: 'trio-asfalto', name: 'Trio Asfalto', instrument: 'guitarra', genre: 'punk', about: 'Três amigos, um amplificador emprestado.', songs: ['Buzina Infinita', 'Rampa da Roosevelt'], showTitle: 'Punk na Garagem' },
  { id: 'lia-neon', name: 'Lia Neon', instrument: 'teclado', genre: 'synthwave', about: 'Synth e luzes roxas depois da meia-noite.', songs: ['Avenida de Neon', 'Metrô 3h da Manhã'], showTitle: 'Noite Synth' },
  { id: 'ze-baixada', name: 'Zé da Baixada', instrument: 'baixo', genre: 'jazz', about: 'O baixo mais suingado da Augusta.', songs: ['Walking na Augusta', 'Chorinho Elétrico'], showTitle: 'Jazz no Bar do Zé' },
  { id: 'mari-voz', name: 'Mari Voz', instrument: 'vocal', genre: 'balada', about: 'Canta para a cidade dormir.', songs: ['Luz do Abajur', 'Janela Aberta'], showTitle: 'Voz e Violão' },
  { id: 'banda-sertao', name: 'Banda Sertão Urbano', instrument: 'violao', genre: 'sertanejo', about: 'Moda de viola com bateria eletrônica.', songs: ['Poeira na Paulista', 'Saudade de Cidade'], showTitle: 'Sertão Urbano Ao Vivo' },
  { id: 'kiko-batera', name: 'Kiko Batera', instrument: 'bateria', genre: 'rock', about: 'Já quebrou 40 baquetas este ano.', songs: ['Virada Dupla', 'Prato Rachado'], showTitle: 'Rock Pesado no Bar' },
  { id: 'lofi-lu', name: 'Lu Lo-fi', instrument: 'teclado', genre: 'lofi', about: 'Beats para estudar e praticar.', songs: ['Chuva na Janela', 'Fone de Ouvido'], showTitle: 'Lo-fi ao Vivo' },
];
export const npcArtist = (id: string): NpcArtist | undefined => NPC_ARTISTS.find((a) => a.id === id);

const hash = (s: string): number => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 2166136261);
const rng = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Repertório do NPC: as duas músicas dele, geradas no gênero. */
export const npcSetlist = (a: NpcArtist): SetlistSong[] =>
  a.songs.map((name, k) => ({ name, ...songIdea(a.genre, hash(`${a.id}:${k}`)) }));

// ---------------------------------------------------------------- shows de moradores

/** Horários (Brasília, em minutos) dos shows de moradores, todo dia. */
const NPC_SLOTS = [11 * 60, 14 * 60, 17 * 60, 19 * 60 + 30, 21 * 60, 23 * 60] as const;
const NPC_VENUES: readonly ShowCategory[] = ['garagem', 'bar', 'garagem', 'bar', 'bar', 'garagem'];

export interface NpcShow {
  id: string;
  artist: NpcArtist;
  title: string;
  category: ShowCategory;
  startsAt: number;
}

/** Meia-noite de Brasília (UTC−3) do dia do instante. */
const brtMidnight = (ms: number): number => {
  const [y, m, d] = missionDay(ms).split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) + 3 * 3_600_000;
};

/** Shows de moradores de hoje e de amanhã (para a agenda sempre ter o que mostrar). */
export function npcShows(now: number): NpcShow[] {
  const out: NpcShow[] = [];
  for (const offset of [0, 1]) {
    const midnight = brtMidnight(now) + offset * 86_400_000;
    const day = missionDay(midnight + 3_600_000);
    const order = [...NPC_ARTISTS].sort((x, y) => hash(day + x.id) - hash(day + y.id));
    NPC_SLOTS.forEach((min, k) => {
      const artist = order[k % order.length]!;
      out.push({ id: `npc-${day}-${k}`, artist, title: artist.showTitle, category: NPC_VENUES[k]!, startsAt: midnight + min * 60_000 });
    });
  }
  return out;
}

export const isNpcShowId = (id: string): boolean => id.startsWith('npc-');

// ---------------------------------------------------------------- trânsito de moradores

const TRAFFIC_SLOT_MS = 60_000;
const CARS_PER_SLOT = 7;
const tripCache = new Map<string, Trip[]>();

/**
 * Carros de moradores na rua agora: a cada minuto saem alguns, de um lugar ou de uma casa para outro
 * lugar da cidade. Mesmo cálculo para todo mundo (vem do horário), então a cidade é a mesma em todas as telas.
 */
export function npcTrips(city: City, now: number): Trip[] {
  const cur = Math.floor(now / TRAFFIC_SLOT_MS);
  const out: Trip[] = [];
  const spots = [...city.places.map((p) => placeAnchor(p)), ...city.lots.filter((_, i) => i % 3 === 0).map((l) => lotAnchor(l))];
  if (spots.length < 2) return out;
  for (let s = cur - 8; s <= cur; s++) {
    const key = `${city.expansions}:${s}`;
    let trips = tripCache.get(key);
    if (!trips) {
      trips = [];
      for (let k = 0; k < CARS_PER_SLOT; k++) {
        const r = rng(hash(`${s}:${k}`));
        const from = spots[Math.floor(r() * spots.length)]!;
        let to = spots[Math.floor(r() * spots.length)]!;
        if (to === from) to = spots[(spots.indexOf(from) + 1) % spots.length]!;
        const car = Math.floor(r() * VEHICLES.length);
        const route = planRoute(city, from, to);
        trips.push({ id: `npc-${s}-${k}`, car, route, startAt: s * TRAFFIC_SLOT_MS + Math.floor(r() * TRAFFIC_SLOT_MS), durationMs: routeDurationMs(route, vehicleSpeed(car)) });
      }
      tripCache.set(key, trips);
      if (tripCache.size > 64) tripCache.delete(tripCache.keys().next().value!);
    }
    for (const t of trips) if (now >= t.startAt && now < t.startAt + t.durationMs) out.push(t);
  }
  return out;
}
