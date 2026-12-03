// VIP: assinatura (Stripe simulado) e o personagem jogando com o navegador fechado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VIP, awayEarnings, classicLook, toCharacterConfig } from '@vida-musical/shared';
import { openDb } from '../src/db';
import { Game } from '../src/game';
import { Shows } from '../src/shows';
import { Vip } from '../src/vip';

const H = 3_600_000;

async function world() {
  let clock = Date.UTC(2026, 11, 3, 15);
  const db = openDb(':memory:');
  const game = new Game(db, () => clock);
  const shows = new Shows(db, () => clock);
  const { token } = await game.register({ email: 'vip@teste.com', username: 'assinante', password: 'senha-secreta' });
  const account = game.accountByToken(token)!;
  const player = game.createCharacter(account, toCharacterConfig(classicLook(), 'Assinante')).id;
  // Stripe de mentira: a sessão termina paga e a assinatura vale um mês a partir de agora.
  const calls: string[] = [];
  const sub = { status: 'active', current_period_end: 0, cancel_at_period_end: false };
  const stripe = async (method: 'GET' | 'POST', path: string, form?: Record<string, string>): Promise<Record<string, unknown>> => {
    calls.push(`${method} ${path}`);
    if (method === 'POST' && path === '/checkout/sessions') {
      assert.equal(form?.mode, 'subscription');
      assert.equal(form?.['line_items[0][price_data][unit_amount]'], String(VIP.priceCents));
      assert.equal(form?.['line_items[0][price_data][recurring][interval]'], 'month');
      return { id: 'cs_1', url: 'https://checkout.stripe.test/cs_1' };
    }
    if (path === '/checkout/sessions/cs_1') return { id: 'cs_1', status: 'complete', client_reference_id: account, subscription: 'sub_1', customer: 'cus_1' };
    if (path === '/subscriptions/sub_1') return { id: 'sub_1', ...sub };
    if (path === '/billing_portal/sessions') return { url: 'https://portal.stripe.test/x' };
    throw new Error(`inesperado: ${method} ${path}`);
  };
  const vip = new Vip(db, 'sk_test_x', (p, d, m) => shows.gift(p, d, m), () => clock, stripe);
  return { db, vip, shows, account, player, sub, calls, now: () => clock, tick: (ms: number) => { clock += ms; } };
}

test('VIP: assinar pelo Checkout, conferir a assinatura e abrir o portal', async () => {
  const w = await world();
  assert.equal(w.vip.status(w.account).active, false);
  await assert.rejects(w.vip.portal(w.account, 'http://x'), /ainda não tem assinatura/);
  const { url } = await w.vip.checkout(w.account, 'http://x');
  assert.match(url, /checkout\.stripe\.test/);
  w.sub.current_period_end = Math.floor((w.now() + 30 * 24 * H) / 1000);
  const st = await w.vip.refresh(w.account, true);
  assert.equal(st.active, true);
  assert.equal(st.renews, true);
  // Já é VIP e renova: não abre outro pagamento.
  await assert.rejects(w.vip.checkout(w.account, 'http://x'), /já é VIP/);
  assert.match((await w.vip.portal(w.account, 'http://x')).url, /portal\.stripe\.test/);
});

test('VIP: ausência longa vira bicos pagos pela caixa de entrada, no máximo 8 h e só uma vez', async () => {
  const w = await world();
  await w.vip.checkout(w.account, 'http://x');
  w.sub.current_period_end = Math.floor((w.now() + 30 * 24 * H) / 1000);
  await w.vip.refresh(w.account, true);
  w.vip.touch(w.account);
  w.tick(5 * H); // fechou o navegador por 5 h
  w.vip.touch(w.account);
  await w.vip.settleFor(w.player);
  const got = w.shows.claim(w.player);
  const expected = awayEarnings(5 * H, 1)!;
  assert.equal(got.dinheiro, expected.dinheiro);
  assert.equal(got.xp, expected.xp);
  assert.match(got.messages[0]!, /VIP: enquanto você esteve fora \(5 h\), seu personagem fez 4 bicos/);
  // Conferir de novo não paga outra vez.
  await w.vip.settleFor(w.player);
  assert.equal(w.shows.claim(w.player).dinheiro, 0);
  // 20 h fora: paga só 8 h.
  w.tick(20 * H);
  w.vip.touch(w.account);
  await w.vip.settleFor(w.player);
  assert.equal(w.shows.claim(w.player).dinheiro, awayEarnings(VIP.maxAwayHours * H, 1)!.dinheiro);
  // Uma pausa curta (10 min) não conta como ausência.
  w.tick(10 * 60_000);
  w.vip.touch(w.account);
  await w.vip.settleFor(w.player);
  assert.equal(w.shows.claim(w.player).messages.length, 0);
});

test('VIP: quem não é VIP (ou cancelou) não ganha nada fora', async () => {
  const w = await world();
  w.vip.touch(w.account);
  w.tick(6 * H);
  w.vip.touch(w.account);
  await w.vip.settleFor(w.player);
  assert.equal(w.shows.claim(w.player).messages.length, 0);
  // Assinou, depois a assinatura foi cancelada e acabou.
  await w.vip.checkout(w.account, 'http://x');
  w.sub.current_period_end = Math.floor((w.now() + H) / 1000);
  await w.vip.refresh(w.account, true);
  w.sub.status = 'canceled';
  w.tick(6 * H);
  w.vip.touch(w.account);
  await w.vip.settleFor(w.player);
  assert.equal(w.vip.status(w.account).active, false);
  assert.equal(w.shows.claim(w.player).messages.length, 0);
});
