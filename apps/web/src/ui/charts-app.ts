// App "Paradas" do notebook: festival de fim de semana (ao vivo sábado e domingo, com prêmio para o
// pódio) e as paradas da semana (singles, artistas e bandas mais ouvidos na Rádio RockVita).
import { genreLabel } from '@vida-musical/shared';
import { h } from '../core/dom';
import { fetchCharts, serverNow, type ChartEntry, type Charts } from '../core/net';
import { openProfile } from './profile-app';

interface Ctx { say: (t: string) => void; rerender: () => void }

let charts: Charts | null = null;
let error = '';
let loadedAt = 0;

const money = new Intl.NumberFormat('pt-BR');
const dayFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' });
const errorText = (err: unknown): string => (err instanceof Error ? err.message : 'Algo deu errado.');

async function load(ctx: Ctx): Promise<void> {
  try { charts = await fetchCharts(); error = ''; loadedAt = Date.now(); } catch (err) { error = errorText(err); }
  ctx.rerender();
}

const MEDAL = ['🥇', '🥈', '🥉'];

function left(ms: number): string {
  const h = Math.max(0, Math.floor(ms / 3_600_000));
  const d = Math.floor(h / 24);
  return d >= 1 ? `${d} ${d === 1 ? 'dia' : 'dias'} e ${h % 24} h` : `${h} h ${Math.floor((ms % 3_600_000) / 60_000)} min`;
}

function rankList(items: ChartEntry[], empty: string): HTMLElement {
  if (!items.length) return h('p', { class: 'pc-intro', text: empty });
  return h('ol', { class: 'chart-list' }, ...items.map((a, i) => {
    const who = h('button', { type: 'button', class: 'band-who', text: a.name, translate: 'no' });
    who.onclick = () => openProfile({ id: a.id });
    return h('li', {}, h('span', { class: 'chart-pos', text: MEDAL[i] ?? `${i + 1}º` }),
      h('div', {}, who, a.band ? h('small', { text: `🎸 ${a.band}`, translate: 'no' }) : ''),
      h('span', { class: 'chart-plays', text: `${a.plays} ▶` }));
  }));
}

export function renderCharts(main: HTMLElement, ctx: Ctx): void {
  if ((!charts && !error) || Date.now() - loadedAt > 60_000) void load(ctx);
  if (error) { main.replaceChildren(h('p', { class: 'pc-intro', text: error })); return; }
  if (!charts) { main.replaceChildren(h('p', { class: 'pc-intro', text: 'Carregando as paradas…' })); return; }
  const f = charts.festival;
  const now = serverNow();
  const prizes = h('ul', { class: 'fest-prizes' }, ...f.prizes.map((p, i) => h('li', {}, h('span', { text: MEDAL[i]! }),
    h('small', { text: `$ ${money.format(p.dinheiro)} · ✦ ${p.especial} · +${p.fama} fama` }))));
  const festival = h('section', { class: 'fest' + (f.live ? ' live' : '') },
    h('div', { class: 'fest-head' }, h('strong', { text: '🏆 Festival RockVita' }),
      h('span', { class: 'pc-badge' + (f.live ? ' hot' : ''), text: f.live ? `AO VIVO · termina em ${left(f.end - now)}` : `começa em ${left(f.start - now)}` })),
    h('p', { class: 'fest-about', text: 'Todo fim de semana: vence quem tiver mais reproduções dos seus singles no sábado e no domingo. Publique músicas (app Músicas) e chame os amigos para ouvir na Rádio!' }),
    prizes,
    f.live ? rankList(f.standings, 'Ninguém pontuou ainda. Seja o primeiro!') : '',
    f.last ? h('div', { class: 'fest-last' }, h('small', { text: `Pódio do último festival (${dayFmt.format(new Date(f.last.key + 'T12:00:00Z'))}):` }), rankList(f.last.podium, '')) : '');

  const singles = charts.singles.length ? h('ol', { class: 'chart-list' }, ...charts.singles.map((s, i) => {
    const who = h('button', { type: 'button', class: 'band-who', text: s.artist, translate: 'no' });
    who.onclick = () => openProfile({ id: s.artistId });
    return h('li', {}, h('span', { class: 'chart-pos', text: MEDAL[i] ?? `${i + 1}º` }),
      h('div', {}, h('strong', { text: s.title, translate: 'no' }), h('small', {}, who, ` · ${genreLabel(s.genre)}`)),
      h('span', { class: 'chart-plays', text: `${s.plays} ▶` }));
  })) : h('p', { class: 'pc-intro', text: 'Nenhum single tocou esta semana ainda.' });
  const bands = charts.bands.length ? h('ol', { class: 'chart-list' }, ...charts.bands.map((b, i) => h('li', {},
    h('span', { class: 'chart-pos', text: MEDAL[i] ?? `${i + 1}º` }),
    h('div', {}, h('strong', { text: b.name, translate: 'no' }), h('small', { text: `${b.members} ${b.members === 1 ? 'integrante ouvido' : 'integrantes ouvidos'}` })),
    h('span', { class: 'chart-plays', text: `${b.plays} ▶` })))) : h('p', { class: 'pc-intro', text: 'Nenhuma banda tocou esta semana ainda. Crie a sua no app Banda!' });

  main.replaceChildren(festival,
    h('p', { class: 'chart-week', text: `Paradas da semana (desde segunda, ${dayFmt.format(charts.since)}) · recomeçam toda segunda-feira` }),
    h('div', { class: 'chart-cols' },
      h('section', { class: 'prof-sec' }, h('h4', { text: 'Singles mais tocados' }), singles),
      h('section', { class: 'prof-sec' }, h('h4', { text: 'Artistas mais ouvidos' }), rankList(charts.artists, 'Ninguém ainda.')),
      h('section', { class: 'prof-sec' }, h('h4', { text: 'Bandas da semana' }), bands)));
}
