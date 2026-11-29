import { assetUrl } from '../core/assets';
import { h } from '../core/dom';

// Tela de carregamento do RockVita: palco de show com refletores e equalizador, por cima de tudo
// enquanto a cena carrega a arte (evita a tela verde da cidade e o "Carregando…" solto).

const TIPS = [
  'Pratique todo dia: a afinidade com o instrumento sobe com o tempo.',
  'À noite, dormir recupera a energia duas vezes mais rápido.',
  'Energéticos e café da lanchonete salvam um dia de ensaio.',
  'Agentes melhores abrem portas para bares, boates e o palco grande.',
  'Cada missão diária vale XP e dinheiro. Elas renovam à meia-noite.',
  'Troque códigos de amigo para visitar as casas da galera.',
  'Quanto mais caro o veículo, mais rápido você cruza a cidade.',
];

let overlay: HTMLElement | null = null;
let tipTimer = 0;
let safety = 0;
let shownAt = 0;

function build(): HTMLElement {
  const tip = h('p', { class: 'loading-tip', 'aria-live': 'polite' });
  const bars = h('div', { class: 'loading-eq', 'aria-hidden': 'true' }, ...Array.from({ length: 9 }, (_, i) => {
    const bar = h('span');
    bar.style.setProperty('--i', String(i));
    return bar;
  }));
  const lights = h('div', { class: 'loading-lights', 'aria-hidden': 'true' }, ...Array.from({ length: 4 }, (_, i) => {
    const beam = h('span');
    beam.style.setProperty('--i', String(i));
    return beam;
  }));
  const el = h('div', { class: 'loading-screen', role: 'status', 'aria-label': 'Carregando RockVita' },
    h('div', { class: 'loading-stage', 'aria-hidden': 'true' }),
    lights,
    h('div', { class: 'loading-content' },
      h('h1', { class: 'loading-title' }, h('span', { class: 'loading-rock', text: 'Rock' }), h('span', { class: 'loading-vita', text: 'Vita' })),
      h('p', { class: 'loading-sub', text: 'Sua vida no palco' }),
      bars,
      h('p', { class: 'loading-msg' }),
      tip,
    ),
  );
  (el.querySelector('.loading-stage') as HTMLElement).style.backgroundImage = `url("${assetUrl('places/show.png')}")`;
  return el;
}

/** Mostra a tela de carregamento (ou só troca a mensagem, se já estiver aberta). */
export function showLoading(message = 'Afinando os instrumentos…'): void {
  if (!overlay) {
    overlay = build();
    document.body.append(overlay);
    shownAt = performance.now();
    const tip = overlay.querySelector('.loading-tip') as HTMLElement;
    let k = Math.floor(Math.random() * TIPS.length);
    tip.textContent = TIPS[k]!;
    tipTimer = window.setInterval(() => { k = (k + 1) % TIPS.length; tip.textContent = TIPS[k]!; }, 4000);
  }
  overlay.classList.remove('leaving');
  (overlay.querySelector('.loading-msg') as HTMLElement).textContent = message;
  // Nunca prende o jogador: some sozinha se algo não avisar que carregou.
  clearTimeout(safety);
  safety = window.setTimeout(hideLoading, 15_000);
}

/** Esconde a tela de carregamento com um fade curto. Fica pelo menos um instante para não piscar. */
export function hideLoading(): void {
  const el = overlay;
  if (!el) return;
  clearTimeout(safety);
  const wait = Math.max(0, 450 - (performance.now() - shownAt));
  overlay = null;
  window.setTimeout(() => {
    clearInterval(tipTimer);
    el.classList.add('leaving');
    window.setTimeout(() => el.remove(), 380);
  }, wait);
}
