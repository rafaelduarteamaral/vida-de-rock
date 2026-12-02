// Progressão médio-difícil: curva de XP, prêmio por nível, XP das atividades e a prática que não se paga.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DECAY, ENERGY, PRACTICE, SHOW_DEFS, grantXp, initialPlayerState, levelReward, parsePlayerState, performShow, rollOrb, tickDecay, xpForNextLevel } from '@vida-musical/shared';

test('curva: cada nível pede mais XP que o anterior e o 10 está longe', () => {
  let total = 0;
  for (let l = 1; l < 30; l++) assert.ok(xpForNextLevel(l + 1) > xpForNextLevel(l));
  for (let l = 1; l < 10; l++) total += xpForNextLevel(l);
  assert.equal(xpForNextLevel(1), 120);
  assert.ok(total > 15_000, `até o nível 10: ${total} XP`);
});

test('subir de nível paga o prêmio, mesmo subindo vários de uma vez', () => {
  const p = initialPlayerState();
  p.stats.xp = 0;
  const money = p.dinheiro;
  assert.equal(grantXp(p, xpForNextLevel(1) + xpForNextLevel(2)), true);
  assert.equal(p.nivel, 3);
  assert.equal(p.dinheiro, money + levelReward(2) + levelReward(3));
  assert.equal(grantXp(p, 0), false);
});

test('shows dão XP conforme o tamanho do local', () => {
  const p = initialPlayerState();
  p.stats.xp = 0;
  const r = performShow(p, 'garagem', 0, 1) as { xp: number };
  assert.equal(r.xp, SHOW_DEFS.garagem.xp);
  assert.equal(p.stats.xp, SHOW_DEFS.garagem.xp);
});

test('prática: ~600 XP por barra de energia, criatividade devagar e a energia das orbes não paga a prática', () => {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const gain: Record<string, number> = {};
  const N = 20_000;
  for (let i = 0; i < N; i++) {
    const o = rollOrb(1, random);
    gain[o.kind] = (gain[o.kind] ?? 0) + o.value;
  }
  const orbsPerSec = 2 / (PRACTICE.spawnInterval[0] + PRACTICE.spawnInterval[1]);
  const perSec = (k: string) => ((gain[k] ?? 0) / N) * orbsPerSec;
  // Uma barra de energia (100 × ENERGY.practiceCostEverySec segundos de prática) rende de 400 a 800 XP.
  const perBar = perSec('xp') * 100 * ENERGY.practiceCostEverySec;
  assert.ok(perBar > 400 && perBar < 800, `XP por barra ${perBar}`);
  assert.ok(perSec('energia') < 1 / ENERGY.practiceCostEverySec, `energia/s ${perSec('energia')}`);
  assert.ok(50 / perSec('criatividade') > 10 * 60, 'uma música (50 de criatividade) leva mais de 10 min de prática');
});

test('queda: fama, carisma e criatividade caem com o tempo de jogo até o piso, e a fama tem piso pelo nível', () => {
  const p = initialPlayerState();
  p.nivel = 6;
  p.stats.fama = 100; p.stats.carisma = 100; p.stats.criatividade = 100;
  let drops = { fama: 0, carisma: 0, criatividade: 0 };
  // 1 hora de jogo aberto, de segundo em segundo.
  for (let i = 0; i < 3600; i++) {
    const d = tickDecay(p, 1);
    for (const k of Object.keys(d) as (keyof typeof drops)[]) drops[k] += d[k]!;
  }
  assert.equal(drops.fama, 3600 / DECAY.fama.every);
  assert.equal(drops.carisma, 3600 / DECAY.carisma.every);
  assert.equal(drops.criatividade, 3600 / DECAY.criatividade.every);
  // Muito tempo depois, para no piso.
  for (let i = 0; i < 200; i++) tickDecay(p, 3600);
  assert.equal(p.stats.fama, DECAY.fama.floor(6));
  assert.equal(p.stats.carisma, DECAY.carisma.floor());
  assert.equal(p.stats.criatividade, DECAY.criatividade.floor());
  // Abaixo do piso não cai, e o relógio não acumula.
  p.stats.carisma = 5;
  drops = { fama: 0, carisma: 0, criatividade: 0 };
  assert.deepEqual(tickDecay(p, 10_000), {});
  assert.equal(p.vitals.carismaSeg, 0);
});

test('progresso salvo antes da queda (sem os relógios novos) é lido sem erro', () => {
  const p = parsePlayerState({ vitals: { recargaSeg: 10, praticaSeg: 3, sonoSeg: 5 } });
  assert.equal(p.vitals.famaSeg, 0);
  assert.equal(p.vitals.recargaSeg, 10);
});
