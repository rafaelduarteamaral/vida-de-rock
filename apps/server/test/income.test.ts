// Renda do músico e loja ✦: streaming, bicos do dia e o que a moeda especial compra.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FLOOR_TINTS, PRODUCTS, STAGE_JACKETS, STREAMING, WALL_TINTS, collectStream, doGig, finishGig, gigDone, startGig, GIG_PASS, initialPlayerState, parsePlayerState, pendingStream, todaysGigs,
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

test('bicos: o desempenho no minijogo decide o pagamento; mal feito paga só ajuda de custo', () => {
  const play = (score: number): { pay: number; failed?: boolean; bonus?: unknown; started: number; frac: number } => {
    const p = initialPlayerState();
    p.stats.criatividade = 100; p.stats.fama = 100;
    // Um bico com bônus de atributo entre os de hoje (o roadie não tem); sem nenhum, tenta outro dia.
    let day = NOW;
    while (!todaysGigs(p, day).some((j) => j.bonus)) day += 86_400_000;
    const job = todaysGigs(p, day).find((j) => j.bonus)!;
    const started = startGig(p, job.id, day);
    assert.equal(typeof started, 'object');
    assert.ok(gigDone(p, job.id, day), 'começar já marca o bico: não dá para tentar de novo');
    assert.equal(typeof startGig(p, job.id, day), 'string');
    const r = finishGig(p, job, score, day, () => 0.5);
    assert.ok(r.pay >= 0 && r.pay <= job.pay[1]);
    return { ...r, started: job.pay[0], frac: (r.pay - job.pay[0]) / (job.pay[1] - job.pay[0]) };
  };
  const great = play(1), ok = play(0.6), bad = play(GIG_PASS - 0.01);
  assert.ok(great.frac > ok.frac, 'jogar melhor paga mais (dentro da faixa do bico)');
  assert.ok(great.bonus, 'jogo bom dá o bônus de atributo');
  assert.ok(bad.failed && !bad.bonus);
  assert.ok(bad.pay < bad.started, 'mal feito fica abaixo do mínimo da faixa');
  assert.ok(Number.isFinite(play(Number.NaN).pay), 'desempenho inválido conta como zero');
});

test('moeda especial só compra aparência (GDD 15): roupas, paredes e pisos, nunca recursos', () => {
  const premium = PRODUCTS.filter((p) => p.especial);
  assert.ok(premium.length >= 8);
  for (const p of premium) {
    assert.ok(['outer', 'parede', 'piso'].includes(p.slot), `${p.id} é cosmético`);
    assert.equal(p.shop, 'online');
    assert.ok(p.slot !== 'outer' || STAGE_JACKETS[p.value], `${p.id} tem cor de jaqueta`);
    assert.ok(p.slot !== 'parede' || WALL_TINTS[p.value], `${p.id} tem cor de parede`);
    assert.ok(p.slot !== 'piso' || FLOOR_TINTS[p.value], `${p.id} tem cor de piso`);
  }
});

test('progresso antigo sem renda é lido sem erro', () => {
  const p = parsePlayerState({ dinheiro: 10 });
  assert.equal(p.renda.bicosFeitos.length, 0);
});

test('loja ✦ sem chave do Stripe fica desligada e não cobra', async () => {
  const premium = new Premium(openDb(':memory:'), '');
  assert.equal(premium.info().enabled, false);
  await assert.rejects(premium.checkout('x', 'palheta', 'http://localhost'), /em breve/);
  assert.deepEqual(await premium.claim('x'), { coins: 0, walletCents: 0 });
});

test('loja ✦ aceita chave secreta ou restrita do Stripe', () => {
  const db = openDb(':memory:');
  assert.equal(new Premium(db, 'rk_live_x').enabled, true);
  assert.equal(new Premium(db, 'sk_test_x').enabled, true);
  assert.equal(new Premium(db, 'pk_live_x').enabled, false, 'chave publicável não serve');
});
