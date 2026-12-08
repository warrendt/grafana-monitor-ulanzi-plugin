import test from 'node:test';
import assert from 'node:assert/strict';

import MachineAction, { fmtAge, normalizeMetrics, shortError } from '../plugin/actions/MachineAction.js';

const fakeUd = () => ({ setBaseDataIcon() {} });

const make = (settings = {}) => {
  const a = new MachineAction('ctx', fakeUd());
  a.settings = settings;
  return a;
};

test('fmtAge formats seconds, minutes and hours', () => {
  assert.equal(fmtAge(5000), '5s');
  assert.equal(fmtAge(90 * 1000), '2m');
  assert.equal(fmtAge((60 * 60 + 5 * 60) * 1000), '1h5m');
  assert.equal(fmtAge(-100), '0s');
});

test('normalizeMetrics handles arrays, comma strings and junk', () => {
  assert.deepEqual(normalizeMetrics(['cpu', 'mem', '']), ['cpu', 'mem']);
  assert.deepEqual(normalizeMetrics('cpu, mem , disk'), ['cpu', 'mem', 'disk']);
  assert.deepEqual(normalizeMetrics(undefined), []);
  assert.deepEqual(normalizeMetrics(42), []);
});

test('shortError maps common failures to friendly text', () => {
  assert.equal(shortError(new Error('gcloud CLI not found')), 'gcloud not found');
  assert.equal(shortError(new Error('run gcloud auth login please')), 'run gcloud auth login');
  assert.equal(shortError({ status: 401 }), 'auth expired');
  assert.equal(shortError({ status: 403 }), 'permission denied');
  assert.equal(shortError(new Error('Monitoring API has not been used')), 'monitoring API off');
  assert.equal(shortError({ status: 404 }), 'project not found');
});

test('resourceType defaults to gce and honors cloudsql', () => {
  assert.equal(make({}).resourceType(), 'gce');
  assert.equal(make({ resourceType: 'cloudsql' }).resourceType(), 'cloudsql');
  assert.equal(make({ resourceType: 'other' }).resourceType(), 'gce');
});

test('isConfigured requires both project and instance', () => {
  assert.equal(make({ projectId: 'p' }).isConfigured(), false);
  assert.equal(make({ instanceId: 'i' }).isConfigured(), false);
  assert.equal(make({ projectId: 'p', instanceId: 'i' }).isConfigured(), true);
});

test('showName defaults to true and can be disabled', () => {
  assert.equal(make({}).showName(), true);
  assert.equal(make({ showName: false }).showName(), false);
  assert.equal(make({ showName: true }).showName(), true);
});

test('label prefers instanceName then instanceId then fallback', () => {
  assert.equal(make({ instanceName: 'web', instanceId: '1' }).label(), 'web');
  assert.equal(make({ instanceId: '1' }).label(), '1');
  assert.equal(make({}).label(), 'instance');
});

test('metrics defaults to cpu+mem and caps at two when the name is shown', () => {
  assert.deepEqual(make({}).metrics(), ['cpu', 'mem']);
  assert.deepEqual(make({ showName: false }).metrics(), ['cpu', 'mem']);
});

test('metrics respects selection and caps at three without the name', () => {
  const a = make({ showName: false, metrics: ['cpu', 'mem', 'disk'] });
  assert.deepEqual(a.metrics(), ['cpu', 'mem', 'disk']);
});

test('metrics drops entries not available for the resource type', () => {
  const gce = make({ metrics: ['cpu', 'conn'] });
  assert.deepEqual(gce.metrics(), ['cpu']);
  const sql = make({ resourceType: 'cloudsql', showName: false, metrics: ['conn', 'cpu', 'disk'] });
  assert.deepEqual(sql.metrics(), ['conn', 'cpu', 'disk']);
});
