// Mercado da comunidade (no estilo do mercado da Steam): itens raros, numerados e com tiragem
// limitada, que os jogadores compram e vendem entre si com o Saldo RockVita (reais colocados pelo
// Stripe). Regras importantes:
// - O saldo NÃO pode ser sacado: só é usado dentro do jogo (como na Steam).
// - Itens raros são só aparência (GDD 15) e só entram no jogo jogando (drop semanal e drop em show),
//   nunca em caixa paga com sorteio.
// - Tudo é conferido no servidor: inventário, saldo, anúncios e vendas.

export const RARITIES = {
  rara: { label: 'Rara', color: '#4f8cff', weight: 70 },
  rarissima: { label: 'Raríssima', color: '#b04fff', weight: 25 },
  lendaria: { label: 'Lendária', color: '#ffb347', weight: 5 },
} as const;
export type Rarity = keyof typeof RARITIES;

export interface RareItemDef {
  id: string;
  name: string;
  /** Onde o item aparece: jaqueta de palco, parede ou piso do quarto. */
  slot: 'outer' | 'parede' | 'piso';
  /** Valor equipado (cor em STAGE_JACKETS, WALL_TINTS ou FLOOR_TINTS). */
  value: string;
  rarity: Rarity;
  /** Quantos existem no mundo, no total. */
  supply: number;
  about: string;
}

export const RARE_ITEMS: readonly RareItemDef[] = [
  { id: 'jaqueta-fogo', name: 'Jaqueta Fogo de Palco', slot: 'outer', value: 'jaqueta-fogo', rarity: 'rara', supply: 300, about: 'Laranja-brasa, para quem incendeia a plateia.' },
  { id: 'parede-galaxia', name: 'Parede Galáxia Neon', slot: 'parede', value: 'galaxia-neon', rarity: 'rara', supply: 300, about: 'Roxo profundo com brilho de palco.' },
  { id: 'piso-lava', name: 'Piso Pedra Vulcânica', slot: 'piso', value: 'lava', rarity: 'rara', supply: 300, about: 'Escuro e quente, como o chão de um festival.' },
  { id: 'jaqueta-aurora', name: 'Jaqueta Aurora Boreal', slot: 'outer', value: 'jaqueta-aurora', rarity: 'rarissima', supply: 80, about: 'Verde-água que muda com a luz.' },
  { id: 'piso-marmore', name: 'Piso Mármore Negro', slot: 'piso', value: 'marmore', rarity: 'rarissima', supply: 80, about: 'O piso dos estúdios mais caros da cidade.' },
  { id: 'jaqueta-platina', name: 'Jaqueta Platina', slot: 'outer', value: 'jaqueta-platina', rarity: 'lendaria', supply: 15, about: 'Só 15 no mundo. Brilha mais que o disco.' },
  { id: 'parede-ouro-branco', name: 'Parede Ouro Branco', slot: 'parede', value: 'ouro-branco', rarity: 'lendaria', supply: 15, about: 'Só 15 no mundo. Quarto de estrela.' },
];
export const rareItem = (id: unknown): RareItemDef | undefined => RARE_ITEMS.find((r) => r.id === id);
/** Id do produto que o item libera para vestir/aplicar (mesmo formato de PRODUCTS). */
export const rareProductId = (def: RareItemDef): string => `${def.slot}-${def.value}`;

export const MARKET = {
  /** A casa fica com 10% de cada venda; o vendedor recebe 90% no saldo. */
  fee: 0.1,
  minCents: 50,
  maxCents: 200_000,
  maxListings: 20,
  /** Drop semanal grátis: personagem a partir deste nível, uma vez por semana por conta. */
  dropMinLevel: 3,
  dropEveryMs: 7 * 86_400_000,
  /** Chance de drop ao subir ao palco num show público. */
  showDropChance: 0.03,
} as const;

/** Recarga do Saldo RockVita (reais), pelo Stripe. */
export interface WalletPack { id: string; cents: number; tag?: string }
export const WALLET_PACKS: readonly WalletPack[] = [
  { id: 'saldo10', cents: 1000 },
  { id: 'saldo25', cents: 2500 },
  { id: 'saldo50', cents: 5000, tag: 'Mais usado' },
  { id: 'saldo100', cents: 10_000 },
];
export const walletPack = (id: unknown): WalletPack | undefined => WALLET_PACKS.find((p) => p.id === id);

/** Quanto o vendedor recebe de um preço (em centavos). */
export const sellerGets = (priceCents: number): number => Math.floor(priceCents * (1 - MARKET.fee));

export interface OwnedRare { id: string; def: string; serial: number; listed?: string }
export interface MarketListing { id: string; itemId: string; def: string; serial: number; priceCents: number; seller: string; mine?: boolean; createdAt: number }
export interface MarketSale { priceCents: number; at: number }
export interface MarketEntry { def: string; minted: number; listings: number; lowestCents: number | null; lastSaleCents: number | null }
export interface MarketMe {
  walletCents: number;
  items: OwnedRare[];
  listings: MarketListing[];
  history: { delta: number; reason: string; at: number }[];
  nextDropAt: number | null;
  canDrop: boolean;
}

export const brl = (cents: number): string => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
