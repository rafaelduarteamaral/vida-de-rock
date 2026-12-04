// Primeiros passos: o começo da história. O personagem acabou de sair da casa dos pais e a Marina
// (Agência Panorama, a agente inicial) vira sua empresária e guia cada passo com uma fala. Cada passo é
// marcado quando o jogador faz a ação de verdade; no fim, o primeiro show e um prêmio. Fica no progresso
// do personagem, então vale em qualquer aparelho e o prêmio só sai uma vez.
import { grantXp, type PlayerState } from './player';

/** `title`: o que fazer (lista). `marina`: a fala dela. `hint`: como fazer. */
export const TUTORIAL_STEPS = [
  { id: 'andar', title: 'Ande pelo quarto', marina: 'Dá uma volta no seu quarto novo. É pequeno, mas é seu!',
    hint: 'No celular, use os botões ◀ ▶. No computador, A / D ou as setas.' },
  { id: 'praticar', title: 'Pratique no instrumento', marina: 'Agora pega esse instrumento e me mostra o que você sabe.',
    hint: 'Chegue perto do instrumento e escolha Praticar. Pegue algumas orbes que caem!' },
  { id: 'dormir', title: 'Descanse na cama', marina: 'Mudança cansa, né? Deita um pouco: dormir recupera a energia.',
    hint: 'Vá até a cama e escolha Dormir. Uns 5 segundos já bastam.' },
  { id: 'bico', title: 'Faça seu primeiro bico', marina: 'Aluguel não se paga sozinho. Pega um bico enquanto a fama não vem.',
    hint: 'No notebook da mesinha (RockOS), abra Bicos e escolha um trabalho.' },
  { id: 'musica', title: 'Crie sua primeira música', marina: 'Te dei uns versos que eu guardava. Transforma isso em música!',
    hint: 'No notebook, abra Músicas → Criar música, dê um título e salve.' },
  { id: 'viagem', title: 'Vá até a Agência Panorama', marina: 'Vem me ver no escritório. É lá que eu marco os seus shows.',
    hint: 'Vá até a porta (ou aperte F), escolha Agência e estúdio e depois a Agência Panorama.' },
  { id: 'show', title: 'Faça seu primeiro show', marina: 'Te arrumei uma garagem. Agenda comigo e sobe nesse palco!',
    hint: 'Na agência, agende o show de garagem. Na hora marcada, vá até a garagem e suba ao palco.' },
] as const;
export type TutorialStep = (typeof TUTORIAL_STEPS)[number]['id'];

export const TUTORIAL_REWARD = { dinheiro: 300, xp: 80 } as const;
/** Os versos que a Marina dá antes da primeira música: completa a criatividade até o custo de criar uma. */
export const TUTORIAL_VERSES = 50;

export interface TutorialState {
  /** Passos já feitos. */
  passos: TutorialStep[];
  /** Prêmio recebido (ou tutorial dispensado). */
  fim: boolean;
  /** Segundos deitado na cama (o passo de dormir pede só alguns). */
  sono?: number;
  /** Já viu a abertura (a história de sair de casa e conhecer a Marina). */
  intro?: boolean;
  /** A Marina já deu os versos da primeira música. */
  versos?: boolean;
}

export const initialTutorial = (): TutorialState => ({ passos: [], fim: false, intro: false });

/** Progresso salvo antes do tutorial existir não tem o campo: esses personagens já sabem jogar e pulam. */
export function parseTutorial(raw: unknown): TutorialState {
  if (typeof raw !== 'object' || raw === null) return { passos: TUTORIAL_STEPS.map((s) => s.id), fim: true, intro: true };
  const r = raw as Record<string, unknown>;
  const ids = new Set<string>(TUTORIAL_STEPS.map((s) => s.id));
  const passos = Array.isArray(r.passos) ? [...new Set(r.passos.filter((p): p is TutorialStep => typeof p === 'string' && ids.has(p)))] : [];
  const sono = typeof r.sono === 'number' && Number.isFinite(r.sono) && r.sono > 0 ? Math.min(r.sono, 60) : 0;
  const fim = r.fim === true;
  // Quem já estava no meio do tutorial antes da abertura existir não volta para a história.
  const intro = r.intro === true || (r.intro === undefined && (fim || passos.length > 0));
  return { passos, fim, intro, ...(sono ? { sono } : {}), ...(r.versos === true ? { versos: true } : {}) };
}

/** Marca a abertura como vista. */
export function seeTutorialIntro(player: PlayerState): void {
  player.tutorial.intro = true;
}

/** O próximo passo da lista (o que a Marina está pedindo agora), ou null se acabou. */
export const nextTutorialStep = (player: PlayerState): (typeof TUTORIAL_STEPS)[number] | null =>
  player.tutorial.fim ? null : TUTORIAL_STEPS.find((s) => !player.tutorial.passos.includes(s.id)) ?? null;

/**
 * Quando a vez é da primeira música, a Marina dá os versos: completa a criatividade até dar para criar
 * uma faixa. Uma vez só. Devolve `true` se deu agora.
 */
export function giveTutorialVerses(player: PlayerState): boolean {
  const t = player.tutorial;
  if (t.fim || t.versos || nextTutorialStep(player)?.id !== 'musica') return false;
  t.versos = true;
  if (player.stats.criatividade >= TUTORIAL_VERSES) return false;
  player.stats.criatividade = TUTORIAL_VERSES;
  return true;
}

/** Segundos na cama que bastam para o passo de dormir (só para o jogador entender a cama). */
export const TUTORIAL_SLEEP_SECONDS = 5;

/** Conta o tempo deitado; com alguns segundos, o passo de dormir é marcado (mesmo com a energia cheia). */
export function tutorialSleep(player: PlayerState, seconds: number): void {
  const t = player.tutorial;
  if (!t || t.fim || t.passos.includes('dormir') || !(seconds > 0)) return;
  t.sono = (t.sono ?? 0) + seconds;
  if (t.sono >= TUTORIAL_SLEEP_SECONDS) markTutorial(player, 'dormir');
}

/** Marca um passo feito. Devolve `true` se era novo. */
export function markTutorial(player: PlayerState, step: TutorialStep): boolean {
  const t = player.tutorial;
  if (!t || t.fim || t.passos.includes(step)) return false;
  t.passos.push(step);
  return true;
}

export const tutorialDone = (player: PlayerState): boolean => TUTORIAL_STEPS.every((s) => player.tutorial.passos.includes(s.id));

/** Entrega o prêmio do fim do tutorial. Devolve um erro em texto ou null. */
export function claimTutorial(player: PlayerState): string | null {
  if (player.tutorial.fim) return 'O prêmio dos primeiros passos já foi entregue.';
  if (!tutorialDone(player)) return 'Termine todos os passos primeiro.';
  player.tutorial.fim = true;
  player.dinheiro += TUTORIAL_REWARD.dinheiro;
  grantXp(player, TUTORIAL_REWARD.xp);
  return null;
}

/** Pular o tutorial (sem prêmio). */
export function skipTutorial(player: PlayerState): void {
  player.tutorial.fim = true;
}
