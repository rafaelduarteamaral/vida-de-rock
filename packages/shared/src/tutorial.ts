// Primeiros passos: tutorial curto para quem acabou de criar o personagem. Cada passo é marcado
// quando o jogador faz a ação de verdade; no fim, um prêmio. Fica no progresso do personagem, então
// vale em qualquer aparelho e o prêmio só sai uma vez.
import { grantXp, type PlayerState } from './player';

export const TUTORIAL_STEPS = [
  { id: 'andar', title: 'Ande pelo quarto', hint: 'No celular, use os botões ◀ ▶. No computador, A / D ou as setas.' },
  { id: 'praticar', title: 'Pratique no instrumento', hint: 'Chegue perto do instrumento e escolha Praticar. Pegue algumas orbes que caem!' },
  { id: 'dormir', title: 'Descanse na cama', hint: 'Vá até a cama e escolha Dormir. Uns 5 segundos já bastam; dormir recupera a energia.' },
  { id: 'viagem', title: 'Saia de carro', hint: 'Vá até a porta, escolha Sair e um lugar da cidade.' },
  { id: 'bico', title: 'Faça seu primeiro bico', hint: 'No computador do quarto (RockOS), abra Bicos e escolha um trabalho.' },
] as const;
export type TutorialStep = (typeof TUTORIAL_STEPS)[number]['id'];

export const TUTORIAL_REWARD = { dinheiro: 300, xp: 80 } as const;

export interface TutorialState {
  /** Passos já feitos. */
  passos: TutorialStep[];
  /** Prêmio recebido (ou tutorial dispensado). */
  fim: boolean;
  /** Segundos deitado na cama (o passo de dormir pede só alguns). */
  sono?: number;
}

export const initialTutorial = (): TutorialState => ({ passos: [], fim: false });

/** Progresso salvo antes do tutorial existir não tem o campo: esses personagens já sabem jogar e pulam. */
export function parseTutorial(raw: unknown): TutorialState {
  if (typeof raw !== 'object' || raw === null) return { passos: TUTORIAL_STEPS.map((s) => s.id), fim: true };
  const r = raw as Record<string, unknown>;
  const ids = new Set<string>(TUTORIAL_STEPS.map((s) => s.id));
  const passos = Array.isArray(r.passos) ? [...new Set(r.passos.filter((p): p is TutorialStep => typeof p === 'string' && ids.has(p)))] : [];
  const sono = typeof r.sono === 'number' && Number.isFinite(r.sono) && r.sono > 0 ? Math.min(r.sono, 60) : 0;
  return { passos, fim: r.fim === true, ...(sono ? { sono } : {}) };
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
