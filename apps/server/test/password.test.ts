// Recuperação de senha: código de uso único, expira em 1 hora, não revela e-mails e desconecta tudo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db';
import { Game } from '../src/game';

test('recuperar senha: código vale uma vez, troca a senha e derruba as sessões antigas', async () => {
  let clock = Date.UTC(2026, 11, 2, 12);
  const game = new Game(openDb(':memory:'), () => clock);
  const { token: session } = await game.register({ email: 'Ana@Teste.com', username: 'ana', password: 'senha-antiga' });
  assert.equal(game.requestPasswordReset('ninguem@teste.com'), null, 'e-mail sem conta não gera código');
  assert.throws(() => game.requestPasswordReset('nao-e-email'), { status: 400 });
  const r = game.requestPasswordReset('  ana@teste.COM ')!;
  assert.equal(r.username, 'ana');
  await assert.rejects(game.resetPassword(r.token, '123'), { status: 400 }, 'senha curta');
  await game.resetPassword(r.token, 'senha-nova');
  assert.equal(game.accountByToken(session), undefined, 'sessão antiga caiu');
  await assert.rejects(game.login('ana', 'senha-antiga'), { status: 403 });
  assert.ok((await game.login('ana@teste.com', 'senha-nova')).token);
  await assert.rejects(game.resetPassword(r.token, 'outra-senha'), { status: 400 }, 'não usa duas vezes');
});

test('recuperar senha: o link expira em 1 hora e há limite de pedidos', async () => {
  let clock = Date.UTC(2026, 11, 2, 12);
  const game = new Game(openDb(':memory:'), () => clock);
  await game.register({ email: 'bia@teste.com', username: 'bia', password: 'senha-antiga' });
  const r = game.requestPasswordReset('bia@teste.com')!;
  clock += 61 * 60_000;
  await assert.rejects(game.resetPassword(r.token, 'senha-nova'), { status: 400, message: /expirou/ });
  assert.ok(game.requestPasswordReset('bia@teste.com'));
  assert.ok(game.requestPasswordReset('bia@teste.com'));
  assert.ok(game.requestPasswordReset('bia@teste.com'));
  assert.equal(game.requestPasswordReset('bia@teste.com'), null, 'quarto pedido na mesma hora não sai');
});
