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
