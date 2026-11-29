/**
 * Teclas de andar que estão seguras. Não confia só no `keyup`: o navegador às vezes não entrega a
 * soltura (clique com o botão direito, um arrastar que vira "arrastar e soltar", outra janela pegando
 * o foco) e o personagem ficava andando sozinho. Enquanto uma tecla está segura o sistema repete o
 * `keydown` várias vezes por segundo; se a repetição para por mais de STALE_MS, a tecla conta como solta.
 * Os botões de toque (setas na tela) não repetem nada, por isso usam `hold`, que não expira.
 */
const STALE_MS = 1100; // cobre o atraso inicial da repetição do teclado (até ~1 s no Windows)

export class HeldKeys {
  private seen = new Map<string, number>();

  /** Tecla apertada (ou repetida pelo sistema). */
  add(key: string): void { this.seen.set(key, performance.now()); }

  /** Seta na tela segurada com o dedo ou o mouse: vale até `delete`. */
  hold(key: string): void { this.seen.set(key, Infinity); }

  delete(key: string): void { this.seen.delete(key); }

  clear(): void { this.seen.clear(); }

  has(key: string): boolean {
    const at = this.seen.get(key);
    if (at === undefined) return false;
    if (performance.now() - at <= STALE_MS) return true;
    this.seen.delete(key);
    return false;
  }

  /** Solta tudo nos casos em que o navegador costuma engolir o `keyup`. */
  releaseOnFocusLoss(signal: AbortSignal): void {
    const clear = (): void => this.clear();
    window.addEventListener('blur', clear, { signal });
    window.addEventListener('contextmenu', clear, { signal });
    window.addEventListener('dragstart', clear, { signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); }, { signal });
  }
}
