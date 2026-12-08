import test from 'node:test';
import assert from 'node:assert/strict';

import {
  renderMetrics,
  renderDown,
  renderError,
  renderSetup,
  renderLoading,
} from '../plugin/gcp/render.js';

const decode = (uri) => {
  assert.match(uri, /^data:image\/svg\+xml;base64,/);
  const b64 = uri.replace('data:image/svg+xml;base64,', '');
  return Buffer.from(b64, 'base64').toString('utf8');
};

const GREEN = '#3ddc84';
const AMBER = '#ffb020';
const RED = '#ff4d4f';

test('renderMetrics shows the name when showName is true', () => {
  const svg = decode(renderMetrics({ name: 'web-01', showName: true, rows: [{ label: 'CPU', kind: 'percent', value: 42 }] }));
  assert.match(svg, /web-01/);
});

test('renderMetrics hides the name when showName is false and allows three rows', () => {
  const rows = [
    { label: 'CPU', kind: 'percent', value: 10 },
    { label: 'RAM', kind: 'percent', value: 20 },
    { label: 'DISK', kind: 'percent', value: 30 },
  ];
  const svg = decode(renderMetrics({ name: 'web-01', showName: false, rows }));
  assert.doesNotMatch(svg, /web-01/);
  assert.match(svg, /10%/);
  assert.match(svg, /20%/);
  assert.match(svg, /30%/);
});

test('renderMetrics colors gauges by threshold', () => {
  const green = decode(renderMetrics({ name: 'x', rows: [{ label: 'CPU', kind: 'percent', value: 42 }] }));
  const amber = decode(renderMetrics({ name: 'x', rows: [{ label: 'CPU', kind: 'percent', value: 70 }] }));
  const red = decode(renderMetrics({ name: 'x', rows: [{ label: 'CPU', kind: 'percent', value: 92 }] }));
  assert.match(green, new RegExp(GREEN));
  assert.match(amber, new RegExp(AMBER));
  assert.match(red, new RegExp(RED));
});

test('renderMetrics shows N/A for stale or non-finite values', () => {
  const stale = decode(renderMetrics({ name: 'x', rows: [{ label: 'RAM', kind: 'percent', value: 50, stale: true }] }));
  const nan = decode(renderMetrics({ name: 'x', rows: [{ label: 'RAM', kind: 'percent', value: NaN }] }));
  assert.match(stale, /N\/A/);
  assert.match(nan, /N\/A/);
});

test('renderMetrics formats count metrics with a k suffix', () => {
  const svg = decode(renderMetrics({ name: 'db', rows: [{ label: 'CONN', kind: 'count', value: 1500 }] }));
  assert.match(svg, /1\.5k/);
  assert.doesNotMatch(svg, /%/);
});

test('renderMetrics escapes special characters in the name', () => {
  const svg = decode(renderMetrics({ name: 'a<b&c', showName: true, rows: [{ label: 'CPU', kind: 'percent', value: 1 }] }));
  assert.match(svg, /a&lt;b&amp;c/);
  assert.doesNotMatch(svg, /a<b&c/);
});

test('renderDown shows DOWN and the age text', () => {
  const svg = decode(renderDown({ name: 'web-01', ageText: 'no data 7m', showName: true }));
  assert.match(svg, /DOWN/);
  assert.match(svg, /no data 7m/);
  assert.match(svg, /web-01/);
});

test('renderError shows ERROR and a clipped message', () => {
  const svg = decode(renderError({ title: 'db', message: 'permission denied', showName: true }));
  assert.match(svg, /ERROR/);
  assert.match(svg, /permission denied/);
});

test('renderSetup prompts the user to configure', () => {
  const svg = decode(renderSetup());
  assert.match(svg, /Configure/);
});

test('renderLoading shows the loading state and label', () => {
  assert.match(decode(renderLoading()), /loading/);
  assert.match(decode(renderLoading('web-01')), /web-01/);
});

// Documents the intentional bar() behavior: the pill-shaped value fill is only
// drawn once it is at least as wide as its own rounded-end diameter (~8%+).
// Below that only the track renders, but the numeric % label is always shown.
test('renderMetrics suppresses the fill pill for very low percentages but keeps the number', () => {
  const svg = decode(renderMetrics({ name: 'x', rows: [{ label: 'CPU', kind: 'percent', value: 3 }] }));
  assert.match(svg, /3%/);
  assert.match(svg, /rect[^>]*fill="#2b2d31"/); // track always present
  assert.doesNotMatch(svg, /rect[^>]*fill="#3ddc84"/); // no colored fill pill at 3%
});

test('renderMetrics draws the colored fill for meaningful percentages', () => {
  const svg = decode(renderMetrics({ name: 'x', rows: [{ label: 'CPU', kind: 'percent', value: 20 }] }));
  assert.match(svg, /20%/);
  assert.match(svg, /rect[^>]*fill="#3ddc84"/);
});
