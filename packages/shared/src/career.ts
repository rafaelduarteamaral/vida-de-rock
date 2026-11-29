import { INSTRUMENTS } from './instruments';
import { PARTS, type Outfit } from './character';
import type { VenueKind } from './city';
import { VEHICLES } from './vehicles';

export interface Product { id: string; name: string; price: number; slot: string; shop: VenueKind; value: string }
const product = (shop: VenueKind, slot: string, value: string, name: string, price: number): Product =>
  ({ shop, slot, value, name, price, id: slot + '-' + value });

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
  ...(['top','outer','bottom','shoes'] as (keyof Outfit)[]).flatMap((slot, i) =>
    PARTS[slot].filter(([id]) => id !== 'nenhuma' && id !== 'nenhum').map(([id, label], j) =>
      product('roupas', slot, id, ({top:'Camiseta',outer:'Jaqueta',bottom:'Calça',shoes:'Calçado'})[slot] + ' · ' + label, 45 + i * 15 + j * 12))),
];

export interface Gig { name: string; at: number; paid: boolean }
export interface Song { name: string; notes: number[]; times?: number[] }
export interface Career { owned: string[]; equipped: Record<string,string>; gigs: Gig[]; songs: Song[] }
export function readCareer(raw?: Partial<Career> | null): Career {
  const owned = PRODUCTS.filter(p => Array.isArray(raw?.owned) && raw.owned.includes(p.id)).map(p => p.id);
  const equipped = Object.fromEntries(PRODUCTS.filter(p => owned.includes(p.id) && raw?.equipped?.[p.slot] === p.value).map(p => [p.slot,p.value]));
  const gigs = Array.isArray(raw?.gigs) ? raw.gigs.filter(g => g && typeof g.name === 'string' && Number.isFinite(g.at) && typeof g.paid === 'boolean') : [];
  const songs = Array.isArray(raw?.songs) ? raw.songs.filter(s => s && typeof s.name === 'string' && Array.isArray(s.notes) && s.notes.length && s.notes.every(n => Number.isInteger(n) && n >= 0 && n < 8)) : [];
  return { owned, equipped, gigs, songs };
}
