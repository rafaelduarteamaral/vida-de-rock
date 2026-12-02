// Renda do músico e loja ✦: streaming, bicos do dia e o que a moeda especial compra.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STREAMING, collectStream, doGig, gigDone, initialPlayerState, parsePlayerState, pendingStream, spendSpecial, todaysGigs,
} from '@vida-musical/shared';
import { openDb } from '../src/db';
import { Premium } from '../src/premium';

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 1, 15);

test('streaming: rende por música e pela fama, acumula até 12 h e zera ao coletar', () => {
  const p = initialPlayerState();
  p.renda.streamAt = NOW - 30 * HOUR;
  assert.equal(pendingStream(p, NOW).money, 0, 'sem música gravada não rende');
  p.career.songs.push({ name: 'A', notes: [1] }, { name: 'B', notes: [2] });
  p.stats.fama = 20;
  const pend = pendingStream(p, NOW);
  assert.equal(pend.money, Math.floor(STREAMING.maxHours * 2 * (STREAMING.perSongHour + 20 * STREAMING.perFameHour)));
  assert.ok(pend.full);
  const before = p.dinheiro;
  assert.equal(collectStream(p, NOW), pend.money);
  assert.equal(p.dinheiro, before + pend.money);
  assert.equal(pendingStream(p, NOW).money, 0);
});

test('bicos: 3 por dia, gastam energia, pagam dentro da faixa e não repetem no mesmo dia', () => {
  const p = initialPlayerState();
  p.stats.criatividade = 100; p.stats.fama = 100;
  const jobs = todaysGigs(p, NOW);
  assert.equal(jobs.length, 3);
  assert.equal(new Set(jobs.map((j) => j.id)).size, 3);
  const job = jobs[0]!;
  const money = p.dinheiro, energy = p.stats.energia;
  const r = doGig(p, job.id, NOW, () => 0.5);
  assert.equal(typeof r, 'object');
  const pay = (r as { pay: number }).pay;
  assert.ok(pay >= job.pay[0] && pay <= job.pay[1]);
  assert.equal(p.dinheiro, money + pay);
  assert.equal(p.stats.energia, energy - job.energia);
  assert.ok(gigDone(p, job.id, NOW));
  assert.equal(typeof doGig(p, job.id, NOW), 'string', 'não repete no mesmo dia');
  assert.ok(!gigDone(p, job.id, NOW + 24 * HOUR), 'no dia seguinte libera');
  p.stats.energia = 0;
  assert.match(doGig(p, jobs[1]!.id, NOW) as string, /energia/);
});

test('moeda especial: energia cheia, câmbio, liberar bicos e contrato de gravadora', () => {
  const p = initialPlayerState();
  p.especial = 100;
  p.stats.energia = 10;
  assert.ok(spendSpecial(p, 'energia', NOW).ok);
  assert.equal(p.stats.energia, 100);
  assert.equal(spendSpecial(p, 'energia', NOW).ok, false, 'cheia não gasta');
  const money = p.dinheiro;
  assert.ok(spendSpecial(p, 'cambio', NOW).ok);
  assert.equal(p.dinheiro, money + 400);
  assert.equal(spendSpecial(p, 'bicos', NOW).ok, false, 'sem bico feito não gasta');
  p.career.songs.push({ name: 'A', notes: [1] });
  p.renda.streamAt = NOW;
  assert.ok(spendSpecial(p, 'gravadora', NOW).ok);
  assert.equal(pendingStream(p, NOW + HOUR).money, Math.floor(2 * (STREAMING.perSongHour + p.stats.fama * STREAMING.perFameHour)));
  assert.equal(p.especial, 100 - 15 - 10 - 40);
  p.especial = 3;
  assert.equal(spendSpecial(p, 'cambio', NOW).ok, false);
  assert.equal(p.especial, 3);
});

test('progresso antigo sem renda é lido sem erro', () => {
  const p = parsePlayerState({ dinheiro: 10 });
  assert.equal(p.renda.bicosFeitos.length, 0);
});

test('loja ✦ sem chave do Stripe fica desligada e não cobra', async () => {
  const premium = new Premium(openDb(':memory:'), '');
  assert.equal(premium.info().enabled, false);
  await assert.rejects(premium.checkout('x', 'palheta', 'http://localhost'), /em breve/);
  assert.deepEqual(await premium.claim('x'), { coins: 0 });
});

test('loja ✦ aceita chave secreta ou restrita do Stripe', () => {
  const db = openDb(':memory:');
  assert.equal(new Premium(db, 'rk_live_x').enabled, true);
  assert.equal(new Premium(db, 'sk_test_x').enabled, true);
  assert.equal(new Premium(db, 'pk_live_x').enabled, false, 'chave publicável não serve');
});
