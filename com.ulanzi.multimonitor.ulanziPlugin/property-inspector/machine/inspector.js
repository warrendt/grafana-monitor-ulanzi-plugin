const ACTION_UUID = 'com.ulanzi.ulanzistudio.multimonitor.monitor';

const AZURE_METRICS = {
  vm: [['cpu', 'CPU'], ['mem', 'MEM'], ['net', 'NET']],
  aci: [['cpu', 'CPU'], ['mem', 'MEM']],
  containerapp: [['cpu', 'CPU'], ['mem', 'MEM'], ['req', 'REQ'], ['err', 'ERR']],
};
const AZURE_DEFAULT_METRICS = ['cpu', 'mem'];
const AZURE_RESOURCE_NOUN = { vm: 'VM', aci: 'container group', containerapp: 'container app' };

let form;
let els;
let saved = {};

$UD.connect(ACTION_UUID);

$UD.onConnected(() => {
  form = q('#property-inspector');
  els = {
    provider: q('#provider'),
    secAzure: q('#sec-azure'),
    secGrafana: q('#sec-grafana'),
    secLangfuse: q('#sec-langfuse'),
    // azure
    subscriptionId: q('#subscriptionId'),
    resourceType: q('#resourceType'),
    resourceId: q('#resourceId'),
    resourceName: q('#resourceName'),
    resourceLabel: q('#resourceLabel'),
    azureMetrics: q('#azureMetrics'),
    metricsHint: q('#metricsHint'),
    azPath: q('#azPath'),
    // grafana
    grafanaUrl: q('#grafanaUrl'),
    grafanaToken: q('#grafanaToken'),
    datasourceUid: q('#datasourceUid'),
    mode: q('#mode'),
    query: q('#query'),
    rowWindow: q('#row-window'),
    windowMinutes: q('#windowMinutes'),
    rowValueKind: q('#row-valueKind'),
    valueKind: q('#valueKind'),
    grafanaLabel: q('#grafanaLabel'),
    alertThreshold: q('#alertThreshold'),
    // langfuse
    langfuseUrl: q('#langfuseUrl'),
    langfusePublicKey: q('#langfusePublicKey'),
    langfuseSecretKey: q('#langfuseSecretKey'),
    window: q('#window'),
    groupBy: q('#groupBy'),
    currencyPrefix: q('#currencyPrefix'),
    budget: q('#budget'),
    langfuseLabel: q('#langfuseLabel'),
    // shared
    showName: q('#showName'),
    refreshInterval: q('#refreshInterval'),
    rowDown: q('#row-down'),
    downThresholdMinutes: q('#downThresholdMinutes'),
    clickAction: q('#clickAction'),
    refreshBtn: q('#refreshBtn'),
    status: q('#status'),
    overlay: q('#overlay'),
  };

  document.querySelector('.uspi-wrapper').classList.remove('hidden');
  els.showName.checked = true;
  wireEvents();
  switchProvider();
});

$UD.onAdd((jsn) => applySaved(jsn?.param));
$UD.onParamFromApp((jsn) => applySaved(jsn?.param));

$UD.onSendToPropertyInspector((jsn) => {
  const p = jsn?.payload || {};
  if (p.type === 'scopes') handleScopes(p);
  else if (p.type === 'resources') handleResources(p);
  else if (p.type === 'error') handleError(p);
});

function q(sel) {
  return document.querySelector(sel);
}

function wireEvents() {
  const debouncedSave = Utils.debounce(save, 300);
  const saveReload = Utils.debounce(() => { save(); reload(); }, 600);

  els.provider.addEventListener('change', () => { switchProvider(); save(); });

  // azure
  els.subscriptionId.addEventListener('change', () => {
    saved.subscriptionId = els.subscriptionId.value;
    resetResource();
    save();
    requestResources();
  });
  els.resourceType.addEventListener('change', () => {
    saved.resourceType = els.resourceType.value;
    resetResource();
    renderAzureMetrics();
    updateResourceLabel();
    save();
    requestResources();
  });
  els.resourceId.addEventListener('change', () => {
    syncResourceHidden();
    saved.resourceId = els.resourceId.value;
    save();
  });
  els.azPath.addEventListener('input', saveReload);

  // grafana
  [els.grafanaUrl, els.grafanaToken].forEach((el) => el.addEventListener('input', saveReload));
  els.mode.addEventListener('change', () => { updateGrafanaModeUI(); save(); });
  [els.datasourceUid, els.query, els.windowMinutes, els.valueKind, els.grafanaLabel, els.alertThreshold].forEach((el) =>
    el.addEventListener('input', debouncedSave),
  );
  els.datasourceUid.addEventListener('change', save);

  // langfuse
  [
    els.langfuseUrl, els.langfusePublicKey, els.langfuseSecretKey, els.window, els.groupBy,
    els.currencyPrefix, els.budget, els.langfuseLabel,
  ].forEach((el) => el.addEventListener('input', debouncedSave));
  [els.window, els.groupBy].forEach((el) => el.addEventListener('change', save));

  // shared
  els.showName.addEventListener('change', () => { renderAzureMetrics(); save(); });
  els.refreshInterval.addEventListener('input', debouncedSave);
  els.downThresholdMinutes.addEventListener('input', debouncedSave);
  els.clickAction.addEventListener('change', save);
  els.refreshBtn.addEventListener('click', reload);
}

function currentProvider() {
  return els.provider.value || 'azure';
}

function currentType() {
  const t = els.resourceType.value;
  return AZURE_METRICS[t] ? t : 'vm';
}

function maxMetrics() {
  return els.showName.checked ? 2 : 3;
}

function switchProvider() {
  const p = currentProvider();
  els.secAzure.classList.toggle('hidden', p !== 'azure');
  els.secGrafana.classList.toggle('hidden', p !== 'grafana');
  els.secLangfuse.classList.toggle('hidden', p !== 'langfuse');
  els.rowDown.classList.toggle('hidden', p !== 'azure');
  if (p === 'azure') {
    renderAzureMetrics();
    updateResourceLabel();
    requestScopes();
  } else if (p === 'grafana') {
    updateGrafanaModeUI();
    setStatus('Enter URL + token, then Reload lists', 'info');
  } else {
    setStatus('Enter host + keys', 'info');
  }
}

function updateResourceLabel() {
  const noun = AZURE_RESOURCE_NOUN[currentType()] || 'Resource';
  els.resourceLabel.textContent = noun.charAt(0).toUpperCase() + noun.slice(1);
}

function updateGrafanaModeUI() {
  const loki = els.mode.value !== 'prom';
  els.rowWindow.classList.toggle('hidden', !loki);
  els.rowValueKind.classList.toggle('hidden', loki);
}

/* ---------------- Azure metric checkboxes ---------------- */

function renderAzureMetrics() {
  const type = currentType();
  const defs = AZURE_METRICS[type] || [];
  const previous = getSelectedMetrics();
  const desired = previous.length ? previous : normalizeMetrics(saved.metrics);
  const chosen = new Set((desired.length ? desired : AZURE_DEFAULT_METRICS).filter((k) => defs.some(([d]) => d === k)));

  els.azureMetrics.innerHTML = '';
  defs.forEach(([key, label]) => {
    const span = document.createElement('span');
    span.className = 'metric-opt';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = `m_${key}`;
    input.dataset.metric = key;
    input.checked = chosen.has(key);
    const lab = document.createElement('label');
    lab.htmlFor = input.id;
    lab.textContent = label;
    span.append(input, lab);
    els.azureMetrics.append(span);
    input.addEventListener('change', onMetricToggle);
  });
  enforceMax();
  updateMetricsUI();
}

function metricInputs() {
  return [...els.azureMetrics.querySelectorAll('input[type=checkbox]')];
}

function getSelectedMetrics() {
  return metricInputs().filter((i) => i.checked).map((i) => i.dataset.metric);
}

function onMetricToggle(e) {
  if (e.target.checked && getSelectedMetrics().length > maxMetrics()) {
    e.target.checked = false;
    setStatus(`You can show at most ${maxMetrics()} metrics`, 'warn');
  }
  updateMetricsUI();
  save();
}

function enforceMax() {
  getSelectedMetrics().slice(maxMetrics()).forEach((k) => {
    const el = els.azureMetrics.querySelector(`#m_${k}`);
    if (el) el.checked = false;
  });
}

function updateMetricsUI() {
  const atMax = getSelectedMetrics().length >= maxMetrics();
  metricInputs().forEach((input) => {
    const locked = atMax && !input.checked;
    input.disabled = locked;
    input.closest('.metric-opt').classList.toggle('disabled', locked);
  });
  els.metricsHint.textContent =
    maxMetrics() === 2 ? 'Pick up to 2 metrics. Hide the name to show 3.' : 'Pick up to 3 metrics.';
}

/* ---------------- save / collect ---------------- */

function collect() {
  const provider = currentProvider();
  const data = {
    provider,
    showName: els.showName.checked,
    refreshInterval: Number(els.refreshInterval.value) || 30,
    clickAction: els.clickAction.value,
  };
  if (provider === 'azure') {
    Object.assign(data, {
      subscriptionId: els.subscriptionId.value,
      resourceType: currentType(),
      resourceId: els.resourceId.value,
      resourceName: els.resourceName.value,
      metrics: getSelectedMetrics(),
      azPath: els.azPath.value.trim(),
      downThresholdMinutes: Number(els.downThresholdMinutes.value) || 5,
    });
  } else if (provider === 'grafana') {
    Object.assign(data, {
      grafanaUrl: els.grafanaUrl.value.trim(),
      grafanaToken: els.grafanaToken.value.trim(),
      datasourceUid: els.datasourceUid.value,
      mode: els.mode.value,
      query: els.query.value,
      windowMinutes: Number(els.windowMinutes.value) || 5,
      valueKind: els.valueKind.value,
      label: els.grafanaLabel.value.trim(),
      alertThreshold: els.alertThreshold.value === '' ? undefined : Number(els.alertThreshold.value),
    });
  } else {
    Object.assign(data, {
      langfuseUrl: els.langfuseUrl.value.trim(),
      langfusePublicKey: els.langfusePublicKey.value.trim(),
      langfuseSecretKey: els.langfuseSecretKey.value.trim(),
      window: els.window.value,
      groupBy: els.groupBy.value,
      currencyPrefix: els.currencyPrefix.value || '$',
      budget: els.budget.value === '' ? undefined : Number(els.budget.value),
      label: els.langfuseLabel.value.trim(),
    });
  }
  return data;
}

function save() {
  saved = { ...saved, ...collect() };
  $UD.sendParamFromPlugin(collect());
}

/* ---------------- list requests ---------------- */

function reload() {
  const p = currentProvider();
  if (p === 'azure') requestScopes();
  else if (p === 'grafana') requestResources();
  else setStatus('Nothing to reload for Langfuse', 'info');
}

function requestScopes() {
  if (currentProvider() !== 'azure') return;
  showOverlay();
  setStatus('Reading az subscriptions...', 'info');
  $UD.sendToPlugin({ type: 'listScopes', provider: 'azure', cliPath: els.azPath.value.trim() });
}

function requestResources() {
  const p = currentProvider();
  if (p === 'azure') {
    if (!els.subscriptionId.value) return;
    showOverlay();
    setStatus(`Loading ${AZURE_RESOURCE_NOUN[currentType()]}s...`, 'info');
    $UD.sendToPlugin({
      type: 'listResources',
      provider: 'azure',
      scope: els.subscriptionId.value,
      resourceType: currentType(),
      cliPath: els.azPath.value.trim(),
    });
  } else if (p === 'grafana') {
    if (!els.grafanaUrl.value.trim() || !els.grafanaToken.value.trim()) return;
    showOverlay();
    setStatus('Loading datasources...', 'info');
    $UD.sendToPlugin({
      type: 'listResources',
      provider: 'grafana',
      grafanaUrl: els.grafanaUrl.value.trim(),
      grafanaToken: els.grafanaToken.value.trim(),
    });
  }
}

function handleScopes({ scopes = [] }) {
  hideOverlay();
  const options = scopes.map((s) => ({ value: s.value, label: s.label }));
  const desired = saved.subscriptionId && options.some((o) => o.value === saved.subscriptionId)
    ? saved.subscriptionId
    : options[0]?.value;
  fillSelect(els.subscriptionId, options, { value: desired, placeholder: options.length ? null : 'No subscriptions' });
  if (!scopes.length) {
    setStatus('No subscriptions. Run: az login', 'error');
    return;
  }
  setStatus(`${scopes.length} subscription(s)`, 'success');
  if (desired) { saved.subscriptionId = desired; requestResources(); }
}

function handleResources({ provider, resources = [] }) {
  hideOverlay();
  if (provider === 'grafana') {
    const options = resources.map((r) => ({ value: r.value, label: r.label }));
    fillSelect(els.datasourceUid, options, { value: saved.datasourceUid, placeholder: options.length ? 'Select datasource' : 'No Loki/Prometheus datasources' });
    setStatus(options.length ? `${options.length} datasource(s)` : 'No datasources found', options.length ? 'info' : 'warn');
    return;
  }
  // azure
  const noun = AZURE_RESOURCE_NOUN[currentType()];
  const options = resources.map((r) => ({
    value: r.value,
    label: r.label,
    data: { name: r.data?.name || r.label },
  }));
  fillSelect(els.resourceId, options, {
    value: saved.resourceId,
    placeholder: options.length ? `Select ${noun}` : `No ${noun}s found`,
  });
  syncResourceHidden();
  setStatus(options.length ? `${options.length} ${noun}(s)` : `No ${noun}s found`, options.length ? 'info' : 'warn');
}

function handleError({ message = '' }) {
  hideOverlay();
  let hint = message;
  if (/az.*not found|install|no such file/i.test(message)) hint = 'az not found - set its path in Advanced';
  else if (/az login|reauth|credential|invalid_grant/i.test(message)) hint = 'Run: az login';
  else if (/permission|forbidden|authorization/i.test(message)) hint = 'Permission denied (need Reader / Monitoring Reader)';
  else if (/401|unauthorized/i.test(message)) hint = 'Unauthorized - check token / keys';
  else if (/fetch failed|enotfound|econnrefused|timed out/i.test(message)) hint = 'Cannot reach host - check URL';
  setStatus(hint, 'error');
}

/* ---------------- apply saved ---------------- */

function applySaved(params) {
  if (!params || typeof params !== 'object') return;
  saved = { ...saved, ...params };
  Utils.setFormValue(saved, form);
  els.showName.checked = saved.showName !== false;
  if (saved.provider) els.provider.value = saved.provider;

  switchProvider();

  if (currentProvider() === 'azure') {
    if (saved.resourceType) els.resourceType.value = saved.resourceType;
    renderAzureMetrics();
    updateResourceLabel();
  } else if (currentProvider() === 'grafana') {
    if (saved.mode) els.mode.value = saved.mode;
    updateGrafanaModeUI();
    requestResources();
  }
}

/* ---------------- helpers ---------------- */

function normalizeMetrics(value) {
  if (Array.isArray(value)) return value.filter(Boolean);
  if (typeof value === 'string') return value.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}

function resetResource() {
  saved.resourceId = '';
  els.resourceName.value = '';
  fillSelect(els.resourceId, [], { placeholder: 'Loading...' });
}

function syncResourceHidden() {
  const opt = els.resourceId.selectedOptions && els.resourceId.selectedOptions[0];
  els.resourceName.value = (opt && opt.dataset.name) || '';
}

function fillSelect(sel, options, { value, placeholder } = {}) {
  sel.innerHTML = '';
  if (placeholder != null) {
    const o = document.createElement('option');
    o.value = '';
    o.textContent = placeholder;
    sel.appendChild(o);
  }
  for (const it of options) {
    const o = document.createElement('option');
    o.value = it.value;
    o.textContent = it.label;
    if (it.data) Object.keys(it.data).forEach((k) => (o.dataset[k] = it.data[k]));
    sel.appendChild(o);
  }
  if (value != null && [...sel.options].some((o) => o.value === value)) sel.value = value;
}

function setStatus(text, kind) {
  els.status.textContent = text;
  els.status.className = `tip ${kind || 'info'}`;
}

function showOverlay() {
  els.overlay.classList.remove('hidden');
}

function hideOverlay() {
  els.overlay.classList.add('hidden');
}
