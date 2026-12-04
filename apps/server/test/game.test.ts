// Testes das regras do servidor: node --import tsx --test apps/server/test/game.test.ts (Node 22.13+)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HOUSE, MAX_CHARACTERS, ROAD, VEHICLES, routeDurationMs, vehicleSpeed, adoptPet, catchUpBowl, cuddlePet, petFeeling, serveFood, brasiliaHour, buildCity, classicLook, dayPeriod, feedPet, formatClock, initialPlayerState, parsePlayerState, petStatus, skyTint, sunlight, formatAddress, furnitureDef, floorOffset, parseHouse, movePetItemsHome, ownsFurniture, petItemsIn, GARDEN_FURNITURE, houseLayout, initialHouse, roomsForSale, planRoute, lotAnchor, placeAnchor, roadSegments, toCharacterConfig,
  tickRecharge, secondsToRecharge, spendPractice, sleepTick, startActivity, settleAway, isNight, buyDrink, drink, initialMissions, syncMissions, missionById,
  missionDay, claimMission, trackMission, claimMissionBonus, addPractice, currentAgent, feeDue, hireAgent, offeredCategories, payFee,
  performShow,
  type Me, type ShowResult,
} from '@vida-musical/shared';
import { openDb } from '../src/db';
import { Game, UNAVAILABLE } from '../src/game';

const fresh = () => new Game(openDb(':memory:'));
const look = (name: string) => toCharacterConfig(classicLook(), name);
const reg = (game: Game, username: string, password: string, legacy?: unknown) =>
  game.register({ email: `${username}@teste.com`, username, password, legacy });

// Uma conta nova a cada MAX_CHARACTERS personagens (o hash de senha é lento; não vale criar uma por personagem).
const accounts = new WeakMap<Game, { id: string; used: number }>();
let userSeq = 0;
async function player(game: Game, name: string): Promise<Me> {
  let acc = accounts.get(game);
  if (!acc || acc.used >= MAX_CHARACTERS) {
    const { token } = await reg(game, `conta${userSeq++}`, 'senha-secreta');
    acc = { id: game.accountByToken(token)!, used: 0 };
    accounts.set(game, acc);
  }
  acc.used++;
  return game.me(game.createCharacter(acc.id, look(name)).id);
}

test('cada jogador ganha um lote e endereço únicos, e a cidade cresce quando os lotes acabam', async () => {
  const game = fresh();
  const base = buildCity(0).lots.length;
  const addrs = new Set<string>();
  let expansionsSeen = 0;
  game.onCityChange = () => { expansionsSeen = game.getCity().expansions; };
  for (let k = 0; k < base + 8; k++) {
    addrs.add(formatAddress((await player(game, `J${k}`)).house));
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

test('casa em lote que saiu do mapa é levada para um lote livre ao subir o servidor', async () => {
  const db = openDb(':memory:');
  const game = new Game(db);
  const ana = await player(game, 'Ana');
  const beto = await player(game, 'Beto');
  // Como se a malha tivesse mudado: a casa da Ana e o lugar onde o Beto está ficam numa quadra que não existe.
  db.prepare('UPDATE players SET lot_id = ? WHERE id = ?').run('99.0.1', ana.id);
  db.prepare('UPDATE players SET location = ? WHERE id = ?').run(JSON.stringify({ kind: 'house', lotId: '99.0.1' }), beto.id);
  assert.throws(() => game.me(ana.id), /Lote inexistente/);

  const again = new Game(db);
  const lots = new Set(again.getCity().lots.map((l) => l.id));
  const moved = again.me(ana.id).house.lotId;
  assert.ok(lots.has(moved));
  assert.notEqual(moved, again.me(beto.id).house.lotId);
  assert.equal(again.me(beto.id).house.lotId, beto.house.lotId, 'quem já estava num lote válido não muda');
  assert.equal(again.status(beto.id).location, null);
});

test('jardim: chega mobiliado, as peças vão para o baú e a horta não sai de lá', () => {
  const garden = GARDEN_FURNITURE.length;
  assert.ok(garden >= 8);
  // Sem jardim, nada de peça do jardim nem horta no quarto.
  assert.ok(!parseHouse({ ...initialHouse(), rooms: ['quarto'] }).placed.some((p) => p.item === 'horta'));
  // Jardim comprado (ou casa salva antes de os objetos virarem peças): as peças aparecem lá, cada uma no seu lugar.
  const house = parseHouse({ ...initialHouse(), rooms: ['quarto', 'jardim'] });
  const inGarden = house.placed.filter((p) => p.room === 'jardim');
  assert.equal(inGarden.length, garden);
  const rede = inGarden.find((p) => p.item === 'rede')!;
  assert.equal(rede.x, furnitureDef('rede', 'guitarra').rect[0]);
  // Guardar a rede no baú e mexer a horta: salvar de novo não devolve a rede nem tira a horta do jardim.
  const saved = {
    ...house, chest: ['rede'],
    placed: house.placed.filter((p) => p.item !== 'rede').map((p) => (p.item === 'horta' ? { ...p, x: 900, room: 'cozinha' } : p)),
  };
  const again = parseHouse(JSON.parse(JSON.stringify(saved)));
  assert.equal(again.placed.filter((p) => p.item === 'rede').length, 0);
  assert.deepEqual(again.chest, ['rede']);
  const horta = again.placed.filter((p) => p.item === 'horta');
  assert.equal(horta.length, 1);
  assert.equal(horta[0]!.room, 'jardim');
  assert.equal(horta[0]!.x, 900);
  // Peça do jardim dentro de casa desce até o piso; no jardim fica na altura da própria arte.
  assert.equal(floorOffset(furnitureDef('rede', 'guitarra'), 'jardim'), 0);
  assert.ok(floorOffset(furnitureDef('rede', 'guitarra'), 'quarto') > 0);
  assert.equal(floorOffset(furnitureDef('cama', 'guitarra'), 'quarto'), 0);
});

test('conta: cadastro, login em outro aparelho e senha errada', async () => {
  const game = fresh();
  await assert.rejects(reg(game, 'ab', 'senha-secreta'), { status: 400 });
  await assert.rejects(reg(game, 'ana', '123'), { status: 400 });
  const { token, account } = await reg(game, 'Ana', 'senha-secreta');
  assert.deepEqual(account, { username: 'Ana', characters: [] });
  await assert.rejects(reg(game, 'ANA', 'outra-senha'), { status: 409 }); // usuário não diferencia maiúsculas
  const accountId = game.accountByToken(token)!;
  const c = game.createCharacter(accountId, look('Aninha'));
  await assert.rejects(game.login('ana', 'senha-errada'), { status: 403, message: 'Usuário, e-mail ou senha incorretos.' });
  await assert.rejects(game.login('ninguem', 'senha-secreta'), { status: 403, message: 'Usuário, e-mail ou senha incorretos.' });
  const other = await game.login('ana', 'senha-secreta');
  assert.notEqual(other.token, token);
  assert.deepEqual(other.account.characters.map((x) => x.id), [c.id]);
  game.logout(token);
  assert.equal(game.accountByToken(token), undefined);
  assert.equal(game.accountByToken(other.token), accountId);
});

test('ambiente local: entra sem senha na conta usada por último, ou cria a conta "local"', async () => {
  const game = fresh();
  const first = await game.localLogin();
  assert.equal(first.account.username, 'local');
  assert.equal(game.accountByToken(first.token), game.accountByToken((await game.localLogin()).token));
  await assert.rejects(game.login('local', ''), { status: 403 });
  const ana = await reg(game, 'ana', 'senha-secreta');
  assert.equal(game.accountByToken((await game.localLogin()).token), game.accountByToken(ana.token));
});

test('conta: e-mail obrigatório, único, e serve para entrar', async () => {
  const game = fresh();
  await assert.rejects(game.register({ username: 'semEmail', password: 'senha-secreta' }), { status: 400, message: 'Informe o seu e-mail.' });
  await assert.rejects(game.register({ email: 'nao-e-email', username: 'ruim', password: 'senha-secreta' }), { status: 400 });
  const { token } = await game.register({ email: '  Ana@Exemplo.com ', username: 'ana', password: 'senha-secreta' });
  await assert.rejects(game.register({ email: 'ana@exemplo.COM', username: 'outra', password: 'senha-secreta' }),
    { status: 409, message: 'Já existe uma conta com esse e-mail.' });
  const byEmail = await game.login('ANA@exemplo.com', 'senha-secreta');
  assert.equal(game.accountByToken(byEmail.token), game.accountByToken(token));
  await assert.rejects(game.login('ana@exemplo.com', 'errada-123'), { status: 403 });
});

test(`personagens: até ${MAX_CHARACTERS} por conta, cada um com casa própria, e só o dono mexe`, async () => {
  const game = fresh();
  const a = game.accountByToken((await reg(game, 'ana', 'senha-secreta')).token)!;
  const b = game.accountByToken((await reg(game, 'beto', 'senha-secreta')).token)!;
  const made = Array.from({ length: MAX_CHARACTERS }, (_, k) => game.createCharacter(a, look(`P${k}`)));
  assert.equal(new Set(made.map((c) => c.address)).size, MAX_CHARACTERS);
  assert.throws(() => game.createCharacter(a, look('Sobrando')), { status: 409 });
  assert.throws(() => game.createCharacter(a, { nada: true }), { status: 400 });
  // Outra conta não usa, edita nem apaga personagem alheio.
  assert.throws(() => game.characterOf(b, made[0]!.id), { status: 404 });
  assert.throws(() => game.updateCharacter(b, made[0]!.id, look('Hack')), { status: 404 });
  assert.throws(() => game.deleteCharacter(b, made[0]!.id), { status: 404 });
  // Progresso e visual ficam no servidor, por personagem.
  game.updateCharacter(a, made[0]!.id, look('Novo nome'));
  game.saveProgress(made[0]!.id, { dinheiro: 1234, nivel: 3 });
  const data = game.characterData(made[0]!.id);
  assert.equal(data.look?.nome, 'Novo nome');
  assert.equal(data.progress.dinheiro, 1234);
  assert.equal(game.characterData(made[1]!.id).progress.dinheiro, 500);
  // Apagar libera a vaga e a casa.
  const freed = made[0]!;
  game.deleteCharacter(a, freed.id);
  assert.equal(game.account(a).characters.length, MAX_CHARACTERS - 1);
  assert.ok(!game.cityState(null).houses.includes(game.getCity().lots.find((l) => formatAddress(l) === freed.address)!.id));
  game.createCharacter(a, look('De volta'));
});

test('jogador anônimo de antes das contas vira personagem da conta criada no aparelho dele', async () => {
  const db = openDb(':memory:');
  const game = new Game(db);
  // Jogador da versão antiga: só token, sem conta.
  const { createHash } = await import('node:crypto');
  db.prepare(`INSERT INTO players (id, token_hash, name, friend_code, car, lot_id, location, created_at, house)
    VALUES ('velho', ?, 'Músico', 'ABCDEF', 0, ?, NULL, 1, NULL)`)
    .run(createHash('sha256').update('token-antigo').digest('hex'), game.getCity().lots[0]!.id);
  const legacy = { token: 'token-antigo', look: look('Veterano'), progress: { dinheiro: 900 } };
  const { account } = await reg(game, 'veterano', 'senha-secreta', legacy);
  assert.deepEqual(account.characters.map((c) => [c.id, c.name]), [['velho', 'Veterano']]);
  assert.equal(game.characterData('velho').progress.dinheiro, 900);
  // O mesmo token não é reaproveitado por outra conta.
  const again = await reg(game, 'espertinho', 'senha-secreta', legacy);
  assert.equal(again.account.characters.length, 0);
});

test('visita só para amigos confirmados, sem revelar o morador', async () => {
  const game = fresh();
  const a = await player(game, 'Ana');
  const b = await player(game, 'Beto');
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

test('viagem: rota pela cidade, uma por vez, e outros veem o carro sem destino', async () => {
  let t = 1_000_000;
  const game = new Game(openDb(':memory:'), () => t);
  const a = await player(game, 'Ana');
  const b = await player(game, 'Beto');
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

test('visita: quem chega na casa de um amigo vê a casa dele por dentro, e só amigo entra', async () => {
  const game = fresh();
  const a = await player(game, 'Ana');
  const b = await player(game, 'Beto');
  const c = await player(game, 'Caio');
  game.saveHouse(a.id, { placed: [{ item: 'puff', x: 400, y: 0, room: 'cozinha' }], chest: ['sofa'], rooms: ['cozinha'] });
  // Sem amizade não dá para entrar (nem viajar até lá).
  assert.throws(() => game.visit(b.id, a.house.lotId), { message: UNAVAILABLE });
  game.requestFriend(b.id, a.friendCode);
  game.acceptFriend(a.id, b.id);
  // O destino da viagem é o lote; ao chegar, a casa é achada pelo mesmo lote.
  const trip = game.startTrip(b.id, { destination: { kind: 'house', lotId: a.house.lotId } });
  assert.deepEqual(trip.destination, { kind: 'house', lotId: a.house.lotId });
  const seen = game.visit(b.id, trip.destination!.kind === 'house' ? trip.destination!.lotId : '');
  assert.equal(seen.playerId, a.id);
  assert.equal(seen.name, 'Ana');
  assert.equal(seen.address, formatAddress(a.house));
  assert.equal(seen.instrument, 'guitarra');
  assert.deepEqual(seen.house.rooms, ['quarto', 'cozinha']);
  assert.equal(seen.house.placed.find((p) => p.item === 'puff')!.room, 'cozinha');
  assert.deepEqual(seen.house.chest, [], 'o baú é só do dono');
  assert.ok(Array.isArray(seen.pets?.owned), 'os bichos do dono vêm junto, para passearem na visita');
  // Quem não é amigo, a própria casa e lote vazio ou inválido: indisponível.
  assert.throws(() => game.visit(c.id, a.house.lotId), { message: UNAVAILABLE });
  assert.throws(() => game.visit(a.id, a.house.lotId), { message: UNAVAILABLE });
  assert.throws(() => game.visit(b.id, '99.9.9'), { message: UNAVAILABLE });
  assert.throws(() => game.visit(b.id, 42), { message: UNAVAILABLE });
  // Desfeita a amizade, a porta fecha.
  game.removeFriend(a.id, b.id);
  assert.throws(() => game.visit(b.id, a.house.lotId), { message: UNAVAILABLE });
});

test('dentro da casa: o dono e os amigos se veem (com o nome do servidor); quem não é amigo não entra', async () => {
  const game = fresh();
  const a = await player(game, 'Ana');
  const b = await player(game, 'Beto');
  const c = await player(game, 'Caio');
  assert.equal(game.housePresence(a.id, a.house.lotId).name, 'Ana', 'o dono está na própria casa');
  assert.throws(() => game.housePresence(b.id, a.house.lotId), { message: UNAVAILABLE });
  game.requestFriend(b.id, a.friendCode);
  game.acceptFriend(a.id, b.id);
  const beto = game.housePresence(b.id, a.house.lotId);
  assert.equal(beto.name, 'Beto');
  assert.ok(beto.look, 'vem com o visual do personagem');
  assert.throws(() => game.housePresence(c.id, a.house.lotId), { message: UNAVAILABLE });
  assert.throws(() => game.housePresence(b.id, '99.9.9'), { message: UNAVAILABLE });
  assert.throws(() => game.housePresence(b.id, { lot: 1 }), { message: UNAVAILABLE });
});

test('casa: a decoração é validada, só amigos veem e o baú é só do dono', async () => {
  const game = fresh();
  const a = await player(game, 'Ana');
  const b = await player(game, 'Beto');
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
  // Cômodos: o quarto vem sempre, cômodo desconhecido sai e móvel em cômodo que a casa não tem volta ao quarto.
  assert.deepEqual(mine.rooms, ['quarto']);
  game.saveHouse(a.id, { placed: [{ item: 'puff', x: 400, y: 0, room: 'cozinha' }], chest: [], rooms: ['porao_secreto'] });
  assert.equal(game.houseOf(a.id, a.id).placed.find((p) => p.item === 'puff')!.room, undefined);
  game.saveHouse(a.id, { placed: [{ item: 'puff', x: 400, y: 0, room: 'cozinha' }], chest: [], rooms: ['cozinha'] });
  const grown = game.houseOf(b.id, a.id);
  assert.deepEqual(grown.rooms, ['quarto', 'cozinha']);
  assert.equal(grown.placed.find((p) => p.item === 'puff')!.room, 'cozinha');
  const layout = houseLayout(grown.rooms);
  assert.deepEqual(layout.rooms.map((r) => [r.id, r.x]), [['quarto', 0], ['cozinha', 1600]]);
  assert.equal(layout.width, 3200);
  assert.deepEqual(roomsForSale(grown.rooms).map((r) => r.id), ['jardim']);
  assert.deepEqual(roomsForSale(['quarto']).map((r) => r.id), ['cozinha', 'jardim']);
  // A cidade mostra os cômodos de cada lote ampliado (sem o quarto) e avisa quando a casa cresce.
  const lotOf = (id: string): string => game.status(id).me.house.lotId;
  assert.deepEqual(game.cityState(null).upgrades, { [lotOf(a.id)]: ['cozinha'] });
  let changes = 0;
  game.onCityChange = () => { changes++; };
  game.saveHouse(a.id, { placed: [], chest: [], rooms: ['jardim', 'cozinha'] });
  game.saveHouse(a.id, { placed: [{ item: 'puff', x: 400, y: 0 }], chest: [], rooms: ['cozinha', 'jardim'] });
  assert.equal(changes, 1);
  assert.deepEqual(game.cityState(null).upgrades[lotOf(a.id)], ['cozinha', 'jardim']);
  // Jardim sem cozinha fica colado no quarto.
  assert.deepEqual(houseLayout(['quarto', 'jardim']).rooms.map((r) => [r.id, r.x]), [['quarto', 0], ['jardim', 1600]]);
});

test('veículo: o jogador troca o carro ou a moto em uso e a próxima viagem sai com ele', async () => {
  let clock = Date.now();
  const game = new Game(openDb(':memory:'), () => clock);
  const a = await player(game, 'Ana');
  // Todo personagem novo começa de bicicleta, que é mais lenta que moto e carro.
  assert.equal(VEHICLES[a.car]!.id, 'bike-simples');
  const there = buildCity(0).places.find((p) => p.kind === 'bicicletas')!;
  const byBike = game.startTrip(a.id, { destination: { kind: 'place', id: there.id } }).durationMs;
  // Espera a viagem de bike terminar antes de sair de novo.
  clock += byBike + 1000;
  const moto = VEHICLES.find((v) => v.kind === 'moto')!;
  game.setVehicle(a.id, moto.index);
  assert.equal(game.me(a.id).car, moto.index);
  const place = buildCity(0).places.find((p) => p.kind === 'veiculos')!;
  const back = game.startTrip(a.id, { home: true });
  assert.equal(back.car, moto.index);
  assert.ok(back.durationMs < byBike);
  void place;
  for (const bad of [-1, VEHICLES.length, 1.5, '2', null]) assert.throws(() => game.setVehicle(a.id, bad), { message: 'Veículo inválido.' });
});

test('relógio do jogo: hora de Brasília e luz do dia', () => {
  // 12:00 UTC = 09:00 em Brasília (UTC-3, sem horário de verão desde 2019).
  assert.equal(brasiliaHour(Date.UTC(2026, 10, 29, 12, 0)), 9);
  assert.equal(brasiliaHour(Date.UTC(2026, 0, 15, 2, 30)), 23.5); // 23h30 do dia anterior
  assert.equal(formatClock(brasiliaHour(Date.UTC(2026, 10, 29, 3, 5))), '00:05');
  assert.equal(dayPeriod(3), 'madrugada');
  assert.equal(dayPeriod(9), 'manhã');
  assert.equal(dayPeriod(15), 'tarde');
  assert.equal(dayPeriod(21), 'noite');
  // Meio-dia sem filtro; meia-noite escura e azulada; o fim da tarde fica entre os dois.
  assert.equal(skyTint(12).a, 0);
  assert.equal(sunlight(12), 1);
  assert.ok(skyTint(0).a > 0.5 && skyTint(0).b > skyTint(0).r);
  assert.equal(sunlight(0), 0);
  assert.ok(skyTint(18).a > 0 && skyTint(18).a < skyTint(0).a);
  assert.deepEqual(skyTint(24), skyTint(0));
});

test('pets: ninguém começa com bicho; fome cai com o tempo e comida certa alimenta', () => {
  const player = initialPlayerState();
  assert.deepEqual(player.pets.owned, []);
  const t0 = 1_000_000;
  const dog = adoptPet(player.pets, 'caramelo', t0)!;
  assert.equal(adoptPet(player.pets, 'caramelo', t0), null); // um de cada espécie
  const later = t0 + 3 * 3_600_000;
  assert.ok(petStatus([], dog, later).fome < 40);
  player.pets.food.sementes = 1;
  assert.equal(feedPet(player.pets, [], dog, 'sementes', later), false); // cachorro não come semente
  assert.equal(feedPet(player.pets, [], dog, 'racao', later), false); // sem estoque
  player.pets.food.racao = 1;
  assert.equal(feedPet(player.pets, [], dog, 'racao', later), true);
  assert.equal(player.pets.food.racao, 0);
  assert.ok(petStatus([], dog, later).fome > 70);
  // O progresso salvo passa pela validação: lixo sai, o bicho fica.
  const saved = parsePlayerState(JSON.parse(JSON.stringify({ ...player, pets: { ...player.pets, owned: [...player.pets.owned, { kind: 'dragao' }], items: [{ id: 'caminha', x: 99999 }] } })));
  assert.deepEqual(saved.pets.owned.map((p) => p.kind), ['caramelo']);
  assert.ok(saved.pets.items[0]!.x <= 1500);
});

test('veículos: quanto mais caro, mais rápido, e a viagem respeita a velocidade', () => {
  const byPrice = [...VEHICLES].sort((a, b) => a.price - b.price);
  for (let k = 1; k < byPrice.length; k++) {
    assert.ok(vehicleSpeed(byPrice[k]!.index) > vehicleSpeed(byPrice[k - 1]!.index), `${byPrice[k]!.name} mais rápido que ${byPrice[k - 1]!.name}`);
  }
  const city = buildCity(0);
  const route = planRoute(city, lotAnchor(city.lots[0]!), placeAnchor(city.places[0]!));
  assert.ok(routeDurationMs(route, vehicleSpeed(byPrice.at(-1)!.index)) < routeDurationMs(route, vehicleSpeed(byPrice[0]!.index)) / 2);
});

test('cidade maior e ruas largas sem mudar casas e endereços antigos', () => {
  const city = buildCity(0);
  assert.equal(city.cols, 9);
  assert.equal(city.rows, 7);
  // Endereços da cidade original continuam iguais (as casas dos jogadores já existentes).
  const addr = (id: string) => formatAddress(city.lots.find((l) => l.id === id) ?? city.places.find((p) => p.id === id)!);
  assert.equal(addr('5.0.0'), 'Rua Augusta, 174');
  assert.equal(addr('4.1.3'), 'Rua das Palmeiras, 141');
  assert.equal(addr('0.0'), 'Avenida Paulista, 21');
  // Endereços únicos em toda a cidade (lotes e locais).
  const all = [...city.lots, ...city.places].map(formatAddress);
  assert.equal(new Set(all).size, all.length);
  // Cada faixa tem espaço para o carro de lado (76 px no mapa) com folga.
  assert.ok(ROAD / 2 >= 76 + 8);
});

// ---------------------------------------------------------------- energia, sono, bebidas, missões e agentes
const T0 = Date.UTC(2026, 10, 30, 15, 0); // 12h em Brasília

test('energia: recarga de +1 a cada 10 min de jogo aberto, prática gasta 1 a cada 90 s', () => {
  const p = initialPlayerState();
  p.stats.energia = 90;
  assert.equal(tickRecharge(p, 599), 0);
  assert.equal(secondsToRecharge(p), 1);
  assert.equal(tickRecharge(p, 1), 1);
  assert.equal(p.stats.energia, 91);
  p.stats.energia = 100;
  assert.equal(tickRecharge(p, 800), 0);
  assert.equal(secondsToRecharge(p), null);
  p.stats.energia = 2;
  assert.equal(spendPractice(p, 89, T0), true);
  assert.equal(p.stats.energia, 2);
  assert.equal(spendPractice(p, 1, T0), true);
  assert.equal(p.stats.energia, 1);
  assert.equal(spendPractice(p, 90, T0), false); // acabou a energia: a prática para
  assert.equal(p.stats.energia, 0);
  // Uma barra cheia aguenta 2h30 de prática.
  const full = initialPlayerState();
  assert.equal(spendPractice(full, 2.5 * 3600 - 1, T0), true);
  assert.equal(spendPractice(full, 1, T0), false);
});

test('sono: recupera energia ao longo de horas e rende o dobro à noite', () => {
  const day = initialPlayerState(); day.stats.energia = 0;
  const night = initialPlayerState(); night.stats.energia = 0;
  sleepTick(day, 3600, 14, T0);
  sleepTick(night, 3600, 23, T0);
  assert.equal(day.stats.energia, 30);
  assert.equal(night.stats.energia, 60);
  assert.ok(isNight(2) && isNight(22) && !isNight(6) && !isNight(21.9));
  sleepTick(night, 3 * 3600, 23, T0);
  assert.equal(night.stats.energia, 100); // nunca passa do máximo
});

test('jogo ocioso: o sono segue com o jogo fechado, rende o dobro à noite e para com a barra cheia', () => {
  const p = initialPlayerState();
  p.stats.energia = 10;
  startActivity(p, 'dormir', T0); // 12h em Brasília
  const r = settleAway(p, T0 + 2 * 3600_000)!;
  assert.equal(r.tipo, 'dormir');
  assert.equal(p.stats.energia, 70); // 2 h de dia: +30 por hora
  assert.equal(r.energia, 60);
  assert.equal(r.ended, false);
  assert.equal(p.atividade, null); // volta acordado
  assert.equal(settleAway(p, T0 + 3 * 3600_000), null);
  // À noite rende o dobro e a barra não passa do máximo.
  const night = Date.UTC(2026, 11, 1, 2, 0); // 23h em Brasília
  p.stats.energia = 0;
  startActivity(p, 'dormir', night);
  const full = settleAway(p, night + 5 * 3600_000)!;
  assert.equal(p.stats.energia, 100);
  assert.equal(full.ended, true);
});

test('jogo ocioso: a prática automática segue até a energia acabar, rende a metade e tem teto de 12 h', () => {
  const p = initialPlayerState();
  p.stats.energia = 40; // 40 × 90 s = 1 h de prática
  const cash = p.dinheiro;
  startActivity(p, 'praticar', T0, 'guitarra');
  const r = settleAway(p, T0 + 3 * 3600_000)!;
  assert.equal(r.practiced, 3600);
  assert.equal(p.stats.energia, 0);
  assert.equal(r.ended, true);
  assert.equal(p.afinidade.guitarra.pontos, 3600);
  assert.equal(r.afinidade, 2); // 3600 pontos passam dos 1800 do nível 2
  assert.ok(r.xp > 50 && r.xp < 150, `XP ${r.xp}`);
  assert.ok(r.dinheiro > 0 && p.dinheiro - cash >= r.dinheiro);
  assert.equal(p.especial, 0); // ✦ só ao vivo
  // Recarregar a página logo depois não mostra resumo, e a ausência de dias conta só 12 h.
  p.stats.energia = 100;
  startActivity(p, 'praticar', T0, 'baixo');
  assert.equal(settleAway(p, T0 + 30_000)!.show, false);
  p.stats.energia = 0;
  startActivity(p, 'dormir', T0);
  const days = settleAway(p, T0 + 5 * 24 * 3600_000)!;
  assert.equal(days.capped, true);
  assert.equal(days.seconds, 12 * 3600);
  // Atividade salva com dados ruins é descartada.
  assert.equal(parsePlayerState({ atividade: { tipo: 'praticar', desde: T0 } }).atividade, null);
  assert.deepEqual(parsePlayerState({ atividade: { tipo: 'dormir', desde: T0 } }).atividade, { tipo: 'dormir', desde: T0 });
});

test('bebidas: compra vai para a mochila e beber dá energia (e o bônus)', () => {
  const p = initialPlayerState();
  p.stats.energia = 50;
  assert.equal(buyDrink(p, 'energetico', T0), null);
  assert.equal(p.dinheiro, 500 - 45);
  assert.equal(p.bebidas.energetico, 1);
  assert.equal(drink(p, 'energetico', T0), null);
  assert.equal(p.stats.energia, 80);
  assert.equal(drink(p, 'energetico', T0), 'Você não tem essa bebida na mochila.');
  p.dinheiro = 0;
  assert.equal(buyDrink(p, 'cafe', T0), 'Saldo insuficiente.');
  p.dinheiro = 100; buyDrink(p, 'acai', T0);
  const criatividade = p.stats.criatividade;
  drink(p, 'acai', T0);
  assert.equal(p.stats.criatividade, criatividade + 5);
});

test('missões diárias: 4 por dia, sem repetir tipo, renovam na virada de Brasília e pagam ao resgatar', () => {
  const p = initialPlayerState();
  p.missoes = initialMissions(12345);
  const m = syncMissions(p, T0);
  assert.equal(m.ids.length, 4);
  assert.equal(new Set(m.ids.map((id) => missionById(id)!.event)).size, 4);
  assert.deepEqual(syncMissions(p, T0 + 3_600_000).ids, m.ids); // mesmo dia, mesmas missões
  // 23h59 de Brasília ainda é o mesmo dia; 00h01 já é outro.
  assert.equal(missionDay(Date.UTC(2026, 10, 30, 2, 59)), '2026-11-29');
  assert.equal(missionDay(Date.UTC(2026, 10, 30, 3, 1)), '2026-11-30');
  const first = missionById(m.ids[0]!)!;
  assert.equal(claimMission(p, first.id, T0), 'Complete a missão primeiro.');
  trackMission(p, first.event, first.goal, T0);
  const money = p.dinheiro;
  assert.equal(claimMission(p, first.id, T0), null);
  assert.equal(p.dinheiro, money + first.dinheiro);
  assert.equal(claimMission(p, first.id, T0), 'Recompensa já resgatada.');
  assert.equal(claimMissionBonus(p, T0), 'Resgate todas as missões de hoje primeiro.');
  for (const id of m.ids.slice(1)) { const d = missionById(id)!; trackMission(p, d.event, d.goal, T0); claimMission(p, id, T0); }
  assert.equal(claimMissionBonus(p, T0), null);
  // No dia seguinte, missões novas e progresso zerado.
  const next = syncMissions(p, T0 + 86_400_000);
  assert.equal(next.resgatadas.length, 0);
  assert.equal(next.bonus, false);
  // Prática e orbes contam sozinhos.
  const q = initialPlayerState(); q.missoes = initialMissions(1);
  const qm = syncMissions(q, T0);
  addPractice(q, 'guitarra', 30, T0);
  if (qm.ids.some((id) => missionById(id)!.event === 'praticar')) assert.ok(Object.values(qm.progresso).some((v) => v === 30));
});

test('agentes: Marina de graça no começo; contratar pede nível e dinheiro; mensalidade atrasada bloqueia', () => {
  const p = initialPlayerState();
  assert.equal(currentAgent(p).id, 'marina');
  assert.equal(feeDue(p, T0), 0);
  assert.match(hireAgent(p, 'bruno', T0)!, /nível 3/);
  p.nivel = 3;
  p.dinheiro = 100;
  assert.match(hireAgent(p, 'bruno', T0)!, /Saldo insuficiente/);
  p.dinheiro = 1000;
  assert.equal(hireAgent(p, 'bruno', T0), null);
  assert.equal(p.dinheiro, 1000 - 350 - 50);
  assert.equal(currentAgent(p).id, 'bruno');
  assert.deepEqual(offeredCategories(p, '2026-11-30'), ['garagem', 'bar']);
  // Duas semanas e um dia depois: deve 2 semanas.
  const later = T0 + 15 * 86_400_000;
  assert.equal(feeDue(p, later), 100);
  assert.equal(payFee(p, later), null);
  assert.equal(feeDue(p, later), 0);
});

test('shows: gastam energia, pagam cachê menos comissão e dão fama na categoria', () => {
  const p = initialPlayerState();
  p.stats.energia = 5;
  assert.match(performShow(p, 'garagem', 0, 1, T0) as string, /Energia insuficiente/);
  p.stats.energia = 100;
  p.stats.carisma = 20;
  const money = p.dinheiro;
  const r = performShow(p, 'garagem', 10, 1, T0) as ShowResult;
  assert.equal(r.energia, 10);
  assert.equal(p.stats.energia, 90);
  assert.equal(p.stats.carisma, 10);
  assert.equal(r.bruto, Math.round(120 * 1.1)); // +1% por ponto de carisma
  assert.equal(r.comissao, Math.round(r.bruto * 0.2)); // Marina fica com 20%
  assert.equal(p.dinheiro, money + r.liquido);
  assert.ok(p.career.fama.garagem > 4);
  assert.equal(p.career.fama.bar, 0);
});

test('progresso antigo (sem energia/missões/agente) é lido sem erro', () => {
  const old = { nivel: 2, dinheiro: 300, stats: { energia: 40 }, career: { gigs: [{ name: 'Show autoral', at: T0, paid: false }] } };
  const p = parsePlayerState(old);
  assert.equal(p.stats.energia, 40);
  assert.equal(p.bebidas.energetico, 0);
  assert.equal(p.career.gigs[0]!.categoria, 'garagem');
  assert.equal(p.career.gigs[0]!.local, '2.0');
  assert.equal(currentAgent(p).id, 'marina');
  assert.equal(syncMissions(p, T0).ids.length, 4);
});

test('pets: comem sozinhos do comedouro, sentem fome e carência, e o carinho consola mais quem precisa', () => {
  const player = initialPlayerState();
  const pets = player.pets;
  const t0 = 5_000_000;
  const dog = adoptPet(pets, 'caramelo', t0)!;
  const bird = adoptPet(pets, 'papagaio', t0)!;
  pets.food.racao = 3;
  assert.equal(serveFood(pets, [], 'racao'), false); // sem comedouro não há onde servir
  const items = ['comedouro'] as const;
  assert.equal(serveFood(pets, items, 'racao'), true);
  assert.equal(serveFood(pets, items, 'racao'), true);
  assert.deepEqual([pets.food.racao, pets.bowl.racao], [1, 2]);
  // Cinco horas depois os dois têm fome: o cachorro come a ração; o papagaio fica sem (não é comida dele).
  const later = t0 + 5 * 3_600_000;
  assert.equal(petFeeling(items, dog, later), 'faminto');
  assert.equal(catchUpBowl(pets, items, later), true);
  assert.ok(pets.bowl.racao < 2);
  assert.notEqual(petFeeling(items, dog, later), 'faminto');
  assert.equal(petFeeling(items, bird, later), 'faminto');
  // De barriga vazia o carinho consola pouco; alimentado e triste, consola muito.
  assert.ok(cuddlePet(items, bird, later) <= 4);
  dog.humor = 10; dog.fome = 90; dog.at = later;
  assert.equal(petFeeling(items, dog, later), 'triste');
  assert.ok(cuddlePet(items, dog, later) >= 20);
  assert.equal(cuddlePet(items, dog, later + 1000), 0); // acabou de ganhar carinho
});

test('móveis de pet são peças da casa: vão para o baú, mudam de lugar e os de saves antigos entram na casa', () => {
  const house = initialHouse();
  // Save antigo: os móveis ficavam em PlayerState.pets.items, fora da casa.
  assert.equal(movePetItemsHome(house, [{ id: 'comedouro', x: 960 }, { id: 'caminha', x: 420 }]), true);
  assert.deepEqual(petItemsIn(house), ['comedouro', 'caminha']);
  assert.equal(house.placed.find((p) => p.item === 'comedouro')!.x, 960);
  assert.equal(movePetItemsHome(house, [{ id: 'comedouro', x: 100 }]), false); // já tem um
  // Guardado no baú, o móvel continua sendo da casa, mas sai do quarto (os bichos não o usam).
  house.placed = house.placed.filter((p) => p.item !== 'caminha');
  house.chest.push('caminha');
  assert.ok(ownsFurniture(house, 'caminha'));
  assert.deepEqual(petItemsIn(house), ['comedouro']);
  // A casa salva mantém os móveis de pet (no quarto e no baú).
  const saved = parseHouse(JSON.parse(JSON.stringify(house)));
  assert.deepEqual(petItemsIn(saved), ['comedouro']);
  assert.ok(saved.chest.includes('caminha'));
  assert.equal(furnitureDef('caminha', 'guitarra').slot, 'floor');
});

test('trânsito de moradores: nenhuma rota quebra, nem quando origem e destino caem no mesmo ponto da rua', async () => {
  const { npcTrips } = await import('@vida-musical/shared');
  for (const exp of [0, 3]) {
    const city = buildCity(exp);
    // Dez dias de minutos (todas as combinações de saída e chegada que aparecem na prática).
    for (let m = 0; m < 14_400; m += 9) {
      for (const t of npcTrips(city, m * 60_000)) assert.ok(t.route.length >= 2 && t.route.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
    }
  }
  const city = buildCity(0);
  const a = placeAnchor(city.places[0]!);
  assert.ok(planRoute(city, a, { ...a }).length >= 1);
});

test('prática em segundo plano com coleta automática: rende orbes e gasta energia; sem energia, para', async () => {
  const { practiceCatchUp, ENERGY } = await import('@vida-musical/shared');
  const p = initialPlayerState();
  p.stats.energia = 20;
  const xp0 = p.stats.xp, money0 = p.dinheiro;
  // 10 minutos fora: ~43 orbes (uma a cada 14 s) e 6 de energia (1 a cada 90 s).
  let seed = 7;
  const random = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const r = practiceCatchUp(p, 'guitarra', 600, Date.now(), random);
  assert.ok(r.orbs >= 30 && r.orbs <= 60, `orbes: ${r.orbs}`);
  assert.ok(Math.abs(r.seconds - 600) < 0.01);
  const cost = Math.floor(600 / ENERGY.practiceCostEverySec);
  assert.ok(Math.abs(p.stats.energia - (20 - cost + (r.totals.energia ?? 0))) <= 1, `energia: ${p.stats.energia}`);
  assert.ok(p.stats.xp > xp0 || p.nivel > 1 || p.dinheiro > money0 || Object.keys(r.totals).length > 0);
  // Uma hora fora com pouca energia: para quando acaba, e só esse tempo conta.
  const q = initialPlayerState();
  q.stats.energia = 2;
  const s = practiceCatchUp(q, 'guitarra', 3600, Date.now(), random);
  assert.ok(s.outOfEnergy);
  assert.ok(s.seconds < 200, `segundos: ${s.seconds}`);
  assert.equal(q.stats.energia, 0);
});
