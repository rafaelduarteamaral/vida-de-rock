// Progressão médio-difícil: curva de XP, prêmio por nível, XP das atividades e a prática que não se paga.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENERGY, PRACTICE, SHOW_DEFS, grantXp, initialPlayerState, levelReward, performShow, rollOrb, xpForNextLevel } from '@vida-musical/shared';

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

test('prática: ~0,4 XP/s, criatividade devagar e a energia das orbes não paga a prática', () => {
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
  assert.ok(perSec('xp') > 0.25 && perSec('xp') < 0.5, `XP/s ${perSec('xp')}`);
  assert.ok(perSec('energia') < 1 / ENERGY.practiceCostEverySec, `energia/s ${perSec('energia')}`);
  assert.ok(50 / perSec('criatividade') > 10 * 60, 'uma música (50 de criatividade) leva mais de 10 min de prática');
});
