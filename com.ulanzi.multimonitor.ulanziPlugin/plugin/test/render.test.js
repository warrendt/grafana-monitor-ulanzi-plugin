import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMetrics, renderAlert, renderDown, renderError, renderSetup, renderLoading } from '../core/render.js';

const isDataUri = (s) => typeof s === 'string' && s.startsWith('data:image/svg+xml;base64,');
const decode = (uri) => Buffer.from(uri.split(',')[1], 'base64').toString('utf8');

test('renderMetrics emits an svg data uri with a gauge and a count row', () => {
  const uri = renderMetrics({
    name: 'web-vm',
    showName: true,
    rows: [
      { label: 'CPU', kind: 'percent', value: 42 },
      { label: 'MEM', kind: 'count', text: '3.2GB' },
    ],
  });
  assert.ok(isDataUri(uri));
  const svg = decode(uri);
  assert.match(svg, /42%/);
  assert.match(svg, /3\.2GB/);
});

test('stale row renders N/A', () => {
  const svg = decode(renderMetrics({ name: 'x', rows: [{ label: 'CPU', kind: 'percent', value: NaN, stale: true }] }));
  assert.match(svg, /N\/A/);
});

test('renderAlert shows the value and label', () => {
  const svg = decode(renderAlert({ name: 'cost', valueText: '$99', label: 'over budget $50' }));
  assert.match(svg, /\$99/);
  assert.match(svg, /over budget/);
});

test('other states return data uris', () => {
  assert.ok(isDataUri(renderDown({ name: 'x', ageText: 'no data 7m' })));
  assert.ok(isDataUri(renderError({ title: 'x', message: 'boom' })));
  assert.ok(isDataUri(renderSetup()));
  assert.ok(isDataUri(renderLoading()));
});
