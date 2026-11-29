/** Search event processing and Tika status. These are not file/OCR progress counters. */
import { DashboardBuilder, RowBuilder, FieldColorBuilder, FieldColorModeId, MappingType, SpecialValueMatch, ThresholdsConfigBuilder, ThresholdsMode, type SpecialValueMap } from '@grafana/grafana-foundation-sdk/dashboard';
import { PanelBuilder as StatBuilder } from '@grafana/grafana-foundation-sdk/stat';
import { PanelBuilder as TimeseriesBuilder } from '@grafana/grafana-foundation-sdk/timeseries';
import { PanelBuilder as TextBuilder, TextMode } from '@grafana/grafana-foundation-sdk/text';
import { BigValueColorMode, BigValueGraphMode, BigValueTextMode, ReduceDataOptionsBuilder } from '@grafana/grafana-foundation-sdk/common';
import { PROMETHEUS_DS, LOKI_DS, promQuery, promInstantQuery, lokiInstantQuery, resetRefId, redYellowGreen, singleColor } from './shared.js';

const target = 'job="tika-status"';
const NEUTRAL_COLOR = '#8e8e8e';
const unknownValue: SpecialValueMap = {
  type: MappingType.SpecialValue,
  options: { match: SpecialValueMatch.NullAndNan, result: { text: 'Unknown', color: NEUTRAL_COLOR } },
};
// Empty/missing inputs stay unknown. Explicit failed/stale/future/duplicate inputs yield zero.
export const measurementHealth = [
  `min(up{${target}})`,
  `min(tika_status_collect_success{${target}})`,
  `(count(up{${target}}) == bool 1)`,
  `min(tika_status_last_success_timestamp_seconds{${target}} > bool 0)`,
  `min((time() - tika_status_last_success_timestamp_seconds{${target}}) >= bool 0)`,
  `min((time() - tika_status_last_success_timestamp_seconds{${target}}) <= bool 90)`,
].join(' * ');
const fresh = [
  `(up{${target}} == 1)`,
  `and on(job,instance) (tika_status_collect_success{${target}} == 1)`,
  `and on(job,instance) (tika_status_last_success_timestamp_seconds{${target}} > 0)`,
  `and on(job,instance) ((time() - tika_status_last_success_timestamp_seconds{${target}}) >= 0)`,
  `and on(job,instance) ((time() - tika_status_last_success_timestamp_seconds{${target}}) <= 90)`,
  `and on(job) (count(up{${target}}) by (job) == 1)`,
].join(' ');
const current = (metric: string) => `${metric}{${target}} and on(job,instance) (${fresh})`;
const ocUp = '(up{job="opencloud"} == 1)';
const dashboard = new DashboardBuilder('OpenCloud Search & Tika')
  .uid('opencloud-search').description('Search event queues, completed space walks, extraction errors and Tika source status. No file-count or OCR-progress claim.')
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
function series(id: number, title: string, expr: string, description: string, x: number, y: number, legend?: string) {
  resetRefId();
  return new TimeseriesBuilder().id(id).title(title).description(description).datasource(PROMETHEUS_DS)
    .gridPos({h:7,w:12,x,y}).withTarget(promQuery(expr,legend)).noValue('Unknown');
}
row(100,'Measurement and version',0);
dashboard.withPanel(stat(110,'OpenCloud scrape','up{job="opencloud"}','Scrape health, not an independent Search functional test. Missing data is unknown.',0,1));
dashboard.withPanel(stat(120,'Search version','opencloud_search_build_info{job="opencloud"} and on(job,instance) '+ocUp,'Reported Search build version. Missing/failed scrape is unknown.',6,1,6,'{{version}}').textMode(BigValueTextMode.Name));
dashboard.withPanel(stat(130,'Tika measurement current',measurementHealth,'1 = one target, successful scrape/source and last success within90s, not in the future. 0 = failed/stale/invalid measurement. Missing inputs remain Unknown.',12,1)
  .thresholds(redYellowGreen(0.5,1)).colorScheme(new FieldColorBuilder().mode(FieldColorModeId.Thresholds)));
dashboard.withPanel(stat(140,'Last valid Tika status age','time() - (tika_status_last_success_timestamp_seconds{job="tika-status"} > 0)','Seconds since last valid response, measured by collector clock. Before first success timestamp0 is not a real collection time; use measurement-current alongside this panel.',18,1).unit('s'));
row(200,'Tika source — started tasks, not completed files',5);
dashboard.withPanel(stat(210,'Tika state',`(tika_status_state{${target}} == 1) and on(job,instance) (${fresh})`,'Manufacturer state only while the source measurement is current. OPERATING does not mean OCR/indexing finished.',0,6,6,'{{state}}').textMode(BigValueTextMode.Name));
dashboard.withPanel(stat(220,'Child restarts',current('tika_status_child_restarts'),'Raw child restart gauge. Not Docker restarts; may reset after parent/container restart.',6,6));
dashboard.withPanel(stat(230,'Task starts in child',current('tika_status_tasks_started'),'Raw PARSE/DETECT/TRANSLATE task starts in this child lifetime. May reset; not successful files or active parsers.',12,6));
dashboard.withPanel(stat(240,'Age of last task start',current('tika_status_seconds_since_last_task_started'),'Seconds since last task began; initially since child start. Idle is legitimate. This is not a task duration.',18,6).unit('s'));
dashboard.withPanel(series(250,'Task starts (resetting gauge)',current('tika_status_tasks_started'),'Raw source gauge; a drop is a reset. No rate or file-success interpretation.',0,10));
dashboard.withPanel(series(260,'Child restarts (resetting gauge)',current('tika_status_child_restarts'),'Raw source gauge, may reset after parent restart. Missing/failed measurements leave gaps.',12,10));
row(300,'Search event queues — separate from a manual rescan',17);
for (const [id,name,metric,x,y] of [
  [310,'Events waiting','unprocessed',0,18], [320,'Outstanding acknowledgements','outstanding_acks',12,18], [330,'Redelivered events','redelivered',0,25]
] as const) {
  dashboard.withPanel(series(id,name,`opencloud_search_events_${metric}{job="opencloud"} and on(job,instance) ${ocUp}`,'Current NATS consumer gauge. A zero event queue does not prove a manual full rescan is finished. Redelivered is a gauge, not a monotonic counter.',x,y));
}
dashboard.withPanel(new TextBuilder().id(340).title('Queue interpretation').gridPos({h:7,w:12,x:12,y:25}).mode(TextMode.Markdown)
  .content('Event queues describe incoming events. A manual bulk rescan runs separately. **An empty queue is not a completed index.** Space walks and Tika task starts are also not file totals.'));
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
  .content('**Total files, index documents and manual rescan run state are not instrumented.** Tika task starts count PARSE/DETECT/TRANSLATE starts, not successful files. Space metrics update only when a walk finishes. CPU/RAM is not collected here. Use the explicit Action/CLI acceptance report for the manual rescan; no file/OCR percentage is inferred. See the Search & Tika operating guide.'));
console.log(JSON.stringify(dashboard.build(),null,2));
