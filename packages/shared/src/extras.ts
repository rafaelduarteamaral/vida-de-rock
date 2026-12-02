// Motivos para voltar e marcos da carreira: prêmio diário com sequência de dias, conquistas e o efeito
// do clima nos bicos (o clima deixa de ser só visual).
import { missionDay } from './missions';
import type { PlayerState } from './player';
import { weatherAt, type Season, type Weather } from './weather';

// ---------------------------------------------------------------- estado

export interface ExtrasState {
  /** Prêmio diário: último dia resgatado, sequência atual e a melhor. */
  diario: { dia: string; seq: number; melhor: number };
  /** Conquistas desbloqueadas (id → instante). */
  conquistas: Record<string, number>;
  /** Na primeira conferência as conquistas antigas entram sem prêmio (já foram jogadas antes). */
  iniciado: boolean;
  /** Contadores que o resto do progresso não guarda. */
  contadores: { bicos: number; bicosOtimos: number; showsFeitos: number; showsVistos: number };
}

export const initialExtras = (): ExtrasState => ({
  diario: { dia: '', seq: 0, melhor: 0 },
  conquistas: {},
  iniciado: false,
  contadores: { bicos: 0, bicosOtimos: 0, showsFeitos: 0, showsVistos: 0 },
});

export function parseExtras(raw: unknown): ExtrasState {
  const s = initialExtras();
  if (typeof raw !== 'object' || raw === null) return s;
  const r = raw as Record<string, unknown>;
  const n = (v: unknown, max = 1e9): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(max, Math.floor(v)) : 0);
  const d = (typeof r.diario === 'object' && r.diario !== null ? r.diario : {}) as Record<string, unknown>;
  s.diario = { dia: typeof d.dia === 'string' ? d.dia.slice(0, 10) : '', seq: n(d.seq, 10_000), melhor: n(d.melhor, 10_000) };
  if (typeof r.conquistas === 'object' && r.conquistas !== null) {
    for (const [k, v] of Object.entries(r.conquistas as Record<string, unknown>)) if (ACHIEVEMENTS.some((a) => a.id === k)) s.conquistas[k] = n(v, 1e15);
  }
  s.iniciado = r.iniciado === true;
  const c = (typeof r.contadores === 'object' && r.contadores !== null ? r.contadores : {}) as Record<string, unknown>;
  s.contadores = { bicos: n(c.bicos), bicosOtimos: n(c.bicosOtimos), showsFeitos: n(c.showsFeitos), showsVistos: n(c.showsVistos) };
  return s;
}

// ---------------------------------------------------------------- prêmio diário

/** Prêmio de cada dia da sequência (repete a cada 7). O 7º dia dá ✦. */
export const DAILY_REWARDS: readonly { dinheiro: number; xp: number; especial?: number }[] = [
  { dinheiro: 100, xp: 20 }, { dinheiro: 150, xp: 25 }, { dinheiro: 200, xp: 30 }, { dinheiro: 250, xp: 35 },
  { dinheiro: 300, xp: 40 }, { dinheiro: 400, xp: 50 }, { dinheiro: 600, xp: 80, especial: 3 },
];

const prevDay = (day: string): string => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
};

/** Situação do prêmio de hoje: se já foi resgatado e qual dia da sequência seria. */
export function dailyStatus(player: PlayerState, now = Date.now()): { claimed: boolean; seq: number; index: number } {
  const day = missionDay(now);
  const d = player.extras.diario;
  if (d.dia === day) return { claimed: true, seq: d.seq, index: (d.seq - 1) % 7 };
  const seq = d.dia === prevDay(day) ? d.seq + 1 : 1;
  return { claimed: false, seq, index: (seq - 1) % 7 };
}

/** Resgata o prêmio do dia. Devolve o erro ou o prêmio. Perder um dia volta a sequência para 1. */
export function claimDaily(player: PlayerState, now = Date.now(), grant: (p: PlayerState, xp: number) => void): string | { seq: number; reward: (typeof DAILY_REWARDS)[number] } {
  const st = dailyStatus(player, now);
  if (st.claimed) return 'Você já pegou o prêmio de hoje. Volte amanhã!';
  const reward = DAILY_REWARDS[st.index]!;
  player.dinheiro += reward.dinheiro;
  if (reward.especial) player.especial += reward.especial;
  grant(player, reward.xp);
  player.extras.diario = { dia: missionDay(now), seq: st.seq, melhor: Math.max(player.extras.diario.melhor, st.seq) };
  return { seq: st.seq, reward };
}

// ---------------------------------------------------------------- conquistas

export interface Achievement {
  id: string;
  name: string;
  about: string;
  icon: string;
  reward: { dinheiro?: number; especial?: number };
  /** Progresso atual e meta (para a barra no perfil). */
  progress: (p: PlayerState) => [number, number];
}

const has = (p: PlayerState, ids: string[]): number => ids.filter((id) => p.career.owned.includes(id)).length;

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: 'primeiros-passos', name: 'Primeiros passos', about: 'Termine o tutorial.', icon: '👣', reward: { dinheiro: 50 }, progress: (p) => [p.tutorial.fim ? 1 : 0, 1] },
  { id: 'nivel-5', name: 'Subindo no palco', about: 'Chegue ao nível 5.', icon: '⭐', reward: { dinheiro: 200 }, progress: (p) => [p.nivel, 5] },
  { id: 'nivel-10', name: 'Artista de verdade', about: 'Chegue ao nível 10.', icon: '🌟', reward: { dinheiro: 500, especial: 3 }, progress: (p) => [p.nivel, 10] },
  { id: 'nivel-20', name: 'Lenda da cidade', about: 'Chegue ao nível 20.', icon: '👑', reward: { dinheiro: 1500, especial: 5 }, progress: (p) => [p.nivel, 20] },
  { id: 'primeira-musica', name: 'Primeira composição', about: 'Crie ou grave sua primeira música.', icon: '🎵', reward: { dinheiro: 80 }, progress: (p) => [p.career.songs.length, 1] },
  { id: 'compositor', name: 'Compositor', about: 'Tenha 10 músicas na biblioteca.', icon: '📀', reward: { dinheiro: 300 }, progress: (p) => [p.career.songs.length, 10] },
  { id: 'producao-pro', name: 'Som de estúdio', about: 'Faça uma produção profissional.', icon: '🎚', reward: { dinheiro: 150 }, progress: (p) => [p.career.songs.some((s) => s.quality === 'pro') ? 1 : 0, 1] },
  { id: 'fama-50', name: 'Conhecido no bairro', about: 'Chegue a 50 de fama.', icon: '📣', reward: { dinheiro: 250 }, progress: (p) => [Math.floor(p.stats.fama), 50] },
  { id: 'fama-90', name: 'Todo mundo conhece', about: 'Chegue a 90 de fama.', icon: '🔥', reward: { dinheiro: 600, especial: 3 }, progress: (p) => [Math.floor(p.stats.fama), 90] },
  { id: 'bicos-10', name: 'Faz-tudo', about: 'Faça 10 bicos.', icon: '💼', reward: { dinheiro: 150 }, progress: (p) => [p.extras.contadores.bicos, 10] },
  { id: 'bicos-50', name: 'Trabalhador da música', about: 'Faça 50 bicos.', icon: '🧰', reward: { dinheiro: 500 }, progress: (p) => [p.extras.contadores.bicos, 50] },
  { id: 'bico-perfeito', name: 'Mandou bem', about: 'Faça um bico com 90% ou mais.', icon: '🎯', reward: { dinheiro: 100 }, progress: (p) => [p.extras.contadores.bicosOtimos, 1] },
  { id: 'primeiro-show', name: 'Estreia', about: 'Faça seu primeiro show.', icon: '🎤', reward: { dinheiro: 150 }, progress: (p) => [Math.max(p.career.gigs.length ? 1 : 0, p.extras.contadores.showsFeitos), 1] },
  { id: 'showman', name: 'Showman', about: 'Faça 10 shows.', icon: '🎸', reward: { dinheiro: 600, especial: 2 }, progress: (p) => [p.extras.contadores.showsFeitos, 10] },
  { id: 'plateia', name: 'Fã de carteirinha', about: 'Assista a 5 shows de outros jogadores.', icon: '🎟', reward: { dinheiro: 200 }, progress: (p) => [p.extras.contadores.showsVistos, 5] },
  { id: 'pet', name: 'Melhor amigo', about: 'Adote um bicho de estimação.', icon: '🐾', reward: { dinheiro: 100 }, progress: (p) => [p.pets.owned.length, 1] },
  { id: 'cidade-5', name: 'Amigo da cidade', about: 'Entregue 5 missões da cidade.', icon: '🏙', reward: { dinheiro: 300 }, progress: (p) => [p.cidade.entregues.length, 5] },
  { id: 'virtuoso', name: 'Virtuoso', about: 'Chegue à afinidade 5 em um instrumento.', icon: '🎼', reward: { dinheiro: 400, especial: 2 }, progress: (p) => [Math.max(...Object.values(p.afinidade).map((a) => a.nivel)), 5] },
  { id: 'fiel-7', name: 'Uma semana seguida', about: 'Pegue o prêmio diário 7 dias seguidos.', icon: '📅', reward: { dinheiro: 300 }, progress: (p) => [p.extras.diario.melhor, 7] },
  { id: 'fiel-30', name: 'Inseparável', about: 'Pegue o prêmio diário 30 dias seguidos.', icon: '🏅', reward: { dinheiro: 1000, especial: 5 }, progress: (p) => [p.extras.diario.melhor, 30] },
  { id: 'preparado', name: 'Preparado para tudo', about: 'Tenha guarda-chuva e casaco de inverno.', icon: '☂', reward: { dinheiro: 80 }, progress: (p) => [has(p, [UMBRELLA_ID, COAT_ID]), 2] },
];

export interface UnlockedAchievement { def: Achievement; rewarded: boolean }

/**
 * Confere as conquistas e marca as novas, pagando o prêmio. Na primeira conferência de um progresso
 * antigo, o que já estava feito entra sem prêmio. Devolve as que acabaram de entrar.
 */
export function checkAchievements(player: PlayerState, now = Date.now()): UnlockedAchievement[] {
  const fresh: UnlockedAchievement[] = [];
  const first = !player.extras.iniciado;
  for (const a of ACHIEVEMENTS) {
    if (player.extras.conquistas[a.id]) continue;
    const [have, need] = a.progress(player);
    if (have < need) continue;
    player.extras.conquistas[a.id] = now;
    if (!first) {
      player.dinheiro += a.reward.dinheiro ?? 0;
      player.especial += a.reward.especial ?? 0;
    }
    fresh.push({ def: a, rewarded: !first });
  }
  player.extras.iniciado = true;
  return fresh;
}

// ---------------------------------------------------------------- clima nos bicos

export const UMBRELLA_ID = 'guarda-chuva-preto';
export const COAT_ID = 'casaco-la';

export interface GigWeather {
  /** Multiplicador do pagamento. */
  pay: number;
  /** Multiplicador da energia gasta. */
  energy: number;
  /** Explicação curta (vazia quando o clima não muda nada). */
  note: string;
}

/** Efeito do clima de agora num bico (o chapéu na rua sofre com chuva; o frio cansa mais). */
export function gigWeather(player: PlayerState, jobId: string, now = Date.now(), w: { weather: Weather; season: Season } = weatherAt(now)): GigWeather {
  const umbrella = player.career.owned.includes(UMBRELLA_ID);
  const coat = player.career.owned.includes(COAT_ID);
  let pay = 1, energy = 1;
  const notes: string[] = [];
  const outdoor = jobId === 'chapeu';
  if (outdoor && (w.weather === 'chuva' || w.weather === 'tempestade')) {
    if (umbrella) { pay = 0.9; notes.push('Chuva: o guarda-chuva salvou o show na rua'); }
    else { pay = w.weather === 'tempestade' ? 0.35 : 0.5; notes.push(`${w.weather === 'tempestade' ? 'Tempestade' : 'Chuva'}: pouca gente na rua (um guarda-chuva ajuda)`); }
  } else if (outdoor && w.weather === 'vento') { pay = 0.8; notes.push('Ventania: as notas voam do case'); }
  else if (outdoor && w.weather === 'sol' && w.season === 'verão') { pay = 1.25; notes.push('Sol de verão: a Paulista está cheia'); }
  if (jobId === 'aula' && (w.weather === 'chuva' || w.weather === 'tempestade')) { pay = 1.2; notes.push('Chuva: o aluno quer aula extra em casa'); }
  if (w.weather === 'neve' || (w.season === 'inverno' && outdoor)) {
    if (!coat) { energy = 1.25; notes.push('Frio: cansa mais (um casaco de inverno ajuda)'); }
  }
  return { pay, energy, note: notes.join(' · ') };
}
