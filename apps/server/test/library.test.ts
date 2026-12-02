// Biblioteca musical: criar faixa por 50 de criatividade, produção profissional, singles e ranking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIBRARY, STREAMING, classicLook, createSong, initialPlayerState, parsePlayerState, pendingStream, performShow, produceSong,
  songIdea, toCharacterConfig,
} from '@vida-musical/shared';
import { openDb } from '../src/db';
import { Game } from '../src/game';
import { Shows } from '../src/shows';
import { Singles } from '../src/singles';

test('criar música: gasta 50 de criatividade, conta na missão e a ideia é a mesma da prévia', () => {
  const p = initialPlayerState();
  p.stats.criatividade = 70;
  const s = createSong(p, '  Noite   de São Paulo ', 'bossa', 1234);
  assert.equal(typeof s, 'object');
  const song = s as Exclude<typeof s, string>;
  assert.equal(song.name, 'Noite de São Paulo');
  assert.equal(p.stats.criatividade, 20);
  assert.deepEqual({ notes: song.notes, times: song.times }, songIdea('bossa', 1234));
  assert.ok(song.notes.every((n) => n >= 0 && n < 8));
  assert.match(createSong(p, 'Outra', 'rock', 1) as string, /50 de criatividade/);
  p.stats.criatividade = 100;
  assert.match(createSong(p, 'noite de são paulo', 'rock', 2) as string, /mesmo nome|esse nome/);
  // Sobrevive a salvar e ler de novo (id e gênero ficam).
  const again = parsePlayerState(JSON.parse(JSON.stringify(p)));
  assert.equal(again.career.songs[0]!.id, song.id);
  assert.equal(again.career.songs[0]!.genre, 'bossa');
});

test('produção profissional: custa dinheiro, rende mais no streaming e dá bônus nos shows', () => {
  const p = initialPlayerState();
  p.stats.criatividade = 100;
  p.dinheiro = 1000;
  const song = createSong(p, 'Faixa', 'rock', 9) as { id: string };
  assert.match(produceSong(p, song.id)!, /nível 4/, 'produtores pedem nível 4');
  p.nivel = 4;
  const moneyBefore = p.dinheiro;
  p.renda.streamAt = 0;
  const before = pendingStream(p, STREAMING.maxHours * 3_600_000).money;
  assert.equal(produceSong(p, song.id), null);
  assert.equal(p.dinheiro, moneyBefore - LIBRARY.proPrice);
  assert.match(produceSong(p, song.id)!, /já tem/);
  assert.equal(pendingStream(p, STREAMING.maxHours * 3_600_000).money, Math.floor(before * LIBRARY.proStream));
  const a = initialPlayerState(), b = initialPlayerState();
  b.career.songs.push({ id: 'x', name: 'Pro', notes: [1], quality: 'pro' });
  const ra = performShow(a, 'garagem', 0, 1) as { bruto: number };
  const rb = performShow(b, 'garagem', 0, 1) as { bruto: number };
  assert.ok(rb.bruto > ra.bruto);
});

test('faixas antigas do estúdio (sem id) ganham id fixo', () => {
  const p = parsePlayerState({ career: { songs: [{ name: 'Velha', notes: [0, 1] }] } });
  const q = parsePlayerState({ career: { songs: [{ name: 'Velha', notes: [0, 1] }] } });
  assert.ok(p.career.songs[0]!.id);
  assert.equal(p.career.songs[0]!.id, q.career.songs[0]!.id);
});

test('singles: publicar, ouvir conta uma vez por dia, não conta a própria conta e paga o artista', async () => {
  const db = openDb(':memory:');
  const game = new Game(db);
  let clock = Date.UTC(2026, 11, 2, 15);
  const shows = new Shows(db, () => clock);
  const singles = new Singles(db, () => clock);
  const account = async (u: string) => game.accountByToken((await game.register({ email: `${u}@teste.com`, username: u, password: 'senha-secreta' })).token)!;
  const a1 = await account('artista');
  const a2 = await account('ouvinte');
  const artist = game.createCharacter(a1, toCharacterConfig(classicLook(), 'Artista')).id;
  const alt = game.createCharacter(a1, toCharacterConfig(classicLook(), 'Segundo personagem')).id;
  const fan = game.createCharacter(a2, toCharacterConfig(classicLook(), 'Ouvinte')).id;
  const p = initialPlayerState();
  p.stats.criatividade = 100;
  const song = createSong(p, 'Hit da Paulista', 'pop', 77) as { id: string };
  game.saveProgress(artist, p);
  assert.throws(() => singles.publish(artist, 'nao-existe'), { status: 404 });
  const single = singles.publish(artist, song.id);
  assert.equal(single.title, 'Hit da Paulista');
  assert.equal(singles.play(artist, single.id).counted, false, 'o próprio artista não conta');
  assert.equal(singles.play(alt, single.id).counted, false, 'outro personagem da mesma conta não conta');
  assert.equal(singles.play(fan, single.id).counted, true);
  assert.equal(singles.play(fan, single.id).counted, false, 'uma vez por dia');
  clock += 86_400_000;
  assert.equal(singles.play(fan, single.id).plays, 2);
  const c = shows.claim(artist);
  assert.equal(c.dinheiro, 2 * LIBRARY.payPerPlay);
  assert.equal(singles.list(fan).top[0]!.id, single.id);
  assert.equal(singles.list(artist).mine[0]!.mine, true);
  singles.unpublish(artist, single.id);
  assert.equal(singles.list(fan).recent.filter((s) => !s.npc).length, 0);
});
