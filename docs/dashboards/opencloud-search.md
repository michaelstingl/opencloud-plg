# Search & Tika

UID: `opencloud-search`. Built by `bun run build:opencloud-search`; the complete build and dashboard-validation CI include it. Prometheus and Loki datasource UIDs follow `src/shared.ts`.

| Section | Interpretation |
|---|---|
| Measurement/version | OpenCloud scrape is not a functional search probe. Tika measurement requires one target, collector up, source success and a nonfuture last success no more than90s old. Missing inputs remain Unknown |
| Tika HTTP activity | Tika4 registered active HTTP tasks, raw task starts and age of the last start. Active HTTP work includes parser waits and is not an OCR-process count or a file queue. Starts include PARSE and DETECT attempts, not completed files |
| Event queues | Independent NATS waiting/ack/redelivery gauges. Redelivery is a gauge, so no rate is calculated. A manual bulk rescan can still run with all three at zero |
| Completed space walks | Completed calls and mean elapsed duration over the selected range, by reported status. No observations means Unknown duration. Per-file extraction errors may coexist with a success call |
| Search errors | Aggregated Loki error/fatal/panic records and fixed extraction/write/batch classes. No filenames, customer dimensions or raw logs. No results do not distinguish zero matches from unavailable data |
| Measurement gaps | Total files, index documents, manual rescan run state and CPU/RAM are explicitly not instrumented |

The collector's gauges are described in its deployment source. It runs internally on the existing network with no Docker/customer-data access. Tika's status endpoint is absent by default and must be enabled through the separately reviewed application configuration; until then the source is unavailable, not green zero. Tika4 does not provide the Tika3 child-state and child-restart signals through this status endpoint, so those panels are omitted. Task starts reset with the HTTP server. A long age since the last task start can mean legitimate idle time. Zero active tasks means no registered HTTP work; it does not prove a healthy parser worker or a complete index.

Current stat panels use instant queries and `last`, not old non-null samples from a historical range. Source panels additionally require current collection health so Prometheus's retained old source samples cannot look current after a failure. No `or vector(0)` conceals absent data. Raw task gauges may decrease after a reset and are not presented as counter rates.

Loki uses the configured `service_name` container label and parses the JSON `service` into the explicit `search_component` alias. This avoids the container/component label collision. Fixed `event_message` filters select classes, followed by an outer sum that discards customer/resource dimensions. Live stream labels and actual aggregate queries still require rollout acceptance. Tika watchdog log panels are deferred until the exact live log patterns are verified. Native Tika worker/restart metrics require a separately reviewed metrics-listener configuration and scrape; this dashboard does not invent a replacement from the HTTP status endpoint.

A manual rescan is accepted from its explicit Action/CLI run report, coverage and server error gates, followed by real filename/content/OCR probes. None of the numbers in this dashboard is a substitute for that acceptance.

## Verification

```sh
bun run typecheck
bun run build
bun test ./tests/opencloud-search.test.ts
bun tests/check-search-promql.ts prom/prometheus:v3.11.3
```

The last argument is the test-engine pin; use the exact Prometheus image from the deployment under review. The runner exercises actual generated expressions with real `promtool`: normal, failed, stale, future, missing and duplicate measurements; a raw task reset; active HTTP task values and failed/stale/future/missing/duplicate-source hiding; and mean duration with/without completed observations. It uses synthetic series only and creates no deployment or persistent volume.

After rollout verify the actual built dashboard commit, fresh collector values, real Prometheus/Loki responses and rendered Grafana panels. No fake production failure or new alert routing is part of this change. Coordinate monitoring and Tika-configuration rollouts with upgrades, indexing and backup.

Rollback a bad panel to a known source revision and rebuild. Fully deleting a new provisioned dashboard needs targeted deployment cleanup: deployments which copy generated JSON can retain an obsolete file, so removing only a build entry does not prove removal in Grafana. Do not delete unrelated dashboards or monitoring volumes.
