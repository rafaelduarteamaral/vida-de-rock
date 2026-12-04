// Dicas em balão no canto da tela: a Marina, sua empresária, sugere o que o jogador pode fazer agora, conforme a
// energia, a criatividade, as missões, o nível, a hora do dia e a cena. Uma dica por vez, sem
// repetir a mesma toda hora; dá para fechar, seguir o atalho ou desligar as dicas.
import {
  AGENTS, LIBRARY, PUBLIC_SHOWS, gigDone, isNight, missionComplete, pendingStream, syncMissions, todaysGigs,
  type PlayerState,
} from '@vida-musical/shared';
import { currentScene } from '../audio/director';
import { sfx } from '../audio/sfx';
import { gameHour } from '../core/daylight';
import { assetUrl } from '../core/assets';
import { h } from '../core/dom';
import { activeCharacterId, serverNow } from '../core/net';
import { loadPlayer } from '../core/save';
import type { SceneName } from '../core/scene';
import { openComputer } from './computer';
import { openEnergyPanel } from './energy';
import { openMissions } from './missions';
import { boundGame } from './shop-buy';
import { openSpecialShop, openWallet } from './wallet';

interface Ctx { p: PlayerState; scene: SceneName; hour: number; now: number }
interface Tip {
  id: string;
  text: (c: Ctx) => string;
  when: (c: Ctx) => boolean;
  scenes?: readonly SceneName[];
  action?: { label: string; run: () => void };
  /** Mostra uma vez só (dicas de primeiros passos). */
  once?: boolean;
  /** Intervalo mínimo para repetir a dica (ms). Padrão: 25 min. */
  every?: number;
  /** Mais alto aparece primeiro. */
  priority: number;
}

const MIN = 60_000;
const PLAYING: readonly SceneName[] = ['room', 'visit', 'city', 'place', 'shop'];
const laptop = (app: Parameters<typeof openComputer>[1]) => (): void => { const g = boundGame(); if (g) openComputer(g, app); };

const TIPS: readonly Tip[] = [
  // Primeiros passos
  { id: 'f-interagir', priority: 90, once: true, scenes: ['room'], when: () => true,
    text: () => 'Chegue perto de um objeto e aperte F (ou toque nele) para interagir. Longe de tudo, o F abre o menu com Músicas, Shows, Missões e mais.' },
  { id: 'notebook', priority: 85, once: true, scenes: ['room'], when: () => true,
    text: () => 'O notebook na mesinha do abajur é o seu centro de comando: bicos, loja online, músicas e shows com jogadores de verdade.',
    action: { label: 'Abrir o notebook', run: laptop('inicio') } },
  { id: 'cidade-viva', priority: 80, once: true, scenes: ['city'], when: () => true,
    text: () => 'Todo carro na rua é um jogador de verdade. Arraste o mapa e use + e − para dar zoom.' },
  // Urgências
  { id: 'energia-baixa', priority: 70, every: 10 * MIN, when: (c) => c.p.stats.energia < 15,
    text: (c) => `Energia baixa! Durma na cama${isNight(c.hour) ? ' (agora é noite: rende o dobro)' : ''} ou tome algo da mochila.`,
    action: { label: 'Ver energia', run: openEnergyPanel } },
  { id: 'missao-pronta', priority: 68, every: 8 * MIN, when: (c) => {
      const m = syncMissions(c.p, c.now);
      return m.ids.some((id) => missionComplete(m, id) && !m.resgatadas.includes(id));
    }, text: () => 'Missão do dia completa! Resgate a recompensa antes da meia-noite.', action: { label: 'Ver missões', run: openMissions } },
  { id: 'streaming', priority: 60, every: 30 * MIN, when: (c) => pendingStream(c.p, c.now).money >= 40,
    text: (c) => `Suas músicas renderam $ ${pendingStream(c.p, c.now).money} no streaming. É só coletar!`,
    action: { label: 'Abrir carteira', run: openWallet } },
  // O que dá para fazer agora
  { id: 'criar-musica', priority: 55, every: 20 * MIN, when: (c) => c.p.stats.criatividade >= LIBRARY.createCost,
    text: () => `Você tem ${LIBRARY.createCost} de criatividade: dá para criar uma música nova no notebook.`,
    action: { label: 'Criar música', run: laptop('musicas') } },
  { id: 'noite-dormir', priority: 50, every: 40 * MIN, scenes: ['room'], when: (c) => isNight(c.hour) && c.p.stats.energia < 60,
    text: () => 'É noite em Brasília: dormir agora recupera a energia em dobro.' },
  { id: 'agente-novo', priority: 48, every: 60 * MIN, when: (c) => {
      const next = AGENTS.find((a) => a.nivel <= c.p.nivel && a.nivel > (AGENTS.find((x) => x.id === (c.p.career.agente?.id ?? 'marina'))?.nivel ?? 1));
      return Boolean(next);
    }, text: (c) => {
      const next = [...AGENTS].reverse().find((a) => a.nivel <= c.p.nivel)!;
      // Ainda com a Marina: ela mesma indica o próximo agente (faz parte da história).
      if ((c.p.career.agente?.id ?? 'marina') === 'marina')
        return `Você já é grande demais para mim! Liga para ${next.name}: shows maiores e cachês melhores. É só contratar lá na agência.`;
      return `Você já tem nível para contratar ${next.name}: shows maiores e cachês melhores. Fale com ele na agência da cidade.`;
    } },
  { id: 'bicos', priority: 45, every: 45 * MIN, when: (c) => c.p.stats.energia >= 20 && !todaysGigs(c.p, c.now).some((j) => gigDone(c.p, j.id, c.now)),
    text: () => 'Tem bico novo hoje no notebook: dinheiro e XP rápidos em troca de energia.', action: { label: 'Ver bicos', run: laptop('bicos') } },
  { id: 'producao', priority: 42, every: 90 * MIN, when: (c) => c.p.nivel >= LIBRARY.proMinLevel && c.p.dinheiro >= LIBRARY.proPrice && c.p.career.songs.some((s) => s.quality !== 'pro'),
    text: () => 'Leve uma música ao estúdio da cidade para a produção profissional: mais cachê nos shows e mais streaming.' },
  { id: 'publicar', priority: 40, every: 120 * MIN, when: (c) => c.p.career.songs.length > 0,
    text: () => 'Publique uma música na Rádio RockVita: cada pessoa que ouvir te paga e dá fama.', action: { label: 'Ir para Músicas', run: laptop('musicas') } },
  { id: 'agendar-show', priority: 38, every: 120 * MIN, when: (c) => c.p.career.songs.length > 0 && c.p.dinheiro >= 40,
    text: () => `Agende um show no notebook e venda ingressos para outros jogadores. Com ✦ ${PUBLIC_SHOWS.boostCost} ele vai para o topo da agenda.`,
    action: { label: 'Agendar show', run: laptop('shows') } },
  { id: 'praticar', priority: 30, every: 30 * MIN, scenes: ['room'], when: (c) => c.p.stats.energia >= 50,
    text: () => 'Pratique no seu instrumento: as orbes dão XP, dinheiro e criatividade. Ligue a coleta automática para relaxar.' },
  { id: 'primeira-musica', priority: 28, every: 60 * MIN, when: (c) => c.p.career.songs.length === 0 && c.p.stats.criatividade < LIBRARY.createCost,
    text: (c) => `Junte ${LIBRARY.createCost} de criatividade (você tem ${Math.floor(c.p.stats.criatividade)}) praticando ou cuidando da horta e crie sua primeira música.` },
  { id: 'especial', priority: 25, every: 120 * MIN, when: (c) => c.p.especial >= 25,
    text: (c) => `Você tem ✦ ${c.p.especial}: dá para pegar uma parede, um piso ou uma jaqueta exclusiva.`, action: { label: 'Loja ✦', run: () => openSpecialShop() } },
  { id: 'sobrando', priority: 20, every: 120 * MIN, when: (c) => c.p.dinheiro >= 1500,
    text: () => 'Dinheiro sobrando? Amplie a casa (botão ⌂ no canto) ou troque de veículo na concessionária: os mais caros correm mais.' },
  { id: 'missoes', priority: 15, every: 180 * MIN, when: () => true,
    text: () => 'Toda manhã tem missões novas: XP e dinheiro por coisas que você já faz no dia a dia.', action: { label: 'Ver missões', run: openMissions } },
];

// ---------------------------------------------------------------- preferências (no aparelho)

const KEY = 'rockvitaDicas';
interface Store { off: boolean; seen: Record<string, number> }
function readStore(): Store {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Store> | null;
    return { off: raw?.off === true, seen: raw?.seen && typeof raw.seen === 'object' ? raw.seen : {} };
  } catch { return { off: false, seen: {} }; }
}
let store = readStore();
const persist = (): void => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* sem armazenamento */ } };

export const tipsEnabled = (): boolean => !store.off;
export function setTipsEnabled(on: boolean): void {
  store.off = !on;
  persist();
  if (!on) hide();
}

// ---------------------------------------------------------------- balão

const text = h('p', { class: 'tip-text' });
const act = h('button', { type: 'button', class: 'tip-action' });
const close = h('button', { type: 'button', class: 'tip-close', 'aria-label': 'Fechar dica', text: '✕' });
const mute = h('button', { type: 'button', class: 'tip-mute', text: 'Não mostrar dicas' });
// Quem dá as dicas é a Marina, a empresária do começo da história.
const bubble = h('aside', { class: 'tip', role: 'status', 'aria-live': 'polite', hidden: true },
  h('img', { class: 'tip-face tip-marina', alt: '', src: assetUrl('ui/marina.png') }),
  h('div', { class: 'tip-body' }, h('strong', { class: 'tip-title', text: 'Dica da Marina' }), text, h('div', { class: 'tip-actions' }, act, mute)),
  close);
document.body.append(bubble);

let hideTimer = 0;
function hide(): void {
  clearTimeout(hideTimer);
  if (bubble.hidden) return;
  bubble.classList.add('out');
  window.setTimeout(() => { bubble.hidden = true; bubble.classList.remove('out'); }, 250);
}
close.onclick = hide;
mute.onclick = () => setTipsEnabled(false);

function show(tip: Tip, c: Ctx): void {
  text.textContent = tip.text(c);
  act.hidden = !tip.action;
  if (tip.action) {
    act.textContent = tip.action.label;
    act.onclick = () => { hide(); tip.action!.run(); };
  }
  bubble.hidden = false;
  store.seen[tip.id] = c.now;
  persist();
  sfx('open');
  clearTimeout(hideTimer);
  // Some sozinha depois de um tempo (mais tempo se tiver atalho).
  hideTimer = window.setTimeout(hide, tip.action ? 16_000 : 12_000);
}

/** Escolhe a dica mais importante que vale agora e não foi vista há pouco. */
function check(): void {
  if (store.off || !activeCharacterId() || document.hidden || !bubble.hidden) return;
  const scene = currentScene();
  if (!scene || !PLAYING.includes(scene)) return;
  // Não interrompe janelas abertas (diálogos do jogo).
  if (document.querySelector('dialog[open]') || document.querySelector('.bag-panel:not([hidden]), .story')) return;
  const c: Ctx = { p: loadPlayer(), scene, hour: gameHour(), now: serverNow() };
  const tip = [...TIPS]
    .filter((t) => !t.scenes || t.scenes.includes(scene))
    .filter((t) => {
      const seen = store.seen[t.id];
      if (seen === undefined) return true;
      return !t.once && c.now - seen > (t.every ?? 25 * MIN);
    })
    .sort((a, b) => b.priority - a.priority)
    .find((t) => { try { return t.when(c); } catch { return false; } });
  if (tip) show(tip, c);
}

// Primeira dica uns segundos depois de entrar; depois, no máximo uma a cada ~1,5 min.
window.setTimeout(check, 15_000);
window.setInterval(check, 90_000);
/** Ao trocar de cena, confere logo (ex.: primeira vez na cidade). */
export function tipsSceneChanged(): void {
  hide();
  window.setTimeout(check, 6000);
}
