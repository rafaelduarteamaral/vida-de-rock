// Minijogos dos bicos: o jogador precisa fazer o trabalho, e o desempenho (0 a 1) decide o pagamento.
// 'tempo': um marcador vai e volta na barra; aperte quando ele estiver na faixa verde (Espaço ou clique).
// 'sequencia': as notas acendem em ordem; repita na mesma ordem (clique ou teclas 1 a 4).
import type { GigJob } from '@vida-musical/shared';
import { audio } from '../audio/engine';
import { sfx } from '../audio/sfx';
import { drum, voice } from '../audio/voices';
import { h } from '../core/dom';

const PAD_NOTES = [60, 64, 67, 72];
const PAD_LABELS = ['Dó', 'Mi', 'Sol', 'Dó agudo'];

const sleep = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));

function padSound(i: number): void {
  const e = audio();
  if (e) voice(e, e.bus.sfx, 'marimba', { t: e.ctx.currentTime + 0.01, midi: PAD_NOTES[i]!, dur: 0.35, vel: 0.9 });
}
function hitSound(good: boolean): void {
  const e = audio();
  if (!e) return;
  if (good) drum(e, e.bus.sfx, 'rim', e.ctx.currentTime + 0.005, 0.9);
  else sfx('error');
}

/** Roda o minijogo do bico em `host`. `onDone` recebe o desempenho (0 a 1). Para sozinho se `host` sair da tela. */
export function playGigGame(host: HTMLElement, job: GigJob, onDone: (score: number) => void): HTMLElement {
  const title = h('strong', { class: 'gig-game-title', text: job.name });
  const how = h('p', { class: 'gig-game-how', text: job.how });
  const info = h('div', { class: 'gig-game-info' });
  const stage = h('div', { class: 'gig-game-stage' });
  const feedback = h('p', { class: 'gig-game-feedback', 'aria-live': 'polite' });
  const warn = h('small', { class: 'gig-game-warn', text: 'A energia já foi gasta: fechar a janela agora perde o bico.' });
  const el = h('section', { class: 'gig-game' }, title, how, info, stage, feedback, warn);
  host.replaceChildren(el);
  const alive = (): boolean => el.isConnected;
  const finish = (score: number): void => {
    if (!alive()) return;
    onDone(score);
  };
  if (job.game === 'tempo') runTempo(job, info, stage, feedback, alive, finish);
  else void runSequence(job, info, stage, feedback, alive, finish);
  return el;
}

function runTempo(job: GigJob, info: HTMLElement, stage: HTMLElement, feedback: HTMLElement, alive: () => boolean, finish: (s: number) => void): void {
  const rounds = 5 + job.level;
  // Tempo de uma passada (ms) e largura da faixa verde (% da barra), mais apertados a cada nível.
  const pass = [1250, 1000, 820][job.level - 1]!;
  const baseWidth = [22, 17, 13][job.level - 1]!;
  const zone = h('div', { class: 'gig-zone' });
  const sweet = h('div', { class: 'gig-zone-sweet' });
  zone.append(sweet);
  const cursor = h('div', { class: 'gig-cursor' });
  const track = h('div', { class: 'gig-track', role: 'presentation' }, zone, cursor);
  const button = h('button', { type: 'button', class: 'room-info-confirm gig-hit', text: 'Agora! (Espaço)' });
  stage.replaceChildren(track, button);
  button.focus();

  let round = 0;
  let total = 0;
  let center = 50;
  let width = baseWidth;
  let t0 = performance.now();
  let waiting = 0; // pausa entre rodadas
  const newRound = (): void => {
    width = Math.max(8, baseWidth - round * 1.2);
    center = width / 2 + 4 + Math.random() * (92 - width);
    zone.style.left = `${center - width / 2}%`;
    zone.style.width = `${width}%`;
    t0 = performance.now();
    info.textContent = `Rodada ${round + 1} de ${rounds}`;
  };
  const pos = (now: number): number => {
    const k = ((now - t0) / pass) % 2;
    return (k < 1 ? k : 2 - k) * 100;
  };
  const score = (d: number): [number, string] => {
    const half = width / 2;
    if (d <= half * 0.35) return [1, 'Perfeito!'];
    if (d <= half) return [0.7, 'Bom!'];
    if (d <= half + 6) return [0.25, 'Quase…'];
    return [0, 'Errou!'];
  };
  const press = (miss = false): void => {
    if (waiting || round >= rounds) return;
    const p = pos(performance.now());
    const [pts, text] = miss ? [0, 'Passou do tempo!'] : score(Math.abs(p - center));
    total += pts;
    hitSound(pts >= 0.7);
    feedback.textContent = text;
    feedback.dataset.kind = pts >= 0.7 ? 'good' : pts > 0 ? 'meh' : 'bad';
    round++;
    if (round >= rounds) { window.setTimeout(() => finish(total / rounds), 700); return; }
    waiting = performance.now() + 450;
  };
  button.onclick = () => press();
  track.onpointerdown = () => press();
  const onKey = (ev: KeyboardEvent): void => {
    if (!alive() || round >= rounds) { document.removeEventListener('keydown', onKey); return; }
    if (ev.key === ' ' && !ev.repeat) { ev.preventDefault(); press(); }
  };
  document.addEventListener('keydown', onKey);
  const frame = (now: number): void => {
    if (!alive() || round >= rounds) return;
    if (waiting && now >= waiting) { waiting = 0; newRound(); }
    cursor.style.left = `${pos(now)}%`;
    // Três passadas sem apertar contam como erro.
    if (!waiting && now - t0 > pass * 3) press(true);
    requestAnimationFrame(frame);
  };
  newRound();
  requestAnimationFrame(frame);
}

async function runSequence(job: GigJob, info: HTMLElement, stage: HTMLElement, feedback: HTMLElement, alive: () => boolean, finish: (s: number) => void): Promise<void> {
  const lengths = [[3, 4, 5], [4, 5, 6], [5, 6, 7]][job.level - 1]!;
  const step = [620, 520, 430][job.level - 1]!;
  let accept: ((i: number) => void) | null = null;
  const pads = PAD_LABELS.map((label, i) => {
    const b = h('button', { type: 'button', class: `gig-pad gig-pad-${i}`, 'aria-label': `${label} (tecla ${i + 1})` }, h('span', { text: String(i + 1) }));
    b.onclick = () => accept?.(i);
    return b;
  });
  stage.replaceChildren(h('div', { class: 'gig-pads' }, ...pads));
  const onKey = (ev: KeyboardEvent): void => {
    if (!alive()) { document.removeEventListener('keydown', onKey); return; }
    const i = Number(ev.key) - 1;
    if (i >= 0 && i < pads.length && accept) { ev.preventDefault(); accept(i); }
  };
  document.addEventListener('keydown', onKey);
  const flash = (i: number, ms: number): Promise<void> => {
    pads[i]!.classList.add('lit');
    padSound(i);
    return sleep(ms).then(() => { pads[i]!.classList.remove('lit'); });
  };

  let total = 0;
  for (let r = 0; r < lengths.length; r++) {
    if (!alive()) return;
    const seq = Array.from({ length: lengths[r]! }, () => Math.floor(Math.random() * pads.length));
    info.textContent = `Rodada ${r + 1} de ${lengths.length} · ${seq.length} notas · escute…`;
    feedback.textContent = '';
    stage.classList.add('listening');
    await sleep(500);
    for (const i of seq) { if (!alive()) return; await flash(i, step * 0.7); await sleep(step * 0.3); }
    stage.classList.remove('listening');
    info.textContent = `Rodada ${r + 1} de ${lengths.length} · sua vez!`;
    // Espera o jogador repetir; o primeiro erro encerra a rodada.
    const got = await new Promise<number>((resolve) => {
      let k = 0;
      accept = (i) => {
        void flash(i, 160);
        if (i !== seq[k]) { accept = null; hitSound(false); resolve(k); return; }
        k++;
        if (k === seq.length) { accept = null; resolve(k); }
      };
    });
    total += got / seq.length;
    feedback.textContent = got === seq.length ? 'Perfeito!' : got >= seq.length / 2 ? `Quase: acertou ${got} de ${seq.length}.` : `Errou na nota ${got + 1}.`;
    feedback.dataset.kind = got === seq.length ? 'good' : got >= seq.length / 2 ? 'meh' : 'bad';
    await sleep(900);
  }
  document.removeEventListener('keydown', onKey);
  finish(total / lengths.length);
}
