// Renda do músico e loja ✦: streaming, bicos do dia e o que a moeda especial compra.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FLOOR_TINTS, PRODUCTS, STAGE_JACKETS, STREAMING, WALL_TINTS, collectStream, doGig, finishGig, gigDone, gigEnergy, gigWeather, startGig, GIG_PASS, initialPlayerState, parsePlayerState, pendingStream, todaysGigs,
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
  const w = gigWeather(p, job.id, NOW);
  const cost = gigEnergy(p, job, NOW);
  const r = doGig(p, job.id, NOW, () => 0.5);
  assert.equal(typeof r, 'object');
  const pay = (r as { pay: number }).pay;
  // O clima de agora (chuva, sol de verão) mexe no pagamento: a faixa vale com o multiplicador.
  assert.ok(pay >= Math.floor(job.pay[0] * w.pay) && pay <= Math.ceil(job.pay[1] * w.pay), `pay ${pay} (clima ×${w.pay})`);
  assert.equal(p.dinheiro, money + pay);
  assert.equal(p.stats.energia, energy - cost);
  assert.equal(p.extras.contadores.bicos, 1);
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
    assert.ok(r.pay >= 0 && r.pay <= Math.ceil(job.pay[1] * 1.25));
    const m = gigWeather(p, job.id, day).pay;
    return { ...r, started: job.pay[0] * m, frac: (r.pay / m - job.pay[0]) / (job.pay[1] - job.pay[0]) };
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

test('prêmio diário: um por dia, sequência sobe em dias seguidos e volta a 1 se faltar um dia', async () => {
  const { claimDaily, dailyStatus, DAILY_REWARDS } = await import('@vida-musical/shared');
  const { grantXp } = await import('@vida-musical/shared');
  const p = initialPlayerState();
  const DAY = 24 * HOUR;
  const start = p.dinheiro;
  const r1 = claimDaily(p, NOW, grantXp);
  assert.equal(typeof r1, 'object');
  assert.equal((r1 as { seq: number }).seq, 1);
  assert.equal(p.dinheiro, start + DAILY_REWARDS[0]!.dinheiro, 'dia 1 paga o primeiro prêmio (o XP não sobe de nível aqui)');
  assert.equal(typeof claimDaily(p, NOW + HOUR, grantXp), 'string', 'uma vez por dia');
  for (let d = 1; d < 7; d++) assert.equal((claimDaily(p, NOW + d * DAY, grantXp) as { seq: number }).seq, d + 1);
  const especial = p.especial;
  assert.ok(especial >= (DAILY_REWARDS[6]!.especial ?? 0), 'o 7º dia dá ✦');
  assert.equal(p.extras.diario.melhor, 7);
  // Pulou um dia: volta para 1.
  assert.equal(dailyStatus(p, NOW + 8 * DAY).seq, 1);
  assert.equal((claimDaily(p, NOW + 8 * DAY, grantXp) as { seq: number }).seq, 1);
  assert.equal(p.extras.diario.melhor, 7, 'a melhor sequência fica');
});

test('conquistas: as antigas entram sem prêmio na primeira vez; as novas pagam uma vez', async () => {
  const { checkAchievements } = await import('@vida-musical/shared');
  const p = initialPlayerState();
  p.nivel = 6;
  const money = p.dinheiro;
  const first = checkAchievements(p, NOW);
  assert.ok(first.some((a) => a.def.id === 'nivel-5'));
  assert.ok(first.every((a) => !a.rewarded));
  assert.equal(p.dinheiro, money, 'o que já estava feito não paga');
  p.extras.contadores.bicos = 10;
  const next = checkAchievements(p, NOW);
  assert.deepEqual(next.map((a) => a.def.id), ['bicos-10']);
  assert.ok(next[0]!.rewarded);
  assert.equal(p.dinheiro, money + 150);
  assert.equal(checkAchievements(p, NOW).length, 0, 'não paga duas vezes');
  // Progresso salvo e lido de volta mantém as conquistas.
  const back = parsePlayerState(JSON.parse(JSON.stringify(p)));
  assert.ok(back.extras.conquistas['bicos-10']);
});

test('clima nos bicos: chuva esvazia a rua (guarda-chuva salva), frio cansa (casaco salva)', async () => {
  const { gigWeather, UMBRELLA_ID, COAT_ID } = await import('@vida-musical/shared');
  const p = initialPlayerState();
  const rain = gigWeather(p, 'chapeu', NOW, { weather: 'chuva', season: 'verão' });
  assert.ok(rain.pay < 1 && rain.note);
  assert.equal(gigWeather(p, 'roadie', NOW, { weather: 'chuva', season: 'verão' }).pay, 1, 'bico fechado não sente a chuva');
  assert.ok(gigWeather(p, 'aula', NOW, { weather: 'chuva', season: 'verão' }).pay > 1, 'chuva rende aula extra');
  assert.ok(gigWeather(p, 'chapeu', NOW, { weather: 'sol', season: 'verão' }).pay > 1, 'sol de verão enche a Paulista');
  assert.ok(gigWeather(p, 'roadie', NOW, { weather: 'neve', season: 'inverno' }).energy > 1, 'frio cansa');
  p.career.owned.push(UMBRELLA_ID, COAT_ID);
  assert.ok(gigWeather(p, 'chapeu', NOW, { weather: 'chuva', season: 'verão' }).pay > rain.pay);
  assert.equal(gigWeather(p, 'roadie', NOW, { weather: 'neve', season: 'inverno' }).energy, 1);
});
