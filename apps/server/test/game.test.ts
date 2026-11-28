// Testes das regras do servidor: node --import tsx --test apps/server/test/game.test.ts (Node 22.13+)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOUSE, buildCity, formatAddress, furnitureDef, initialHouse, planRoute, lotAnchor, placeAnchor, roadSegments } from '@vida-musical/shared';
import { openDb } from '../src/db';
import { Game, UNAVAILABLE } from '../src/game';

const fresh = () => new Game(openDb(':memory:'));

test('cada jogador ganha um lote e endereço únicos, e a cidade cresce quando os lotes acabam', () => {
  const game = fresh();
  const base = buildCity(0).lots.length;
  const addrs = new Set<string>();
  let expansionsSeen = 0;
  game.onCityChange = () => { expansionsSeen = game.getCity().expansions; };
  for (let k = 0; k < base + 8; k++) {
    const { me } = game.session(null, `J${k}`);
    addrs.add(formatAddress(me.house));
  }
  assert.equal(addrs.size, base + 8);
  assert.equal(expansionsSeen, 2);
  // A quadra nova fica na borda e está ligada às ruas: existe rota da última casa até um local do centro.
  const city = game.getCity();
  const last = city.lots[city.lots.length - 1]!;
  assert.ok(last.col >= 6);
  const route = planRoute(city, lotAnchor(last), placeAnchor(city.places[0]!));
  assert.ok(route.length > 3);
  const segs = roadSegments(city);
  assert.ok(segs.v.some(([i, j]) => i === last.col + 1 && j === last.row));
});

test('o token devolve a mesma casa nos próximos acessos', () => {
  const game = fresh();
  const a = game.session(null, 'Ana');
  const again = game.session(a.token, 'Ana');
  assert.equal(again.me.house.lotId, a.me.house.lotId);
});

test('visita só para amigos confirmados, sem revelar o morador', () => {
  const game = fresh();
  const a = game.session(null, 'Ana').me;
  const b = game.session(null, 'Beto').me;
  const addr = formatAddress(b.house);
  assert.throws(() => game.resolve(a.id, addr), { message: UNAVAILABLE });
  assert.throws(() => game.startTrip(a.id, { destination: { kind: 'house', lotId: b.house.lotId } }), { message: UNAVAILABLE });
  assert.equal(game.requestFriend(a.id, b.friendCode), 'pending');
  assert.throws(() => game.resolve(a.id, addr), { message: UNAVAILABLE });
  game.acceptFriend(b.id, a.id);
  assert.equal(game.resolve(a.id, addr.toLowerCase()).name, 'Casa de Beto');
  // Amizade desfeita depois da busca: a confirmação valida de novo.
  game.removeFriend(b.id, a.id);
  assert.throws(() => game.startTrip(a.id, { destination: { kind: 'house', lotId: b.house.lotId } }), { message: UNAVAILABLE });
  assert.throws(() => game.resolve(a.id, 'Rua Inexistente, 1'), { message: UNAVAILABLE });
});

test('viagem: rota pela cidade, uma por vez, e outros veem o carro sem destino', () => {
  let t = 1_000_000;
  const game = new Game(openDb(':memory:'), () => t);
  const a = game.session(null, 'Ana').me;
  const b = game.session(null, 'Beto').me;
  const trip = game.startTrip(a.id, { destination: { kind: 'place', id: '2.0' } });
  assert.ok(trip.durationMs > 5000);
  assert.throws(() => game.startTrip(a.id, { destination: { kind: 'place', id: '1.1' } }));
  const seen = game.cityState(b.id).trips[0]!;
  assert.equal(seen.label, undefined);
  assert.equal(seen.destination, undefined);
  t += trip.durationMs + 1;
  const back = game.startTrip(a.id, { home: true });
  assert.equal(back.home, true);
  assert.deepEqual(back.route[0], trip.route[trip.route.length - 1]);
});

test('casa: a decoração é validada, só amigos veem e o baú é só do dono', () => {
  const game = fresh();
  const a = game.session(null, 'Ana').me;
  const b = game.session(null, 'Beto').me;
  // Sem cópia salva, vale o quarto inicial.
  assert.deepEqual(game.houseOf(a.id, a.id), initialHouse());
  game.saveHouse(a.id, {
    placed: [{ item: 'sofa', x: 99999, y: -50 }, { item: 'poster_banda', x: 300, y: 200 }, { item: 'nao_existe', x: 1, y: 1 }],
    chest: ['puff', 'cama', 'lixo'],
  });
  const mine = game.houseOf(a.id, a.id);
  const sofa = mine.placed.find((p) => p.item === 'sofa')!;
  const def = furnitureDef('sofa', 'guitarra');
  assert.equal(sofa.x, HOUSE.floor.maxX - def.rect[2]); // volta para dentro do quarto
  assert.equal(sofa.y, def.rect[1]); // móvel de chão não sai do rodapé
  assert.deepEqual(mine.placed.find((p) => p.item === 'poster_banda'), { item: 'poster_banda', x: 300, y: 200 });
  // Cama e instrumento são essenciais: voltam para o quarto e nunca ficam no baú.
  assert.ok(mine.placed.some((p) => p.item === 'cama') && mine.placed.some((p) => p.item === 'instrumento'));
  assert.deepEqual(mine.chest, ['puff']);
  assert.throws(() => game.houseOf(b.id, a.id), { message: UNAVAILABLE });
  game.requestFriend(b.id, a.friendCode);
  game.acceptFriend(a.id, b.id);
  const seen = game.houseOf(b.id, a.id);
  assert.deepEqual(seen.placed, mine.placed);
  assert.deepEqual(seen.chest, []);
});
