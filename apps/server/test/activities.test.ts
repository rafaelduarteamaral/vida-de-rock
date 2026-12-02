// Atividades nos lugares da cidade e missões da cidade (side quests).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVITIES, PLACE_KIND_LABEL, SIDE_QUESTS, activitiesAt, activityWait, claimQuest, doActivity, initialPlayerState, parsePlayerState, questStatus,
  type PlaceKind,
} from '@vida-musical/shared';

const MIN = 60_000;
const NOW = Date.UTC(2026, 11, 2, 15);

test('todo lugar da cidade tem atividade e todo morador tem missão', () => {
  for (const kind of Object.keys(PLACE_KIND_LABEL) as PlaceKind[]) {
    assert.ok(activitiesAt(kind).length >= 1, `${kind} tem atividade`);
    assert.ok(SIDE_QUESTS.some((q) => q.place === kind), `${kind} tem missão`);
  }
  for (const q of SIDE_QUESTS) for (const a of Object.keys(q.needs)) assert.ok(ACTIVITIES.some((x) => x.id === a && x.place === q.place), `${q.id} pede atividade do lugar`);
});

test('atividade gasta energia, rende, tem espera e conta na missão', () => {
  const p = initialPlayerState();
  p.stats.energia = 100; p.stats.carisma = 10;
  const xp = p.stats.xp;
  const r = doActivity(p, 'treino-forca', NOW, () => 0.5);
  assert.equal(typeof r, 'object');
  assert.equal(p.stats.energia, 85);
  assert.equal(p.stats.carisma, 13);
  assert.equal(p.stats.xp, xp + 10);
  assert.equal((r as { quests: unknown[] }).quests.length, 1, 'rafa-1 ficou pronta');
  assert.match(doActivity(p, 'treino-forca', NOW + 5 * MIN) as string, /de novo em 25 min/);
  assert.equal(activityWait(p, ACTIVITIES.find((a) => a.id === 'treino-forca')!, NOW + 30 * MIN), 0);
  p.stats.energia = 3;
  assert.match(doActivity(p, 'esteira', NOW) as string, /energia/);
});

test('missões em sequência: entregar paga e libera a próxima', () => {
  const p = initialPlayerState();
  p.stats.energia = 100;
  const q1 = SIDE_QUESTS.find((q) => q.id === 'rafa-1')!, q2 = SIDE_QUESTS.find((q) => q.id === 'rafa-2')!;
  assert.equal(questStatus(p, q2), 'locked');
  assert.match(claimQuest(p, 'rafa-1')!, /completa/);
  doActivity(p, 'treino-forca', NOW);
  const money = p.dinheiro;
  assert.equal(claimQuest(p, 'rafa-1'), null);
  assert.equal(p.dinheiro, money + q1.reward.dinheiro!);
  assert.equal(questStatus(p, q1), 'done');
  assert.equal(questStatus(p, q2), 'active');
  assert.match(claimQuest(p, 'rafa-1')!, /já entregou/);
  // Volta do zero: o treino da missão 1 não conta para a 2.
  assert.equal(p.cidade.progresso['rafa-2']?.['treino-forca'] ?? 0, 0);
  const again = parsePlayerState(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(again.cidade.entregues, ['rafa-1']);
});
