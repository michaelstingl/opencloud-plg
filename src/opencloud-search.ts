/** Search event processing and native Tika HTTP/worker metrics. These are not file/OCR progress counters. */
import { DashboardBuilder, RowBuilder, FieldColorBuilder, FieldColorModeId, MappingType, SpecialValueMatch, ThresholdsConfigBuilder, ThresholdsMode, type SpecialValueMap } from '@grafana/grafana-foundation-sdk/dashboard';
import { PanelBuilder as StatBuilder } from '@grafana/grafana-foundation-sdk/stat';
import { PanelBuilder as TimeseriesBuilder } from '@grafana/grafana-foundation-sdk/timeseries';
import { PanelBuilder as TextBuilder, TextMode } from '@grafana/grafana-foundation-sdk/text';
import { BigValueColorMode, BigValueGraphMode, BigValueTextMode, ReduceDataOptionsBuilder } from '@grafana/grafana-foundation-sdk/common';
import { PROMETHEUS_DS, LOKI_DS, promQuery, promInstantQuery, lokiInstantQuery, resetRefId, redYellowGreen, singleColor } from './shared.js';

const target = 'job="tika",instance="tika:9404"';
const scrapeAge = `time() - timestamp(up{${target}})`;
const NEUTRAL_COLOR = '#8e8e8e';
const unknownValue: SpecialValueMap = {
  type: MappingType.SpecialValue,
  options: { match: SpecialValueMatch.NullAndNan, result: { text: 'Unknown', color: NEUTRAL_COLOR } },
};
// Empty/missing inputs stay unknown. Explicit failed/stale/future/duplicate inputs yield zero.
export const measurementHealth = [
  `min(up{${target}} == bool 1)`,
  `(count(up{job="tika"}) == bool 1)`,
  `min((${scrapeAge}) >= bool 0)`,
  `min((${scrapeAge}) <= bool 90)`,
].join(' * ');
const fresh = [
  `(up{${target}} == 1)`,
  `and on(job,instance) ((${scrapeAge}) >= 0)`,
  `and on(job,instance) ((${scrapeAge}) <= 90)`,
  `and on(job) (count(up{job="tika"}) by (job) == 1)`,
].join(' ');
const current = (metric: string, labels = '') => `${metric}{${target}${labels}} and on(job,instance) (${fresh})`;
// Aggregate counter increases before gating; increase handles parent/worker counter resets.
const http = `${target},endpoint="rmeta",method="PUT"`;
const answers = `sum by (status) (increase(tika_server_requests_seconds_count{${http}}[$__range]))`;
const elapsed = `sum by (status) (increase(tika_server_requests_seconds_sum{${http}}[$__range]))`;
const sourceGate = `and on() (${fresh})`;
const ocUp = '(up{job="opencloud"} == 1)';
const dashboard = new DashboardBuilder('OpenCloud Search & Tika')
  .uid('opencloud-search').description('Search event queues, completed space walks, extraction errors and native Tika HTTP and worker metrics. No file-count or OCR-progress claim.')
  .tags(['opencloud','search','tika']).timezone('browser').refresh('30s').time({from:'now-1h',to:'now'});
function row(id: number, title: string, y: number) {
  dashboard.withRow(new RowBuilder(title).id(id).gridPos({h:1,w:24,x:0,y}));
}
function stat(id: number, title: string, expr: string, description: string, x: number, y: number, width=6, legend?: string) {
  resetRefId();
  return new StatBuilder().id(id).title(title).description(description).datasource(PROMETHEUS_DS)
    .gridPos({h:4,w:width,x,y}).withTarget(promInstantQuery(expr,legend))
    .noValue('Unknown').mappings([unknownValue]).reduceOptions(new ReduceDataOptionsBuilder().calcs(['last']))
    .graphMode(BigValueGraphMode.None).colorMode(BigValueColorMode.Value);
}
function series(id: number, title: string, expr: string, description: string, x: number, y: number, legend?: string, width=12) {
  resetRefId();
  return new TimeseriesBuilder().id(id).title(title).description(description).datasource(PROMETHEUS_DS)
    .gridPos({h:7,w:width,x,y}).withTarget(promQuery(expr,legend)).noValue('Unknown');
}
row(100,'Measurement and version',0);
dashboard.withPanel(stat(110,'OpenCloud scrape','up{job="opencloud"}','Scrape health, not an independent Search functional test. Missing data is unknown.',0,1));
dashboard.withPanel(stat(120,'Search version','opencloud_search_build_info{job="opencloud"} and on(job,instance) '+ocUp,'Reported Search build version. Missing/failed scrape is unknown.',6,1,6,'{{version}}').textMode(BigValueTextMode.Name));
dashboard.withPanel(stat(130,'Tika measurement current',measurementHealth,'1 = exactly one job target at tika:9404, up and scraped within 90s, not in the future. 0 = failed/stale/invalid measurement. Missing target remains Unknown; this does not test parser health.',12,1)
  .thresholds(redYellowGreen(0.5,1)).colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Thresholds)));
dashboard.withPanel(stat(140,'Tika scrape age',`(${scrapeAge}) and on(job,instance) (${fresh})`,'Seconds since the actual native Prometheus scrape timestamp, not query evaluation time or a task start. Invalid or missing source is Unknown.',18,1).unit('s'));
row(200,'Tika HTTP activity — not completed files',5);
dashboard.withPanel(stat(210,'Active HTTP tasks',current('tika_server_tasks_active'),'Currently registered HTTP tasks, including time waiting for a parser. Zero means no registered HTTP work, not a completed index or healthy OCR worker.',0,6,8));
dashboard.withPanel(stat(220,'Sync worker slots',current('tika_pipes_workers',',pool="sync",state=~"busy|idle"'),'Busy and idle synchronous client slots, not OCR processes or a worker health check. An observed zero stays zero; missing measurements remain Unknown.',8,6,8,'{{state}}'));
dashboard.withPanel(stat(225,'HTTP answers by status class',`${answers} ${sourceGate}`,'PUT /rmeta HTTP responses during the selected range, not successful files or OCR. Unobserved status classes stay absent; a 2xx response can contain partial extraction results.',16,6,8,'{{status}}'));
dashboard.withPanel(series(280,'Worker restarts by reason',`sum by (reason) (increase(tika_pipes_worker_restarts_total{${target},pool="sync"}[$__range])) ${sourceGate}`,'Native sync-worker restarts during the selected range, not Docker/container restarts. Reasons idle, max_files and shutdown are not automatically errors. Counter resets are handled.',0,10,'{{reason}}',8));
dashboard.withPanel(series(260,'Active HTTP tasks',current('tika_server_tasks_active'),'Registered HTTP work over time, including parser waits; not active OCR processes or a file queue. Missing/failed measurements leave gaps.',8,10,undefined,8));
dashboard.withPanel(series(270,'Mean HTTP response duration',`((${elapsed}) / (${answers})) and on(status) (${answers} > 0) ${sourceGate}`,'Mean parent HTTP-filter time for PUT /rmeta responses in the selected range, by status class; not OCR duration or success. No observed answers remains Unknown, not zero seconds.',16,10,'{{status}}',8).unit('s'));
row(300,'Search event queues — separate from a manual rescan',17);
for (const [id,name,metric,x,y] of [
  [310,'Events waiting','unprocessed',0,18], [320,'Outstanding acknowledgements','outstanding_acks',12,18], [330,'Redelivered events','redelivered',0,25]
] as const) {
  dashboard.withPanel(series(id,name,`opencloud_search_events_${metric}{job="opencloud"} and on(job,instance) ${ocUp}`,'Current NATS consumer gauge. A zero event queue does not prove a manual full rescan is finished. Redelivered is a gauge, not a monotonic counter.',x,y));
}
dashboard.withPanel(new TextBuilder().id(340).title('Queue interpretation').gridPos({h:7,w:12,x:12,y:25}).mode(TextMode.Markdown)
  .content('Event queues describe incoming events. A manual bulk rescan runs separately. **An empty queue is not a completed index.** Space walks and HTTP answers are also not file totals.'));
row(400,'Completed space walks',32);
const completed='sum by (status) (increase(opencloud_search_index_duration_seconds_count{job="opencloud"}[$__range]))';
const duration='sum by (status) (increase(opencloud_search_index_duration_seconds_sum{job="opencloud"}[$__range]))';
dashboard.withPanel(stat(410,'Completed space walks',`${completed} and on() (min(up{job="opencloud"}) == 1)`,'Completed calls during the selected range, by reported status. Not file count. A success call can still contain per-file extraction/index errors.',0,33,12));
dashboard.withPanel(stat(420,'Mean completed walk duration',`((${duration}) / (${completed})) and on(status) (${completed} > 0) and on() (min(up{job="opencloud"}) == 1)`,'Mean duration of completed calls in the selected range. No completed observation remains Unknown, not zero seconds.',12,33,12).unit('s')
  .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Fixed).fixedColor(NEUTRAL_COLOR))
  .thresholds(singleColor(NEUTRAL_COLOR)));
row(500,'Aggregated Search errors',37);
for (const [id,title,message,x,y] of [
  [510,'All Search errors',null,0,38], [520,'Extraction errors','failed to extract resource content',12,38],
  [530,'Index write errors','error adding updating the resource in the index',0,42], [540,'Batch completion errors','failed to end batch',12,42]
] as const) {
  resetRefId();
  const filter=message ? ` | event_message="${message}"` : '';
  const query=`sum(count_over_time({service_name="opencloud",level=~"error|fatal|panic"} | json search_component="service", event_message="message" | search_component="search"${filter} | __error__="" [$__range]))`;
  dashboard.withPanel(new StatBuilder().id(id).title(title).description('Aggregated records in the selected time range. Missing results do not prove zero errors; check Loki/stream health. No filenames or customer labels are displayed.')
    .datasource(LOKI_DS).gridPos({h:4,w:12,x,y}).withTarget(lokiInstantQuery(query)).noValue('Unknown').mappings([unknownValue])
    .thresholds(new ThresholdsConfigBuilder().mode(ThresholdsMode.Absolute).steps([{value:null as unknown as number,color:NEUTRAL_COLOR},{value:1,color:'red'}]))
    .colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Thresholds)).colorMode(BigValueColorMode.Value)
    .reduceOptions(new ReduceDataOptionsBuilder().calcs(['last'])).graphMode(BigValueGraphMode.None));
}
row(600,'Measurement gaps',46);
dashboard.withPanel(new TextBuilder().id(610).title('File/index inventory and manual rescan').gridPos({h:5,w:24,x:0,y:47}).mode(TextMode.Markdown)
  .content('**Total files, index documents and manual rescan run state are not instrumented.** Tika HTTP answers are not successful files or OCR progress. Worker slots do not count OCR processes. Space metrics update only when a walk finishes. CPU/RAM is not collected here. Use the explicit Action/CLI acceptance report for the manual rescan; no file/OCR percentage is inferred. See the Search & Tika operating guide.'));
console.log(JSON.stringify(dashboard.build(),null,2));
