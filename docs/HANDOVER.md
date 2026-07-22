# Multi Monitor — Handover

Rework of the former **GCP Monitor** Ulanzi Studio plugin into a generic, multi-provider
**Multi Monitor** that watches **Azure**, **Grafana** and **Langfuse** resources. GCP support
was removed entirely.

## What changed at a glance

| Area | Before | After |
|---|---|---|
| Plugin | `com.ulanzi.gcpmonitor.ulanziPlugin` (GCP only) | `com.ulanzi.multimonitor.ulanziPlugin` (Azure/Grafana/Langfuse) |
| Action UUID | `…gcpmonitor.machine` | `com.ulanzi.ulanzistudio.multimonitor.monitor` |
| Version | 1.x | 2.0.0 |
| Architecture | GCP-specific action + `gcp/` modules | provider registry + generic `MonitorAction` |
| Auth | `gcloud` token | `az login` cache (Azure) · service-account token (Grafana) · project keys (Langfuse) |

## Architecture

```mermaid
flowchart TD
    US[Ulanzi Studio] -- WebSocket --> APP[plugin/app.js]
    APP --> MA[actions/MonitorAction.js<br/>generic state machine]
    APP --> REG[providers/index.js<br/>registry]
    MA --> REG
    REG --> AZ[providers/azure]
    REG --> GR[providers/grafana]
    REG --> LF[providers/langfuse]
    AZ -- az CLI token + ARM REST --> AZURE[(Azure Monitor)]
    GR -- SA token + datasource proxy --> GRAFANA[(Loki / Prometheus)]
    LF -- project key pair --> LANGFUSE[(Langfuse daily metrics)]
    MA --> RENDER[core/render.js<br/>SVG → base64]
    RENDER --> US
```

### Provider interface

Every provider default-exports an object implementing:

- `id`, `resourceTypes()`, `availableMetrics(type)`, `metricLabels`, `defaultMetrics`
- `isConfigured(settings)`, `title(settings)`, `detailsUrl(settings)`, `resourceNoun(type)`
- optional `listScopes(msg)`, `listResources(msg)`, `onAuthError(settings)`
- `async sample(settings, keys) -> { name, rows, healthTsMs, thresholdMs, alert }`

`rows[]` items: `{ label, kind: 'percent'|'count', value, text?, stale? }`.
`alert`: `{ active, valueText, label } | null`.

`MonitorAction` renders, in priority order: `alert.active` → alert state; stale `healthTsMs` →
DOWN; otherwise metrics; thrown errors → error state; `!isConfigured` → setup.

## Providers

### Azure (`providers/azure`)
- `cli.js` — discovers `az` (env `MULTI_MONITOR_AZ` or auto-detect), reads tokens via
  `az account get-access-token --resource https://management.azure.com` (silent MSAL cache read,
  **never** runs `az login`), lists subscriptions. Token cached per subscription, invalidated on 401/403.
- `arm.js` — lists resources via ARM REST with paging. API versions: VM `2024-11-01`,
  containerGroups `2023-05-01`, containerApps `2025-07-01`.
- `monitor.js` — metric registry + Monitor metrics API `2023-10-01`. Health signal = CPU freshness.

### Grafana (`providers/grafana`)
- Service-account token via `Authorization` bearer; datasource proxy by **uid**.
- Loki: `count_over_time((selector)[Nm])` instant query → error count; threshold → ALERT.
- Prometheus: instant query scalar → gauge/number; threshold → ALERT.

### Langfuse (`providers/langfuse`)
- Basic auth (public/secret) to `GET /api/public/metrics/daily` (self-hosted friendly).
- Windows: today / 24h / 7d / month-to-date; optional per-model breakdown; budget → ALERT.

## Tests

`node:test` unit tests for pure functions live in `plugin/test/`:
`azure.test.js`, `grafana.test.js`, `langfuse.test.js`, `render.test.js`.

```bash
cd com.ulanzi.multimonitor.ulanziPlugin && npm test   # 22 tests
```

Pure functions covered: `latestFromMetricResponse`, `normalizeResources`,
`sumResult`/`firstValue`/`buildErrorCountQuery`, `windowRange`/`aggregateDaily`/`formatMoney`,
and all `render*` states.

## Security notes

- **Azure:** no credential stored; tokens read from the local `az login` cache in memory only.
- **Grafana/Langfuse:** self-hosted APIs with no local cache → tokens/keys stored in key settings.
  Use least-privilege (read-only Grafana SA; project-scoped Langfuse key).
- Do **not** commit deployment-specific identifiers (subscription/tenant IDs, private hostnames).

## Remaining / follow-ups

- Property Inspector is functional but could gain inline validation and a "test connection" button.
- Optional light-theme tile variant (tiles are currently dark).
- Consider caching Grafana datasource lists between PI opens.
