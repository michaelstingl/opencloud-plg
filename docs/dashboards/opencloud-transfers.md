# OpenCloud Transfers

File transfer throughput analysis — download and upload speeds based on Traefik access logs.

| | |
|---|---|
| **UID** | `opencloud-transfers` |
| **Datasource** | Loki (Traefik access logs) + Prometheus (active transfers) |
| **Refresh** | auto |

## When to Use

- Measure actual download/upload speeds (MB/s)
- Compare upload vs. download throughput
- Identify slow transfers and bottlenecks
- Correlate transfer speed with server load
- Track file size distribution over time

**Not for:** HTTP errors → use [Proxy](opencloud-proxy.md). Upload pipeline → use [Uploads](opencloud-uploads.md).

**Start from:** [Overview](opencloud-overview.md) for quick health check

---

## Data Requirements

### Traefik Access Logs (Loki)

```logql
{service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*"
```

Requires `TRAEFIK_ACCESS_LOG=true` in `.env` (enabled when `monitoring: true`).

### Fields

| Field | Description | Example |
|-------|-------------|---------|
| `RequestMethod` | HTTP method | `GET`, `PUT`, `PATCH` |
| `RequestPath` | Request path | `/dav/spaces/{space-id}/file.pdf` |
| `DownstreamStatus` | HTTP status code | `200`, `206`, `201` |
| `DownstreamContentSize` | Response body bytes (downloads) | `1073741824` |
| `RequestContentSize` | Request body bytes (uploads) | `52428800` |
| `Duration` | Request duration in **nanoseconds** | `316796000000` |
| `RequestHost` | Target host | `opencloud.coworking-nuernberg.de` |

### Prometheus Metrics

| Metric | Type | Description |
|--------|------|-------------|
| `reva_download_active` | Gauge | Currently active downloads |
| `reva_upload_active` | Gauge | Currently active uploads |
| `reva_upload_processing` | Gauge | Files in post-upload processing |

---

## Filters

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| **Status** | Dropdown | Success (2xx/3xx) | Filter by response status class |

---

## Panels

### Overview

| Panel | Shows |
|-------|-------|
| **Total Downloaded** | Sum of all download bytes in time range |
| **Total Uploaded** | Sum of all upload bytes in time range |
| **Download Transfers** | Number of file downloads |
| **Upload Transfers** | Number of file uploads |
| **Active Transfers** | Currently active downloads + uploads (Prometheus) |

### Throughput Over Time

| Panel | Shows |
|-------|-------|
| **Download Throughput** | Bytes downloaded per interval (bar chart) |
| **Upload Throughput** | Bytes uploaded per interval (bar chart) |

### Transfer Speed

| Panel | Shows | Thresholds |
|-------|-------|------------|
| **Avg Download Speed** | bytes/s for files > 100 KB | <1 MB/s red, 1-5 yellow, >5 green |
| **Avg Upload Speed** | bytes/s for files > 100 KB | same |
| **Avg Download Size** | Average file size of downloads | — |
| **Avg Upload Size** | Average file size of uploads | — |
| **Avg Download Duration** | Time per download (>100 KB) | <10s green, <60s yellow, >60s red |
| **Download Speed Over Time** | Speed trend line (>100 KB files) | — |
| **Upload Speed Over Time** | Speed trend line (>100 KB files) | — |

Speed is calculated as: `sum(bytes) / (sum(duration_ns) / 1e9)` per interval.
Files < 100 KB are excluded from speed calculations to avoid noise from small API responses.

### File Size Distribution

| Panel | Shows |
|-------|-------|
| **Download Size Distribution** | Donut chart: <100KB, 100KB-1MB, 1-10MB, 10-100MB, >100MB |
| **Download Volume by Size** | Stacked bars: total bytes per size class over time |

### Slowest Transfers

| Panel | Shows |
|-------|-------|
| **Slowest Downloads (> 1 MB)** | Top 20 slowest individual downloads with path, size, duration |

### Concurrent Transfers (Prometheus)

| Panel | Shows |
|-------|-------|
| **Active Downloads** | `reva_download_active` gauge over time |
| **Active Uploads** | `reva_upload_active` + `reva_upload_processing` over time |

---

## Speed Calculation

Transfer speed is derived from Traefik access logs:

```
Speed (bytes/s) = DownstreamContentSize / (Duration / 1,000,000,000)
```

**Important:** Duration is in nanoseconds. Divide by 1e9 to get seconds.

Grafana displays this as `Bps` (bytes per second), with automatic unit conversion (KB/s, MB/s).

### Known Limitations

- Speed is per-request average, not instantaneous throughput
- Parallel downloads share bandwidth — individual speeds are lower than total
- Small files (< 100 KB) are excluded to avoid API response noise
- Upload size comes from `RequestContentSize` (TUS chunked uploads may show chunk size, not file size)

---

## Common Tasks

### Measure baseline download speed

1. Set time range to a quiet period (no bulk operations)
2. Check **Avg Download Speed** stat
3. Compare with **Download Speed Over Time** for consistency
4. Expected: ~3 MB/s single stream on Hetzner Volume

### Identify slow transfer periods

1. Check **Download Speed Over Time** for dips
2. Correlate with **Active Downloads** — more parallel = slower each
3. Cross-reference with [Node Exporter](node-exporter.md) for CPU/IO load
4. Check if ScanFS assimilation was running (#98)

### Compare upload vs download

1. Check **Total Downloaded** vs **Total Uploaded** stats
2. Compare **Avg Download Speed** vs **Avg Upload Speed**
3. Review **Throughput** charts side by side

### Find large file transfers

1. Check **File Size Distribution** donut for >100 MB files
2. Review **Download Volume by Size** for when large transfers happened
3. **Slowest Downloads** table shows individual large files with path and duration

---

## Troubleshooting

### No data displayed

- Verify `TRAEFIK_ACCESS_LOG=true` is set
- Check `{service_name="traefik"}` returns data in Loki
- Ensure Traefik logs contain `RequestPath` with `/dav/spaces/` (WebDAV)
- Try widening the time range

### Speed shows 0 or NaN

- Need files > 100 KB for speed panels
- Duration must be > 0 (very fast responses may show 0 ns)
- Check Status filter — default is "Success" (2xx/3xx)

### Speed seems too low

- Check **Active Downloads** — parallel transfers share bandwidth
- Check server load (Node Exporter dashboard)
- See #99 for baseline measurements and analysis
- See #98 for ScanFS impact on transfer speed

---

## Related Dashboards

| Dashboard | Datasource | Use for |
|-----------|------------|---------|
| [Overview](opencloud-overview.md) | Prometheus | Quick health check (start here) |
| [Proxy](opencloud-proxy.md) | Loki | HTTP errors, path analysis |
| [Uploads](opencloud-uploads.md) | Prometheus | Upload pipeline, antivirus, queues |
| [Requests](opencloud-requests.md) | Prometheus | Latency percentiles, endpoint performance |

## Related Issues

- [#98](https://github.com/coworking-nuernberg/opencloud-deploy/issues/98) — ScanFS assimilation impact on transfer speed
- [#99](https://github.com/coworking-nuernberg/opencloud-deploy/issues/99) — Download throughput baseline measurements
