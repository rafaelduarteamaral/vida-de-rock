// Renda do músico: streaming das músicas gravadas (renda passiva), bicos do dia (trabalhos rápidos que
// gastam energia) e o que a moeda especial (✦) compra. Os pacotes de ✦ com dinheiro de verdade ficam
// em PREMIUM_PACKS; o pagamento é feito pelo servidor (Stripe Checkout).
import { missionDay, trackMission } from './missions';
import { STAT_MAX, XP_GAINS, grantXp, type BarStat, type PlayerState } from './player';
import { spendEnergy } from './vitals';
import { gigWeather } from './extras';

export interface IncomeState {
  /** Até quando o streaming já foi pago (ms). */
  streamAt: number;
  /** Dia (Brasília) dos bicos feitos. */
  bicosDia: string;
  bicosFeitos: string[];
  /** Contrato de gravadora (✦): royalties e bicos rendem mais até este instante (ms). */
  boostAte: number;
}

export const initialIncome = (now = Date.now()): IncomeState => ({ streamAt: now, bicosDia: '', bicosFeitos: [], boostAte: 0 });

export function parseIncome(raw: unknown, now = Date.now()): IncomeState {
  const s = initialIncome(now);
  if (typeof raw !== 'object' || raw === null) return s;
  const r = raw as Record<string, unknown>;
  const t = (v: unknown, fb: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fb);
  s.streamAt = Math.min(now, t(r.streamAt, now));
  s.boostAte = t(r.boostAte, 0);
  s.bicosDia = typeof r.bicosDia === 'string' ? r.bicosDia.slice(0, 10) : '';
  s.bicosFeitos = Array.isArray(r.bicosFeitos) ? r.bicosFeitos.filter((x): x is string => typeof x === 'string').slice(0, 20) : [];
  return s;
}

export const boostActive = (player: PlayerState, now = Date.now()): boolean => player.renda.boostAte > now;

// ---------------------------------------------------------------- streaming

export const STREAMING = {
  /** $ por hora por música gravada, antes da fama. */
  perSongHour: 6,
  /** Cada ponto de fama soma este tanto por música por hora. */
  perFameHour: 0.25,
  /** O streaming acumula no máximo 12 h: quem passa o dia fora precisa voltar para coletar. */
  maxHours: 12,
  /** Ouvintes simulados por $ (só para o texto ficar divertido). */
  playsPerReal: 37,
} as const;

/** Quanto o streaming rende por hora agora. */
export function streamRate(player: PlayerState, now = Date.now()): number {
  // Faixas com produção profissional rendem mais (GDD 14).
  const songs = player.career.songs.reduce((a, s) => a + (s.quality === 'pro' ? 1.5 : 1), 0);
  if (!songs) return 0;
  const rate = songs * (STREAMING.perSongHour + player.stats.fama * STREAMING.perFameHour);
  return rate * (boostActive(player, now) ? 2 : 1);
}

/** Royalties acumulados desde a última coleta. */
export function pendingStream(player: PlayerState, now = Date.now()): { money: number; plays: number; full: boolean } {
  const hours = Math.max(0, (now - player.renda.streamAt) / 3_600_000);
  const capped = Math.min(STREAMING.maxHours, hours);
  const money = Math.floor(capped * streamRate(player, now));
  return { money, plays: money * STREAMING.playsPerReal, full: hours >= STREAMING.maxHours };
}

export function collectStream(player: PlayerState, now = Date.now()): number {
  const { money } = pendingStream(player, now);
  if (money <= 0) return 0;
  player.dinheiro += money;
  player.renda.streamAt = now;
  return money;
}

// ---------------------------------------------------------------- bicos do dia

export interface GigJob {
  id: string;
  name: string;
  about: string;
  energia: number;
  /** Faixa de pagamento: o valor sai sorteado dentro dela, puxado pelo atributo `skill`. */
  pay: readonly [number, number];
  skill: BarStat;
  /** Atributo mínimo para pegar o bico. */
  needs?: { stat: BarStat; value: number };
  bonus?: { stat: Exclude<BarStat, 'xp'>; value: number };
  /** Minijogo do bico: 'tempo' = acertar o tempo na faixa verde; 'sequencia' = repetir as notas. */
  game: GigGame;
  /** Dificuldade do minijogo (1 a 3): velocidade, tamanho da faixa e notas da sequência. */
  level: 1 | 2 | 3;
  /** O que fazer no minijogo (uma frase). */
  how: string;
}
export type GigGame = 'tempo' | 'sequencia';

export const GIG_JOBS: readonly GigJob[] = [
  { id: 'chapeu', name: 'Chapéu na Paulista', about: 'Abre o case na calçada e toca para quem passa. Cada dia é uma surpresa.', energia: 15, pay: [30, 260], skill: 'carisma', bonus: { stat: 'fama', value: 2 },
    game: 'tempo', level: 1, how: 'Toque no tempo: aperte quando o marcador passar na faixa verde.' },
  { id: 'aula', name: 'Aula particular', about: 'Um aluno iniciante quer aprender os primeiros acordes.', energia: 20, pay: [110, 150], skill: 'carisma', bonus: { stat: 'carisma', value: 2 },
    game: 'sequencia', level: 1, how: 'Mostre o exercício: repita as notas na mesma ordem.' },
  { id: 'jingle', name: 'Jingle de padaria', about: 'Uma padaria do bairro quer uma musiquinha para o rádio.', energia: 15, pay: [120, 200], skill: 'criatividade', needs: { stat: 'criatividade', value: 10 }, bonus: { stat: 'criatividade', value: 3 },
    game: 'sequencia', level: 2, how: 'O dono cantarolou a ideia: repita as notas na mesma ordem.' },
  { id: 'casamento', name: 'Casamento no sábado', about: 'Tocar a entrada da noiva e animar a festa até tarde.', energia: 30, pay: [220, 320], skill: 'fama', needs: { stat: 'fama', value: 20 }, bonus: { stat: 'fama', value: 3 },
    game: 'tempo', level: 3, how: 'A noiva entra no tempo da música: aperte quando o marcador passar na faixa verde.' },
  { id: 'roadie', name: 'Roadie de banda grande', about: 'Carregar caixas e afinar instrumentos no show de outra banda.', energia: 35, pay: [160, 210], skill: 'xp',
    game: 'tempo', level: 2, how: 'Afine as cordas: aperte quando o ponteiro passar na faixa verde.' },
  { id: 'trilha', name: 'Trilha de vídeo viral', about: 'Um influenciador pediu uma trilha de 30 segundos.', energia: 20, pay: [150, 380], skill: 'criatividade', needs: { stat: 'criatividade', value: 30 }, bonus: { stat: 'fama', value: 4 },
    game: 'sequencia', level: 3, how: 'Monte o tema que viralizou: repita as notas na mesma ordem.' },
];
export const GIGS_PER_DAY = 3;

/** Bicos oferecidos hoje: 3 por dia, sorteados pela data e pelo personagem. */
export function todaysGigs(player: PlayerState, now = Date.now()): GigJob[] {
  const day = missionDay(now);
  let seed = [...day].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, player.missoes.semente >>> 0);
  const pool = [...GIG_JOBS];
  const out: GigJob[] = [];
  while (out.length < GIGS_PER_DAY && pool.length) {
    seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    out.push(pool.splice(seed % pool.length, 1)[0]!);
  }
  return out;
}

const doneToday = (player: PlayerState, now: number): string[] =>
  player.renda.bicosDia === missionDay(now) ? player.renda.bicosFeitos : [];

export const gigDone = (player: PlayerState, id: string, now = Date.now()): boolean => doneToday(player, now).includes(id);

/** Desempenho mínimo no minijogo para o bico dar certo. Abaixo disso o cliente paga só uma ajuda de custo. */
export const GIG_PASS = 0.35;
/** Desempenho a partir do qual o bico também dá o bônus de atributo. */
export const GIG_BONUS_AT = 0.6;

export interface GigResult { pay: number; bonus?: GigJob['bonus']; failed?: boolean; score: number }

/** Energia que o bico gasta agora (com o efeito do clima). */
export const gigEnergy = (player: PlayerState, job: GigJob, now = Date.now()): number => Math.round(job.energia * gigWeather(player, job.id, now).energy);

/**
 * Começa o bico: confere, gasta a energia e já marca como feito hoje (quem fecha a janela no meio
 * perde o bico; não dá para tentar de novo até acertar). Devolve a mensagem de erro, ou o bico.
 */
export function startGig(player: PlayerState, id: string, now = Date.now()): string | GigJob {
  const job = todaysGigs(player, now).find((j) => j.id === id);
  if (!job) return 'Esse bico não está disponível hoje.';
  if (gigDone(player, id, now)) return 'Você já fez esse bico hoje. Amanhã tem mais.';
  if (job.needs && player.stats[job.needs.stat] < job.needs.value) return `Precisa de ${job.needs.value} de ${job.needs.stat}.`;
  // O frio cansa mais (ver gigWeather).
  const energia = gigEnergy(player, job, now);
  if (player.stats.energia < energia) return `Precisa de ${energia} de energia.`;
  if (!spendEnergy(player, energia, now)) return `Precisa de ${energia} de energia.`;
  const day = missionDay(now);
  if (player.renda.bicosDia !== day) { player.renda.bicosDia = day; player.renda.bicosFeitos = []; }
  player.renda.bicosFeitos.push(id);
  return job;
}

/**
 * Termina o bico com o desempenho do minijogo (`score`, 0 a 1). O pagamento depende sobretudo do
 * desempenho; o atributo do bico ajuda um pouco. Mal feito (abaixo de GIG_PASS) = só uma ajuda de custo.
 */
export function finishGig(player: PlayerState, job: GigJob, score: number, now = Date.now(), random: () => number = Math.random): GigResult {
  const sc = Math.max(0, Math.min(1, Number.isFinite(score) ? score : 0));
  let pay: number;
  let failed = false;
  if (sc < GIG_PASS) {
    failed = true;
    pay = Math.round(job.pay[0] * 0.3);
  } else {
    const skill = Math.min(1, player.stats[job.skill] / (job.skill === 'xp' ? 200 : STAT_MAX));
    // 75% vem do desempenho; o resto é sorte puxada pelo atributo.
    const luck = Math.max(random(), random() * (0.4 + skill));
    const f = Math.min(1, 0.75 * ((sc - GIG_PASS) / (1 - GIG_PASS)) + 0.25 * luck);
    pay = Math.round(job.pay[0] + (job.pay[1] - job.pay[0]) * f);
  }
  // Clima: chuva esvazia a rua, sol de verão enche (ver gigWeather).
  pay = Math.round(pay * gigWeather(player, job.id, now).pay);
  if (boostActive(player, now)) pay = Math.round(pay * 1.5);
  player.dinheiro += pay;
  trackMission(player, 'bico', 1, now);
  player.extras.contadores.bicos++;
  if (sc >= 0.9) player.extras.contadores.bicosOtimos++;
  const bonus = !failed && sc >= GIG_BONUS_AT ? job.bonus : undefined;
  if (bonus) player.stats[bonus.stat] = Math.min(STAT_MAX, player.stats[bonus.stat] + bonus.value);
  grantXp(player, failed ? Math.round(XP_GAINS.gig / 3) : XP_GAINS.gig);
  return { pay, ...(bonus ? { bonus } : {}), ...(failed ? { failed } : {}), score: sc };
}

/** Faz o bico de uma vez, com o desempenho dado (testes e atalhos). Devolve a mensagem de erro, ou o resultado. */
export function doGig(player: PlayerState, id: string, now = Date.now(), random: () => number = Math.random, score = 1): string | GigResult {
  const job = startGig(player, id, now);
  if (typeof job === 'string') return job;
  return finishGig(player, job, score, now, random);
}

// ---------------------------------------------------------------- moeda especial (✦)
// Pelo GDD (seção 15) a moeda especial é só cosmética: compra aparência (roupas, paredes, pisos) e
// visibilidade, nunca energia, dinheiro, fama ou bônus. Os itens exclusivos estão em PRODUCTS
// (career.ts) com preço em `especial`.

/** Pacotes de ✦ vendidos com dinheiro de verdade (centavos de real). */
export interface PremiumPack { id: string; name: string; coins: number; priceCents: number; tag?: string }
export const PREMIUM_PACKS: readonly PremiumPack[] = [
  { id: 'palheta', name: 'Punhado de palhetas', coins: 50, priceCents: 490 },
  { id: 'setlist', name: 'Setlist completo', coins: 120, priceCents: 990, tag: '+20% de ✦' },
  { id: 'turne', name: 'Turnê nacional', coins: 280, priceCents: 1990, tag: 'Mais popular' },
  { id: 'disco', name: 'Disco de ouro', coins: 750, priceCents: 4990, tag: 'Melhor valor' },
];
export const premiumPack = (id: unknown): PremiumPack | undefined => PREMIUM_PACKS.find((p) => p.id === id);
