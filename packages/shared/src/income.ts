// Renda do músico: streaming das músicas gravadas (renda passiva), bicos do dia (trabalhos rápidos que
// gastam energia) e o que a moeda especial (✦) compra. Os pacotes de ✦ com dinheiro de verdade ficam
// em PREMIUM_PACKS; o pagamento é feito pelo servidor (Stripe Checkout).
import { missionDay } from './missions';
import { STAT_MAX, type BarStat, type PlayerState } from './player';
import { addEnergy, spendEnergy } from './vitals';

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
}

export const GIG_JOBS: readonly GigJob[] = [
  { id: 'chapeu', name: 'Chapéu na Paulista', about: 'Abre o case na calçada e toca para quem passa. Cada dia é uma surpresa.', energia: 15, pay: [30, 260], skill: 'carisma', bonus: { stat: 'fama', value: 2 } },
  { id: 'aula', name: 'Aula particular', about: 'Um aluno iniciante quer aprender os primeiros acordes.', energia: 20, pay: [110, 150], skill: 'carisma', bonus: { stat: 'carisma', value: 2 } },
  { id: 'jingle', name: 'Jingle de padaria', about: 'Uma padaria do bairro quer uma musiquinha para o rádio.', energia: 15, pay: [120, 200], skill: 'criatividade', needs: { stat: 'criatividade', value: 10 }, bonus: { stat: 'criatividade', value: 3 } },
  { id: 'casamento', name: 'Casamento no sábado', about: 'Tocar a entrada da noiva e animar a festa até tarde.', energia: 30, pay: [220, 320], skill: 'fama', needs: { stat: 'fama', value: 20 }, bonus: { stat: 'fama', value: 3 } },
  { id: 'roadie', name: 'Roadie de banda grande', about: 'Carregar caixas e afinar instrumentos no show de outra banda.', energia: 35, pay: [160, 210], skill: 'xp' },
  { id: 'trilha', name: 'Trilha de vídeo viral', about: 'Um influenciador pediu uma trilha de 30 segundos.', energia: 20, pay: [150, 380], skill: 'criatividade', needs: { stat: 'criatividade', value: 30 }, bonus: { stat: 'fama', value: 4 } },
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

/** Faz o bico. Devolve a mensagem de erro, ou o pagamento. */
export function doGig(player: PlayerState, id: string, now = Date.now(), random: () => number = Math.random): string | { pay: number; bonus?: GigJob['bonus'] } {
  const job = todaysGigs(player, now).find((j) => j.id === id);
  if (!job) return 'Esse bico não está disponível hoje.';
  if (gigDone(player, id, now)) return 'Você já fez esse bico hoje. Amanhã tem mais.';
  if (job.needs && player.stats[job.needs.stat] < job.needs.value) return `Precisa de ${job.needs.value} de ${job.needs.stat}.`;
  if (player.stats.energia < job.energia) return `Precisa de ${job.energia} de energia.`;
  if (!spendEnergy(player, job.energia, now)) return `Precisa de ${job.energia} de energia.`;
  const skill = Math.min(1, player.stats[job.skill] / (job.skill === 'xp' ? 200 : STAT_MAX));
  // O sorteio puxa para cima quanto maior o atributo.
  const roll = Math.max(random(), random() * (0.4 + skill));
  let pay = Math.round(job.pay[0] + (job.pay[1] - job.pay[0]) * Math.min(1, roll));
  if (boostActive(player, now)) pay = Math.round(pay * 1.5);
  player.dinheiro += pay;
  const day = missionDay(now);
  if (player.renda.bicosDia !== day) { player.renda.bicosDia = day; player.renda.bicosFeitos = []; }
  player.renda.bicosFeitos.push(id);
  if (job.bonus) player.stats[job.bonus.stat] = Math.min(STAT_MAX, player.stats[job.bonus.stat] + job.bonus.value);
  return { pay, bonus: job.bonus };
}

// ---------------------------------------------------------------- moeda especial (✦)

export interface SpecialItem { id: 'energia' | 'cambio' | 'gravadora' | 'bicos'; name: string; about: string; cost: number }

export const SPECIAL_ITEMS: readonly SpecialItem[] = [
  { id: 'energia', name: 'Energia cheia', about: 'Enche a barra de energia na hora.', cost: 15 },
  { id: 'cambio', name: 'Câmbio · $ 400', about: 'Troca 10 ✦ por $ 400 para gastar nas lojas.', cost: 10 },
  { id: 'gravadora', name: 'Contrato de gravadora · 24 h', about: 'Streaming rende o dobro e os bicos pagam 50% a mais por 24 horas.', cost: 40 },
  { id: 'bicos', name: 'Mais bicos hoje', about: 'Libera de novo os bicos que você já fez hoje.', cost: 8 },
];

/** Usa a moeda especial. Devolve a mensagem para o jogador, ou um erro. */
export function spendSpecial(player: PlayerState, id: SpecialItem['id'], now = Date.now()): { ok: boolean; message: string } {
  const item = SPECIAL_ITEMS.find((i) => i.id === id);
  if (!item) return { ok: false, message: 'Item desconhecido.' };
  if (player.especial < item.cost) return { ok: false, message: `Faltam ${item.cost - player.especial} ✦.` };
  if (id === 'energia' && player.stats.energia >= STAT_MAX) return { ok: false, message: 'A energia já está cheia.' };
  if (id === 'bicos' && !doneToday(player, now).length) return { ok: false, message: 'Você ainda não fez nenhum bico hoje.' };
  player.especial -= item.cost;
  switch (id) {
    case 'energia': addEnergy(player, STAT_MAX); return { ok: true, message: 'Energia cheia!' };
    case 'cambio': player.dinheiro += 400; return { ok: true, message: '+$ 400 na carteira.' };
    case 'bicos': player.renda.bicosFeitos = []; return { ok: true, message: 'Bicos liberados de novo.' };
    case 'gravadora': {
      // Coleta antes, para o dobro valer só daqui para frente.
      collectStream(player, now);
      player.renda.boostAte = Math.max(now, player.renda.boostAte) + 24 * 3_600_000;
      return { ok: true, message: 'Contrato assinado: 24 h de royalties em dobro e bicos +50%.' };
    }
  }
}

/** Pacotes de ✦ vendidos com dinheiro de verdade (centavos de real). */
export interface PremiumPack { id: string; name: string; coins: number; priceCents: number; tag?: string }
export const PREMIUM_PACKS: readonly PremiumPack[] = [
  { id: 'palheta', name: 'Punhado de palhetas', coins: 50, priceCents: 490 },
  { id: 'setlist', name: 'Setlist completo', coins: 120, priceCents: 990, tag: '+20% de ✦' },
  { id: 'turne', name: 'Turnê nacional', coins: 280, priceCents: 1990, tag: 'Mais popular' },
  { id: 'disco', name: 'Disco de ouro', coins: 750, priceCents: 4990, tag: 'Melhor valor' },
];
export const premiumPack = (id: unknown): PremiumPack | undefined => PREMIUM_PACKS.find((p) => p.id === id);
