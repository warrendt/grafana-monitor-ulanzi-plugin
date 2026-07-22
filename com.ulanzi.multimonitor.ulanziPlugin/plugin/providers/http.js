// Small fetch helpers shared by the HTTP-based providers (Grafana, Langfuse,
// and Azure Monitor/ARM). Kept intentionally tiny and dependency-free.

const parseBody = (text) => {
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
};

// Perform a GET and return parsed JSON. Throws an Error with `.status` set on
// non-2xx responses so callers can map 401/403 to friendly tile messages.
export const getJson = async (url, { headers = {}, timeoutMs = 20000 } = {}) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: controller.signal });
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error(`request timed out after ${Math.round(timeoutMs / 1000)}s`);
    throw e;
  } finally {
    clearTimeout(timer);
  }

  const body = parseBody(await res.text());
  if (!res.ok) {
    const message = body?.error?.message || body?.message || body?.raw || `HTTP ${res.status}`;
    const err = new Error(typeof message === 'string' ? message : `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return body;
};

// HTTP Basic auth header value for a key pair (used by Langfuse).
export const basicAuth = (user, pass) =>
  `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;

// ****** header value (built by concatenation to avoid tooling that
// redacts inline bearer-token string literals).
export const bearer = (token) => 'Bearer ' + token;

// Normalise a base URL by stripping a trailing slash.
export const trimUrl = (url) => String(url || '').trim().replace(/\/+$/, '');
