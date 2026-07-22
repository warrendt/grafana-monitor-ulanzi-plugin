import { getAccessToken, invalidateToken, listSubscriptions } from './cli.js';
import { listResources as armListResources, resourceNoun } from './arm.js';
import {
  getMetrics,
  availableMetrics,
  metricKind,
  METRIC_LABELS,
  HEALTH_METRIC,
} from './monitor.js';

const DEFAULT_METRICS = ['cpu', 'mem'];

const RESOURCE_TYPES = [
  { value: 'vm', label: 'Virtual Machine' },
  { value: 'aci', label: 'Container Instance' },
  { value: 'containerapp', label: 'Container App' },
];

const normalizeType = (type) => (RESOURCE_TYPES.some((t) => t.value === type) ? type : 'vm');

// Format a count value with an optional unit for the tile (e.g. "3.2GB").
const fmtValue = (value, unit) => {
  if (!Number.isFinite(value)) return null;
  const v = Math.abs(value) >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  return unit ? `${v}${unit}` : String(v);
};

const azure = {
  id: 'azure',
  resourceTypes: () => RESOURCE_TYPES,
  availableMetrics: (type) => availableMetrics(normalizeType(type)),
  metricLabels: METRIC_LABELS,
  defaultMetrics: DEFAULT_METRICS,

  opts: (settings) => ({ subscription: settings.subscriptionId, override: settings.azPath || settings.cliPath }),

  isConfigured: (settings) => Boolean(settings.subscriptionId && settings.resourceId),

  title: (settings) => settings.resourceName || settings.resourceId?.split('/').pop() || 'resource',

  detailsUrl: (settings) =>
    settings.resourceId ? `https://portal.azure.com/#@/resource${settings.resourceId}/overview` : null,

  // Property Inspector helpers.
  async listScopes(msg) {
    const subs = await listSubscriptions({ override: msg.cliPath });
    return subs.map((s) => ({ value: s.id, label: s.isDefault ? `${s.name} (default)` : s.name, data: { name: s.name } }));
  },

  async listResources(msg) {
    const type = normalizeType(msg.resourceType);
    const token = await getAccessToken({ subscription: msg.scope, override: msg.cliPath });
    const resources = await armListResources(token, msg.scope, type);
    return resources.map((r) => ({
      value: r.id,
      label: r.status && r.status !== 'Succeeded' && r.status !== 'Running' ? `${r.name} (${r.status})` : r.name,
      data: { name: r.name, location: r.location, status: r.status },
    }));
  },

  resourceNoun: (type) => resourceNoun(normalizeType(type)),

  onAuthError: (settings) => invalidateToken(settings.subscriptionId),

  async sample(settings, keys) {
    const type = normalizeType(settings.resourceType);
    const token = await getAccessToken(azure.opts(settings));
    const results = await getMetrics(token, type, settings.resourceId, keys);

    const health = results[HEALTH_METRIC];
    if (health?.error) throw health.error;

    const now = Date.now();
    const thresholdMs = (Number(settings.downThresholdMinutes) || 5) * 60 * 1000;

    const rows = keys.map((key) => {
      const r = results[key];
      const fresh = r && !r.error && Number.isFinite(r.value) && now - r.tsMs <= thresholdMs;
      const kind = metricKind(type, key);
      return {
        label: METRIC_LABELS[key] || key.toUpperCase(),
        kind,
        value: fresh ? r.value : NaN,
        text: fresh && kind === 'count' ? fmtValue(r.value, r.unit) : undefined,
        stale: !fresh,
      };
    });

    return {
      name: azure.title(settings),
      rows,
      healthTsMs: health ? health.tsMs : null,
      thresholdMs,
      alert: null,
    };
  },
};

export default azure;
