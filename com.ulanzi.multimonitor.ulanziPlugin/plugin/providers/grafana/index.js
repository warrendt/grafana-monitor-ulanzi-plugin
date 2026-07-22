import { listDatasources, lokiCount, promQuery } from './grafana.js';

const MODES = [
  { value: 'loki', label: 'Loki (log error count)' },
  { value: 'prom', label: 'Prometheus (metric value)' },
];

const normalizeMode = (mode) => (mode === 'prom' ? 'prom' : 'loki');

const fmtNum = (n) => {
  if (!Number.isFinite(n)) return null;
  if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n * 100) / 100);
};

const grafana = {
  id: 'grafana',
  resourceTypes: () => MODES,
  // Metrics are implicit (single value); no metric picker for Grafana.
  availableMetrics: () => [],
  metricLabels: {},
  defaultMetrics: [],

  isConfigured: (settings) =>
    Boolean(settings.grafanaUrl && settings.grafanaToken && settings.datasourceUid && settings.query),

  title: (settings) => settings.label || (normalizeMode(settings.mode) === 'loki' ? 'errors' : 'metric'),

  detailsUrl: (settings) => (settings.grafanaUrl ? String(settings.grafanaUrl).replace(/\/+$/, '') : null),

  resourceNoun: () => 'datasource',

  // For Grafana the PI "resources" are datasources; scope is unused.
  async listResources(msg) {
    const dss = await listDatasources(msg.grafanaUrl, msg.grafanaToken);
    return dss.map((d) => ({ value: d.uid, label: `${d.name} (${d.type})`, data: { type: d.type } }));
  },

  async sample(settings) {
    const mode = normalizeMode(settings.mode);
    const now = Date.now();
    const threshold = Number(settings.alertThreshold);
    const hasThreshold = Number.isFinite(threshold);

    if (mode === 'loki') {
      const count = await lokiCount(
        settings.grafanaUrl,
        settings.grafanaToken,
        settings.datasourceUid,
        settings.query,
        settings.windowMinutes,
        now,
      );
      const value = Number.isFinite(count) ? count : 0;
      const win = Math.max(1, Math.round(Number(settings.windowMinutes) || 5));
      return {
        name: grafana.title(settings),
        rows: [{ label: settings.label || 'ERR', kind: 'count', value }],
        healthTsMs: null,
        thresholdMs: null,
        alert: hasThreshold && value >= threshold
          ? { active: true, valueText: fmtNum(value), label: `errors >= ${threshold} in ${win}m` }
          : null,
      };
    }

    // Prometheus: render as gauge (percent) or number depending on valueKind.
    const raw = await promQuery(settings.grafanaUrl, settings.grafanaToken, settings.datasourceUid, settings.query, now);
    if (raw == null) {
      return {
        name: grafana.title(settings),
        rows: [{ label: settings.label || 'VAL', kind: 'count', value: NaN, stale: true }],
        healthTsMs: null,
        thresholdMs: null,
        alert: null,
      };
    }
    const kind = settings.valueKind === 'percent' ? 'percent' : 'count';
    return {
      name: grafana.title(settings),
      rows: [{ label: settings.label || 'VAL', kind, value: raw }],
      healthTsMs: null,
      thresholdMs: null,
      alert: hasThreshold && raw >= threshold
        ? { active: true, valueText: fmtNum(raw), label: `${settings.label || 'value'} >= ${threshold}` }
        : null,
    };
  },
};

export default grafana;
