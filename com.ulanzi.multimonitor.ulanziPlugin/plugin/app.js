import { UlanziApi } from './plugin-common-node/index.js';
import MonitorAction from './actions/MonitorAction.js';
import { providerFor } from './providers/index.js';

const MAIN_UUID = 'com.ulanzi.ulanzistudio.multimonitor';

const $UD = new UlanziApi();
const ACTIONS = {};
const hooks = {
  refreshAll: () => Object.values(ACTIONS).forEach((a) => a.refresh()),
};

$UD.connect(MAIN_UUID);
$UD.onConnected(() => {});
$UD.onError((e) => $UD.logMessage(`[multimonitor] socket error: ${e}`, 'warn'));
$UD.onClose(() => {});

$UD.onAdd((jsn) => {
  if (!ACTIONS[jsn.context]) ACTIONS[jsn.context] = new MonitorAction(jsn.context, $UD, hooks);
  applySettings(jsn);
});

$UD.onRun((jsn) => {
  const action = ACTIONS[jsn.context];
  if (!action) return $UD.emit('add', jsn);
  action.trigger();
});

$UD.onClear((jsn) => {
  (jsn.param || []).forEach((item) => {
    ACTIONS[item.context]?.destroy();
    delete ACTIONS[item.context];
  });
});

$UD.onParamFromApp(applySettings);
$UD.onParamFromPlugin(applySettings);

function applySettings(jsn) {
  const action = ACTIONS[jsn.context];
  const settings = jsn.param || {};
  if (!action || JSON.stringify(settings) === '{}') return;
  action.update(settings);
}

// Property Inspector data requests are dispatched to the selected provider.
$UD.onSendToPlugin(async (jsn) => {
  const msg = jsn?.payload || {};
  const ctx = jsn?.context;
  const provider = providerFor(msg.provider);

  try {
    if (msg.type === 'listScopes') {
      const scopes = provider.listScopes ? await provider.listScopes(msg) : [];
      $UD.sendToPropertyInspector({ type: 'scopes', provider: msg.provider, scopes }, ctx);
    } else if (msg.type === 'listResources') {
      const resources = provider.listResources ? await provider.listResources(msg) : [];
      $UD.sendToPropertyInspector(
        { type: 'resources', provider: msg.provider, resourceType: msg.resourceType, scope: msg.scope, resources },
        ctx,
      );
    }
  } catch (e) {
    $UD.sendToPropertyInspector({ type: 'error', op: msg.type, message: e?.message || String(e) }, ctx);
  }
});
