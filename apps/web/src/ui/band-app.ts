// App "Banda" do notebook: criar uma banda, convidar amigos (até 4 pessoas), ver quem está online,
// ensaiar uma vez por dia (com 2+ integrantes online) e ouvir como a banda soa, cada um no seu
// instrumento. Shows marcados por um integrante viram shows da banda e a bilheteria é dividida.
import { INSTRUMENTS, genreBpm, songIdea, type InstrumentId } from '@vida-musical/shared';
import { playLiveSet } from '../audio/live';
import { h } from '../core/dom';
import {
  acceptBand, createBand, declineBand, fetchBand, fetchFriends, inviteToBand, kickFromBand, leaveBand, rehearseBand,
  type BandInfo, type BandInvite,
} from '../core/net';
import { claimInbox } from './inbox';
import { openProfile } from './profile-app';

interface Ctx { say: (t: string) => void; rerender: () => void; me: string | null }

const ICON: Record<InstrumentId, string> = { guitarra: '🎸', violao: '🪕', baixo: '🎸', bateria: '🥁', teclado: '🎹', vocal: '🎤' };
const instrumentName = (id: InstrumentId): string => INSTRUMENTS.find(([i]) => i === id)?.[1] ?? id;
const errorText = (err: unknown): string => (err instanceof Error ? err.message : 'Algo deu errado.');

let data: { band: BandInfo | null; invites: BandInvite[] } | null = null;
let friends: { id: string; name: string }[] = [];
let error = '';
let stopDemo: (() => void) | null = null;
let draftName = '';

async function load(ctx: Ctx): Promise<void> {
  try {
    const [b, f] = await Promise.all([fetchBand(), fetchFriends()]);
    data = b;
    friends = f.houses.map((x) => ({ id: x.playerId, name: x.name }));
    error = '';
  } catch (err) { error = errorText(err); }
  ctx.rerender();
}

export function stopBandDemo(): void { stopDemo?.(); stopDemo = null; }

export function renderBand(main: HTMLElement, ctx: Ctx): void {
  if (!data && !error) void load(ctx);
  if (error) { main.replaceChildren(h('p', { class: 'pc-intro', text: error })); return; }
  if (!data) { main.replaceChildren(h('p', { class: 'pc-intro', text: 'Procurando sua banda…' })); return; }
  const act = (fn: () => Promise<unknown>, ok: string | ((r: unknown) => string)) => async (): Promise<void> => {
    try { const r = await fn(); ctx.say(typeof ok === 'string' ? ok : ok(r)); data = null; await load(ctx); }
    catch (err) { ctx.say(errorText(err)); }
  };

  const invites = data.invites.length ? h('section', { class: 'prof-sec' }, h('h4', { text: 'Convites para bandas' }),
    h('ul', { class: 'soc-list' }, ...data.invites.map((i) => {
      const yes = h('button', { type: 'button', class: 'soc-btn primary', text: 'Entrar' });
      const no = h('button', { type: 'button', class: 'soc-btn', text: 'Recusar' });
      yes.onclick = act(() => acceptBand(i.bandId), `Você entrou na ${i.bandName}! 🎸`);
      no.onclick = act(() => declineBand(i.bandId), 'Convite recusado.');
      return h('li', { class: 'soc-card' }, h('div', { class: 'soc-row' }, h('strong', { text: i.bandName, translate: 'no' }), h('small', { text: i.members.join(', ') })),
        h('div', { class: 'soc-actions' }, yes, no));
    }))) : '';

  if (!data.band) {
    const name = h('input', { type: 'text', maxlength: 32, placeholder: 'Nome da banda (ex.: Os Notívagos)', 'aria-label': 'Nome da banda', value: draftName });
    // O notebook pode se redesenhar enquanto a pessoa digita: o rascunho sobrevive.
    name.oninput = () => { draftName = name.value; };
    const create = h('button', { type: 'button', class: 'soc-btn primary', text: 'Criar banda' });
    create.onclick = act(async () => { const r = await createBand(name.value); draftName = ''; return r; },(r) => `Banda ${(r as BandInfo).name} criada! Agora convide seus amigos.`);
    name.onkeydown = (e) => { if (e.key === 'Enter') create.click(); };
    main.replaceChildren(invites,
      h('p', { class: 'pc-intro', text: 'Monte uma banda com até 3 amigos. Cada um toca o seu instrumento nos shows, a bilheteria é dividida e, uma vez por dia, vocês podem ensaiar juntos para ganhar XP e criatividade.' }),
      h('div', { class: 'band-create' }, name, create));
    return;
  }

  const band = data.band;
  const leader = band.members.find((m) => m.leader)?.id === ctx.me;
  const members = h('ul', { class: 'band-members' }, ...band.members.map((m) => {
    const who = h('button', { type: 'button', class: 'band-who', text: m.name, title: 'Ver perfil', translate: 'no' });
    who.onclick = () => openProfile({ id: m.id });
    const kick = leader && m.id !== ctx.me ? h('button', { type: 'button', class: 'soc-btn', text: 'Tirar' }) : '';
    if (kick) kick.onclick = async () => { if (confirm(`Tirar ${m.name} da banda?`)) await act(() => kickFromBand(m.id), `${m.name} saiu da banda.`)(); };
    return h('li', { class: 'soc-card band-member' },
      h('span', { class: 'band-inst', 'aria-hidden': true, text: ICON[m.instrument] }),
      h('div', {}, who, h('small', { text: `${instrumentName(m.instrument)}${m.leader ? ' · líder' : ''}` })),
      h('span', { class: 'band-online' + (m.online ? ' on' : ''), text: m.online ? 'online' : 'offline' }), kick);
  }), ...band.pending.map((p) => h('li', { class: 'soc-card band-member pending' }, h('span', { class: 'band-inst', 'aria-hidden': true, text: '✉' }),
    h('div', {}, h('strong', { text: p.name, translate: 'no' }), h('small', { text: 'convite enviado' })))));

  const inBand = new Set([...band.members.map((m) => m.id), ...band.pending.map((p) => p.id)]);
  const free = friends.filter((f) => !inBand.has(f.id));
  const pick = h('select', { 'aria-label': 'Amigo para convidar' }, ...free.map((f) => h('option', { value: f.id, text: f.name })));
  const invite = h('button', { type: 'button', class: 'soc-btn', text: 'Convidar' });
  invite.onclick = act(() => inviteToBand((pick as HTMLSelectElement).value), 'Convite enviado! Ele aparece no app Banda do seu amigo.');
  const full = band.members.length + band.pending.length >= 4;
  const inviteRow = full ? h('p', { class: 'pc-intro', text: 'A banda está completa (4 pessoas).' })
    : free.length ? h('div', { class: 'band-create' }, pick, invite)
    : h('p', { class: 'pc-intro', text: 'Para convidar alguém, primeiro adicione como amigo (Destinos → Amigos).' });

  const online = band.members.filter((m) => m.online || m.id === ctx.me).length;
  const rehearse = h('button', { type: 'button', class: 'soc-btn primary', text: band.rehearsedToday ? 'Ensaio de hoje feito ✓' : `Ensaiar (${online} online)` });
  rehearse.disabled = band.rehearsedToday;
  rehearse.onclick = act(async () => { const r = await rehearseBand(); void claimInbox(); return r; },
    (r) => `Ensaio com ${(r as { rewarded: string[] }).rewarded.join(', ')}! O prêmio chega pela caixa de entrada.`);
  const listen = h('button', { type: 'button', class: 'soc-btn', text: stopDemo ? '■ Parar' : '▶ Ouvir a banda' });
  listen.onclick = () => {
    if (stopDemo) { stopBandDemo(); ctx.rerender(); return; }
    const lead = band.members.find((m) => m.id === ctx.me)?.instrument ?? band.members[0]!.instrument;
    const idea = songIdea('rock', band.name.length * 97 + 13);
    stopDemo = playLiveSet([{ name: band.name, ...idea }], lead, (_, i) => { if (i < 0) { stopDemo = null; ctx.rerender(); } },
      { crowd: false, bpm: genreBpm('rock'), band: band.members.map((m) => m.instrument) });
    ctx.rerender();
  };
  const leave = h('button', { type: 'button', class: 'soc-btn soc-danger', text: 'Sair da banda' });
  leave.onclick = async () => { if (confirm(`Sair da ${band.name}?`)) await act(() => leaveBand(), 'Você saiu da banda.')(); };

  main.replaceChildren(invites,
    h('div', { class: 'band-head' }, h('strong', { class: 'band-name', text: `🎸 ${band.name}`, translate: 'no' }),
      h('small', { text: `${band.members.length} ${band.members.length === 1 ? 'integrante' : 'integrantes'}` })),
    members, inviteRow,
    h('div', { class: 'soc-actions' }, rehearse, listen),
    h('p', { class: 'pc-intro', text: 'Ensaio: uma vez por dia, com 2 ou mais integrantes com o jogo aberto; todos que estão online ganham XP, criatividade e carisma. Shows que você marcar no app Shows saem como show da banda, e a bilheteria é dividida igualmente.' }),
    h('div', { class: 'soc-actions' }, leave));
}

export function resetBandApp(): void { data = null; error = ''; }
