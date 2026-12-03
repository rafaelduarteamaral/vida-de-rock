// Atividades nos lugares da cidade e missões da cidade (side quests). Cada lugar tem o que fazer:
// gasta energia, rende atributos, dinheiro ou XP, e tem um tempo de espera. Cada lugar também tem
// um morador que passa missões em sequência, com história e recompensa ao entregar.
import type { PlaceKind } from './city';
import { STAT_MAX, grantXp, type BarStat, type PlayerState } from './player';
import { spendEnergy } from './vitals';

type Stat = Exclude<BarStat, 'xp' | 'energia'>;

export interface Activity {
  id: string;
  place: PlaceKind;
  name: string;
  about: string;
  energia: number;
  /** Minutos até poder repetir. */
  cooldown: number;
  xp: number;
  stats?: Partial<Record<Stat, number>>;
  money?: readonly [number, number];
  /** Bônus raro: chance e o que dá (ex.: vídeo viral). */
  lucky?: { chance: number; text: string; stats: Partial<Record<Stat, number>> };
}

export const ACTIVITIES: readonly Activity[] = [
  { id: 'treino-forca', place: 'academia', name: 'Treino de força', about: 'Supino e agachamento: mais fôlego e presença de palco.', energia: 15, cooldown: 30, xp: 10, stats: { carisma: 3 } },
  { id: 'esteira', place: 'academia', name: 'Corrida na esteira', about: 'Fone no ouvido e playlist acelerada.', energia: 10, cooldown: 20, xp: 6, stats: { carisma: 2, criatividade: 1 } },
  { id: 'manobras', place: 'skate', name: 'Treinar manobras', about: 'Ollie, kickflip e muito joelho ralado.', energia: 12, cooldown: 25, xp: 8, stats: { criatividade: 3 },
    lucky: { chance: 0.15, text: 'Alguém filmou a manobra e o vídeo viralizou!', stats: { fama: 3 } } },
  { id: 'som-na-pista', place: 'skate', name: 'Tocar som na pista', about: 'Caixa de som, case aberto e a galera em volta.', energia: 15, cooldown: 60, xp: 10, stats: { fama: 1 }, money: [30, 90] },
  { id: 'palquinho', place: 'lanchonete', name: 'Tocar no palquinho', about: 'Duas músicas entre um pastel e outro. O couvert é seu.', energia: 12, cooldown: 60, xp: 10, stats: { fama: 1 }, money: [40, 110] },
  { id: 'papo', place: 'lanchonete', name: 'Bater papo com os fregueses', about: 'Todo mundo conhece alguém que conhece um produtor.', energia: 4, cooldown: 30, xp: 4, stats: { carisma: 2 } },
  { id: 'assistir-banda', place: 'show', name: 'Assistir à banda da casa', about: 'Ver de perto como os outros seguram o público.', energia: 5, cooldown: 40, xp: 6, stats: { criatividade: 4, carisma: 1 } },
  { id: 'montar-palco', place: 'show', name: 'Ajudar a montar o palco', about: 'Cabos, caixas e retorno. Paga bem e ensina muito.', energia: 18, cooldown: 90, xp: 12, money: [60, 120] },
  { id: 'garimpar', place: 'decoracao', name: 'Garimpar ideias de decoração', about: 'Cores e texturas que dão vontade de compor.', energia: 4, cooldown: 60, xp: 4, stats: { criatividade: 3 } },
  { id: 'testar-instrumentos', place: 'instrumentos', name: 'Testar instrumentos', about: 'Aquela guitarra de vitrine que você nunca vai poder pagar.', energia: 6, cooldown: 30, xp: 6, stats: { criatividade: 2 } },
  { id: 'ensaio-fotos', place: 'roupas', name: 'Sessão de fotos no provador', about: 'Fotos novas para a capa do próximo single.', energia: 6, cooldown: 60, xp: 5, stats: { carisma: 3, fama: 1 } },
  { id: 'networking', place: 'agencia', name: 'Fazer networking', about: 'Cartões de visita trocados na sala de espera.', energia: 8, cooldown: 60, xp: 8, stats: { fama: 2, carisma: 1 } },
  { id: 'ouvir-gravacoes', place: 'estudio', name: 'Ouvir gravações de outros artistas', about: 'O produtor deixa você escutar as mixagens.', energia: 4, cooldown: 45, xp: 5, stats: { criatividade: 3 } },
  { id: 'test-drive', place: 'veiculos', name: 'Test drive no quarteirão', about: 'Vidro aberto e som alto.', energia: 5, cooldown: 60, xp: 6, stats: { carisma: 1 } },
  { id: 'pedalar', place: 'bicicletas', name: 'Pedalar pelo bairro', about: 'Ideias novas aparecem no meio da subida.', energia: 10, cooldown: 30, xp: 6, stats: { carisma: 1, criatividade: 2 } },
  { id: 'brincar-pets', place: 'pets', name: 'Brincar com os bichinhos', about: 'Ninguém sai de um pet shop de mau humor.', energia: 5, cooldown: 30, xp: 4, stats: { carisma: 2, criatividade: 1 } },
];
export const activityById = (id: string): Activity | undefined => ACTIVITIES.find((a) => a.id === id);
export const activitiesAt = (place: PlaceKind): Activity[] => ACTIVITIES.filter((a) => a.place === place);

export interface SideQuest {
  id: string;
  place: PlaceKind;
  giver: string;
  title: string;
  story: string;
  /** Atividades e quantas vezes fazer. */
  needs: Readonly<Record<string, number>>;
  reward: { dinheiro?: number; xp: number; stats?: Partial<Record<Stat, number>> };
  /** Missão anterior do mesmo morador. */
  after?: string;
  minLevel?: number;
}

export const SIDE_QUESTS: readonly SideQuest[] = [
  { id: 'rafa-1', place: 'academia', giver: 'Personal Rafa', title: 'Primeiro treino', story: '"Músico que aguenta duas horas de show treina perna. Bora começar?"', needs: { 'treino-forca': 1 }, reward: { dinheiro: 60, xp: 30 } },
  { id: 'rafa-2', place: 'academia', giver: 'Personal Rafa', title: 'Fôlego de palco', story: '"Agora é constância: três treinos e três corridas e eu te dou um desconto na mensalidade."', needs: { 'treino-forca': 3, esteira: 3 }, reward: { dinheiro: 200, xp: 120, stats: { carisma: 5 } }, after: 'rafa-1' },
  { id: 'tuca-1', place: 'skate', giver: 'Tuca, o skatista', title: 'Primeira manobra', story: '"Cai, levanta, cai de novo. Treina duas vezes comigo."', needs: { manobras: 2 }, reward: { dinheiro: 80, xp: 40 } },
  { id: 'tuca-2', place: 'skate', giver: 'Tuca, o skatista', title: 'Som na rampa', story: '"A pista tá sem trilha sonora. Toca aqui três vezes e eu chamo a galera."', needs: { 'som-na-pista': 3 }, reward: { dinheiro: 250, xp: 150, stats: { fama: 4 } }, after: 'tuca-1' },
  { id: 'jorge-1', place: 'lanchonete', giver: 'Seu Jorge do balcão', title: 'Couvert artístico', story: '"Movimento fraco à tarde. Toca duas vezes no palquinho que o pastel é por minha conta."', needs: { palquinho: 2 }, reward: { dinheiro: 120, xp: 60 } },
  { id: 'jorge-2', place: 'lanchonete', giver: 'Seu Jorge do balcão', title: 'Freguês fiel', story: '"O povo gostou de você. Conversa com a freguesia e toca mais um pouco."', needs: { papo: 5, palquinho: 3 }, reward: { dinheiro: 300, xp: 160, stats: { carisma: 4 } }, after: 'jorge-1' },
  { id: 'bia-1', place: 'show', giver: 'Produtora Bia', title: 'Ajuda de palco', story: '"Me falta braço hoje. Ajuda a montar o palco duas vezes?"', needs: { 'montar-palco': 2 }, reward: { dinheiro: 150, xp: 70 } },
  { id: 'bia-2', place: 'show', giver: 'Produtora Bia', title: 'Olho de artista', story: '"Antes de subir no palco, aprenda com quem já está nele. Assista três shows da casa."', needs: { 'assistir-banda': 3 }, reward: { xp: 100, stats: { criatividade: 8 } }, after: 'bia-1' },
  { id: 'marina-1', place: 'agencia', giver: 'Marina (agente)', title: 'Cartão de visitas', story: '"Ninguém contrata quem não conhece. Faça networking três vezes."', needs: { networking: 3 }, reward: { xp: 90, stats: { fama: 4 } } },
  { id: 'nando-1', place: 'instrumentos', giver: 'Luthier Nando', title: 'Ouvido afinado', story: '"Teste quatro instrumentos e me diz qual soa melhor. Ouvido se treina."', needs: { 'testar-instrumentos': 4 }, reward: { dinheiro: 100, xp: 80 } },
  { id: 'kim-1', place: 'roupas', giver: 'Estilista Kim', title: 'Visual de palco', story: '"Três sessões de fotos e a gente acha o seu estilo."', needs: { 'ensaio-fotos': 3 }, reward: { xp: 80, stats: { carisma: 5 } } },
  { id: 'lurdes-1', place: 'decoracao', giver: 'Dona Lurdes', title: 'Quarto inspirador', story: '"Um quarto bonito dá música bonita. Venha garimpar ideias três vezes."', needs: { garimpar: 3 }, reward: { xp: 60, stats: { criatividade: 6 } } },
  { id: 'teco-1', place: 'estudio', giver: 'Produtor Teco', title: 'Referências', story: '"Antes de gravar, escute. Três sessões de audição comigo."', needs: { 'ouvir-gravacoes': 3 }, reward: { xp: 70, stats: { criatividade: 6 } } },
  { id: 'paulo-1', place: 'veiculos', giver: 'Vendedor Paulo', title: 'Volante solto', story: '"Faz dois test drives. Quem sabe você não leva um hoje?"', needs: { 'test-drive': 2 }, reward: { dinheiro: 80, xp: 50 } },
  { id: 'lara-1', place: 'bicicletas', giver: 'Ciclista Lara', title: 'Rota do bairro', story: '"Pedala três vezes comigo e eu te mostro os atalhos da cidade."', needs: { pedalar: 3 }, reward: { dinheiro: 90, xp: 60 } },
  { id: 'duda-1', place: 'pets', giver: 'Veterinária Duda', title: 'Amigo dos bichos', story: '"Os filhotes precisam de carinho. Brinque com eles três vezes."', needs: { 'brincar-pets': 3 }, reward: { xp: 60, stats: { carisma: 4 } } },
];
export const questsAt = (place: PlaceKind): SideQuest[] => SIDE_QUESTS.filter((q) => q.place === place);

/** Estado das atividades e missões da cidade no progresso do personagem. */
export interface PlaceActivityState {
  /** Última vez (ms) em que cada atividade foi feita. */
  ultimo: Record<string, number>;
  /** Progresso de cada missão (atividade → vezes) e as já entregues. */
  progresso: Record<string, Record<string, number>>;
  entregues: string[];
}
export const initialPlaceActivityState = (): PlaceActivityState => ({ ultimo: {}, progresso: {}, entregues: [] });
export function parsePlaceActivityState(raw: unknown): PlaceActivityState {
  const s = initialPlaceActivityState();
  if (typeof raw !== 'object' || raw === null) return s;
  const r = raw as Record<string, unknown>;
  const nums = (o: unknown): Record<string, number> => Object.fromEntries(Object.entries(typeof o === 'object' && o ? o : {})
    .filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v >= 0) as [string, number][]);
  s.ultimo = nums(r.ultimo);
  if (typeof r.progresso === 'object' && r.progresso) for (const [q, v] of Object.entries(r.progresso)) if (SIDE_QUESTS.some((x) => x.id === q)) s.progresso[q] = nums(v);
  s.entregues = Array.isArray(r.entregues) ? r.entregues.filter((x): x is string => typeof x === 'string' && SIDE_QUESTS.some((q) => q.id === x)) : [];
  return s;
}

export type QuestStatus = 'locked' | 'active' | 'ready' | 'done';
export function questStatus(player: PlayerState, q: SideQuest): QuestStatus {
  const c = player.cidade;
  if (c.entregues.includes(q.id)) return 'done';
  if ((q.after && !c.entregues.includes(q.after)) || player.nivel < (q.minLevel ?? 1)) return 'locked';
  const prog = c.progresso[q.id] ?? {};
  return Object.entries(q.needs).every(([a, n]) => (prog[a] ?? 0) >= n) ? 'ready' : 'active';
}

/** Minutos até poder repetir a atividade (0 = já pode). */
export function activityWait(player: PlayerState, a: Activity, now = Date.now()): number {
  const last = player.cidade.ultimo[a.id];
  return last === undefined ? 0 : Math.max(0, Math.ceil((last + a.cooldown * 60_000 - now) / 60_000));
}

const addStats = (player: PlayerState, stats: Partial<Record<Stat, number>> | undefined): void => {
  for (const [k, v] of Object.entries(stats ?? {}) as [Stat, number][]) player.stats[k] = Math.min(STAT_MAX, player.stats[k] + v);
};

export interface ActivityResult { money: number; lucky?: string; quests: SideQuest[] }

/** Faz a atividade: confere espera e energia, aplica as recompensas e conta nas missões ativas. */
export function doActivity(player: PlayerState, id: string, now = Date.now(), random: () => number = Math.random): ActivityResult | string {
  const a = activityById(id);
  if (!a) return 'Atividade desconhecida.';
  const wait = activityWait(player, a, now);
  if (wait > 0) return `Dá para fazer de novo em ${wait} min.`;
  if (player.stats.energia < a.energia || !spendEnergy(player, a.energia, now)) return `Precisa de ${a.energia} de energia.`;
  player.cidade.ultimo[a.id] = now;
  addStats(player, a.stats);
  const money = a.money ? Math.round(a.money[0] + (a.money[1] - a.money[0]) * random()) : 0;
  player.dinheiro += money;
  let lucky: string | undefined;
  if (a.lucky && random() < a.lucky.chance) { addStats(player, a.lucky.stats); lucky = a.lucky.text; }
  grantXp(player, a.xp);
  // Conta nas missões da cidade que estão valendo e precisam desta atividade.
  const ready: SideQuest[] = [];
  for (const q of SIDE_QUESTS) {
    if (!(a.id in q.needs) || questStatus(player, q) !== 'active') continue;
    const prog = (player.cidade.progresso[q.id] ??= {});
    prog[a.id] = Math.min(q.needs[a.id]!, (prog[a.id] ?? 0) + 1);
    if (questStatus(player, q) === 'ready') ready.push(q);
  }
  return { money, lucky, quests: ready };
}

/** Entrega a missão pronta e paga a recompensa. Devolve a mensagem de erro, ou null. */
export function claimQuest(player: PlayerState, id: string): string | null {
  const q = SIDE_QUESTS.find((x) => x.id === id);
  if (!q) return 'Missão desconhecida.';
  const st = questStatus(player, q);
  if (st === 'done') return 'Você já entregou essa missão.';
  if (st !== 'ready') return 'A missão ainda não está completa.';
  player.cidade.entregues.push(q.id);
  delete player.cidade.progresso[q.id];
  player.dinheiro += q.reward.dinheiro ?? 0;
  addStats(player, q.reward.stats);
  grantXp(player, q.reward.xp);
  return null;
}

/** Texto curto da recompensa. */
export function rewardText(r: { dinheiro?: number; xp: number; stats?: Partial<Record<Stat, number>>; money?: readonly [number, number] }): string {
  const parts: string[] = [];
  if (r.money) parts.push(`$ ${r.money[0]}–${r.money[1]}`);
  if (r.dinheiro) parts.push(`$ ${r.dinheiro}`);
  parts.push(`${r.xp} XP`);
  for (const [k, v] of Object.entries(r.stats ?? {})) parts.push(`+${v} ${k}`);
  return parts.join(' · ');
}
