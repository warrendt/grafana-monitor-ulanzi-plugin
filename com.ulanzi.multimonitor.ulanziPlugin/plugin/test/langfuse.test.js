import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windowRange, aggregateDaily, formatMoney } from '../providers/langfuse/index.js';

const NOW = Date.parse('2026-07-22T09:35:00Z');

test('windowRange today starts at UTC midnight', () => {
  const { fromMs, toMs } = windowRange('today', NOW);
  assert.equal(new Date(fromMs).toISOString(), '2026-07-22T00:00:00.000Z');
  assert.equal(toMs, NOW);
});

test('windowRange 24h and 7d are relative', () => {
  assert.equal(windowRange('24h', NOW).fromMs, NOW - 24 * 3600 * 1000);
  assert.equal(windowRange('7d', NOW).fromMs, NOW - 7 * 24 * 3600 * 1000);
});

test('windowRange mtd starts at first of month UTC', () => {
  const { fromMs } = windowRange('mtd', NOW);
  assert.equal(new Date(fromMs).toISOString(), '2026-07-01T00:00:00.000Z');
});

test('aggregateDaily sums total and per-model cost', () => {
  const body = {
    data: [
      { date: '2026-07-21', totalCost: 1.5, usage: [{ model: 'gpt-4o', totalCost: 1.0 }, { model: 'claude', totalCost: 0.5 }] },
      { date: '2026-07-22', totalCost: 2.5, usage: [{ model: 'gpt-4o', totalCost: 2.5 }] },
    ],
  };
  const { total, models } = aggregateDaily(body);
  assert.equal(total, 4);
  assert.equal(models[0].model, 'gpt-4o');
  assert.equal(models[0].cost, 3.5);
  assert.equal(models[1].cost, 0.5);
});

test('aggregateDaily handles missing usage/cost', () => {
  const { total, models } = aggregateDaily({ data: [{ date: 'x' }] });
  assert.equal(total, 0);
  assert.deepEqual(models, []);
});

test('formatMoney formats with prefix and precision', () => {
  assert.equal(formatMoney(12.345, '$'), '$12.35');
  assert.equal(formatMoney(150, '$'), '$150');
  assert.equal(formatMoney(NaN, '$'), null);
});
