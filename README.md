# OpenCloud PLG Dashboards

Grafana dashboards for monitoring [OpenCloud](https://github.com/opencloud-eu/opencloud) with the PLG stack (Prometheus + Loki + Grafana).

All metric queries use PromQL, all log queries use LogQL. The dashboards work with any compatible backend:

| Layer | Native | Also works with |
|---|---|---|
| Metrics | Prometheus | VictoriaMetrics, Thanos, Mimir, Cortex |
| Logs | Loki | VictoriaLogs ([Loki-compatible API](https://docs.victoriametrics.com/victorialogs/querying/#loki-querying-api)) |
| Dashboards | Grafana | — |

## Dashboards

### OpenCloud Dashboards

| Dashboard | UID | Datasource | Description | Docs |
|-----------|-----|------------|-------------|------|
| **Overview** | `opencloud-overview` | Prometheus | Quick health check (start here) | [📖](docs/dashboards/opencloud-overview.md) |
| **Logs** | `opencloud-logs` | Loki | Service/Component/Level filter | [📖](docs/dashboards/opencloud-logs.md) |
| **Proxy** | `opencloud-proxy` | Loki | HTTP access logs, traffic analysis | [📖](docs/dashboards/opencloud-proxy.md) |
| **Search & Tika** | `opencloud-search` | Prometheus + Loki | Search queues, completed walks, Tika measurement health and explicit gaps | [📖](docs/dashboards/opencloud-search.md) |
| **Uploads** | `opencloud-uploads` | Prometheus | File uploads, antivirus, processing | [📖](docs/dashboards/opencloud-uploads.md) |
| **Requests** | `opencloud-requests` | Prometheus | Performance analysis, latency | [📖](docs/dashboards/opencloud-requests.md) |
| **Transfers** | `opencloud-transfers` | Loki + Prometheus | Download/upload speeds, file sizes, throughput | [📖](docs/dashboards/opencloud-transfers.md) |
| **User Activity** | `opencloud-user-activity` | Loki | Authentication, audit trail, user logs | [📖](docs/dashboards/opencloud-user-activity.md) |
| Activitylog Debug | `activitylog-debug` | Loki | Event debugging (for upstream issues) | [📖](docs/dashboards/activitylog.md) |

### External Dashboards

Downloaded from Grafana.com during deployment:

| Dashboard | UID | Source | Description | Docs |
|-----------|-----|--------|-------------|------|
| Node Exporter Full | `node-exporter-full` | [#1860](https://grafana.com/grafana/dashboards/1860) | Linux server metrics | [📖](docs/dashboards/node-exporter.md) |
| Prometheus Stats | `prometheus-stats` | [#3662](https://grafana.com/grafana/dashboards/3662) | Prometheus self-monitoring | [📖](docs/dashboards/prometheus-stats.md) |

## Dashboard Navigation

```
                    ┌─────────────────────┐
                    │  OpenCloud Overview │ ← Start here
                    │     (Prometheus)    │
                    └──────────┬──────────┘
                               │
           ┌───────────────────┼───────────────────┐
           │                   │                   │
           ▼                   ▼                   ▼
    ┌─────────────┐     ┌─────────────┐     ┌─────────────┐     ┌─────────────┐
    │  Requests   │     │   Uploads   │     │ Transfers  │     │    Logs     │
    │ (Prometheus)│     │ (Prometheus)│     │(Loki+Prom) │     │   (Loki)    │
    └─────────────┘     └─────────────┘     └─────────────┘     └──────┬──────┘
                                                   │
                               ┌───────────────────┼───────────────────┐
                               │                   │                   │
                               ▼                   ▼                   ▼
                        ┌─────────────┐     ┌─────────────┐     ┌─────────────┐
                        │    Proxy    │     │ Activitylog │     │  (filter by │
                        │   (Loki)    │     │   (Loki)    │     │  component) │
                        └─────────────┘     └─────────────┘     └─────────────┘
```

## Structure

```
src/                                    # Dashboard source (TypeScript)
├── shared.ts                           # Datasources, query helpers, thresholds
├── activitylog.ts                      # Activitylog Debug dashboard
├── opencloud-overview.ts               # Overview dashboard
├── opencloud-logs.ts                   # Logs dashboard
├── opencloud-proxy.ts                  # Proxy dashboard
├── opencloud-uploads.ts                # Uploads dashboard
├── opencloud-requests.ts               # Requests dashboard
├── opencloud-transfers.ts              # Transfers dashboard
└── opencloud-user-activity.ts          # User Activity dashboard
docs/
└── dashboards/                         # Dashboard documentation
    ├── opencloud-overview.md
    ├── opencloud-logs.md
    ├── opencloud-proxy.md
    ├── opencloud-uploads.md
    ├── opencloud-requests.md
    ├── opencloud-transfers.md
    ├── opencloud-user-activity.md
    ├── activitylog.md
    ├── node-exporter.md                # Docs for external dashboard
    └── prometheus-stats.md             # Docs for external dashboard
grafana/
└── provisioning/
    ├── dashboards/
    │   ├── dashboards.yml              # Provisioning config
    │   └── *.json                      # Generated by `bun run build` (gitignored)
    └── datasources/
        └── datasources.yml             # Prometheus + Loki
```

### Panel ID Convention

Panel IDs follow a row-based numbering scheme:

| Element | IDs | Example |
|---------|-----|---------|
| Row panels | 100, 200, 300... | Row 200 = second section |
| Panels in row | +10, +20, +30... | Panel 230 = 3rd panel in Row 200 |
| No rows (Overview) | 10, 20, 30... | Flat structure |

Benefits: Clear hierarchy, room for growth (insert 115 between 110/120), easy debugging.

## Development

Dashboards are written in TypeScript using the [Grafana Foundation SDK](https://github.com/grafana/grafana-foundation-sdk). Each `src/*.ts` file defines a dashboard with typed builders and generates JSON via `console.log(JSON.stringify(dashboard.build()))`. The generated JSON is **not committed** — it is built during deployment and in CI.

### Grafana Foundation SDK

| Resource | Link |
|----------|------|
| Documentation | [grafana.com/docs/.../foundation-sdk](https://grafana.com/docs/grafana/latest/observability-as-code/foundation-sdk/) |
| API Reference | [grafana.github.io/grafana-foundation-sdk](https://grafana.github.io/grafana-foundation-sdk/) |
| GitHub | [grafana/grafana-foundation-sdk](https://github.com/grafana/grafana-foundation-sdk) |
| npm | [@grafana/grafana-foundation-sdk](https://www.npmjs.com/package/@grafana/grafana-foundation-sdk) |
| SDK Version | `~11.6.0-cogv0.0.x` (matches Grafana 11.6) |

**Key patterns used:**

| Builder | Import | Used for |
|---------|--------|----------|
| `DashboardBuilder` | `dashboard` | Dashboard metadata, variables, rows |
| `PanelBuilder as StatBuilder` | `stat` | Single-value stat panels |
| `PanelBuilder as TimeseriesBuilder` | `timeseries` | Time series charts |
| `PanelBuilder as GaugeBuilder` | `gauge` | Gauge panels |
| `PanelBuilder as LogsBuilder` | `logs` | Log stream panels |
| `PanelBuilder as PiechartBuilder` | `piechart` | Pie charts |
| `PanelBuilder as TableBuilder` | `table` | Table panels |
| `PanelBuilder as BarGaugeBuilder` | `bargauge` | Bar gauge panels |
| `PanelBuilder as HeatmapBuilder` | `heatmap` | Heatmap panels |
| `DataqueryBuilder` | `prometheus`, `loki` | Query definitions |

`src/shared.ts` provides reusable helpers: datasource refs, query factories (`promQuery`, `lokiQuery`), threshold factories (`greenYellowRed`, etc.), and override helpers (`colorOverride`, `regexpColorOverride`).

### Prerequisites (local development only)

- [Bun](https://bun.sh/) runtime (optional — CI and deployment install Bun automatically)

### Build

```bash
bun install
bun run build        # Build all dashboards
bun run typecheck    # Type check only
```

Individual dashboards:

```bash
bun run build:opencloud-overview
bun run build:opencloud-logs
# etc.
```

### Workflow

1. Edit TypeScript source in `src/`
2. Commit and push (only TypeScript, JSON is gitignored)
3. CI validates (typecheck + build)
4. Deployment builds JSON on the server with Bun

### CI

The [`validate-dashboards.yml`](.github/workflows/validate-dashboards.yml) workflow runs on push/PR to `main` when `src/`, `package.json`, or `tsconfig.json` change:

1. **Type check** — `bun run typecheck` (catches type errors, wrong builder methods)
2. **Build** — `bun run build` (verifies all 7 dashboards generate valid JSON)

### Deployment

A deployment workflow clones this repo, runs `bun install --frozen-lockfile && bun run build`, and copies the generated JSON to Grafana's provisioning directory.

## Usage

These dashboards are designed for use with:
- **OpenCloud** metrics (Prometheus)
- **OpenCloud** logs (Loki via Grafana Alloy)

### Requirements

- Grafana 10.x or 11.x
- Prometheus-compatible datasource (UID: `prometheus`) — Prometheus, VictoriaMetrics, Thanos, Mimir
- Loki-compatible datasource (UID: `loki`) — Loki, VictoriaLogs

### Installation

```bash
bun install && bun run build
```

Then copy `grafana/provisioning/` to your Grafana provisioning directory. Or import individual JSON files via Grafana UI → Dashboards → Import.

### External Dashboards

External dashboards (Node Exporter, Prometheus Stats) are downloaded from Grafana.com during deployment and processed to set stable UIDs, replace datasource variables, and adapt label names for Alloy.

## Related

- [OpenCloud](https://github.com/opencloud-eu/opencloud) - The cloud platform
- [OpenCloud Compose](https://github.com/opencloud-eu/opencloud-compose) - Docker Compose deployment

## License

MIT
