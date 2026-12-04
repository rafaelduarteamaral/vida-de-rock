// Chat geral: todo mundo conversa com todo mundo, de qualquer tela do jogo (quarto, casa de amigo,
// lugares, lojas).
// Na cidade ele aparece como a aba "Geral" do chat de lá, então esta caixa some por lá.
import type { SceneName } from '../core/scene';
import { createChatBox, type ChatBox } from './chat';

let box: ChatBox | null = null;

export function globalChatSceneChanged(scene: SceneName): void {
  const show = scene === 'room' || scene === 'visit' || scene === 'place' || scene === 'shop';
  if (!show) {
    // Saiu do jogo (tela de conta ou de personagens): outra pessoa pode entrar neste aparelho.
    if (box && (scene === 'account' || scene === 'characters')) { box.destroy(); box.el.remove(); box = null; }
    if (box) box.el.hidden = true;
    return;
  }
  if (!box) {
    box = createChatBox([{ id: 'geral', label: 'Geral' }], { title: 'Chat geral', poll: 4000, collapsed: true });
    box.el.classList.add('global-chat');
    document.body.append(box.el);
    box.load().catch(() => undefined);
  }
  box.el.hidden = false;
}
