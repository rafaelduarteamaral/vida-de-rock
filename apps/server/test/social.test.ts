// Recursos sociais: moderação do chat (silenciar, denunciar, fila da moderação).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classicLook, toCharacterConfig } from '@vida-musical/shared';
import { openDb } from '../src/db';
import { Game } from '../src/game';
import { Chat } from '../src/chat';
import { Moderation, MODERATION } from '../src/moderation';

async function world(n = 5) {
  let clock = Date.UTC(2026, 11, 3, 15);
  const db = openDb(':memory:');
  const game = new Game(db, () => clock);
  const players: { id: string; account: string; name: string }[] = [];
  for (let i = 0; i < n; i++) {
    const { token } = await game.register({ email: `p${i}@teste.com`, username: `jogador${i}`, password: 'senha-secreta' });
    const account = game.accountByToken(token)!;
    const name = `Pessoa${i}`;
    players.push({ id: game.createCharacter(account, toCharacterConfig(classicLook(), name)).id, account, name });
  }
  return { db, game, players, now: () => clock, tick: (ms: number) => { clock += ms; } };
}

test('moderação: silenciar esconde só para quem silenciou; denúncias de 3 contas silenciam por 24 h', async () => {
  const w = await world();
  const [troll, a, b, c, admin] = w.players as [typeof w.players[0], typeof w.players[0], typeof w.players[0], typeof w.players[0], typeof w.players[0]];
  const mod = new Moderation(w.db, 'jogador4', w.now);
  const chat = new Chat(w.now);
  const msg = chat.send({ id: troll.id, name: troll.name }, 'geral', 'mensagem chata');
  assert.equal(chat.find(msg.id)?.from, troll.id);

  mod.block(a.id, troll.id);
  assert.ok(mod.blockedBy(a.id).has(troll.id));
  assert.ok(!mod.blockedBy(b.id).has(troll.id), 'silenciar vale só para quem silenciou');
  assert.deepEqual(mod.blockedList(a.id).map((x) => x.name), [troll.name]);
  mod.unblock(a.id, troll.id);
  assert.ok(!mod.blockedBy(a.id).has(troll.id));
  assert.throws(() => mod.block(a.id, a.id), { status: 400 });

  assert.throws(() => mod.report(troll.id, msg, 'eu'), { status: 400 }, 'não denuncia a si mesmo');
  assert.equal(mod.report(a.id, msg, 'ofensa').muted, false);
  assert.ok(mod.blockedBy(a.id).has(troll.id), 'quem denuncia também deixa de ver');
  assert.equal(mod.report(a.id, msg, 'de novo').muted, false, 'a mesma conta conta uma vez');
  assert.equal(mod.report(b.id, msg, 'spam').muted, false);
  assert.equal(mod.report(c.id, msg, 'ofensa').muted, true, `${MODERATION.autoMuteReports} contas silenciam`);
  assert.throws(() => mod.assertCanTalk(troll.id), { status: 403 });
  w.tick(MODERATION.autoMuteMs + 1000);
  assert.doesNotThrow(() => mod.assertCanTalk(troll.id), 'o silêncio automático acaba');

  // Fila da moderação: só administradores.
  assert.ok(!mod.isAdmin(a.account));
  assert.ok(mod.isAdmin(admin.account));
  const q = mod.queue();
  assert.equal(q[0]!.targetId, troll.id);
  assert.equal(q[0]!.reporters, 3);
  assert.throws(() => mod.act(a.account, troll.id, 'ban'), { status: 403 });
  assert.equal(mod.act(admin.account, troll.id, 'ban').silenced, true);
  assert.throws(() => mod.assertCanTalk(troll.id), /removido do chat/);
  assert.equal(mod.queue().length, 0, 'decisão tira da fila');
  mod.act(admin.account, troll.id, 'unmute');
  assert.doesNotThrow(() => mod.assertCanTalk(troll.id));
  assert.throws(() => mod.act(admin.account, troll.id, 'apagar-tudo'), { status: 400 });
});

function befriend(db: ReturnType<typeof openDb>, x: string, y: string): void {
  const [a, b] = x < y ? [x, y] : [y, x];
  db.prepare(`INSERT INTO friendships (a, b, requested_by, status) VALUES (?, ?, ?, 'accepted')`).run(a, b, x);
}

test('bandas: cria, convida só amigos, aceita, ensaio pede 2 online e paga todos, show divide a bilheteria', async () => {
  const w = await world(5);
  const { Bands, BANDS } = await import('../src/bands');
  const { Shows } = await import('../src/shows');
  const [lider, amigo, outro, estranho, fa] = w.players as [typeof w.players[0], typeof w.players[0], typeof w.players[0], typeof w.players[0], typeof w.players[0]];
  befriend(w.db, lider.id, amigo.id);
  befriend(w.db, lider.id, outro.id);
  const bands = new Bands(w.db, (a, b) => w.game.areFriends(a, b), w.now);
  const gifts: { player: string; message: string }[] = [];
  bands.reward = (player, _d, message) => gifts.push({ player, message });
  const online = new Set<string>([lider.id]);
  bands.online = (id) => online.has(id);

  assert.throws(() => bands.create(lider.id, 'X'), { status: 400 });
  const band = bands.create(lider.id, 'Os Testadores');
  assert.equal(band.members[0]!.leader, true);
  assert.throws(() => bands.create(amigo.id, 'os testadores'), { status: 409 }, 'nome único');
  assert.throws(() => bands.invite(lider.id, estranho.id), { status: 403 }, 'só amigos');
  bands.invite(lider.id, amigo.id);
  bands.invite(lider.id, outro.id);
  assert.equal(bands.mine(amigo.id).invites[0]!.bandName, 'Os Testadores');
  bands.accept(amigo.id, band.id);
  bands.decline(outro.id, band.id);
  assert.equal(bands.mine(lider.id).band!.members.length, 2);
  assert.equal(bands.mine(outro.id).invites.length, 0);

  assert.throws(() => bands.rehearse(lider.id), /2 integrantes/);
  online.add(amigo.id);
  const r = bands.rehearse(lider.id);
  assert.equal(r.rewarded.length, 2);
  assert.equal(gifts.length, 2);
  assert.throws(() => bands.rehearse(amigo.id), /já ensaiou/);
  assert.ok(BANDS.maxMembers >= 4);

  // Show marcado por um integrante vira show da banda e a bilheteria é dividida.
  const shows = new Shows(w.db, w.now);
  shows.bandOf = (player) => {
    const id = bands.bandIdOf(player);
    return id ? { id, name: bands.nameOf(id), members: bands.members(id).map((m) => ({ id: m.id, name: m.name, instrument: m.instrument })) } : null;
  };
  // Saldo e nível suficientes para marcar e comprar.
  for (const pl of [lider, fa]) {
    const prog = w.game.characterData(pl.id).progress;
    prog.dinheiro = 5000; prog.nivel = 5; prog.stats.fama = 50;
    w.db.prepare('UPDATE players SET progress = ? WHERE id = ?').run(JSON.stringify(prog), pl.id);
  }
  const { show } = shows.create(lider.id, { title: 'Ensaio aberto', category: 'garagem', startsAt: w.now() + 20 * 60_000, price: 40, vipPrice: 0 });
  assert.equal(show.band?.name, 'Os Testadores');
  assert.equal(show.band?.members.length, 2);
  shows.buy(fa.id, show.id, 'normal');
  const open = (id: string) => w.db.prepare('SELECT delta FROM earnings WHERE player_id = ? AND claimed_at IS NULL').all(id) as unknown as { delta: string }[];
  const money = (id: string) => open(id).map((e) => (JSON.parse(e.delta) as { dinheiro?: number }).dinheiro ?? 0).filter((v) => v > 0);
  assert.equal(money(lider.id).length, 1);
  assert.equal(money(amigo.id).length, 1, 'o outro integrante também recebe');
  assert.equal(money(lider.id)[0], money(amigo.id)[0]);

  // Líder sai: a liderança passa; o último a sair apaga a banda.
  bands.leave(lider.id);
  assert.equal(bands.mine(amigo.id).band!.members[0]!.leader, true);
  bands.leave(amigo.id);
  assert.equal(bands.bandIdOf(amigo.id), null);
});

test('paradas e festival: contam a semana, pódio do fim de semana pago uma vez; perfil público', async () => {
  const w = await world(4);
  const { Charts, festivalWindow, weekStart } = await import('../src/charts');
  const { Singles } = await import('../src/singles');
  const [a, b, fan1, fan2] = w.players as [typeof w.players[0], typeof w.players[0], typeof w.players[0], typeof w.players[0]];
  // Semana: segunda 00h de Brasília.
  const ws = weekStart(w.now());
  assert.equal(new Date(ws - 3 * 3_600_000).getUTCDay(), 1, 'a semana começa na segunda');
  const fw = festivalWindow(w.now());
  assert.equal(new Date(fw.start - 3 * 3_600_000).getUTCDay(), 6, 'o festival começa no sábado');

  const singles = new Singles(w.db, w.now);
  for (const pl of [a, b]) {
    const prog = w.game.characterData(pl.id).progress;
    prog.career.songs.push({ id: 's1', name: `Hit de ${pl.name}`, notes: [0, 2, 4] });
    w.db.prepare('UPDATE players SET progress = ? WHERE id = ?').run(JSON.stringify(prog), pl.id);
  }
  const sa = singles.publish(a.id, 's1');
  const sb = singles.publish(b.id, 's1');
  // Durante o festival (sábado): A tem 2 ouvintes, B tem 1.
  w.tick(fw.start + 3_600_000 - w.now());
  singles.play(fan1.id, sa.id); singles.play(fan2.id, sa.id); singles.play(fan1.id, sb.id);
  const gifts: { player: string; message: string }[] = [];
  const charts = new Charts(w.db, () => null, (x, y) => w.game.areFriends(x, y), w.now);
  charts.reward = (player, _d, message) => gifts.push({ player, message });
  const week = charts.weekly();
  assert.equal(week.singles[0]!.id, sa.id);
  assert.equal(week.artists[0]!.id, a.id);
  const live = charts.festival();
  assert.ok(live.live);
  assert.equal(live.standings[0]!.plays, 2);
  assert.equal(gifts.length, 0, 'não paga antes de acabar');
  // Segunda-feira: o festival acabou e o pódio é pago uma vez só.
  w.tick(fw.end + 1000 - w.now());
  const after = charts.festival();
  assert.ok(!after.live);
  assert.deepEqual(after.last!.podium.map((e) => e.id), [a.id, b.id]);
  assert.equal(gifts.length, 2);
  assert.match(gifts[0]!.message, /1º lugar/);
  charts.festival();
  assert.equal(gifts.length, 2, 'não paga de novo');

  const prof = charts.profile(fan1.id, a.id);
  assert.equal(prof.name, a.name);
  assert.equal(prof.singles[0]!.plays, 2);
  assert.deepEqual(prof.medalhas.map((m) => m.place), [1]);
  assert.equal(prof.me, false);
  assert.throws(() => charts.profile(a.id, 'nao-existe'), { status: 404 });
});
