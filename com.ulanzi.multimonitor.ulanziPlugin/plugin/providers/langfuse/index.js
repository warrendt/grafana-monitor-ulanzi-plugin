import { getJson, basicAuth, trimUrl } from '../http.js';

export const WINDOWS = [
  { value: 'today', label: 'Today' },
  { value: '24h', label: 'Last 24h' },
  { value: '7d', label: 'Last 7 days' },
  { value: 'mtd', label: 'Month to date' },
];

// Pure: resolve a window key to a UTC [fromMs, toMs] range.
export const windowRange = (window, nowMs = Date.now()) => {
  const now = new Date(nowMs);
  const startOfDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  switch (window) {
    case '24h':
      return { fromMs: nowMs - 24 * 60 * 60 * 1000, toMs: nowMs };
    case '7d':
      return { fromMs: nowMs - 7 * 24 * 60 * 60 * 1000, toMs: nowMs };
    case 'mtd':
      return { fromMs: Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1), toMs: nowMs };
    case 'today':
    default:
      return { fromMs: startOfDay, toMs: nowMs };
  }
};

// Pure: aggregate the daily-metrics response into a total and per-model costs.
export const aggregateDaily = (body) => {
  const days = body?.data || [];
  let total = 0;
  const byModel = new Map();
  for (const day of days) {
    if (Number.isFinite(day?.totalCost)) total += day.totalCost;
    for (const u of day?.usage || []) {
      if (!Number.isFinite(u?.totalCost)) continue;
      const model = u.model || 'unknown';
      byModel.set(model, (byModel.get(model) || 0) + u.totalCost);
    }
  }
  const models = [...byModel.entries()]
    .map(([model, cost]) => ({ model, cost }))
    .sort((a, b) => b.cost - a.cost);
  return { total, models };
};

const shortModel = (m) => String(m || '').replace(/^.*\//, '').slice(0, 12);

export const formatMoney = (amount, prefix = '$') => {
  if (!Number.isFinite(amount)) return null;
  const abs = Math.abs(amount);
  const body = abs >= 100 ? Math.round(amount).toString() : amount.toFixed(2);
  return `${prefix}${body}`;
};

// Fetch and aggregate cost for a window from the self-hosted daily endpoint.
export const fetchCost = async (settings, nowMs = Date.now()) => {
  const { fromMs, toMs } = windowRange(settings.window, nowMs);
  const params = new URLSearchParams({
    fromTimestamp: new Date(fromMs).toISOString(),
    toTimestamp: new Date(toMs).toISOString(),
    limit: '100',
  });
  const url = `${trimUrl(settings.langfuseUrl)}/api/public/metrics/daily?${params.toString()}`;
  const body = await getJson(url, {
    headers: { Authorization: basicAuth(settings.langfusePublicKey, settings.langfuseSecretKey) },
  });
  return aggregateDaily(body);
};

const langfuse = {
  id: 'langfuse',
  resourceTypes: () => WINDOWS,
  availableMetrics: () => [],
  metricLabels: {},
  defaultMetrics: [],

  isConfigured: (settings) =>
    Boolean(settings.langfuseUrl && settings.langfusePublicKey && settings.langfuseSecretKey),

  title: (settings) => {
    const win = WINDOWS.find((w) => w.value === settings.window)?.label || 'Today';
    return settings.label || `Cost ${win}`;
  },

  detailsUrl: (settings) => (settings.langfuseUrl ? trimUrl(settings.langfuseUrl) : null),

  // Langfuse has no scopes/resources to browse; keys are project-scoped.
  listResources: async () => [],
  resourceNoun: () => 'window',

  async sample(settings) {
    const prefix = settings.currencyPrefix || '$';
    const { total, models } = await fetchCost(settings);
    const budget = Number(settings.budget);
    const hasBudget = Number.isFinite(budget) && budget > 0;

    const rows = [{ label: 'COST', kind: 'count', value: total, text: formatMoney(total, prefix) }];
    if (settings.groupBy === 'model') {
      models.slice(0, settings.showName === false ? 2 : 1).forEach((m) => {
        rows.push({ label: shortModel(m.model), kind: 'count', value: m.cost, text: formatMoney(m.cost, prefix) });
      });
    }

    return {
      name: langfuse.title(settings),
      rows,
      healthTsMs: null,
      thresholdMs: null,
      alert: hasBudget && total > budget
        ? { active: true, valueText: formatMoney(total, prefix), label: `over budget ${formatMoney(budget, prefix)}` }
        : null,
    };
  },
};

export default langfuse;
