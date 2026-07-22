import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sumResult, firstValue, buildErrorCountQuery } from '../providers/grafana/grafana.js';

test('sumResult adds vector values', () => {
  const body = { data: { resultType: 'vector', result: [{ value: [1, '3'] }, { value: [1, '4.5'] }] } };
  assert.equal(sumResult(body), 7.5);
});

test('sumResult uses latest matrix value per series', () => {
  const body = {
    data: {
      resultType: 'matrix',
      result: [{ values: [[1, '2'], [2, '5']] }, { values: [[1, '1'], [2, '1']] }],
    },
  };
  assert.equal(sumResult(body), 6); // 5 + 1
});

test('sumResult returns null on empty result', () => {
  assert.equal(sumResult({ data: { resultType: 'vector', result: [] } }), null);
});

test('firstValue returns first finite value', () => {
  const body = { data: { resultType: 'vector', result: [{ value: [1, '42'] }] } };
  assert.equal(firstValue(body), 42);
  assert.equal(firstValue({ data: { result: [] } }), null);
});

test('buildErrorCountQuery wraps a stream selector', () => {
  assert.equal(
    buildErrorCountQuery('{app="x"} |= "error"', 5),
    'count_over_time(({app="x"} |= "error")[5m])',
  );
});

test('buildErrorCountQuery leaves an existing metric query untouched', () => {
  const q = 'sum(count_over_time({app="x"}[10m]))';
  assert.equal(buildErrorCountQuery(q, 5), q);
});

test('buildErrorCountQuery clamps window to >= 1 minute', () => {
  assert.equal(buildErrorCountQuery('{a="b"}', 0.4), 'count_over_time(({a="b"})[1m])');
});
