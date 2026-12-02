// App "Músicas" do laptop (GDD 12, 13 e 17): biblioteca do personagem, criação de faixa por 50 de
// criatividade (título, gênero e uma ideia sorteada, com prévia) e a Rádio RockVita, com o ranking da
// semana dos singles publicados por todos os jogadores.
import {
  GENRES, LIBRARY, createSong, genreBpm, genreLabel, isGenre, songIdea, type GenreId, type InstrumentId, type PublicSingle, type Song,
} from '@vida-musical/shared';
import { playLiveSet } from '../audio/live';
import { sfx } from '../audio/sfx';
import { h } from '../core/dom';
import { fetchSingles, playSingle, publishSingle, unpublishSingle, type SingleList } from '../core/net';
import { flushPlayerNow, loadPlayer, savePlayer } from '../core/save';
import type { Game } from '../core/scene';

export type MusicTab = 'biblioteca' | 'criar' | 'radio';

let stopTrack: (() => void) | null = null;
let playingKey = '';
let singles: SingleList | null = null;
let singlesError = '';
let draft: { title: string; genre: GenreId; seed: number } = { title: '', genre: 'rock', seed: 1 };

/** Para a música que estiver tocando (ao trocar de app ou desligar o laptop). */
export function stopMusicPreview(): void {
  stopTrack?.();
  stopTrack = null;
  playingKey = '';
}

interface Ctx { game: Game; tab: MusicTab; setTab: (t: MusicTab) => void; say: (t: string) => void; rerender: () => void }

const instrumentOf = (game: Game): InstrumentId => game.character?.instrumento ?? 'guitarra';
const errorText = (err: unknown): string => (err instanceof Error ? err.message : 'Algo deu errado.');

/** Toca/para uma faixa; o botão mostra ▶ ou ■. */
function playButton(key: string, song: Pick<Song, 'name' | 'notes' | 'times' | 'genre'>, instrument: InstrumentId, ctx: Ctx, onStart?: () => void): HTMLButtonElement {
  const playing = playingKey === key;
  const b = h('button', { type: 'button', class: 'pc-play', 'aria-label': playing ? `Parar ${song.name}` : `Tocar ${song.name}`, text: playing ? '■' : '▶' });
  b.onclick = () => {
    if (playingKey === key) { stopMusicPreview(); ctx.rerender(); return; }
    stopMusicPreview();
    playingKey = key;
    stopTrack = playLiveSet([{ name: song.name, notes: song.notes, ...(song.times ? { times: song.times } : {}) }], instrument, (_, i) => {
      if (i < 0 && playingKey === key) { stopMusicPreview(); ctx.rerender(); }
    }, { crowd: false, bpm: genreBpm(song.genre), ...(isGenre(song.genre) ? { genre: song.genre } : {}) });
    onStart?.();
    ctx.rerender();
  };
  return b;
}

async function loadSingles(ctx: Ctx): Promise<void> {
  try { singles = await fetchSingles(); singlesError = ''; } catch (err) { singlesError = errorText(err); }
  ctx.rerender();
}

export function renderMusic(main: HTMLElement, ctx: Ctx): void {
  const tabs = h('div', { class: 'dest-tabs pc-tabs', role: 'tablist' }, ...([
    ['biblioteca', 'Minhas músicas'], ['criar', '+ Criar música'], ['radio', 'Rádio RockVita'],
  ] as const).map(([id, label]) => {
    const b = h('button', { type: 'button', role: 'tab', class: 'dest-tab', 'aria-selected': String(ctx.tab === id), text: label });
    b.onclick = () => { ctx.setTab(id); if (id !== 'criar' && !singles) void loadSingles(ctx); };
    return b;
  }));
  if (!singles && !singlesError && ctx.tab !== 'criar') void loadSingles(ctx);
  const body = ctx.tab === 'criar' ? createForm(ctx) : ctx.tab === 'radio' ? radio(ctx) : library(ctx);
  main.replaceChildren(tabs, body);
}

function library(ctx: Ctx): HTMLElement {
  const p = loadPlayer();
  const songs = [...p.career.songs].reverse();
  if (!songs.length) {
    return h('div', {}, h('p', { class: 'pc-intro', text: `Sua biblioteca está vazia. Crie uma música aqui no laptop (${LIBRARY.createCost} de criatividade) ou grave no estúdio da cidade.` }));
  }
  const published = new Map((singles?.mine ?? []).map((s) => [s.songId, s]));
  const items = songs.map((song) => {
    const pub = published.get(song.id!);
    const share = h('button', { type: 'button', class: pub ? undefined : 'room-info-confirm', text: pub ? 'Tirar da rádio' : 'Publicar single' });
    share.onclick = async () => {
      share.disabled = true;
      try {
        if (pub) { await unpublishSingle(pub.id); ctx.say(`"${song.name}" saiu da rádio.`); }
        else { await flushPlayerNow(); await publishSingle(song.id!); ctx.say(`"${song.name}" está na Rádio RockVita! Cada pessoa que ouvir rende $ ${song.quality === 'pro' ? LIBRARY.payPerPlayPro : LIBRARY.payPerPlay} e fama.`); sfx('sparkle'); }
        await loadSingles(ctx);
      } catch (err) { ctx.say(errorText(err)); sfx('error'); share.disabled = false; }
    };
    return h('li', { class: 'pc-track' },
      playButton(`lib:${song.id}`, song, instrumentOf(ctx.game), ctx),
      h('div', { class: 'wallet-gig-text' },
        h('strong', { text: song.name }),
        h('small', { text: `${genreLabel(song.genre)} · ${song.notes.length} notas${pub ? ` · ${pub.plays} reproduções na rádio` : ''}` })),
      h('span', { class: 'pc-badge ' + (song.quality === 'pro' ? 'hot' : 'ok'), text: song.quality === 'pro' ? 'PROFISSIONAL' : 'INDEPENDENTE' }),
      share);
  });
  return h('div', {},
    h('p', { class: 'pc-intro', text: 'Suas faixas valem em todos os shows e rendem streaming. Leve uma faixa ao estúdio da cidade para a produção profissional (mais cachê e mais streaming).' }),
    h('ul', { class: 'pc-tracks' }, ...items));
}

function createForm(ctx: Ctx): HTMLElement {
  const p = loadPlayer();
  const title = h('input', { type: 'text', maxlength: 48, placeholder: 'Título (ex.: Chuva na Augusta)', 'aria-label': 'Título da música', value: draft.title });
  title.oninput = () => { draft.title = title.value; };
  const genres = h('div', { class: 'pc-genres', role: 'radiogroup', 'aria-label': 'Gênero' }, ...GENRES.map(([id, label]) => {
    const b = h('button', { type: 'button', role: 'radio', class: 'pc-genre', 'aria-checked': String(draft.genre === id), text: label });
    b.onclick = () => { draft.genre = id; stopMusicPreview(); ctx.rerender(); };
    return b;
  }));
  const idea = songIdea(draft.genre, draft.seed);
  const shuffle = h('button', { type: 'button', text: '🎲 Outra ideia' });
  shuffle.onclick = () => { draft.seed = Math.floor(Math.random() * 1e9); stopMusicPreview(); ctx.rerender(); };
  const enough = p.stats.criatividade >= LIBRARY.createCost;
  const save = h('button', { type: 'button', class: 'room-info-confirm', text: `Salvar faixa · −${LIBRARY.createCost} criatividade` });
  save.disabled = !enough;
  save.onclick = () => {
    const r = createSong(p, draft.title, draft.genre, draft.seed);
    if (typeof r === 'string') { ctx.say(r); sfx('error'); return; }
    savePlayer(p);
    stopMusicPreview();
    ctx.say(`"${r.name}" entrou na sua biblioteca! Publique na rádio para a cidade ouvir.`);
    draft = { title: '', genre: draft.genre, seed: Math.floor(Math.random() * 1e9) };
    ctx.setTab('biblioteca');
  };
  return h('div', { class: 'pc-form' },
    h('p', { class: 'pc-intro', text: `Escolha o título e o gênero; o laptop sugere uma ideia de melodia e você ouve antes de salvar. Criatividade: ${Math.floor(p.stats.criatividade)}/100 (pratique, cuide da horta ou assista a shows para ganhar).` }),
    h('label', { class: 'pc-field' }, h('span', { text: 'Título' }), title),
    h('div', { class: 'pc-field' }, h('span', { text: 'Gênero' }), genres),
    h('div', { class: 'pc-idea' },
      playButton(`draft:${draft.genre}:${draft.seed}`, { name: draft.title || 'Ideia', genre: draft.genre, ...idea }, instrumentOf(ctx.game), ctx),
      h('div', { class: 'wallet-gig-text' }, h('strong', { text: 'Ideia de melodia' }), h('small', { text: `${genreLabel(draft.genre)} · ${idea.notes.length} notas no seu instrumento` })),
      shuffle),
    save);
}

function radio(ctx: Ctx): HTMLElement {
  if (!singles) return h('p', { text: singlesError || 'Sintonizando a rádio…' });
  const row = (s: PublicSingle, rank?: number): HTMLLIElement => {
    const inst = (s.instrument as InstrumentId) || 'guitarra';
    return h('li', { class: 'pc-track' },
      rank ? h('span', { class: 'pc-rank', text: `${rank}` }) : '',
      playButton(`radio:${s.id}`, { name: s.title, notes: s.notes, ...(s.times ? { times: s.times } : {}), genre: isGenre(s.genre) ? s.genre : undefined }, inst, ctx, () => {
        // Conta a reprodução no servidor (vale uma por dia por ouvinte, de outra conta).
        if (!s.mine && !s.npc) void playSingle(s.id).then((r) => { if (r.counted) { s.plays = r.plays; s.weekPlays++; } }).catch(() => undefined);
      }),
      h('div', { class: 'wallet-gig-text' },
        h('strong', { text: s.title }),
        h('small', { text: s.npc ? `${s.artist} · ${genreLabel(s.genre)} · morador da cidade` : `${s.mine ? 'Você' : s.artist} · ${genreLabel(s.genre)} · ${s.weekPlays} na semana · ${s.plays} no total` })),
      s.npc ? h('span', { class: 'pc-badge npc', text: 'NPC', title: 'Morador da cidade, não é um jogador' }) : s.quality === 'pro' ? h('span', { class: 'pc-badge hot', text: 'PRO' }) : '');
  };
  return h('div', {},
    h('p', { class: 'pc-intro', text: 'Músicas publicadas por jogadores de verdade. Cada pessoa conta uma vez por dia, e quem ouve ajuda o artista a ganhar dinheiro e fama.' }),
    h('h3', { text: '★ Top da semana' }),
    singles.top.length ? h('ul', { class: 'pc-tracks' }, ...singles.top.slice(0, 10).map((s, i) => row(s, i + 1))) : h('p', { text: 'Ninguém publicou ainda. Seja o primeiro!' }),
    h('h3', { text: 'Lançamentos' }),
    h('ul', { class: 'pc-tracks' }, ...singles.recent.slice(0, 10).map((s) => row(s))));
}
