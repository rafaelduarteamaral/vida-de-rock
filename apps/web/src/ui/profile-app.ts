// Perfil do jogador: retrato, nível, fama, banda, medalhas do festival, singles e conquistas (com a
// barra de progresso das que faltam, no próprio perfil). Abre no notebook (o seu) e numa janela ao
// clicar no nome de alguém no chat ou na lista de amigos.
import { ACHIEVEMENTS, classicLook, type CharacterConfig } from '@vida-musical/shared';
import { loadLookArt } from '../avatar/look-art';
import { lookPalette } from '../avatar/recolor';
import { h } from '../core/dom';
import { fetchBlocked, fetchChatProfile, fetchProfile, unblockPlayer, type PublicProfile } from '../core/net';
import { loadPlayer } from '../core/save';
import { portraitFrom } from '../scenes/room';
import { openDaily } from './daily';

interface Ctx { say: (t: string) => void; rerender: () => void }

const money = new Intl.NumberFormat('pt-BR');
const dateFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' });
const errorText = (err: unknown): string => (err instanceof Error ? err.message : 'Algo deu errado.');

const portraits = new Map<string, Promise<string | null>>();
/** Retrato (cabeça do primeiro quadro parado) com o cabelo, o rosto e as cores do personagem. */
function portrait(look: CharacterConfig | null): Promise<string | null> {
  if (!look) return Promise.resolve(null);
  const key = JSON.stringify(look);
  let p = portraits.get(key);
  if (!p) {
    const base = { ...classicLook(look.sex), mirror: false };
    const art = { ...base, hair: look.hair, hairColor: look.hairColor, face: look.face, skin: look.skin };
    const set = look.sex === 'masculina' ? 'm' : 'f';
    p = loadLookArt(`character/${set}/idle_0.png`, art, lookPalette(look, undefined)).then((img) => portraitFrom(img)).catch(() => null);
    portraits.set(key, p);
  }
  return p;
}

const MEDAL = ['', '🥇', '🥈', '🥉'];

/** Monta o cartão do perfil. `own` mostra também o que falta nas conquistas e o prêmio diário. */
function profileCard(p: PublicProfile, own: boolean): HTMLElement {
  const img = h('div', { class: 'prof-portrait', 'aria-hidden': true });
  void portrait(p.look).then((url) => { if (url) img.replaceChildren(h('img', { src: url, alt: '' })); });
  const unlocked = new Map(p.conquistas.map((c) => [c.id, c.at]));
  const player = own ? loadPlayer() : null;
  const achievements = ACHIEVEMENTS.map((a) => {
    const at = unlocked.get(a.id);
    let bar: HTMLElement | string = '';
    if (!at && player) {
      const [have, need] = a.progress(player);
      const pct = Math.max(0, Math.min(100, Math.round((have / need) * 100)));
      bar = h('div', { class: 'prof-bar', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('span', { style: `width:${pct}%` }));
    }
    const reward = [a.reward.dinheiro ? `$ ${money.format(a.reward.dinheiro)}` : '', a.reward.especial ? `✦ ${a.reward.especial}` : ''].filter(Boolean).join(' · ');
    return h('li', { class: 'prof-ach' + (at ? ' on' : ''), title: a.about },
      h('span', { class: 'prof-ach-icon', 'aria-hidden': true, text: at ? a.icon : '🔒' }),
      h('div', {}, h('strong', { text: a.name }), h('small', { text: at ? `${a.about} · ${dateFmt.format(at)}` : `${a.about}${reward ? ` · prêmio ${reward}` : ''}` }), bar));
  });
  // As conquistadas primeiro (só as conquistadas, no perfil dos outros).
  const shown = own ? achievements.sort((x, y) => Number(y.classList.contains('on')) - Number(x.classList.contains('on'))) : achievements.filter((li) => li.classList.contains('on'));
  return h('div', { class: 'prof' },
    h('div', { class: 'prof-top' }, img,
      h('div', { class: 'prof-id' },
        h('strong', { class: 'prof-name', text: p.name, translate: 'no' }),
        h('span', { text: `Nível ${p.nivel} · Fama ${p.fama}${p.banda ? ` · 🎸 ${p.banda}` : ''}` }),
        p.medalhas.length ? h('span', { class: 'prof-medals', text: p.medalhas.map((m) => MEDAL[m.place] ?? '').join(' ') + ` Festival RockVita` }) : '',
        p.friend ? h('span', { class: 'pc-badge', text: 'Amigo' }) : '')),
    h('ul', { class: 'prof-stats' },
      ...([[String(p.musicas), 'músicas'], [String(p.contadores.showsFeitos), 'shows feitos'], [String(p.contadores.showsVistos), 'shows assistidos'],
        [String(p.contadores.bicos), 'bicos'], [`${p.melhorSequencia}`, 'dias seguidos (recorde)'], [`${p.conquistas.length}/${p.totalConquistas}`, 'conquistas']] as const)
        .map(([v, l]) => h('li', {}, h('strong', { text: v }), h('small', { text: l })))),
    p.singles.length ? h('section', { class: 'prof-sec' }, h('h4', { text: 'Singles na rádio' }),
      h('ol', { class: 'prof-singles' }, ...p.singles.map((s) => h('li', {}, h('span', { text: s.title, translate: 'no' }), h('small', { text: `${s.plays} reproduções · ${s.weekPlays} na semana` }))))) : '',
    h('section', { class: 'prof-sec' }, h('h4', { text: own ? 'Conquistas' : 'Conquistas desbloqueadas' }),
      shown.length ? h('ul', { class: 'prof-achs' }, ...shown) : h('p', { class: 'soc-empty', text: 'Nenhuma conquista ainda.' })));
}

// ---------------------------------------------------------------- app do notebook (o seu perfil)

let mine: PublicProfile | null = null;
let mineError = '';
let blocked: { id: string; name: string }[] | null = null;

async function loadMine(ctx: Ctx): Promise<void> {
  try { [mine, blocked] = await Promise.all([fetchProfile('me'), fetchBlocked()]); mineError = ''; } catch (err) { mineError = errorText(err); }
  ctx.rerender();
}

export function renderProfile(main: HTMLElement, ctx: Ctx): void {
  if (!mine && !mineError) void loadMine(ctx);
  if (mineError) { main.replaceChildren(h('p', { class: 'pc-intro', text: mineError })); return; }
  if (!mine) { main.replaceChildren(h('p', { class: 'pc-intro', text: 'Abrindo seu perfil…' })); return; }
  // O progresso local é mais novo que o salvo no servidor: usa as conquistas e contadores daqui.
  const p = loadPlayer();
  const me: PublicProfile = {
    ...mine, nivel: p.nivel, fama: Math.floor(p.stats.fama), contadores: p.extras.contadores, melhorSequencia: p.extras.diario.melhor,
    musicas: p.career.songs.length, conquistas: Object.entries(p.extras.conquistas).map(([id, at]) => ({ id, at })),
  };
  const daily = h('button', { type: 'button', class: 'soc-btn primary', text: '📅 Prêmio do dia' });
  daily.onclick = () => openDaily();
  const refresh = h('button', { type: 'button', class: 'soc-btn', text: '↻ Atualizar' });
  refresh.onclick = () => { mine = null; void loadMine(ctx); };
  const muted = h('section', { class: 'prof-sec' }, h('h4', { text: 'Pessoas silenciadas no chat' }),
    blocked?.length ? h('ul', { class: 'soc-list' }, ...blocked.map((b) => {
      const un = h('button', { type: 'button', class: 'soc-btn', text: 'Voltar a ver' });
      un.onclick = async () => { try { await unblockPlayer(b.id); blocked = blocked!.filter((x) => x.id !== b.id); ctx.say(`Você voltou a ver as mensagens de ${b.name}.`); ctx.rerender(); } catch (err) { ctx.say(errorText(err)); } };
      return h('li', { class: 'soc-card soc-row' }, h('strong', { text: b.name, translate: 'no' }), un);
    })) : h('p', { class: 'pc-intro', text: 'Ninguém. Para silenciar alguém, clique no nome da pessoa no chat.' }));
  main.replaceChildren(h('div', { class: 'soc-actions' }, daily, refresh), profileCard(me, true), muted);
}

// ---------------------------------------------------------------- janela com o perfil de alguém

let dialog: HTMLDialogElement | null = null;

/** Abre o perfil de outro jogador: pelo id ou pela mensagem do chat (`{ message }`). */
export function openProfile(target: { id: string } | { message: string }): void {
  dialog?.close();
  const title = h('h2', { id: 'prof-title', text: 'Perfil' });
  const body = h('div', { class: 'prof-dialog-body' }, h('p', { class: 'pc-intro', text: 'Abrindo o perfil…' }));
  const close = h('button', { type: 'button', text: 'Fechar' });
  dialog = h('dialog', { class: 'room-info prof-panel', 'aria-labelledby': title.id }, title, body, h('div', { class: 'room-info-actions' }, close));
  close.onclick = () => dialog?.close();
  dialog.onclose = () => { dialog?.remove(); dialog = null; };
  document.body.append(dialog);
  dialog.showModal();
  close.focus();
  ('id' in target ? fetchProfile(target.id) : fetchChatProfile(target.message))
    .then((p) => { title.textContent = p.name; body.replaceChildren(profileCard(p, false)); })
    .catch((err) => body.replaceChildren(h('p', { class: 'pc-intro', text: errorText(err) })));
}
