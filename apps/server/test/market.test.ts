// Mercado da comunidade: saldo, drops grátis jogando, tiragem limitada, anúncios e compras.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MARKET, RARE_ITEMS, classicLook, initialPlayerState, sellerGets, toCharacterConfig } from '@vida-musical/shared';
import { openDb } from '../src/db';
import { Game } from '../src/game';
import { Market } from '../src/market';
import { Premium } from '../src/premium';

async function world(seed = 1) {
  const db = openDb(':memory:');
  const game = new Game(db);
  let clock = Date.UTC(2026, 11, 2, 12);
  let s = seed;
  const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const market = new Market(db, () => clock, random);
  const make = async (user: string, level = 5) => {
    const acc = game.accountByToken((await game.register({ email: `${user}@teste.com`, username: user, password: 'senha-secreta' })).token)!;
    const id = game.createCharacter(acc, toCharacterConfig(classicLook(), user)).id;
    const p = initialPlayerState(); p.nivel = level; game.saveProgress(id, p);
    return { id, acc };
  };
  return { db, game, market, make, tick: (ms: number) => { clock += ms; } };
}

test('drop semanal: grátis jogando, pede nível, uma vez por semana por conta', async () => {
  const w = await world();
  const low = await w.make('novato', 1);
  assert.throws(() => w.market.claimDrop(low.id), { status: 403 });
  const a = await w.make('artista');
  const item = w.market.claimDrop(a.id);
  assert.ok(item && RARE_ITEMS.some((d) => d.id === item.def));
  assert.equal(item!.serial, 1);
  assert.throws(() => w.market.claimDrop(a.id), { status: 409 });
  assert.equal(w.market.me(a.id).canDrop, false);
  w.tick(MARKET.dropEveryMs);
  assert.ok(w.market.claimDrop(a.id));
  assert.equal(w.market.me(a.id).items.length, 2);
});

test('tiragem limitada: nunca existem mais itens do que a tiragem', async () => {
  const w = await world(7);
  const players = [];
  for (let i = 0; i < 40; i++) players.push(await w.make(`jogador${i}`));
  for (let round = 0; round < 30; round++) {
    for (const p of players) { try { w.market.claimDrop(p.id); } catch { /* semana */ } }
    w.tick(MARKET.dropEveryMs);
  }
  for (const d of RARE_ITEMS) {
    const n = (w.db.prepare('SELECT COUNT(*) AS n, MAX(serial) AS m FROM rare_items WHERE def = ?').get(d.id) as { n: number; m: number | null });
    assert.ok(n.n <= d.supply, `${d.id}: ${n.n} de ${d.supply}`);
    if (n.n) assert.equal(n.m, n.n, 'números de série sem buracos');
  }
});

test('venda: comprador paga com o saldo, vendedor recebe menos a taxa e o item muda de dono', async () => {
  const w = await world();
  const seller = await w.make('vendedor');
  const buyer = await w.make('comprador');
  const item = w.market.claimDrop(seller.id)!;
  assert.throws(() => w.market.list(seller.id, item.id, 10), { status: 400 }, 'preço mínimo');
  const listing = w.market.list(seller.id, item.id, 5000);
  assert.throws(() => w.market.list(seller.id, item.id, 6000), { status: 409 }, 'já à venda');
  assert.throws(() => w.market.list(buyer.id, item.id, 6000), { status: 404 }, 'item de outro');
  assert.throws(() => w.market.buy(buyer.id, listing.id), { status: 402 }, 'sem saldo');
  w.market.creditInTx(buyer.acc, 7000, 'teste', 'x');
  assert.throws(() => w.market.buy(seller.id, listing.id), { status: 409 }, 'não compra o próprio');
  const got = w.market.buy(buyer.id, listing.id);
  assert.equal(got.id, item.id);
  assert.equal(w.market.balance(buyer.acc), 2000);
  assert.equal(w.market.balance(seller.acc), sellerGets(5000));
  assert.equal(w.market.me(buyer.id).items[0]!.id, item.id);
  assert.equal(w.market.me(seller.id).items.length, 0);
  assert.throws(() => w.market.buy(buyer.id, listing.id), { status: 404 }, 'não vende duas vezes');
  const cat = w.market.catalog().find((c) => c.def === item.def)!;
  assert.equal(cat.lastSaleCents, 5000);
  assert.equal(w.market.item(buyer.id, item.def).sales.length, 1);
});

test('cancelar anúncio devolve o item para a vitrine pessoal', async () => {
  const w = await world();
  const a = await w.make('anunciante');
  const item = w.market.claimDrop(a.id)!;
  const l = w.market.list(a.id, item.id, 900);
  assert.equal(w.market.me(a.id).items[0]!.listed, l.id);
  w.market.cancel(a.id, l.id);
  assert.equal(w.market.me(a.id).items[0]!.listed, undefined);
  assert.equal(w.market.catalog().find((c) => c.def === item.def)!.listings, 0);
});

test('recarga de saldo sem Stripe configurado fica desligada', async () => {
  const w = await world();
  const premium = new Premium(w.db, '', w.market);
  await assert.rejects(premium.checkout('x', 'saldo10', 'http://localhost'), /em breve/);
  assert.deepEqual(await premium.claim('x'), { coins: 0, walletCents: 0 });
});
