# Search & Tika

UID: `opencloud-search`. Built by `bun run build:opencloud-search`; the complete build and dashboard-validation CI include it. Prometheus and Loki datasource UIDs follow `src/shared.ts`.

| Section | Interpretation |
|---|---|
| Measurement/version | OpenCloud scrape is not a functional search probe. Native Tika measurement requires exactly one `job="tika"` target, the expected `instance="tika:9404"`, `up=1`, and a real scrape timestamp no more than 90s old and not in the future. Missing target remains Unknown |
| Tika HTTP activity | Registered active HTTP tasks include parser waits, not OCR processes or a file queue. Busy/idle sync-worker values count client slots, not worker health. HTTP answers and mean parent HTTP-filter duration are scoped to `PUT /rmeta`, by status class. Worker restart increases are grouped by reason |
| Event queues | Independent NATS waiting/ack/redelivery gauges. Redelivery is a gauge, so no rate is calculated. A manual bulk rescan can still run with all three at zero |
| Completed space walks | Completed calls and mean elapsed duration over the selected range, by reported status. No observations means Unknown duration. Per-file extraction errors may coexist with a success call |
| Search errors | Aggregated Loki error/fatal/panic records and fixed extraction/write/batch classes. No filenames, customer dimensions or raw logs. No results do not distinguish zero matches from unavailable data |
| Measurement gaps | Total files, index documents, manual rescan run state and CPU/RAM are explicitly not instrumented |

## Native source and limits

Enable the native Tika metrics listener on internal port `9404` and configure the Prometheus job `tika` to scrape `tika:9404` every 30s. The port must remain on the internal service network, without a published host port or public route. The dashboard reads native metrics directly and does not require the separate status collector or Tika's JSON `/status` endpoint.

The freshness gate uses `time() - timestamp(up{job="tika",instance="tika:9404"})`, rather than the Prometheus API's query evaluation timestamp. A failed, stale, future or duplicate target suppresses all dependent values. A healthy scrape does not imply that every metric exists: missing metrics stay Unknown, and explicitly observed activity or slot zeros remain zero. Current stat panels use instant queries and `last`, not old non-null samples from a historical range. No `or vector(0)` conceals absent data.

HTTP answer counts use `increase(tika_server_requests_seconds_count)` over the selected range. Mean duration divides the matching sum increase by the count increase and requires positive observations; no observations stays Unknown. Counter resets are handled before aggregation. Status classes that have never been observed remain absent, rather than fabricated zero errors. Duration measures parent HTTP-filter time, not OCR duration or guaranteed response delivery. A 2xx response may contain partial extraction results and does not prove a successful file, OCR or index update.

Worker slots use `tika_pipes_workers{pool="sync",state=~"busy|idle"}`. Native `tika_pipes_worker_restarts_total` counts sync-worker restarts, not Docker restarts or container recreations. Reasons `idle`, `max_files` and `shutdown` can be normal lifecycle events and are not automatically errors. Other reasons still require context; no new alert rule or automatic recovery is defined here. JVM metrics are intentionally omitted because parent-JVM memory would not describe OCR processes or container memory.

The former task-start total and last-task-start age panels are removed: native HTTP answers have different semantics and are not a relabelled replacement. Zero active tasks does not prove a healthy parser worker or a complete index.

Loki uses the configured `service_name` container label and parses the JSON `service` into the explicit `search_component` alias. This avoids the container/component label collision. Fixed `event_message` filters select classes, followed by an outer sum that discards customer/resource dimensions. Live stream labels and actual aggregate queries still require rollout acceptance. Tika watchdog log panels remain deferred until exact live log patterns are verified.

A manual rescan is accepted from its explicit Action/CLI run report, coverage and server error gates, followed by real filename/content/OCR probes. None of the numbers in this dashboard is a substitute for that acceptance.

## Verification

```sh
bun run typecheck
bun run build
bun test ./tests/opencloud-search.test.ts
bun tests/check-search-promql.ts prom/prometheus:v3.11.3
```

The last argument is the test-engine pin; use the exact Prometheus image from the deployment under review. The runner exercises actual generated expressions with real `promtool`: fresh/failed/missing/wrong/duplicate targets, old scrapes within lookback, the 90s boundary, missing native metrics, real activity/slot zeros, HTTP status scoping, no observations, counter resets and every bounded worker restart reason. Promtool ingests samples only through evaluation time, so the future-timestamp case shifts only `time()` back 15s to exercise the generated negative-age guards. All fixtures are synthetic; the runner creates no deployment or persistent volume.

After rollout verify the actual built dashboard commit, fresh native scrape timestamps, real Prometheus/Loki responses and rendered Grafana panels. Accept the native source before deploying this dashboard, and accept the native panels before removing an existing status collector. Coordinate monitoring and Tika-configuration rollouts with upgrades, indexing and backup. No fake production failure or new alert routing is part of this change.

Rollback a bad panel to a known source revision and rebuild. If that revision uses the status collector, restore and verify its source and scrape as well. Fully deleting a provisioned dashboard needs targeted deployment cleanup: deployments which copy generated JSON can retain an obsolete file, so removing only a build entry does not prove removal in Grafana. Do not delete unrelated dashboards or monitoring volumes.
