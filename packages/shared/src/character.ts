import { DEFAULT_INSTRUMENT, isInstrument, type InstrumentId } from './instruments';
// Catálogo e configuração do avatar — portado do protótipo "Criar personagem" (sprites RC3, 64×64).

export const SEXES = ['feminina', 'masculina'] as const;
export type Sex = (typeof SEXES)[number];

/** [id, rótulo] */
export type Option = readonly [id: string, label: string];
/** [id, cor hex, rótulo] */
export type Swatch = readonly [id: string, hex: string, label: string];

export const PART_CATEGORIES = ['hair', 'face', 'top', 'outer', 'bottom', 'shoes'] as const;
export type PartCategory = (typeof PART_CATEGORIES)[number];
export type ColorCategory = 'hairColor' | 'skin';
export type Category = PartCategory | ColorCategory;

/** Valor que significa "sem peça" (não existe imagem para ele). */
export const EMPTY_PART = { outer: 'nenhuma', shoes: 'nenhum' } as const;

export const PARTS: Record<PartCategory, readonly Option[]> = {
  hair: [['original', 'Original'], ['curto', 'Curto'], ['longo', 'Longo'], ['coque', 'Coque'], ['moicano', 'Moicano'], ['raspado', 'Raspado']],
  face: [['original', 'Original'], ['sorriso', 'Sorriso'], ['serio', 'Sério'], ['olhos_fechados', 'Feliz'], ['sardas', 'Sardas']],
  top: [['regata_original', 'Regata'], ['regata_preta', 'Regata preta'], ['camiseta_branca', 'Branca'], ['camiseta_preta', 'Preta'], ['camiseta_raio', 'Raio']],
  outer: [['nenhuma', 'Sem jaqueta'], ['jaqueta_bege', 'Bege'], ['jaqueta_couro', 'Couro'], ['moletom_preto', 'Moletom'], ['moletom_cinza', 'Cinza']],
  bottom: [['shorts_original', 'Shorts'], ['jeans_azul', 'Jeans azul'], ['jeans_preto', 'Jeans preto'], ['calca_cargo', 'Cargo']],
  shoes: [['nenhum', 'Descalço'], ['tenis_original', 'Clássico'], ['tenis_branco', 'Branco'], ['coturno', 'Coturno']],
};

export const HAIR_COLORS: readonly Swatch[] = [
  ['original', '#583e39', 'Castanho original'], ['castanho', '#79513c', 'Castanho claro'], ['loiro', '#d2a260', 'Loiro'],
  ['ruivo', '#b35736', 'Ruivo'], ['preto', '#38323b', 'Preto'], ['cinza', '#a19da2', 'Grisalho'],
  ['rosa', '#b35f90', 'Rosa'], ['azul', '#426a9f', 'Azul'],
];

export const SKINS: readonly Swatch[] = [
  ['original', '#f9b680', 'Original'], ['clara', '#ffd1ab', 'Clara'], ['media', '#db9a6b', 'Média'],
  ['dourada', '#c68351', 'Dourada'], ['morena', '#a76a46', 'Morena'], ['escura', '#79503b', 'Escura'],
  ['profunda', '#54362d', 'Profunda'],
];

/** Ordem e rótulos das linhas de opções do criador. */
export const CATEGORY_DEFS: readonly (readonly [cat: Category, icon: string, label: string])[] = [
  ['hair', '♟', 'Cabelo'], ['hairColor', '◉', 'Cor do cabelo'], ['face', '☺', 'Rosto'], ['skin', '✋', 'Cor de pele'],
  ['top', '♧', 'Parte de cima'], ['outer', '♧', 'Jaquetas'], ['bottom', '▥', 'Parte de baixo'], ['shoes', '▰', 'Calçado'],
];

export interface CharacterLook {
  sex: Sex;
  hair: string;
  hairColor: string;
  skin: string;
  face: string;
  top: string;
  outer: string;
  bottom: string;
  shoes: string;
  mirror: boolean;
}

/** Formato salvo — compatível com o JSON exportado pelo protótipo (versão 0.3). */
export interface CharacterConfig extends CharacterLook {
  versao: '0.3';
  nome: string;
  /** Instrumento inicial escolhido na criação do personagem. */
  instrumento: InstrumentId;
  canvas: readonly [number, number];
  pivot: readonly [number, number];
}

export const SPRITE_SIZE = 64;
/** Ponto de apoio dos pés dentro do sprite 64×64. */
export const SPRITE_PIVOT = [32, 60] as const;
export const NAME_MAX_LENGTH = 30;

export const baseLook = (sex: Sex = 'feminina'): CharacterLook => ({
  sex, hair: 'original', hairColor: 'original', skin: 'original', face: 'original',
  top: 'regata_original', outer: 'nenhuma', bottom: 'shorts_original', shoes: 'nenhum', mirror: false,
});

/** Roupa dos dois sprites originais do quarto. */
export const classicLook = (sex: Sex = 'feminina'): CharacterLook => ({
  ...baseLook(sex),
  top: 'camiseta_branca',
  outer: sex === 'masculina' ? 'moletom_preto' : 'jaqueta_bege',
  bottom: 'jeans_azul',
  shoes: 'tenis_original',
});

/**
 * Corte do corpo nos quadros detalhados (quarto, lojas): cada um tem a sua arte, gerada por
 * tools/room-clothes. '' é a arte clássica (jaqueta e calça comprida).
 */
export type BodyCut = '' | 'jshort' | 'tee' | 'teeshort' | 'tank' | 'tankshort';
const TANK_TOPS: readonly string[] = ['regata_original', 'regata_preta'];
const SHORTS: readonly string[] = ['shorts_original'];

export function bodyCut(look: Pick<CharacterLook, 'top' | 'outer' | 'bottom'>): BodyCut {
  const short = SHORTS.includes(look.bottom);
  if (look.outer !== EMPTY_PART.outer) return short ? 'jshort' : '';
  return `${TANK_TOPS.includes(look.top) ? 'tank' : 'tee'}${short ? 'short' : ''}`;
}

/**
 * Peças com desenho próprio nos quadros detalhados, empilhadas sobre o corte sem jaqueta (camadas
 * de tools/room-clothes/layers.py), de trás para a frente. Vazio = basta o corte de `bodyCut`.
 * `jacket` é a jaqueta do quadro clássico, a única camada que é recolorida.
 */
export type BodyLayer = 'cargo' | 'boots' | 'bolt' | 'jacket' | 'hoodie' | 'hoodie-preto';

export function bodyLayers(look: Pick<CharacterLook, 'top' | 'outer' | 'bottom' | 'shoes'>): BodyLayer[] {
  const layers: BodyLayer[] = [];
  if (look.bottom === 'calca_cargo') layers.push('cargo');
  if (look.shoes === 'coturno') layers.push('boots');
  if (look.top === 'camiseta_raio') layers.push('bolt');
  const hoodie = look.outer === 'moletom_cinza' ? 'hoodie' : look.outer === 'moletom_preto' ? 'hoodie-preto' : null;
  if (hoodie) layers.push(hoodie);
  // Com outra camada em jogo, a jaqueta deixa de vir pronta no quadro e entra por cima das demais.
  else if (layers.length && look.outer !== EMPTY_PART.outer) layers.push('jacket');
  return layers;
}

/** Corte de base quando há camadas: sempre sem jaqueta (ela ou o moletom entram como camada). */
export const baseCut = (look: Pick<CharacterLook, 'top' | 'outer' | 'bottom'>): BodyCut =>
  bodyCut({ ...look, outer: EMPTY_PART.outer });

export type Outfit = Pick<CharacterLook, 'top' | 'outer' | 'bottom' | 'shoes'>;

export const QUICK_LOOKS: readonly (readonly [name: string, outfit: Partial<Outfit>])[] = [
  ['Base', {}],
  ['Casual', { top: 'camiseta_branca', bottom: 'jeans_azul', shoes: 'tenis_original' }],
  ['Estampada', { top: 'camiseta_raio', bottom: 'jeans_preto', shoes: 'coturno' }],
  ['Bege', { top: 'camiseta_branca', outer: 'jaqueta_bege', bottom: 'jeans_azul', shoes: 'tenis_branco' }],
  ['Couro', { top: 'camiseta_preta', outer: 'jaqueta_couro', bottom: 'jeans_preto', shoes: 'coturno' }],
  ['Moletom', { top: 'camiseta_branca', outer: 'moletom_cinza', bottom: 'calca_cargo', shoes: 'tenis_original' }],
];

export function toCharacterConfig(look: CharacterLook, nome: string, instrumento: InstrumentId = DEFAULT_INSTRUMENT): CharacterConfig {
  // `look` vem primeiro: ao editar um personagem salvo ele traz os valores antigos de nome e instrumento,
  // que precisam ser substituídos pelos novos.
  return { ...look, versao: '0.3', nome: nome.trim().slice(0, NAME_MAX_LENGTH), instrumento, canvas: [SPRITE_SIZE, SPRITE_SIZE], pivot: SPRITE_PIVOT };
}

/** Valida um objeto desconhecido (ex.: vindo do localStorage) contra o catálogo. */
export function parseCharacterConfig(raw: unknown): CharacterConfig | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const has = (list: readonly (readonly [string, ...unknown[]])[], v: unknown): v is string =>
    typeof v === 'string' && list.some(([id]) => id === v);
  const sex = SEXES.find((s) => s === r.sex);
  if (!sex) return null;
  for (const cat of PART_CATEGORIES) if (!has(PARTS[cat], r[cat])) return null;
  if (!has(HAIR_COLORS, r.hairColor) || !has(SKINS, r.skin)) return null;
  const look = { ...baseLook(sex), mirror: r.mirror === true, hairColor: r.hairColor, skin: r.skin };
  for (const cat of PART_CATEGORIES) look[cat] = r[cat] as string;
  // Personagens salvos antes da escolha de instrumento começam com a guitarra.
  return toCharacterConfig(look, typeof r.nome === 'string' ? r.nome : '', isInstrument(r.instrumento) ? r.instrumento : DEFAULT_INSTRUMENT);
}
