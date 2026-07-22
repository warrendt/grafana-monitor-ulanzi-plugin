import { getJson, trimUrl, bearer } from '../http.js';

// Extract a scalar from a Prometheus/Loki-style response.
// Vector: data.result[].value = [ts, "num"]; Matrix: data.result[].values[].
const numberAt = (pair) => (Array.isArray(pair) ? Number.parseFloat(pair[1]) : NaN);

// Sum the (latest) value across all result series. Works for both vector and
// matrix result types, so a count_over_time query with labels is aggregated.
export const sumResult = (body) => {
  const data = body?.data || {};
  const results = data.result || [];
  let total = 0;
  let seen = false;
  for (const r of results) {
    let n = NaN;
    if (data.resultType === 'matrix') {
      const values = r.values || [];
      if (values.length) n = numberAt(values[values.length - 1]);
    } else {
      n = numberAt(r.value);
    }
    if (Number.isFinite(n)) {
      total += n;
      seen = true;
    }
  }
  return seen ? total : null;
};

// First scalar value (for a single-series Prometheus instant query).
export const firstValue = (body) => {
  const results = body?.data?.result || [];
  for (const r of results) {
    const n = body?.data?.resultType === 'matrix'
      ? numberAt((r.values || []).at(-1))
      : numberAt(r.value);
    if (Number.isFinite(n)) return n;
  }
  return null;
};

// Pure: build the LogQL used for an "errors in the last N minutes" count.
export const buildErrorCountQuery = (logql, windowMinutes) => {
  const win = Math.max(1, Math.round(Number(windowMinutes) || 5));
  const q = String(logql || '').trim();
  // If the user already supplied a metric query, use it as-is.
  if (/_over_time\s*\(|\brate\s*\(|\bsum\s*\(|\bcount\s*\(/.test(q)) return q;
  return `count_over_time((${q})[${win}m])`;
};

const authHeaders = (token) => ({ Authorization: bearer(token) });

const proxyBase = (url, uid) => `${trimUrl(url)}/api/datasources/proxy/uid/${encodeURIComponent(uid)}`;

// List Loki/Prometheus datasources for the picker.
export const listDatasources = async (url, token) => {
  const body = await getJson(`${trimUrl(url)}/api/datasources`, { headers: authHeaders(token) });
  const arr = Array.isArray(body) ? body : [];
  return arr
    .filter((d) => d && d.uid)
    .map((d) => ({ uid: d.uid, name: d.name || d.uid, type: d.type || '' }))
    .filter((d) => d.type === 'loki' || d.type === 'prometheus')
    .sort((a, b) => a.name.localeCompare(b.name));
};

// Instant Loki metric query -> summed count.
export const lokiCount = async (url, token, uid, logql, windowMinutes, nowMs = Date.now()) => {
  const query = buildErrorCountQuery(logql, windowMinutes);
  const params = new URLSearchParams({ query, time: String(nowMs * 1e6) }); // ns
  const body = await getJson(`${proxyBase(url, uid)}/loki/api/v1/query?${params.toString()}`, {
    headers: authHeaders(token),
  });
  return sumResult(body);
};

// Instant Prometheus query -> first scalar value.
export const promQuery = async (url, token, uid, promql, nowMs = Date.now()) => {
  const params = new URLSearchParams({ query: String(promql || ''), time: String(Math.floor(nowMs / 1000)) });
  const body = await getJson(`${proxyBase(url, uid)}/api/v1/query?${params.toString()}`, {
    headers: authHeaders(token),
  });
  return firstValue(body);
};
