// Pets do jogador: bichos brasileiros comprados no pet shop, a comida deles e os móveis de pet.
// Ninguém começa com pet. Cada bicho tem saciedade e humor, que caem com o tempo real e sobem com
// comida e carinho. Tudo fica salvo no progresso do jogador (PlayerState.pets).

export const PET_KINDS = ['caramelo', 'gato', 'papagaio', 'arara', 'tucano', 'capivara', 'mico', 'jabuti'] as const;
export type PetKind = (typeof PET_KINDS)[number];
export const FOOD_IDS = ['racao', 'sementes', 'frutas', 'verduras', 'petisco', 'pate'] as const;
export type FoodId = (typeof FOOD_IDS)[number];
export const PET_ITEM_IDS = ['caminha', 'comedouro', 'arranhador', 'poleiro', 'casinha', 'brinquedos'] as const;
export type PetItemId = (typeof PET_ITEM_IDS)[number];

export interface PetDef {
  id: PetKind;
  /** Nome da espécie, como aparece na loja. */
  species: string;
  /** Nome que o bicho recebe ao ser comprado (o jogador pode trocar). */
  defaultName: string;
  price: number;
  about: string;
  /** O que ele come. Petisco todo mundo aceita. */
  diet: readonly FoodId[];
  /** Velocidade andando pelo quarto, em pixels do cenário por segundo. */
  speed: number;
  /** Ave: fica no poleiro quando há um no quarto. */
  bird?: boolean;
}

export const PETS: readonly PetDef[] = [
  { id: 'caramelo', species: 'Vira-lata caramelo', defaultName: 'Caramelo', price: 180, speed: 120, diet: ['racao', 'pate', 'petisco'],
    about: 'O cachorro mais querido do Brasil. Companheiro de qualquer ensaio.' },
  { id: 'gato', species: 'Gato frajola', defaultName: 'Frajola', price: 160, speed: 105, diet: ['racao', 'pate', 'petisco'],
    about: 'Preto e branco, dono da casa. Dorme em cima do amplificador se deixar.' },
  { id: 'jabuti', species: 'Jabuti-piranga', defaultName: 'Jabu', price: 220, speed: 28, diet: ['verduras', 'frutas', 'petisco'],
    about: 'Devagar e sempre. Adora uma folha fresca e um pedaço de mamão.' },
  { id: 'papagaio', species: 'Papagaio-verdadeiro', defaultName: 'Louro', price: 420, speed: 60, bird: true, diet: ['sementes', 'frutas', 'petisco'],
    about: 'Verde, de cara amarela e falador: logo aprende o refrão das suas músicas.' },
  { id: 'mico', species: 'Mico-leão-dourado', defaultName: 'Dourado', price: 650, speed: 140, diet: ['frutas', 'petisco'],
    about: 'Pequeno, dourado e agitado, direto da Mata Atlântica.' },
  { id: 'tucano', species: 'Tucano-toco', defaultName: 'Tuco', price: 700, speed: 60, bird: true, diet: ['frutas', 'petisco'],
    about: 'Bico laranja enorme e apetite maior ainda por fruta.' },
  { id: 'capivara', species: 'Capivara', defaultName: 'Capi', price: 850, speed: 70, diet: ['verduras', 'frutas', 'petisco'],
    about: 'A calma em pessoa. Faz amizade com todos os outros bichos.' },
  { id: 'arara', species: 'Arara-azul', defaultName: 'Azulão', price: 1200, speed: 60, bird: true, diet: ['sementes', 'frutas', 'petisco'],
    about: 'Azul-cobalto do Pantanal, a maior e mais rara do pet shop.' },
];

export interface FoodDef { id: FoodId; name: string; price: number; about: string; /** Quanto mata a fome (0–100). */ feeds: number; /** Quanto melhora o humor. */ joy: number }

export const PET_FOODS: readonly FoodDef[] = [
  { id: 'racao', name: 'Ração', price: 12, feeds: 45, joy: 4, about: 'Para cachorro e gato.' },
  { id: 'pate', name: 'Patê de peixe', price: 20, feeds: 40, joy: 12, about: 'Cachorro e gato adoram.' },
  { id: 'sementes', name: 'Mix de sementes', price: 10, feeds: 45, joy: 4, about: 'Para papagaio e arara.' },
  { id: 'frutas', name: 'Frutas do Brasil', price: 16, feeds: 40, joy: 8, about: 'Banana, manga, mamão e açaí: para aves, mico, capivara e jabuti.' },
  { id: 'verduras', name: 'Verduras e capim', price: 8, feeds: 45, joy: 4, about: 'Para capivara e jabuti.' },
  { id: 'petisco', name: 'Petisco', price: 25, feeds: 15, joy: 25, about: 'Um agrado que todo bicho aceita.' },
];

export interface PetItemDef {
  id: PetItemId;
  name: string;
  price: number;
  about: string;
  /** Lugar em que a peça aparece no quarto quando é comprada (X do canto esquerdo). */
  homeX: number;
}

export const PET_ITEMS: readonly PetItemDef[] = [
  { id: 'comedouro', name: 'Comedouro', price: 45, homeX: 960, about: 'Potes de comida e água. O bicho vai até ele para comer.' },
  { id: 'brinquedos', name: 'Cesto de brinquedos', price: 60, homeX: 250, about: 'Bola, corda e osso de borracha: o humor cai mais devagar.' },
  { id: 'caminha', name: 'Caminha', price: 90, homeX: 420, about: 'Almofada macia. O bicho dorme nela em vez de dormir no chão.' },
  { id: 'poleiro', name: 'Poleiro', price: 120, homeX: 1290, about: 'Papagaio, arara e tucano ficam empoleirados nele.' },
  { id: 'arranhador', name: 'Arranhador', price: 140, homeX: 130, about: 'Torre de corda para o gato afiar as unhas.' },
  { id: 'casinha', name: 'Casinha de cachorro', price: 260, homeX: 560, about: 'Telhado vermelho e porta em arco. O caramelo dorme na entrada.' },
];

export const petDef = (id: PetKind): PetDef => PETS.find((p) => p.id === id)!;
export const foodDef = (id: FoodId): FoodDef => PET_FOODS.find((f) => f.id === id)!;
export const petItemDef = (id: PetItemId): PetItemDef => PET_ITEMS.find((i) => i.id === id)!;

export interface OwnedPet {
  kind: PetKind;
  name: string;
  /** Saciedade (0 = faminto, 100 = cheio) e humor (0–100) no instante `at`. */
  fome: number;
  humor: number;
  /** Quando os dois valores acima foram medidos (ms). */
  at: number;
  /** Último carinho (ms), para o carinho não valer a cada clique. */
  carinho: number;
}

export interface PlacedPetItem { id: PetItemId; x: number }

export interface PetState {
  /** Um bicho de cada espécie, no máximo. */
  owned: OwnedPet[];
  /** Estoque de comida. */
  food: Record<FoodId, number>;
  /** Móveis de pet comprados e onde estão no quarto. */
  items: PlacedPetItem[];
}

export const PET_NAME_MAX = 16;
/** A saciedade vai de 100 a 0 em 6 horas; o humor, em 10 horas (16 com brinquedos no quarto). */
const HUNGER_PER_MS = 100 / (6 * 3_600_000);
const MOOD_PER_MS = 100 / (10 * 3_600_000);
/** Intervalo entre um carinho e outro que conta. */
export const PET_CUDDLE_MS = 60_000;
/** Limites do quarto para os móveis de pet. */
export const PET_ITEM_RANGE = { minX: 60, maxX: 1500, step: 24 } as const;

export const initialPets = (): PetState => ({
  owned: [], items: [],
  food: Object.fromEntries(FOOD_IDS.map((id) => [id, 0])) as Record<FoodId, number>,
});

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
const hasToys = (state: PetState): boolean => state.items.some((i) => i.id === 'brinquedos');

/** Saciedade e humor do bicho agora, descontado o tempo que passou. Com fome, o humor cai duas vezes mais rápido. */
export function petStatus(state: PetState, pet: OwnedPet, now: number): { fome: number; humor: number } {
  const dt = Math.max(0, now - pet.at);
  const fome = clamp(pet.fome - dt * HUNGER_PER_MS, 0, 100);
  const mood = MOOD_PER_MS * (hasToys(state) ? 0.6 : 1) * (fome <= 0 ? 2 : 1);
  return { fome, humor: clamp(pet.humor - dt * mood, 0, 100) };
}

/** Fixa os valores de agora no bicho, antes de mexer neles. */
function settle(state: PetState, pet: OwnedPet, now: number): void {
  Object.assign(pet, petStatus(state, pet, now), { at: now });
}

export const ownsPet = (state: PetState, kind: PetKind): boolean => state.owned.some((p) => p.kind === kind);

/** Bicho novo chega em casa alimentado e contente. */
export function adoptPet(state: PetState, kind: PetKind, now: number): OwnedPet | null {
  if (ownsPet(state, kind)) return null;
  const pet: OwnedPet = { kind, name: petDef(kind).defaultName, fome: 80, humor: 80, at: now, carinho: 0 };
  state.owned.push(pet);
  return pet;
}

export const canEat = (kind: PetKind, food: FoodId): boolean => petDef(kind).diet.includes(food);

/** Dá uma porção da comida ao bicho. Devolve false se ele não come isso, não há estoque ou já está cheio. */
export function feedPet(state: PetState, pet: OwnedPet, food: FoodId, now: number): boolean {
  if (!canEat(pet.kind, food) || state.food[food] < 1) return false;
  settle(state, pet, now);
  if (pet.fome >= 95) return false;
  const def = foodDef(food);
  state.food[food] -= 1;
  pet.fome = clamp(pet.fome + def.feeds, 0, 100);
  pet.humor = clamp(pet.humor + def.joy, 0, 100);
  return true;
}

/** Carinho: melhora o humor, uma vez por minuto. */
export function cuddlePet(state: PetState, pet: OwnedPet, now: number): boolean {
  if (now - pet.carinho < PET_CUDDLE_MS) return false;
  settle(state, pet, now);
  pet.humor = clamp(pet.humor + 12, 0, 100);
  pet.carinho = now;
  return true;
}

export const cleanPetName = (raw: unknown, fallback: string): string => {
  const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, PET_NAME_MAX) : '';
  return name || fallback;
};

/** Valida os pets salvos; o que for desconhecido ou inválido sai. */
export function parsePets(raw: unknown): PetState {
  const state = initialPets();
  if (typeof raw !== 'object' || raw === null) return state;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, fallback: number, max: number): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(max, v) : fallback;
  for (const entry of Array.isArray(r.owned) ? r.owned : []) {
    const p = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>;
    const kind = PET_KINDS.find((k) => k === p.kind);
    if (!kind || ownsPet(state, kind)) continue;
    state.owned.push({
      kind, name: cleanPetName(p.name, petDef(kind).defaultName),
      fome: num(p.fome, 50, 100), humor: num(p.humor, 50, 100),
      at: num(p.at, 0, Number.MAX_SAFE_INTEGER), carinho: num(p.carinho, 0, Number.MAX_SAFE_INTEGER),
    });
  }
  const food = (typeof r.food === 'object' && r.food !== null ? r.food : {}) as Record<string, unknown>;
  for (const id of FOOD_IDS) state.food[id] = Math.floor(num(food[id], 0, 99));
  for (const entry of Array.isArray(r.items) ? r.items : []) {
    const p = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>;
    const id = PET_ITEM_IDS.find((k) => k === p.id);
    if (!id || state.items.some((i) => i.id === id)) continue;
    state.items.push({ id, x: Math.round(clamp(num(p.x, petItemDef(id).homeX, PET_ITEM_RANGE.maxX), PET_ITEM_RANGE.minX, PET_ITEM_RANGE.maxX)) });
  }
  return state;
}
