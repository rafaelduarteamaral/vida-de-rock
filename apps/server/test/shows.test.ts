// Shows públicos entre jogadores: agenda, ingressos ($ e VIP em ✦), plateia, aplausos e bilheteria.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PUBLIC_SHOWS, SHOW_VENUES, classicLook, initialPlayerState, toCharacterConfig } from '@vida-musical/shared';
import { openDb } from '../src/db';
import { Game } from '../src/game';
import { Shows } from '../src/shows';

const MIN = 60_000;

async function world() {
  const db = openDb(':memory:');
  const game = new Game(db);
  let clock = Date.UTC(2026, 11, 1, 18);
  const shows = new Shows(db, () => clock);
  const { token } = await game.register({ email: 'banda@teste.com', username: 'banda', password: 'senha-secreta' });
  const acc = game.accountByToken(token)!;
  const make = (name: string, money = 1000, especial = 50, fama = 20) => {
    const id = game.createCharacter(acc, toCharacterConfig(classicLook(), name)).id;
    const p = initialPlayerState();
    p.dinheiro = money; p.especial = especial; p.stats.fama = fama; p.nivel = 5;
    p.career.songs.push({ name: 'Rock da Paulista', notes: [0, 2, 4] });
    game.saveProgress(id, p);
    return id;
  };
  const progress = (id: string) => game.characterData(id).progress;
  return { game, shows, make, progress, tick: (ms: number) => { clock += ms; }, now: () => clock };
}

test('agendar: cobra o aluguel, guarda o repertório e respeita fama, horário e limite', async () => {
  const w = await world();
  const artist = w.make('Artista');
  const { show, rent } = w.shows.create(artist, { title: 'Noite do rock', category: 'bar', startsAt: w.now() + 60 * MIN, price: 50, vipPrice: 10 });
  assert.equal(rent, SHOW_VENUES.bar.rent);
  assert.equal(w.progress(artist).dinheiro, 1000 - rent);
  assert.equal(show.setlist[0]!.name, 'Rock da Paulista');
  assert.equal(show.capacity, SHOW_VENUES.bar.capacity);
  assert.throws(() => w.shows.create(artist, { title: 'Cedo', category: 'garagem', startsAt: w.now() + 2 * MIN, price: 0 }), { status: 400 });
  assert.throws(() => w.shows.create(artist, { title: 'Palco', category: 'palco', startsAt: w.now() + 3 * 60 * MIN, price: 10 }), { status: 403, message: /nível 10/ });
  assert.throws(() => w.shows.create(artist, { title: 'Boate', category: 'boate', startsAt: w.now() + 5 * 60 * MIN, price: 10 }), { status: 403, message: /nível 6/ });
  assert.throws(() => w.shows.create(artist, { title: 'Mesma hora', category: 'garagem', startsAt: w.now() + 70 * MIN, price: 10 }), { status: 409 });
});

test('ingresso: outro jogador paga, o artista recebe a bilheteria menos a taxa, uma vez só', async () => {
  const w = await world();
  const artist = w.make('Artista');
  const fan = w.make('Fã', 200, 30);
  const { show } = w.shows.create(artist, { title: 'Garagem aberta', category: 'garagem', startsAt: w.now() + 30 * MIN, price: 100, vipPrice: 20 });
  assert.throws(() => w.shows.buy(artist, show.id, 'normal'), { status: 409 }, 'o artista não compra');
  const r = w.shows.buy(fan, show.id, 'normal');
  assert.equal(r.paid, 100);
  assert.equal(w.progress(fan).dinheiro, 100);
  assert.throws(() => w.shows.buy(fan, show.id, 'vip'), { status: 409 }, 'um ingresso por pessoa');
  const before = w.progress(artist).dinheiro;
  const c = w.shows.claim(artist);
  assert.equal(c.dinheiro, 100 * (1 - PUBLIC_SHOWS.feeMoney));
  assert.equal(w.progress(artist).dinheiro, before + c.dinheiro);
  assert.match(c.messages[0]!, /Fã comprou ingresso/);
  assert.equal(w.shows.claim(artist).dinheiro, 0, 'não recebe duas vezes');
  const fan2 = w.make('Fã VIP', 0, 25);
  w.shows.buy(fan2, show.id, 'vip');
  assert.equal(w.progress(fan2).especial, 5);
  assert.equal(w.shows.claim(artist).especial, Math.floor(20 * (1 - PUBLIC_SHOWS.feeSpecial)));
  const broke = w.make('Sem grana', 10, 0);
  assert.throws(() => w.shows.buy(broke, show.id, 'normal'), { status: 402 });
  assert.equal(w.shows.list(fan).tickets[0]!.ticket, 'normal');
});

test('ao vivo: plateia entra, ganha inspiração, aplaude e o artista sobe ao palco uma vez', async () => {
  const w = await world();
  const artist = w.make('Artista');
  const fan = w.make('Fã');
  const { show } = w.shows.create(artist, { title: 'Ao vivo', category: 'garagem', startsAt: w.now() + 20 * MIN, price: 0 });
  w.shows.buy(fan, show.id, 'normal');
  assert.throws(() => w.shows.attend(fan, show.id), { status: 409 }, 'antes da hora');
  w.tick(21 * MIN);
  const a = w.shows.attend(fan, show.id);
  assert.ok(a.first);
  assert.deepEqual(a.audience, ['Fã']);
  assert.equal(w.shows.attend(fan, show.id).first, false);
  const outsider = w.make('Sem ingresso');
  assert.throws(() => w.shows.attend(outsider, show.id), { status: 403 });
  for (let i = 0; i < 10; i++) w.shows.cheer(fan, show.id);
  w.shows.claim(artist); // limpa as mensagens de venda
  const insp = w.shows.claim(fan);
  assert.equal(insp.criatividade, PUBLIC_SHOWS.inspiration.criatividade);
  w.shows.perform(artist, show.id);
  assert.throws(() => w.shows.perform(artist, show.id), { status: 409 });
  w.tick(PUBLIC_SHOWS.liveMs);
  assert.throws(() => w.shows.attend(fan, show.id), { status: 409 }, 'depois de acabar');
});

test('impulsionar custa ✦ e põe o show no topo; cancelar reembolsa quem comprou', async () => {
  const w = await world();
  const a = w.make('A');
  const b = w.make('B');
  const fan = w.make('Fã', 500);
  const first = w.shows.create(a, { title: 'Primeiro', category: 'garagem', startsAt: w.now() + 20 * MIN, price: 40 }).show;
  const later = w.shows.create(b, { title: 'Depois', category: 'garagem', startsAt: w.now() + 90 * MIN, price: 40 }).show;
  w.shows.boost(b, later.id);
  assert.equal(w.progress(b).especial, 50 - PUBLIC_SHOWS.boostCost);
  assert.equal(w.shows.list(fan).upcoming[0]!.id, later.id);
  w.shows.buy(fan, first.id, 'normal');
  w.shows.cancel(a, first.id);
  const back = w.shows.claim(fan);
  assert.equal(back.dinheiro, 40);
  assert.equal(w.shows.list(fan).upcoming.some((s) => s.id === first.id), false);
});

test('moradores (NPC): shows de entrada franca na agenda, identificados, assistíveis ao vivo uma vez com inspiração', async () => {
  const w = await world();
  const fan = w.make('Fã');
  const list = w.shows.list(fan).upcoming.filter((s) => s.npc);
  assert.ok(list.length >= 4, 'tem shows de moradores na agenda');
  assert.ok(list.every((s) => s.price === 0 && s.vipPrice === 0 && s.setlist.length === 2));
  const next = list[0]!;
  assert.throws(() => w.shows.buy(fan, next.id, 'normal'), { status: 404 }, 'não vende ingresso de NPC');
  w.tick(next.startsAt - w.now() + MIN);
  const a = w.shows.attend(fan, next.id);
  assert.ok(a.first);
  assert.deepEqual(a.audience, ['Fã']);
  assert.equal(w.shows.attend(fan, next.id).first, false);
  w.shows.cheer(fan, next.id);
  assert.equal(w.shows.claim(fan).criatividade, PUBLIC_SHOWS.inspiration.criatividade);
});
