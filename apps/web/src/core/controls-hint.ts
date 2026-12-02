// Guia de controles ("A / D ou setas para caminhar · F para interagir"): só para quem está começando.
// Depois que o jogador já andou e já interagiu com algo, o guia some de vez neste aparelho
// (os outros avisos da mesma faixa continuam aparecendo).

const KEY = 'rockvita:controles-aprendidos';
let walked = false;
let used = false;
let learned = ((): boolean => {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
})();

/** O jogador já sabe andar e interagir: o guia de controles não precisa mais aparecer. */
export const controlsLearned = (): boolean => learned;

/** Avisa que o jogador andou (`walk`) ou interagiu com algo (`use`). */
export function noteControl(kind: 'walk' | 'use'): void {
  if (learned) return;
  if (kind === 'walk') walked = true;
  else used = true;
  if (!walked || !used) return;
  learned = true;
  try { localStorage.setItem(KEY, '1'); } catch { /* sem armazenamento: some só nesta sessão */ }
}
