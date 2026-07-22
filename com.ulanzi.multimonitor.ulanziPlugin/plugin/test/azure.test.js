import { test } from 'node:test';
import assert from 'node:assert/strict';
import { latestFromMetricResponse, availableMetrics, metricKind } from '../providers/azure/monitor.js';
import { normalizeResources } from '../providers/azure/arm.js';

test('latestFromMetricResponse picks newest average point', () => {
  const body = {
    value: [
      {
        timeseries: [
          {
            data: [
              { timeStamp: '2026-07-22T00:00:00Z', average: 10 },
              { timeStamp: '2026-07-22T00:05:00Z', average: 25 },
              { timeStamp: '2026-07-22T00:10:00Z' }, // null value ignored
            ],
          },
        ],
      },
    ],
  };
  const best = latestFromMetricResponse(body, 'Average');
  assert.equal(best.value, 25);
  assert.equal(best.tsMs, Date.parse('2026-07-22T00:05:00Z'));
});

test('latestFromMetricResponse sums latest across dimension-split series (Total)', () => {
  const body = {
    value: [
      {
        timeseries: [
          { data: [{ timeStamp: '2026-07-22T00:05:00Z', total: 3 }] },
          { data: [{ timeStamp: '2026-07-22T00:05:00Z', total: 4 }] },
        ],
      },
    ],
  };
  const best = latestFromMetricResponse(body, 'Total');
  assert.equal(best.value, 7);
});

test('latestFromMetricResponse returns null when no data', () => {
  assert.equal(latestFromMetricResponse({ value: [{ timeseries: [] }] }, 'Average'), null);
  assert.equal(latestFromMetricResponse({}, 'Average'), null);
});

test('availableMetrics/metricKind per resource type', () => {
  assert.deepEqual(availableMetrics('vm'), ['cpu', 'mem', 'net']);
  assert.deepEqual(availableMetrics('containerapp'), ['cpu', 'mem', 'req', 'err']);
  assert.equal(metricKind('vm', 'cpu'), 'percent');
  assert.equal(metricKind('aci', 'mem'), 'count');
  assert.equal(metricKind('unknown', 'cpu'), 'percent'); // falls back to vm
});

test('normalizeResources flattens and sorts ARM list', () => {
  const body = {
    value: [
      { id: '/subs/x/providers/Microsoft.Compute/virtualMachines/beta', name: 'beta', location: 'eastus', properties: { provisioningState: 'Succeeded' } },
      { id: '/subs/x/providers/Microsoft.Compute/virtualMachines/alpha', name: 'alpha', location: 'westus', properties: { instanceView: { state: 'Running' } } },
      { name: 'no-id' },
    ],
  };
  const out = normalizeResources(body);
  assert.equal(out.length, 2);
  assert.equal(out[0].name, 'alpha');
  assert.equal(out[0].status, 'Running');
  assert.equal(out[1].status, 'Succeeded');
});
