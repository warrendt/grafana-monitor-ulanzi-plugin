import test from 'node:test';
import assert from 'node:assert/strict';

import {
  availableMetrics,
  metricKind,
  getMetrics,
  METRIC_LABELS,
  METRIC_ORDER,
  HEALTH_METRIC,
} from '../plugin/gcp/monitoring.js';

const withFetch = async (impl, fn) => {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
};

const okResponse = (timeSeries) => ({
  ok: true,
  status: 200,
  text: async () => JSON.stringify({ timeSeries }),
});

const errResponse = (status, message, statusName) => ({
  ok: false,
  status,
  text: async () => JSON.stringify({ error: { message, status: statusName } }),
});

const series = (endTime, value, kind = 'double') => [
  { points: [{ interval: { endTime }, value: kind === 'int' ? { int64Value: String(value) } : { doubleValue: value } }] },
];

test('availableMetrics differs by resource type', () => {
  assert.deepEqual(availableMetrics('gce'), ['cpu', 'mem', 'disk']);
  assert.deepEqual(availableMetrics('cloudsql'), ['cpu', 'mem', 'disk', 'conn']);
});

test('availableMetrics falls back to gce for unknown types', () => {
  assert.deepEqual(availableMetrics('nope'), ['cpu', 'mem', 'disk']);
});

test('metricKind reports percent and count correctly', () => {
  assert.equal(metricKind('gce', 'cpu'), 'percent');
  assert.equal(metricKind('cloudsql', 'conn'), 'count');
  assert.equal(metricKind('gce', 'unknown'), 'percent');
});

test('constants are exported and consistent', () => {
  assert.equal(HEALTH_METRIC, 'cpu');
  assert.deepEqual(METRIC_ORDER, ['cpu', 'mem', 'disk', 'conn']);
  assert.equal(METRIC_LABELS.mem, 'RAM');
});

test('getMetrics scales cpu by 100 and returns latest point', async () => {
  await withFetch(
    async () => okResponse(series('2026-07-24T10:00:00Z', 0.42)),
    async () => {
      const res = await getMetrics('tok', { type: 'gce', projectId: 'p', instanceId: '123' }, ['cpu']);
      assert.equal(res.cpu.kind, 'percent');
      assert.ok(Math.abs(res.cpu.value - 42) < 1e-9);
      assert.equal(res.cpu.tsMs, Date.parse('2026-07-24T10:00:00Z'));
    },
  );
});

test('getMetrics picks the most recent point across series', async () => {
  await withFetch(
    async () =>
      okResponse([
        { points: [{ interval: { endTime: '2026-07-24T10:00:00Z' }, value: { doubleValue: 0.1 } }] },
        { points: [{ interval: { endTime: '2026-07-24T10:05:00Z' }, value: { doubleValue: 0.9 } }] },
      ]),
    async () => {
      const res = await getMetrics('tok', { type: 'gce', projectId: 'p', instanceId: '123' }, ['cpu']);
      assert.ok(Math.abs(res.cpu.value - 90) < 1e-9);
      assert.equal(res.cpu.tsMs, Date.parse('2026-07-24T10:05:00Z'));
    },
  );
});

test('getMetrics returns null for a metric with no data', async () => {
  await withFetch(
    async () => okResponse([]),
    async () => {
      const res = await getMetrics('tok', { type: 'gce', projectId: 'p', instanceId: '123' }, ['cpu']);
      assert.equal(res.cpu, null);
    },
  );
});

test('getMetrics captures per-metric errors without throwing', async () => {
  await withFetch(
    async () => errResponse(403, 'permission denied', 'PERMISSION_DENIED'),
    async () => {
      const res = await getMetrics('tok', { type: 'gce', projectId: 'p', instanceId: '123' }, ['cpu']);
      assert.ok(res.cpu.error instanceof Error);
      assert.equal(res.cpu.error.status, 403);
      assert.equal(res.cpu.error.reason, 'PERMISSION_DENIED');
    },
  );
});

test('getMetrics always includes the health metric even if not requested', async () => {
  const urls = [];
  await withFetch(
    async (url) => {
      urls.push(url);
      return okResponse(series('2026-07-24T10:00:00Z', 0.5));
    },
    async () => {
      const res = await getMetrics('tok', { type: 'cloudsql', projectId: 'p', instanceId: 'db' }, ['conn']);
      assert.ok('cpu' in res);
      assert.ok('conn' in res);
    },
  );
  assert.equal(urls.length, 2);
});

test('getMetrics builds the correct filter and auth for cloudsql', async () => {
  let seenUrl = '';
  let seenAuth = '';
  await withFetch(
    async (url, opts) => {
      seenUrl = url;
      seenAuth = opts.headers.Authorization;
      return okResponse(series('2026-07-24T10:00:00Z', 12, 'int'));
    },
    async () => {
      const res = await getMetrics('mytoken', { type: 'cloudsql', projectId: 'proj', instanceId: 'inst' }, ['conn']);
      assert.equal(res.conn.kind, 'count');
      assert.equal(res.conn.value, 12);
    },
  );
  const decoded = decodeURIComponent(seenUrl);
  assert.match(decoded, /resource\.type="cloudsql_database"/);
  assert.match(decoded, /database_id="proj:inst"/);
  assert.match(decoded, /projects\/proj\/timeSeries/);
  assert.equal(seenAuth, 'Bearer mytoken');
});

test('getMetrics excludes loop devices in the gce disk filter', async () => {
  let seenUrl = '';
  await withFetch(
    async (url) => {
      seenUrl = url;
      return okResponse(series('2026-07-24T10:00:00Z', 55));
    },
    async () => {
      await getMetrics('tok', { type: 'gce', projectId: 'p', instanceId: '123' }, ['disk']);
    },
  );
  const decoded = decodeURIComponent(seenUrl);
  assert.match(decoded, /loop/);
  assert.match(decoded, /crossSeriesReducer=REDUCE_MAX/);
});
