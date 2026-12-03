import { INSTRUMENTS } from './instruments';
import { PARTS, type Outfit } from './character';
import type { VenueKind } from './city';
import { VEHICLES } from './vehicles';
import { RARE_ITEMS } from './market';
import { SHOW_CATEGORIES, parseContract, parseFame, type AgentContract, type CategoryFame, type ShowCategory } from './agents';

/** `shop: 'online'` = só na loja online do computador. `especial`: preço em ✦ (item exclusivo). */
export interface Product { id: string; name: string; price: number; slot: string; shop: VenueKind | 'online' | 'mercado'; value: string; especial?: number }
const product = (shop: VenueKind | 'online' | 'mercado', slot: string, value: string, name: string, price: number, especial?: number): Product =>
  ({ shop, slot, value, name, price, id: slot + '-' + value, ...(especial ? { especial } : {}) });

/** Cores das paredes à venda: multiplicadores de R, G e B sobre o tom da parede original. */
export const WALL_TINTS: Record<string, readonly [number, number, number]> = {
  salvia: [0.85, 1, 0.78], lilas: [1.1, 0.86, 1.04],
  // Raras do mercado.
  'galaxia-neon': [0.62, 0.42, 1.18], 'ouro-branco': [1.22, 1.16, 0.9],
  neon: [1.25, 0.62, 1.12], oceano: [0.62, 0.92, 1.22], grafite: [0.6, 0.6, 0.64], ouro: [1.18, 1.0, 0.5],
};
/** Tons dos pisos à venda (multiplicadores sobre a madeira original). */
export const FLOOR_TINTS: Record<string, readonly [number, number, number]> = {
  nogueira: [0.74, 0.82, 0.85], ebano: [0.42, 0.4, 0.44], marfim: [1.3, 1.32, 1.4],
  lava: [0.62, 0.3, 0.26], marmore: [0.28, 0.28, 0.33],
};

/** Jaquetas de palco: a mesma jaqueta de couro, recolorida (avatar/recolor). RGB. */
export const STAGE_JACKETS: Record<string, readonly [number, number, number]> = {
  'jaqueta-vinho': [146, 49, 73],
  'jaqueta-petroleo': [45, 110, 112],
  'jaqueta-neon': [236, 64, 160],
  'jaqueta-ouro': [214, 168, 52],
  'jaqueta-galaxia': [72, 58, 168],
  'jaqueta-esmeralda': [38, 150, 92],
  // Raras do mercado.
  'jaqueta-fogo': [232, 96, 32], 'jaqueta-aurora': [40, 190, 170], 'jaqueta-platina': [214, 220, 234],
};

export const PRODUCTS: Product[] = [
  ...INSTRUMENTS.map(([id, name], i) => product('instrumentos', 'instrumento', id, name + ' de palco', 210 + 45 * i)),
  product('instrumentos', 'instrumento', 'guitarra-rubi', 'Guitarra Rubi', 420),
  product('instrumentos', 'amp', 'valvulado', 'Amplificador valvulado', 250),
  product('instrumentos', 'amp', 'combo', 'Combo turquesa', 165),
  product('decoracao', 'parede', 'salvia', 'Papel de parede Sálvia', 90),
  product('decoracao', 'parede', 'lilas', 'Papel de parede Lavanda', 105),
  product('decoracao', 'piso', 'nogueira', 'Piso de nogueira', 140),
  product('decoracao', 'mesa', 'mel', 'Mesa lateral de freijó', 115),
  product('decoracao', 'cama', 'azul', 'Cama com colcha índigo', 190),
  ...VEHICLES.map((v) => product(v.kind === 'bike' ? 'bicicletas' : 'veiculos', 'veiculo', v.id, v.name, v.price)),
  product('roupas', 'outer', 'jaqueta-vinho', 'Jaqueta de palco Bordô', 175),
  product('roupas', 'outer', 'jaqueta-petroleo', 'Jaqueta de palco Petróleo', 185),
  // Para o clima: protegem os bicos na rua (ver gigWeather em extras.ts).
  product('roupas', 'guarda-chuva', 'preto', 'Guarda-chuva', 60),
  product('roupas', 'casaco', 'la', 'Casaco de inverno', 140),
  // Exclusivos da loja online, em ✦.
  product('online', 'outer', 'jaqueta-neon', 'Jaqueta Neon (exclusiva)', 0, 30),
  product('online', 'outer', 'jaqueta-esmeralda', 'Jaqueta Esmeralda (exclusiva)', 0, 35),
  product('online', 'outer', 'jaqueta-ouro', 'Jaqueta Disco de Ouro (exclusiva)', 0, 45),
  product('online', 'outer', 'jaqueta-galaxia', 'Jaqueta Galáxia (exclusiva)', 0, 60),
  product('online', 'parede', 'neon', 'Parede Neon Rosa (exclusiva)', 0, 25),
  product('online', 'parede', 'oceano', 'Parede Oceano (exclusiva)', 0, 25),
  product('online', 'parede', 'grafite', 'Parede Grafite de Estúdio (exclusiva)', 0, 30),
  product('online', 'parede', 'ouro', 'Parede Disco de Ouro (exclusiva)', 0, 40),
  product('online', 'piso', 'ebano', 'Piso de Ébano (exclusivo)', 0, 30),
  product('online', 'piso', 'marfim', 'Piso de Marfim (exclusivo)', 0, 30),
  // Itens raros do mercado: não estão à venda em loja; vêm do inventário do servidor (market.ts).
  ...RARE_ITEMS.map((r) => product('mercado', r.slot, r.value, r.name, 0)),
  ...(['top','outer','bottom','shoes'] as (keyof Outfit)[]).flatMap((slot, i) =>
    PARTS[slot].filter(([id]) => id !== 'nenhuma' && id !== 'nenhum').map(([id, label], j) =>
      product('roupas', slot, id, ({top:'Camiseta',outer:'Jaqueta',bottom:'Calça',shoes:'Calçado'})[slot] + ' · ' + label, 45 + i * 15 + j * 12))),
];

/**
 * Apresentação agendada pelo agente. `categoria` e `local` dizem onde e de que tipo é o show; shows
 * agendados antes dos agentes (sem categoria) contam como garagem no Palco da Praça da Sé.
 */
export interface Gig { name: string; at: number; paid: boolean; categoria: ShowCategory; local: string }
/**
 * Faixa da biblioteca. `notes` são as 8 teclas do estúdio (0–7) e `times` os instantes em segundos.
 * Criada no laptop (gênero e ideia sorteada) ou gravada no estúdio; `quality: 'pro'` depois da produção
 * profissional (GDD 14).
 */
export interface Song { id?: string; name: string; notes: number[]; times?: number[]; genre?: string; quality?: 'pro'; createdAt?: number }
export interface Career {
  owned: string[];
  equipped: Record<string,string>;
  gigs: Gig[];
  songs: Song[];
  /** Agente contratado; sem contrato, vale a Marina (agente inicial). */
  agente?: AgentContract;
  /** Fama em cada categoria de show (0–100). */
  fama: CategoryFame;
}
export function readCareer(raw?: Partial<Career> | null): Career {
  const owned = PRODUCTS.filter(p => Array.isArray(raw?.owned) && raw.owned.includes(p.id)).map(p => p.id);
  const equipped = Object.fromEntries(PRODUCTS.filter(p => owned.includes(p.id) && raw?.equipped?.[p.slot] === p.value).map(p => [p.slot,p.value]));
  const gigs: Gig[] = Array.isArray(raw?.gigs) ? raw.gigs
    .filter(g => g && typeof g.name === 'string' && Number.isFinite(g.at) && typeof g.paid === 'boolean')
    .map(g => {
      const categoria = (SHOW_CATEGORIES as readonly string[]).includes(g.categoria) ? g.categoria : 'garagem';
      return { name: g.name.slice(0, 60), at: g.at, paid: g.paid, categoria, local: typeof g.local === 'string' ? g.local : '2.0' };
    })
    .slice(-30) : [];
  const songs = Array.isArray(raw?.songs) ? raw.songs
    .filter(s => s && typeof s.name === 'string' && Array.isArray(s.notes) && s.notes.length && s.notes.every(n => Number.isInteger(n) && n >= 0 && n < 8))
    .slice(0, 60)
    .map((s, i): Song => ({
      // Faixas antigas (sem id) ganham um id fixo pela posição e pelo nome.
      id: typeof s.id === 'string' && s.id ? s.id.slice(0, 24) : `g${i}-${[...s.name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36)}`,
      name: s.name.slice(0, 48),
      notes: s.notes.slice(0, 128),
      ...(Array.isArray(s.times) && s.times.every((t) => Number.isFinite(t) && t >= 0) ? { times: s.times.slice(0, 128) } : {}),
      ...(typeof s.genre === 'string' ? { genre: s.genre.slice(0, 20) } : {}),
      ...(s.quality === 'pro' ? { quality: 'pro' as const } : {}),
      ...(Number.isFinite(s.createdAt) ? { createdAt: s.createdAt } : {}),
    })) : [];
  return { owned, equipped, gigs, songs, agente: parseContract(raw?.agente), fama: parseFame(raw?.fama) };
}
