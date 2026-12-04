// Estações e clima: iguais para todos (só dependem da hora), uma estação por semana, tempo a cada 2 h.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEASONS, WEATHER_ODDS, WEATHER_SLOT_MS, daysToNextSeason, forecast, isChristmasTime, seasonAt, weatherAt } from '@vida-musical/shared';

const NOW = Date.UTC(2026, 11, 2, 22);
const DAY = 86_400_000;

test('estações: uma por semana, em ordem, começando pelo verão nesta semana', () => {
  assert.equal(seasonAt(NOW), 'verão');
  const seen = [0, 1, 2, 3, 4].map((w) => seasonAt(NOW + w * 7 * DAY));
  assert.deepEqual(seen, ['verão', 'outono', 'inverno', 'primavera', 'verão']);
  const left = daysToNextSeason(NOW);
  assert.ok(left >= 1 && left <= 7);
  assert.notEqual(seasonAt(NOW + left * DAY), seasonAt(NOW));
  for (const s of SEASONS) assert.ok(Math.abs(Object.values(WEATHER_ODDS[s]).reduce((a, b) => a + b, 0) - 1) < 1e-9, s);
});

test('clima: igual para todo mundo, muda a cada 2 h, neve só no inverno, troca suave', () => {
  assert.deepEqual(weatherAt(NOW), weatherAt(NOW));
  const counts: Record<string, number> = {};
  for (let i = 0; i < 6000; i++) {
    const t = NOW + i * WEATHER_SLOT_MS;
    const w = weatherAt(t);
    counts[w.weather] = (counts[w.weather] ?? 0) + 1;
    if (w.weather === 'neve' && !isChristmasTime(t)) assert.equal(w.season, 'inverno');
  }
  for (const k of ['sol', 'nublado', 'chuva', 'tempestade', 'vento', 'neve']) assert.ok((counts[k] ?? 0) > 100, `${k}: ${counts[k]}`);
  const w = weatherAt(NOW);
  assert.ok(w.blend >= 0 && w.blend <= 1);
  assert.ok(w.changesAt > NOW && w.changesAt - NOW <= WEATHER_SLOT_MS);
  const f = forecast(NOW, 3);
  assert.equal(f[0]!.at, w.changesAt);
  assert.equal(f[0]!.weather, weatherAt(w.changesAt).weather);
  assert.equal(weatherAt(w.changesAt).previous, w.weather);
});

test('Natal: neva três vezes por dia (8h, 14h e 20h de Brasília), só entre 1º/12 e 6/1', () => {
  const brt = (m: number, d: number, h: number, y = 2026): number => Date.UTC(y, m, d, h + 3, 30);
  for (const h of [8, 9, 14, 15, 20, 21]) assert.equal(weatherAt(brt(11, 4, h)).weather, 'neve', `${h}h`);
  assert.equal(weatherAt(brt(0, 6, 8, 2027)).weather, 'neve');
  const snowy = Array.from({ length: 24 }, (_, h) => weatherAt(brt(11, 10, h)).weather === 'neve').filter(Boolean).length;
  assert.ok(snowy >= 6, `horas com neve: ${snowy}`);
  assert.ok(isChristmasTime(brt(11, 1, 0)) && !isChristmasTime(brt(0, 7, 0, 2027)) && !isChristmasTime(brt(10, 30, 23)));
});
