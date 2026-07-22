import { getJson, trimUrl, bearer } from '../http.js';
import { ARM_RESOURCE } from './cli.js';

const ARM = trimUrl(ARM_RESOURCE);
const METRICS_API_VERSION = '2023-10-01';

// Per-resource-type metric registry. `metric` is the exact Azure Monitor
// metric name, `agg` the aggregation, `kind` how the tile renders it
// ('percent' -> gauge bar, 'count' -> number). `scale` converts raw units to a
// friendlier magnitude; `filter` applies an OData dimension filter.
export const REGISTRY = {
  vm: {
    cpu: { metric: 'Percentage CPU', agg: 'Average', kind: 'percent' },
    mem: { metric: 'Available Memory Bytes', agg: 'Average', kind: 'count', scale: 1 / 1024 ** 3, unit: 'GB' },
    net: { metric: 'Network In Total', agg: 'Total', kind: 'count', scale: 1 / 1024 ** 2, unit: 'MB' },
  },
  aci: {
    cpu: { metric: 'CpuUsage', agg: 'Average', kind: 'count', scale: 1 / 1000, unit: 'cores' },
    mem: { metric: 'MemoryUsage', agg: 'Average', kind: 'count', scale: 1 / 1024 ** 2, unit: 'MB' },
  },
  containerapp: {
    cpu: { metric: 'UsageNanoCores', agg: 'Average', kind: 'count', scale: 1e-9, unit: 'cores' },
    mem: { metric: 'WorkingSetBytes', agg: 'Average', kind: 'count', scale: 1 / 1024 ** 2, unit: 'MB' },
    req: { metric: 'Requests', agg: 'Total', kind: 'count' },
    err: { metric: 'Requests', agg: 'Total', kind: 'count', filter: "statusCodeCategory eq 'Http5xx'" },
  },
};

export const METRIC_ORDER = ['cpu', 'mem', 'net', 'req', 'err'];
export const METRIC_LABELS = { cpu: 'CPU', mem: 'MEM', net: 'NET', req: 'REQ', err: 'ERR' };
export const HEALTH_METRIC = 'cpu';

const registryFor = (type) => REGISTRY[type] || REGISTRY.vm;

export const availableMetrics = (type) => METRIC_ORDER.filter((key) => registryFor(type)[key]);
export const metricKind = (type, key) => registryFor(type)[key]?.kind || 'count';

const AGG_FIELD = { Average: 'average', Total: 'total', Maximum: 'maximum', Minimum: 'minimum', Count: 'count' };

// Pure: pull the most recent, non-null value out of an Azure Monitor metrics
// response, summing the latest point across timeseries (handles dimension
// splits like per-status-code request counts). Returns null when no data.
export const latestFromMetricResponse = (body, agg) => {
  const field = AGG_FIELD[agg] || 'average';
  const series = body?.value?.[0]?.timeseries || [];
  let value = null;
  let tsMs = null;
  for (const s of series) {
    let bestTs = null;
    let bestVal = null;
    for (const point of s.data || []) {
      const v = point?.[field];
      const t = Date.parse(point?.timeStamp);
      if (v == null || !Number.isFinite(t)) continue;
      if (bestTs == null || t > bestTs) {
        bestTs = t;
        bestVal = v;
      }
    }
    if (bestVal != null) {
      value = (value ?? 0) + bestVal;
      tsMs = Math.max(tsMs ?? 0, bestTs);
    }
  }
  return value == null ? null : { value, tsMs };
};

const rfc3339 = (ms) => new Date(ms).toISOString();

const metricUrl = (resourceId, spec, { startMs, endMs, intervalIso }) => {
  const params = new URLSearchParams({
    'api-version': METRICS_API_VERSION,
    metricnames: spec.metric,
    aggregation: spec.agg,
    timespan: `${rfc3339(startMs)}/${rfc3339(endMs)}`,
    interval: intervalIso,
  });
  if (spec.filter) params.set('$filter', spec.filter);
  return `${ARM}${resourceId}/providers/Microsoft.Insights/metrics?${params.toString()}`;
};

const fetchMetric = async (token, resourceId, spec, interval) => {
  const url = metricUrl(resourceId, spec, interval);
  const body = await getJson(url, { headers: { Authorization: bearer(token) } });
  const best = latestFromMetricResponse(body, spec.agg);
  if (!best) return null;
  return { value: best.value * (spec.scale || 1), tsMs: best.tsMs, kind: spec.kind, unit: spec.unit };
};

// Fetch the requested metric keys (plus the health metric) for a resource.
export const getMetrics = async (token, resourceType, resourceId, keys = [], { windowMs = 15 * 60 * 1000, nowMs = Date.now() } = {}) => {
  const registry = registryFor(resourceType);
  const wanted = [...new Set([HEALTH_METRIC, ...keys])].filter((key) => registry[key]);
  const interval = { startMs: nowMs - windowMs, endMs: nowMs, intervalIso: 'PT5M' };

  const entries = await Promise.all(
    wanted.map(async (key) => {
      try {
        return [key, await fetchMetric(token, resourceId, registry[key], interval)];
      } catch (error) {
        return [key, { error }];
      }
    }),
  );
  return Object.fromEntries(entries);
};
