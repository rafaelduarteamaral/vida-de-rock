// Shows públicos: o jogador agenda um show num local da cidade e QUALQUER jogador de verdade pode
// comprar ingresso (em $ ou VIP em ✦). Na hora do show, quem tem ingresso assiste ao vivo pelo
// computador, aplaude e ganha inspiração; o artista sobe ao palco, recebe o cachê e a bilheteria.
import type { ShowCategory } from './agents';
import type { InstrumentId } from './instruments';

export interface ShowVenue {
  label: string;
  /** Local da cidade (id do Place). */
  venue: string;
  capacity: number;
  /** Aluguel do local, pago ao agendar. */
  rent: number;
  /** Fama mínima do artista para agendar ali. */
  minFama: number;
  /** Nível mínimo do artista (o mesmo do agente que trabalha com o local). */
  minLevel: number;
}

export const SHOW_VENUES: Record<ShowCategory, ShowVenue> = {
  garagem: { label: 'Garagem', venue: '3.2', capacity: 20, rent: 40, minFama: 0, minLevel: 1 },
  bar: { label: 'Bar', venue: '6.5', capacity: 60, rent: 120, minFama: 15, minLevel: 3 },
  boate: { label: 'Boate', venue: '3.4', capacity: 150, rent: 350, minFama: 35, minLevel: 6 },
  palco: { label: 'Palco grande', venue: '2.0', capacity: 500, rent: 1000, minFama: 60, minLevel: 10 },
};

export const PUBLIC_SHOWS = {
  /** O show fica "ao vivo" por 30 minutos a partir do horário marcado. */
  liveMs: 30 * 60_000,
  /** Agendar com pelo menos 10 minutos e no máximo 7 dias de antecedência. */
  minLeadMs: 10 * 60_000,
  maxLeadMs: 7 * 86_400_000,
  /** Shows agendados ao mesmo tempo por artista. */
  maxScheduled: 3,
  price: [0, 500] as const,
  vip: [0, 100] as const,
  /** Bilheteria: a casa fica com 10% do $ e 20% do ✦. */
  feeMoney: 0.1,
  feeSpecial: 0.2,
  /** Destaque na agenda por 24 h. */
  boostCost: 25,
  boostMs: 24 * 3_600_000,
  /** Quem assiste sai inspirado. */
  inspiration: { criatividade: 6, carisma: 3 },
  /** Fama para o artista por pessoa na plateia e por aplauso. */
  famePerFan: 1,
  famePerCheer: 0.05,
  maxCheersPerFan: 40,
} as const;

export interface SetlistSong { name: string; notes: number[]; times?: number[] }

export interface PublicShow {
  id: string;
  performerId: string;
  performer: string;
  instrument: InstrumentId;
  title: string;
  category: ShowCategory;
  startsAt: number;
  price: number;
  vipPrice: number;
  capacity: number;
  sold: number;
  featured: boolean;
  status: 'scheduled' | 'cancelled';
  performed: boolean;
  setlist: SetlistSong[];
  /** Do ponto de vista de quem pediu: se tem ingresso (e qual), se é o artista. */
  ticket?: 'normal' | 'vip';
  mine?: boolean;
  /** Show de morador da cidade (NPC): entrada franca, sem ingresso. */
  npc?: boolean;
  /** Show de banda: nome e formação (cada um no seu instrumento); a bilheteria é dividida. */
  band?: { name: string; members: { name: string; instrument: InstrumentId }[] };
}

export type ShowPhase = 'soon' | 'live' | 'over';
export const showPhase = (s: Pick<PublicShow, 'startsAt'>, now = Date.now()): ShowPhase =>
  now < s.startsAt ? 'soon' : now < s.startsAt + PUBLIC_SHOWS.liveMs ? 'live' : 'over';

/** Crédito vindo do servidor (bilheteria, inspiração, reembolso...). */
export interface EarningsClaim {
  xp: number;
  dinheiro: number;
  especial: number;
  fama: number;
  criatividade: number;
  carisma: number;
  messages: string[];
}
