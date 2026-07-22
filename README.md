<div align="center">

<img src="docs/img/logo.png" width="112" alt="Multi Monitor logo" />

# Multi Monitor — Ulanzi Studio Plugin

**Live health of your Azure, Grafana and Langfuse resources on a key of your Ulanzi macro keypad — with clear DOWN and over-threshold alerts.**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Ulanzi Studio](https://img.shields.io/badge/Ulanzi%20Studio-%E2%89%A5%202.1.4-1EE0C6)
![Node](https://img.shields.io/badge/Node-%E2%89%A5%2020-3C873A)
![Platform](https://img.shields.io/badge/OS-Windows%20%7C%20macOS-555)

</div>

---

## Overview

**Multi Monitor** turns one key of your Ulanzi Deck (D200 / D200H / D200X and compatible keypads) into a live health tile for a single resource from one of three providers:

| Provider | What it watches | Auth |
|---|---|---|
| **Azure** | Virtual Machines, Container Instances, Container Apps | your local `az login` token cache (nothing stored) |
| **Grafana** | Loki log error count (last *N* min) **or** a Prometheus metric value | a Grafana service-account token |
| **Langfuse** | LLM cost by window (today / 24h / 7d / MTD), per model or project | a self-hosted project key pair |

Each key polls its provider on a configurable interval, draws the metrics you choose, and flips to a warning icon when a resource stops reporting (**DOWN**) or when a threshold/budget is exceeded (**ALERT**).

## Preview

| Normal | High load | RAM N/A | Down | Error | Setup |
|:---:|:---:|:---:|:---:|:---:|:---:|
| <img src="docs/img/state-ok.png" width="96" /> | <img src="docs/img/state-hot.png" width="96" /> | <img src="docs/img/state-no-ram.png" width="96" /> | <img src="docs/img/state-down.png" width="96" /> | <img src="docs/img/state-error.png" width="96" /> | <img src="docs/img/state-setup.png" width="96" /> |
| Metrics within limits | Gauges turn amber/red | Metric unavailable | No data within threshold | Auth / permission / API issue | Not configured yet |

## Features

- **Three providers, one action** — pick Azure, Grafana or Langfuse per key; the settings panel adapts its pickers and metrics.
- **Azure without prompts** — tokens are read silently from your existing `az login` MSAL cache via `az account get-access-token`. The plugin **never** runs `az login` and stores no Azure credentials.
- **Choose your metrics (Azure)** — CPU / memory (and requests/errors for Container Apps); up to 2 per key, or 3 when the on-tile name is hidden.
- **Grafana error counts** — a Loki `count_over_time` over the last *N* minutes, with an **ALERT** when the count crosses your threshold.
- **Grafana metric value** — any instant Prometheus query rendered as a gauge (percent) or number.
- **Langfuse cost** — total spend for a cycling window (today / 24h / 7d / month-to-date), optionally broken down **per model**, with a **budget-threshold** alert.
- **DOWN alert** — for Azure, if no health sample arrives within your threshold (default **5 min**) the key shows a warning icon with the data age.
- **Live gauges** rendered on the key as SVG; percentages get a color bar, counts show the raw/formatted value.
- **Configurable click action** — a key press either **refreshes every Multi Monitor key at once**, or **opens the resource** in the browser (Azure Portal / Grafana / Langfuse).
- **Cross-platform `az` discovery** for Windows and macOS, with a manual path override.

## How it works

```
Ulanzi Studio  ──WebSocket──▶  plugin/app.js (Node.js)
                                   │
                                   ├─ providers/azure    ── az CLI (token cache) + ARM REST ──▶ metrics
                                   ├─ providers/grafana  ── service-account token + datasource proxy ──▶ Loki / Prometheus
                                   └─ providers/langfuse ── project key pair ──▶ daily cost metrics
                                          │
                                   core/render.js (SVG ▶ base64) ──▶ setBaseDataIcon() ──▶ key
```

### Azure

- Tokens come from `az account get-access-token --resource https://management.azure.com`, which reads your existing `az login` cache silently (no browser, no prompt). On `401/403` the cached token is invalidated and refreshed next poll.
- Resources and metrics are read over **ARM REST** (more efficient than shelling out per query). One subscription per key.
- **Metrics by resource type:**

  | Metric | VM | Container Instance | Container App |
  |---|---|---|---|
  | CPU | `Percentage CPU` (%) | `CpuUsage` (millicores) | `UsageNanoCores` |
  | Memory | `Available Memory Bytes` | `MemoryUsage` (bytes) | `WorkingSetBytes` |
  | Requests / errors | — | — | `Requests` (5xx via status-code filter) |

- **Health signal:** the absence of a fresh CPU sample within your **Down after (min)** threshold marks the key **DOWN**.

### Grafana

- Requests go through the Grafana datasource proxy using the datasource **uid**, authenticated with a **service-account token** — self-hosted or Cloud.
- **Loki mode:** the query is wrapped as `count_over_time((<selector>)[Nm])` for the last *N* minutes; the scalar result is the error count. An **ALERT** fires when it meets/exceeds your threshold.
- **Prometheus mode:** any instant query; the scalar is shown as a gauge (percent) or number.

### Langfuse

- Cost is read from the self-hosted `GET /api/public/metrics/daily` endpoint (Basic auth with a project **public/secret key** pair).
- Windows cycle through **today / last 24h / last 7 days / month-to-date**; totals can be grouped **per model**. Per-project monitoring = one key per project key pair.
- A **budget** value raises an **ALERT** when the window total exceeds it.

- Icons are generated as SVG in Node.js, base64-encoded, and pushed to the key via `setBaseDataIcon` — no image files on disk.

## Requirements

- **Ulanzi Studio** ≥ 2.1.4 (Windows or macOS).
- **Azure:** the **Azure CLI (`az`)** installed and logged in (`az login`) on the same machine. RBAC **Reader** + **Monitoring Reader** on the subscription/resources.
- **Grafana:** a reachable Grafana instance and a **service-account token** with datasource query access. Loki and/or Prometheus datasources configured.
- **Langfuse:** a reachable self-hosted Langfuse instance and a **project API key pair** (public + secret).

## Installation

### Option A — install the packaged plugin (recommended)

1. Download `com.ulanzi.multimonitor.ulanziPlugin.zip` from the [Releases](../../releases) page.
2. Unzip it and copy the `com.ulanzi.multimonitor.ulanziPlugin` folder into your Ulanzi Studio **plugins** directory. On Windows this is typically:
   ```
   %APPDATA%\Ulanzi\UlanziStudio\plugins\
   ```
3. Restart Ulanzi Studio. "Multi Monitor" appears in the actions list; drag **Monitor** onto a key.

### Option B — build from source

```bash
git clone https://github.com/warrendt/grafana-monitor-ulanzi-plugin.git
cd grafana-monitor-ulanzi-plugin

# Produces com.ulanzi.multimonitor.ulanziPlugin.zip with runtime deps bundled
./scripts/package.sh
```

Then follow steps 2–3 above with the generated zip.

> The plugin ships a small vendored copy of the official UlanziDeck JS SDK (see [Third-party](#third-party)). Its only runtime dependency is [`ws`](https://www.npmjs.com/package/ws), installed by the packaging script.

## Configuration

Select the key, then use the property inspector on the right. First choose a **Provider**; the remaining fields depend on it.

### Common

| Setting | Description | Default |
|---|---|---|
| **Provider** | Azure / Grafana / Langfuse. | Azure |
| **Name on top** | Show the resource name as a header on the tile. Turn off to fit an extra row. | on |
| **Refresh (s)** | Polling interval in seconds (minimum 10). | `30` |
| **On click** | Refresh all Multi Monitor keys, or open the resource in the browser. | Refresh all |

### Azure

| Setting | Description |
|---|---|
| **Subscription** | Populated from `az account list`. One per key. |
| **Resource type** | Virtual Machine / Container Instance / Container App. |
| **Resource** | The specific resource (auto-listed via ARM). |
| **Metrics** | CPU / memory (+ requests/errors for Container Apps). Up to 2, or 3 with the name hidden. |
| **Down after (min)** | If no health (CPU) sample is newer than this, show DOWN. Default `5`. |
| **Advanced ▸ az path** | Absolute path to the `az` binary, or set the `MULTI_MONITOR_AZ` env var. Leave empty to auto-detect. |

### Grafana

| Setting | Description |
|---|---|
| **Grafana URL** | Base URL of your Grafana instance. |
| **Service-account token** | Token used for datasource queries. Stored in key settings. |
| **Mode** | Loki (log error count) or Prometheus (metric value). |
| **Datasource** | The datasource uid (auto-listed). |
| **Query** | Loki selector (wrapped as a count) or a Prometheus instant query. |
| **Window (min)** | Loki look-back window for the error count. |
| **Alert threshold** | Raise an ALERT when the value meets/exceeds this. |
| **Value kind** | Prometheus only: render as percent gauge or number. |

### Langfuse

| Setting | Description |
|---|---|
| **Langfuse URL** | Base URL of your self-hosted Langfuse. |
| **Public / Secret key** | Project API key pair (Basic auth). One project per key pair. |
| **Window** | Today / Last 24h / Last 7 days / Month to date. |
| **Group by** | Total only, or per model. |
| **Budget** | Raise an ALERT when the window total exceeds this. |
| **Currency prefix** | Symbol shown before amounts (default `$`). |

## Authentication & security

- **Azure:** no credentials are stored by the plugin — access tokens are read on demand from your local `az login` cache and held in memory only. The plugin never triggers an interactive login.
- **Grafana & Langfuse:** these are self-hosted APIs with no local credential cache, so their tokens/keys are saved in the key's settings (as with any Stream-Deck-style plugin). Use least-privilege tokens (a read-only Grafana service account; a project-scoped Langfuse key).
- On `401/403` Azure tokens are invalidated and refreshed on the next poll.

## Development

```
com.ulanzi.multimonitor.ulanziPlugin/
├── manifest.json                    # Plugin & action metadata (UUIDs, paths)
├── package.json                     # Node service manifest (dep: ws)
├── en.json                          # UI localization (English)
├── plugin/
│   ├── app.js                       # Main service: SDK events, PI list routing, refreshAll hook
│   ├── actions/MonitorAction.js     # Generic per-key state machine (provider-driven)
│   ├── core/render.js               # SVG icon rendering for every state
│   ├── providers/
│   │   ├── index.js                 # Provider registry
│   │   ├── http.js                  # Shared fetch / auth helpers
│   │   ├── azure/                   # az CLI token cache, ARM REST, Monitor metrics
│   │   ├── grafana/                 # datasource proxy, Loki / Prometheus queries
│   │   └── langfuse/                # daily cost metrics + aggregation
│   ├── test/                        # node:test unit tests for pure functions
│   └── plugin-common-node/          # Vendored UlanziDeck SDK (Node)
├── property-inspector/machine/      # Settings UI (HTML + JS)
├── libs/                            # Vendored UlanziDeck SDK (browser side)
└── assets/icons/                    # Plugin / category / action icons
```

- **Language:** modern JavaScript (ES modules), functional and modular by design.
- **Tests:** `cd com.ulanzi.multimonitor.ulanziPlugin && npm test` (Node's built-in test runner).
- **Repackage** after changes: `./scripts/package.sh`.
- **Live logs:** run Ulanzi Studio and inspect the Node service via the `--inspect` port declared in `manifest.json`.

## Third-party

This project bundles a copy of the official **UlanziDeck JS Plugin SDK** under `libs/` and `plugin/plugin-common-node/`. That SDK is distributed by Ulanzi under the **Apache-2.0** license and retains its original headers. All first-party code in this repository is released under the MIT license below.

## License

[MIT](LICENSE)

> Not affiliated with or endorsed by Microsoft, Grafana Labs, Langfuse or Ulanzi. "Azure", "Grafana", "Loki", "Prometheus", "Langfuse" and "Ulanzi" are trademarks of their respective owners.
