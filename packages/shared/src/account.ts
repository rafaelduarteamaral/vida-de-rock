import type { CharacterConfig } from './character';

// Contas: usuário e senha; cada conta tem até MAX_CHARACTERS personagens, cada um com casa e amigos próprios.

export const MAX_CHARACTERS = 5;
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 200;

/** Personagem como aparece na tela de escolha. `look` é null quando ainda falta montar o visual. */
export interface CharacterSummary {
  id: string;
  name: string;
  look: CharacterConfig | null;
  address: string;
  createdAt: number;
}

export interface AccountInfo {
  username: string;
  characters: CharacterSummary[];
}

/** Problema com o nome de usuário, ou null se ele é válido. */
export function usernameProblem(username: string): string | null {
  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) return `O usuário precisa ter de ${USERNAME_MIN} a ${USERNAME_MAX} caracteres.`;
  if (!/^[a-zA-Z0-9_.-]+$/.test(username)) return 'Use só letras sem acento, números, ponto, traço ou sublinhado no usuário.';
  return null;
}

export const EMAIL_MAX = 254;

/** E-mail como fica guardado: sem espaços nas pontas e em minúsculas. */
export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

/** Problema com o e-mail, ou null se ele é válido. */
export function emailProblem(email: string): string | null {
  if (!email) return 'Informe o seu e-mail.';
  if (email.length > EMAIL_MAX || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Esse e-mail não parece válido.';
  return null;
}

/** Problema com a senha, ou null se ela é válida. */
export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `A senha precisa ter pelo menos ${PASSWORD_MIN} caracteres.`;
  if (password.length > PASSWORD_MAX) return 'Senha longa demais.';
  return null;
}
