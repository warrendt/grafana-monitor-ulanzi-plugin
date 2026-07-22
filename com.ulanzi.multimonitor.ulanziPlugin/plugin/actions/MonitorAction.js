import { providerFor } from '../providers/index.js';
import { renderMetrics, renderDown, renderError, renderSetup, renderLoading, renderAlert } from '../core/render.js';

const DEFAULT_REFRESH_SEC = 30;
const MIN_REFRESH_SEC = 10;

const fmtAge = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h${m % 60}m`;
};

const normalizeMetrics = (value) => {
  if (Array.isArray(value)) return value.filter(Boolean);
  if (typeof value === 'string') return value.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
};

const shortError = (e) => {
  const msg = String(e?.message || e || '').toLowerCase();
  if (msg.includes('not found') && (msg.includes('az cli') || msg.includes('gcloud'))) return 'az not found';
  if (msg.includes('az login') || msg.includes('empty access token') || msg.includes('run az login')) return 'run az login';
  if (msg.includes('please run') && msg.includes('login')) return 'run az login';
  if (e?.status === 401 || msg.includes('unauthenticated') || msg.includes('unauthorized')) return 'auth expired';
  if (e?.status === 403 || msg.includes('permission') || msg.includes('forbidden')) return 'permission denied';
  if (e?.status === 404 || msg.includes('was not found') || msg.includes('not found')) return 'not found';
  if (msg.includes('timed out') || msg.includes('timeout')) return 'request timeout';
  if (msg.includes('econnrefused') || msg.includes('fetch failed') || msg.includes('enotfound')) return 'cannot reach host';
  return String(e?.message || 'unknown error').slice(0, 40);
};

export default class MonitorAction {
  constructor(context, ud, hooks = {}) {
    this.context = context;
    this.$UD = ud;
    this.hooks = hooks;
    this.settings = {};
    this.timer = null;
    this.busy = false;
    this.setIcon(renderLoading());
  }

  update(settings) {
    this.settings = { ...this.settings, ...settings };
    this.restart();
  }

  provider() {
    return providerFor(this.settings.provider);
  }

  showName() {
    return this.settings.showName !== false;
  }

  metrics() {
    const provider = this.provider();
    const available = provider.availableMetrics(this.settings.resourceType);
    if (!available.length) return [];
    const chosen = normalizeMetrics(this.settings.metrics).filter((m) => available.includes(m));
    const list = chosen.length ? chosen : provider.defaultMetrics.filter((m) => available.includes(m));
    return list.slice(0, this.showName() ? 2 : 3);
  }

  trigger() {
    if (this.settings.clickAction === 'open') return this.openDetails();
    if (typeof this.hooks.refreshAll === 'function') return this.hooks.refreshAll();
    this.refresh();
  }

  openDetails() {
    const url = this.provider().detailsUrl(this.settings);
    if (!url) {
      this.$UD.toast('Configure the monitor first');
      return;
    }
    this.$UD.openUrl(url, false);
  }

  isConfigured() {
    return Boolean(this.provider().isConfigured(this.settings));
  }

  restart() {
    this.stop();
    if (!this.isConfigured()) {
      this.setIcon(renderSetup());
      return;
    }
    this.refresh();
    const sec = Math.max(MIN_REFRESH_SEC, Number(this.settings.refreshInterval) || DEFAULT_REFRESH_SEC);
    this.timer = setInterval(() => this.refresh(), sec * 1000);
  }

  async refresh() {
    if (this.busy || !this.isConfigured()) return;
    this.busy = true;
    const provider = this.provider();
    try {
      const reading = await provider.sample(this.settings, this.metrics());
      const showName = this.showName();

      if (reading.alert?.active) {
        this.setIcon(renderAlert({ name: reading.name, valueText: reading.alert.valueText, label: reading.alert.label, showName }));
        return;
      }

      if (reading.healthTsMs != null) {
        const now = Date.now();
        const thresholdMs = reading.thresholdMs || 5 * 60 * 1000;
        if (now - reading.healthTsMs > thresholdMs) {
          this.setIcon(renderDown({ name: reading.name, ageText: `no data ${fmtAge(now - reading.healthTsMs)}`, showName }));
          return;
        }
      }

      this.setIcon(renderMetrics({ name: reading.name, showName, rows: reading.rows || [] }));
    } catch (e) {
      if (e?.status === 401 || e?.status === 403) provider.onAuthError?.(this.settings);
      this.$UD.showAlert(this.context);
      this.$UD.logMessage(`[multimonitor] refresh failed: ${e?.message || e}`, 'error');
      this.setIcon(renderError({ title: provider.title(this.settings), message: shortError(e), showName: this.showName() }));
    } finally {
      this.busy = false;
    }
  }

  setIcon(uri) {
    this.$UD.setBaseDataIcon(this.context, uri);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  destroy() {
    this.stop();
  }
}
