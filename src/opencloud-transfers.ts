/**
 * OpenCloud Transfers Dashboard
 * Upload and download throughput analysis based on Traefik access logs.
 * Visualizes file transfer speeds, sizes, and bandwidth utilization.
 * @see docs/dashboards/opencloud-transfers.md
 */
import {
  DashboardBuilder,
  RowBuilder,
  CustomVariableBuilder,
  FieldColorBuilder,
  FieldColorModeId,
} from '@grafana/grafana-foundation-sdk/dashboard';
import { PanelBuilder as StatBuilder } from '@grafana/grafana-foundation-sdk/stat';
import { PanelBuilder as TimeseriesBuilder } from '@grafana/grafana-foundation-sdk/timeseries';
import { PanelBuilder as PiechartBuilder } from '@grafana/grafana-foundation-sdk/piechart';
import { PanelBuilder as TableBuilder } from '@grafana/grafana-foundation-sdk/table';
import { PieChartType, PieChartLegendOptionsBuilder, PieChartLegendValues } from '@grafana/grafana-foundation-sdk/piechart';
import {
  BigValueColorMode,
  BigValueGraphMode,
  GraphDrawStyle,
  LegendDisplayMode,
  LegendPlacement,
  ReduceDataOptionsBuilder,
  StackingConfigBuilder,
  StackingMode,
  TooltipDisplayMode,
  SortOrder,
  VisibilityMode,
  VizLegendOptionsBuilder,
  VizTooltipOptionsBuilder,
} from '@grafana/grafana-foundation-sdk/common';
import {
  LOKI_DS,
  PROMETHEUS_DS,
  lokiQuery,
  lokiInstantQuery,
  promQuery,
  greenYellowRed,
  redYellowGreen,
  singleColor,
  colorOverride,
  resetRefId,
} from './shared.js';

// ── Traefik Access Log ──────────────────────────────────────────────
// Traefik JSON access logs are pushed to Loki via OTLP.
// Label: service_name="traefik"
// Key fields (after | json):
//   RequestMethod        GET, PUT, PATCH, PROPFIND, ...
//   RequestPath          /dav/spaces/..., /remote.php/dav/...
//   DownstreamStatus     200, 206, 201, 500, ...
//   DownstreamContentSize  Response body bytes (downloads)
//   RequestContentSize     Request body bytes (uploads)
//   Duration              Request duration in nanoseconds
//   RequestHost           opencloud.coworking-nuernberg.de, ...

// ── LogQL patterns ──────────────────────────────────────────────────
// Traefik logs file transfers on /dav/spaces/ paths.
// Downloads: GET with DownstreamContentSize > 0
// Uploads: PUT/PATCH with RequestContentSize > 0
// Duration is in nanoseconds → divide by 1e9 for seconds.
// Speed = bytes / (duration / 1e9) = bytes/s

const TRAEFIK_BASE = '{service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*"';
const DOWNLOADS = `${TRAEFIK_BASE} | RequestMethod="GET" | DownstreamContentSize > 0 | DownstreamStatus=~"$status"`;
const UPLOADS = `${TRAEFIK_BASE} | RequestMethod=~"PUT|PATCH" | RequestContentSize > 0 | DownstreamStatus=~"2.."`;

// ── Variables ───────────────────────────────────────────────────────

const varStatus = new CustomVariableBuilder('status')
  .label('Status')
  .values('All : .+,2xx : 2..,3xx : 3..,Success : 2[0-9][0-9]|3[0-9][0-9]')
  .multi(false)
  .includeAll(false)
  .current({ text: 'Success', value: '2[0-9][0-9]|3[0-9][0-9]' });

// ── Dashboard ───────────────────────────────────────────────────────

const dashboard = new DashboardBuilder('OpenCloud Transfers')
  .uid('opencloud-transfers')
  .description('File transfer throughput analysis — download and upload speeds based on Traefik access logs')
  .tags(['opencloud', 'transfers', 'performance', 'traefik'])
  .timezone('browser')
  .refresh('auto')
  .time({ from: 'now-6h', to: 'now' })
  .withVariable(varStatus)

  // ── Row: Overview ─────────────────────────────────────────────────
  .withRow(new RowBuilder('Overview').id(100).gridPos({ h: 1, w: 24, x: 0, y: 0 }))

  // Total Downloaded
  .withPanel((() => {
    resetRefId();
    return new StatBuilder()
      .id(110)
      .title('Total Downloaded')
      .description('Total bytes downloaded via WebDAV in selected time range')
      .datasource(LOKI_DS)
      .gridPos({ h: 4, w: 6, x: 0, y: 1 })
      .withTarget(lokiQuery(
        `sum_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 0 | DownstreamStatus=~"$status" | unwrap DownstreamContentSize [$__range])`,
      ))
      .unit('bytes')
      .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Thresholds))
      .thresholds(singleColor('blue'))
      .colorMode(BigValueColorMode.Value)
      .graphMode(BigValueGraphMode.Area)
      .reduceOptions(new ReduceDataOptionsBuilder().calcs(['sum']).fields('').values(false));
  })())

  // Total Uploaded
  .withPanel((() => {
    resetRefId();
    return new StatBuilder()
      .id(120)
      .title('Total Uploaded')
      .description('Total bytes uploaded via WebDAV (PUT/PATCH) in selected time range')
      .datasource(LOKI_DS)
      .gridPos({ h: 4, w: 6, x: 6, y: 1 })
      .withTarget(lokiQuery(
        `sum_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod=~"PUT|PATCH" | RequestContentSize > 0 | DownstreamStatus=~"2.." | unwrap RequestContentSize [$__range])`,
      ))
      .unit('bytes')
      .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Thresholds))
      .thresholds(singleColor('green'))
      .colorMode(BigValueColorMode.Value)
      .graphMode(BigValueGraphMode.Area)
      .reduceOptions(new ReduceDataOptionsBuilder().calcs(['sum']).fields('').values(false));
  })())

  // Download Transfers
  .withPanel((() => {
    resetRefId();
    return new StatBuilder()
      .id(130)
      .title('Download Transfers')
      .description('Number of file downloads')
      .datasource(LOKI_DS)
      .gridPos({ h: 4, w: 4, x: 12, y: 1 })
      .withTarget(lokiQuery(
        `count_over_time(${DOWNLOADS} [$__range])`,
      ))
      .unit('short')
      .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Thresholds))
      .thresholds(singleColor('blue'))
      .colorMode(BigValueColorMode.Value)
      .graphMode(BigValueGraphMode.Area)
      .reduceOptions(new ReduceDataOptionsBuilder().calcs(['sum']).fields('').values(false));
  })())

  // Upload Transfers
  .withPanel((() => {
    resetRefId();
    return new StatBuilder()
      .id(140)
      .title('Upload Transfers')
      .description('Number of file uploads')
      .datasource(LOKI_DS)
      .gridPos({ h: 4, w: 4, x: 16, y: 1 })
      .withTarget(lokiQuery(
        `count_over_time(${UPLOADS} [$__range])`,
      ))
      .unit('short')
      .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Thresholds))
      .thresholds(singleColor('green'))
      .colorMode(BigValueColorMode.Value)
      .graphMode(BigValueGraphMode.Area)
      .reduceOptions(new ReduceDataOptionsBuilder().calcs(['sum']).fields('').values(false));
  })())

  // Active Transfers (Prometheus)
  .withPanel((() => {
    resetRefId();
    return new StatBuilder()
      .id(150)
      .title('Active Transfers')
      .description('Currently active downloads + uploads (Prometheus gauge)')
      .datasource(PROMETHEUS_DS)
      .gridPos({ h: 4, w: 4, x: 20, y: 1 })
      .withTarget(promQuery('reva_download_active', 'Downloads'))
      .withTarget(promQuery('reva_upload_active', 'Uploads'))
      .unit('short')
      .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Thresholds))
      .thresholds(singleColor('purple'))
      .colorMode(BigValueColorMode.Value)
      .graphMode(BigValueGraphMode.Area)
      .reduceOptions(new ReduceDataOptionsBuilder().calcs(['lastNotNull']).fields('').values(false));
  })())

  // ── Row: Throughput ───────────────────────────────────────────────
  .withRow(new RowBuilder('Throughput Over Time').id(200).gridPos({ h: 1, w: 24, x: 0, y: 5 }))

  // Download Throughput (bytes/interval)
  .withPanel((() => {
    resetRefId();
    return new TimeseriesBuilder()
      .id(210)
      .title('Download Throughput')
      .description('Bytes downloaded per interval (from Traefik access logs)')
      .datasource(LOKI_DS)
      .gridPos({ h: 8, w: 12, x: 0, y: 6 })
      .withTarget(lokiQuery(
        `sum_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 0 | DownstreamStatus=~"$status" | unwrap DownstreamContentSize [$__auto])`,
        'Downloaded',
      ))
      .drawStyle(GraphDrawStyle.Bars)
      .fillOpacity(60)
      .lineWidth(1)
      .showPoints(VisibilityMode.Never)
      .unit('bytes')
      .legend(new VizLegendOptionsBuilder().displayMode(LegendDisplayMode.List).placement(LegendPlacement.Bottom).showLegend(true))
      .tooltip(new VizTooltipOptionsBuilder().mode(TooltipDisplayMode.Multi).sort(SortOrder.Descending))
      .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Fixed).fixedColor('blue'));
  })())

  // Upload Throughput (bytes/interval)
  .withPanel((() => {
    resetRefId();
    return new TimeseriesBuilder()
      .id(220)
      .title('Upload Throughput')
      .description('Bytes uploaded per interval (from Traefik access logs)')
      .datasource(LOKI_DS)
      .gridPos({ h: 8, w: 12, x: 12, y: 6 })
      .withTarget(lokiQuery(
        `sum_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod=~"PUT|PATCH" | RequestContentSize > 0 | DownstreamStatus=~"2.." | unwrap RequestContentSize [$__auto])`,
        'Uploaded',
      ))
      .drawStyle(GraphDrawStyle.Bars)
      .fillOpacity(60)
      .lineWidth(1)
      .showPoints(VisibilityMode.Never)
      .unit('bytes')
      .legend(new VizLegendOptionsBuilder().displayMode(LegendDisplayMode.List).placement(LegendPlacement.Bottom).showLegend(true))
      .tooltip(new VizTooltipOptionsBuilder().mode(TooltipDisplayMode.Multi).sort(SortOrder.Descending))
      .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Fixed).fixedColor('green'));
  })())

  // ── Row: Transfer Speed ───────────────────────────────────────────
  .withRow(new RowBuilder('Transfer Speed').id(300).gridPos({ h: 1, w: 24, x: 0, y: 14 }))

  // Avg Download Speed
  .withPanel((() => {
    resetRefId();
    return new StatBuilder()
      .id(310)
      .title('Avg Download Speed')
      .description('Average download speed (bytes / duration) for files > 100 KB')
      .datasource(LOKI_DS)
      .gridPos({ h: 4, w: 6, x: 0, y: 15 })
      .withTarget(lokiQuery(
        `sum_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 100000 | DownstreamStatus=~"$status" | unwrap DownstreamContentSize [$__range]) / (sum_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 100000 | DownstreamStatus=~"$status" | unwrap Duration [$__range]) / 1000000000)`,
      ))
      .unit('Bps')
      .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Thresholds))
      .thresholds(redYellowGreen(1048576, 5242880))  // <1 MB/s red, 1-5 yellow, >5 green
      .colorMode(BigValueColorMode.Value)
      .graphMode(BigValueGraphMode.Area)
      .reduceOptions(new ReduceDataOptionsBuilder().calcs(['lastNotNull']).fields('').values(false));
  })())

  // Avg Upload Speed
  .withPanel((() => {
    resetRefId();
    return new StatBuilder()
      .id(320)
      .title('Avg Upload Speed')
      .description('Average upload speed (bytes / duration) for files > 100 KB')
      .datasource(LOKI_DS)
      .gridPos({ h: 4, w: 6, x: 6, y: 15 })
      .withTarget(lokiQuery(
        `sum_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod=~"PUT|PATCH" | RequestContentSize > 100000 | DownstreamStatus=~"2.." | unwrap RequestContentSize [$__range]) / (sum_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod=~"PUT|PATCH" | RequestContentSize > 100000 | DownstreamStatus=~"2.." | unwrap Duration [$__range]) / 1000000000)`,
      ))
      .unit('Bps')
      .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Thresholds))
      .thresholds(redYellowGreen(1048576, 5242880))
      .colorMode(BigValueColorMode.Value)
      .graphMode(BigValueGraphMode.Area)
      .reduceOptions(new ReduceDataOptionsBuilder().calcs(['lastNotNull']).fields('').values(false));
  })())

  // Avg Download File Size
  .withPanel((() => {
    resetRefId();
    return new StatBuilder()
      .id(330)
      .title('Avg Download Size')
      .description('Average file size of downloads')
      .datasource(LOKI_DS)
      .gridPos({ h: 4, w: 4, x: 12, y: 15 })
      .withTarget(lokiQuery(
        `avg_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 0 | DownstreamStatus=~"$status" | unwrap DownstreamContentSize [$__range])`,
      ))
      .unit('bytes')
      .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Thresholds))
      .thresholds(singleColor('blue'))
      .colorMode(BigValueColorMode.Value)
      .graphMode(BigValueGraphMode.None)
      .reduceOptions(new ReduceDataOptionsBuilder().calcs(['mean']).fields('').values(false));
  })())

  // Avg Upload File Size
  .withPanel((() => {
    resetRefId();
    return new StatBuilder()
      .id(340)
      .title('Avg Upload Size')
      .description('Average file size of uploads')
      .datasource(LOKI_DS)
      .gridPos({ h: 4, w: 4, x: 16, y: 15 })
      .withTarget(lokiQuery(
        `avg_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod=~"PUT|PATCH" | RequestContentSize > 0 | DownstreamStatus=~"2.." | unwrap RequestContentSize [$__range])`,
      ))
      .unit('bytes')
      .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Thresholds))
      .thresholds(singleColor('green'))
      .colorMode(BigValueColorMode.Value)
      .graphMode(BigValueGraphMode.None)
      .reduceOptions(new ReduceDataOptionsBuilder().calcs(['mean']).fields('').values(false));
  })())

  // Avg Download Duration
  .withPanel((() => {
    resetRefId();
    return new StatBuilder()
      .id(350)
      .title('Avg Download Duration')
      .description('Average time per download (files > 100 KB)')
      .datasource(LOKI_DS)
      .gridPos({ h: 4, w: 4, x: 20, y: 15 })
      .withTarget(lokiQuery(
        `avg_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 100000 | DownstreamStatus=~"$status" | unwrap Duration [$__range]) / 1000000000`,
      ))
      .unit('s')
      .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Thresholds))
      .thresholds(greenYellowRed(10, 60))
      .colorMode(BigValueColorMode.Value)
      .graphMode(BigValueGraphMode.None)
      .reduceOptions(new ReduceDataOptionsBuilder().calcs(['mean']).fields('').values(false));
  })())

  // Download Speed Over Time
  .withPanel((() => {
    resetRefId();
    return new TimeseriesBuilder()
      .id(360)
      .title('Download Speed Over Time')
      .description('Average download speed per interval (files > 100 KB)')
      .datasource(LOKI_DS)
      .gridPos({ h: 8, w: 12, x: 0, y: 19 })
      .withTarget(lokiQuery(
        `sum_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 100000 | DownstreamStatus=~"$status" | unwrap DownstreamContentSize [$__auto]) / (sum_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 100000 | DownstreamStatus=~"$status" | unwrap Duration [$__auto]) / 1000000000)`,
        'Download Speed',
      ))
      .drawStyle(GraphDrawStyle.Line)
      .fillOpacity(20)
      .lineWidth(2)
      .showPoints(VisibilityMode.Auto)
      .pointSize(5)
      .unit('Bps')
      .legend(new VizLegendOptionsBuilder().displayMode(LegendDisplayMode.List).placement(LegendPlacement.Bottom).showLegend(true))
      .tooltip(new VizTooltipOptionsBuilder().mode(TooltipDisplayMode.Multi).sort(SortOrder.Descending))
      .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Fixed).fixedColor('blue'));
  })())

  // Upload Speed Over Time
  .withPanel((() => {
    resetRefId();
    return new TimeseriesBuilder()
      .id(370)
      .title('Upload Speed Over Time')
      .description('Average upload speed per interval (files > 100 KB)')
      .datasource(LOKI_DS)
      .gridPos({ h: 8, w: 12, x: 12, y: 19 })
      .withTarget(lokiQuery(
        `sum_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod=~"PUT|PATCH" | RequestContentSize > 100000 | DownstreamStatus=~"2.." | unwrap RequestContentSize [$__auto]) / (sum_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod=~"PUT|PATCH" | RequestContentSize > 100000 | DownstreamStatus=~"2.." | unwrap Duration [$__auto]) / 1000000000)`,
        'Upload Speed',
      ))
      .drawStyle(GraphDrawStyle.Line)
      .fillOpacity(20)
      .lineWidth(2)
      .showPoints(VisibilityMode.Auto)
      .pointSize(5)
      .unit('Bps')
      .legend(new VizLegendOptionsBuilder().displayMode(LegendDisplayMode.List).placement(LegendPlacement.Bottom).showLegend(true))
      .tooltip(new VizTooltipOptionsBuilder().mode(TooltipDisplayMode.Multi).sort(SortOrder.Descending))
      .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Fixed).fixedColor('green'));
  })())

  // ── Row: File Size Distribution ───────────────────────────────────
  .withRow(new RowBuilder('File Size Distribution').id(400).gridPos({ h: 1, w: 24, x: 0, y: 27 }))

  // Download Size Distribution
  .withPanel((() => {
    resetRefId();
    return new PiechartBuilder()
      .id(410)
      .title('Download Size Distribution')
      .description('Downloads grouped by file size range')
      .datasource(LOKI_DS)
      .gridPos({ h: 8, w: 8, x: 0, y: 28 })
      .withTarget(lokiQuery(
        `count_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 0 | DownstreamContentSize <= 102400 | DownstreamStatus=~"$status" [$__range])`,
        '< 100 KB',
      ))
      .withTarget(lokiQuery(
        `count_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 102400 | DownstreamContentSize <= 1048576 | DownstreamStatus=~"$status" [$__range])`,
        '100 KB – 1 MB',
      ))
      .withTarget(lokiQuery(
        `count_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 1048576 | DownstreamContentSize <= 10485760 | DownstreamStatus=~"$status" [$__range])`,
        '1 – 10 MB',
      ))
      .withTarget(lokiQuery(
        `count_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 10485760 | DownstreamContentSize <= 104857600 | DownstreamStatus=~"$status" [$__range])`,
        '10 – 100 MB',
      ))
      .withTarget(lokiQuery(
        `count_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 104857600 | DownstreamStatus=~"$status" [$__range])`,
        '> 100 MB',
      ))
      .pieType(PieChartType.Donut)
      .legend(new PieChartLegendOptionsBuilder().displayMode(LegendDisplayMode.Table).placement(LegendPlacement.Right).showLegend(true).values([PieChartLegendValues.Value, PieChartLegendValues.Percent]).calcs([]))
      .reduceOptions(new ReduceDataOptionsBuilder().calcs(['sum']).fields('').values(false))
      .withOverride(colorOverride('< 100 KB', 'light-blue'))
      .withOverride(colorOverride('100 KB – 1 MB', 'blue'))
      .withOverride(colorOverride('1 – 10 MB', 'semi-dark-blue'))
      .withOverride(colorOverride('10 – 100 MB', 'dark-blue'))
      .withOverride(colorOverride('> 100 MB', 'super-light-purple'));
  })())

  // Download Size Over Time (stacked)
  .withPanel((() => {
    resetRefId();
    return new TimeseriesBuilder()
      .id(420)
      .title('Download Volume Over Time by Size')
      .description('Total bytes downloaded per interval, grouped by file size range')
      .datasource(LOKI_DS)
      .gridPos({ h: 8, w: 16, x: 8, y: 28 })
      .withTarget(lokiQuery(
        `sum_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 0 | DownstreamContentSize <= 1048576 | DownstreamStatus=~"$status" | unwrap DownstreamContentSize [$__auto])`,
        '< 1 MB',
      ))
      .withTarget(lokiQuery(
        `sum_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 1048576 | DownstreamContentSize <= 10485760 | DownstreamStatus=~"$status" | unwrap DownstreamContentSize [$__auto])`,
        '1 – 10 MB',
      ))
      .withTarget(lokiQuery(
        `sum_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 10485760 | DownstreamStatus=~"$status" | unwrap DownstreamContentSize [$__auto])`,
        '> 10 MB',
      ))
      .drawStyle(GraphDrawStyle.Bars)
      .fillOpacity(80)
      .stacking(new StackingConfigBuilder().mode(StackingMode.Normal).group('A'))
      .lineWidth(1)
      .showPoints(VisibilityMode.Never)
      .unit('bytes')
      .legend(new VizLegendOptionsBuilder().displayMode(LegendDisplayMode.List).placement(LegendPlacement.Bottom).showLegend(true))
      .tooltip(new VizTooltipOptionsBuilder().mode(TooltipDisplayMode.Multi).sort(SortOrder.Descending))
      .withOverride(colorOverride('< 1 MB', 'light-blue'))
      .withOverride(colorOverride('1 – 10 MB', 'blue'))
      .withOverride(colorOverride('> 10 MB', 'dark-blue'));
  })())

  // ── Row: Slowest Transfers ────────────────────────────────────────
  .withRow(new RowBuilder('Slowest Transfers').id(500).gridPos({ h: 1, w: 24, x: 0, y: 36 }))

  // Slowest Downloads (Table)
  .withPanel((() => {
    resetRefId();
    return new TableBuilder()
      .id(510)
      .title('Slowest Downloads (> 1 MB)')
      .description('Individual downloads sorted by duration — identify bottlenecks')
      .datasource(LOKI_DS)
      .gridPos({ h: 8, w: 24, x: 0, y: 37 })
      .withTarget(lokiInstantQuery(
        `topk(20, last_over_time({service_name="traefik"} | json | RequestPath=~"/dav/spaces/.*" | RequestMethod="GET" | DownstreamContentSize > 1048576 | DownstreamStatus=~"$status" | line_format "{{.RequestPath}}\t{{.DownstreamContentSize}}\t{{div .Duration 1000000000}}\t{{.DownstreamStatus}}" [$__range]))`,
      ))
      .unit('short');
  })())

  // ── Row: Concurrent Transfers ─────────────────────────────────────
  .withRow(new RowBuilder('Concurrent Transfers (Prometheus)').id(600).gridPos({ h: 1, w: 24, x: 0, y: 45 }))

  // Active Downloads Over Time
  .withPanel((() => {
    resetRefId();
    return new TimeseriesBuilder()
      .id(610)
      .title('Active Downloads')
      .description('Number of concurrent downloads (Prometheus gauge)')
      .datasource(PROMETHEUS_DS)
      .gridPos({ h: 6, w: 12, x: 0, y: 46 })
      .withTarget(promQuery('reva_download_active', 'Active Downloads'))
      .drawStyle(GraphDrawStyle.Line)
      .fillOpacity(30)
      .lineWidth(2)
      .showPoints(VisibilityMode.Never)
      .unit('short')
      .legend(new VizLegendOptionsBuilder().displayMode(LegendDisplayMode.List).placement(LegendPlacement.Bottom).showLegend(true))
      .tooltip(new VizTooltipOptionsBuilder().mode(TooltipDisplayMode.Multi).sort(SortOrder.Descending))
      .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Fixed).fixedColor('blue'));
  })())

  // Active Uploads Over Time
  .withPanel((() => {
    resetRefId();
    return new TimeseriesBuilder()
      .id(620)
      .title('Active Uploads')
      .description('Number of concurrent uploads (Prometheus gauge)')
      .datasource(PROMETHEUS_DS)
      .gridPos({ h: 6, w: 12, x: 12, y: 46 })
      .withTarget(promQuery('reva_upload_active', 'Active Uploads'))
      .withTarget(promQuery('reva_upload_processing', 'Processing'))
      .drawStyle(GraphDrawStyle.Line)
      .fillOpacity(30)
      .lineWidth(2)
      .showPoints(VisibilityMode.Never)
      .unit('short')
      .legend(new VizLegendOptionsBuilder().displayMode(LegendDisplayMode.List).placement(LegendPlacement.Bottom).showLegend(true))
      .tooltip(new VizTooltipOptionsBuilder().mode(TooltipDisplayMode.Multi).sort(SortOrder.Descending))
      .withOverride(colorOverride('Active Uploads', 'green'))
      .withOverride(colorOverride('Processing', 'orange'));
  })());

console.log(JSON.stringify(dashboard.build(), null, 2));
