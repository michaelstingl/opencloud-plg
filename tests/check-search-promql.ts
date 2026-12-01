// Exercise the actual generated dashboard expressions with the deployment engine.
import { readFileSync } from 'node:fs';
const image = process.argv[2];
if (!image || !/^prom\/prometheus:v\d+\.\d+\.\d+(?:@sha256:[a-f0-9]{64})?$/.test(image)) throw new Error('Pass the pinned Prometheus deployment image');
const dashboard = JSON.parse(readFileSync(new URL('../grafana/provisioning/dashboards/opencloud-search.json', import.meta.url), 'utf8'));
const expr = (id: number) => dashboard.panels.find((p: any) => p.id === id).targets[0].expr.replaceAll('$__range', '1m');
const target = 'job="tika",instance="tika:9404"';
const sample = (name: string, value: number, labels = '') => ({ series: `${name}{${target}${labels}}`, values: `${value}x9` });
const base = (up = 1) => [sample('up', up)];
const expected = (value: number, labels = '{}') => [{ labels, value }];
const cases: any[] = [];
const nativeIds = [140, 210, 220, 225, 260, 270, 280];
const nativeMetrics = [
 sample('tika_server_tasks_active', 3),
 sample('tika_pipes_workers', 1, ',pool="sync",state="busy"'),
 { series: `tika_server_requests_seconds_count{${target},endpoint="rmeta",method="PUT",status="2xx"}`, values: '0 1 2 3 4 5 6 7 8' },
 { series: `tika_server_requests_seconds_sum{${target},endpoint="rmeta",method="PUT",status="2xx"}`, values: '0 2 4 6 8 10 12 14 16' },
 sample('tika_pipes_worker_restarts_total', 0, ',pool="sync",reason="idle"'),
];
for (const [name, series, value, at] of [
 ['normal', base(), 1, '1m'], ['scrape failed', base(0), 0, '1m'], ['invalid up value', base(2), 0, '1m'],
 // Last sample is 105s old but remains inside the engine's five-minute lookback.
 ['stale within lookback', [{ series: `up{${target}}`, values: '1 1 _x20' }], 0, '2m'],
 ['missing all', [], null, '1m'],
 ['wrong instance', [{ series: 'up{job="tika",instance="unexpected:9404"}', values: '1x9' }], null, '1m'],
 ['duplicate target', [...base(), { series: 'up{job="tika",instance="second:9404"}', values: '1x9' }], 0, '1m'],
] as const) {
 const invalid = value !== 1;
 cases.push({ name, interval: '15s', input_series: [...series, ...(invalid ? nativeMetrics : [])], promql_expr_test: [
  { expr: expr(130), eval_time: at, exp_samples: value === null ? [] : expected(value) },
  ...(invalid ? nativeIds.map(id => ({ expr: expr(id), eval_time: at, exp_samples: [] })) : []),
 ] });
}
// Instant selectors cannot return future samples, and promtool ingests only up
// to the evaluation time. Move only the evaluation clock 15s back to exercise
// the generated negative-age guards against real sample timestamps.
cases.push({ name: 'future scrape timestamp', interval: '15s', input_series: [...base(), ...nativeMetrics], promql_expr_test: [130, ...nativeIds].map(id => ({
 expr: expr(id).replaceAll('time()', '(time() - 15)'), eval_time: '1m', exp_samples: id === 130 ? expected(0) : [],
})) });
cases.push({ name: 'freshness boundary 90 seconds is inclusive', interval: '15s', input_series: [{ series: `up{${target}}`, values: '1 1 _x20' }, sample('tika_server_tasks_active', 3)], promql_expr_test: [
 { expr: expr(130), eval_time: '1m45s', exp_samples: expected(1) },
 { expr: expr(210), eval_time: '1m45s', exp_samples: expected(3, `tika_server_tasks_active{${target}}`) },
] });
cases.push({ name: 'healthy source with missing metrics stays unknown', interval: '15s', input_series: base(), promql_expr_test: [210, 220, 225, 260, 270, 280].map(id => ({ expr: expr(id), eval_time: '1m', exp_samples: [] })) });
for (const active of [0, 3]) cases.push({ name: `active HTTP tasks ${active}`, interval: '15s', input_series: [...base(), sample('tika_server_tasks_active', active)], promql_expr_test: [210, 260].map(id => ({ expr: expr(id), eval_time: '1m', exp_samples: expected(active, `tika_server_tasks_active{${target}}`) })) });
for (const [busy, idle] of [[0, 1], [1, 0]]) cases.push({ name: `worker slots busy ${busy} idle ${idle}`, interval: '15s', input_series: [...base(), sample('tika_pipes_workers', busy, ',pool="sync",state="busy"'), sample('tika_pipes_workers', idle, ',pool="sync",state="idle"')], promql_expr_test: [{ expr: expr(220), eval_time: '1m', exp_samples: [
 ...expected(busy, `tika_pipes_workers{${target},pool="sync",state="busy"}`), ...expected(idle, `tika_pipes_workers{${target},pool="sync",state="idle"}`),
] }] });
cases.push({ name: 'fresh scrape age and observed zero restart remain zero', interval: '15s', input_series: [...base(), sample('tika_pipes_worker_restarts_total', 0, ',pool="sync",reason="idle"')], promql_expr_test: [
 { expr: expr(140), eval_time: '1m', exp_samples: expected(0, `{${target}}`) },
 { expr: expr(280), eval_time: '1m', exp_samples: expected(0, '{reason="idle"}') },
] });
const http = (metric: string, values: string, status = '2xx', labels = 'endpoint="rmeta",method="PUT"') => ({ series: `tika_server_requests_seconds_${metric}{${target},${labels},status="${status}"}`, values });
cases.push({ name: 'no HTTP observations has unknown duration and absent error class', interval: '15s', input_series: [...base(), http('count', '0x9'), http('sum', '0x9')], promql_expr_test: [
 { expr: expr(225), eval_time: '1m', exp_samples: expected(0, '{status="2xx"}') },
 { expr: expr(270), eval_time: '1m', exp_samples: [] },
] });
cases.push({ name: 'HTTP parent counter reset preserves answers and mean', interval: '15s', input_series: [...base(), http('count', '4 8 12 3 8'), http('sum', '8 16 24 6 16')], promql_expr_test: [
 { expr: expr(225), eval_time: '1m', exp_samples: expected(16, '{status="2xx"}') },
 { expr: expr(270), eval_time: '1m', exp_samples: expected(2, '{status="2xx"}') },
] });
cases.push({ name: 'HTTP status classes are scoped to PUT rmeta', interval: '15s', input_series: [...base(),
 http('count', '0 1 2 3 4'), http('count', '0 1 2 3 4', '4xx'), http('count', '0 9 18 27 36', '4xx', 'endpoint="unmatched",method="GET"'),
], promql_expr_test: [{ expr: expr(225), eval_time: '1m', exp_samples: [...expected(4, '{status="2xx"}'), ...expected(4, '{status="4xx"}')] }] });
for (const reason of ['timeout', 'oom', 'crash', 'max_files', 'connection_abandoned', 'idle', 'shutdown']) cases.push({ name: `native worker restart reason ${reason} and counter reset`, interval: '15s', input_series: [...base(), { series: `tika_pipes_worker_restarts_total{${target},pool="sync",reason="${reason}"}`, values: '4 8 12 3 8' }], promql_expr_test: [{ expr: expr(280), eval_time: '1m', exp_samples: expected(16, `{reason="${reason}"}`) }] });
const ocup = { series: 'up{job="opencloud",instance="opencloud:9205"}', values: '1x9' };
cases.push({ name: 'no completed walks has unknown mean', interval: '15s', input_series: [ocup, { series: 'opencloud_search_index_duration_seconds_count{job="opencloud",status="success"}', values: '0x9' }, { series: 'opencloud_search_index_duration_seconds_sum{job="opencloud",status="success"}', values: '0x9' }], promql_expr_test: [{ expr: expr(420), eval_time: '1m', exp_samples: [] }] });
cases.push({ name: 'walk mean uses completed observations', interval: '15s', input_series: [ocup, { series: 'opencloud_search_index_duration_seconds_count{job="opencloud",status="success"}', values: '0 1 2 3 4' }, { series: 'opencloud_search_index_duration_seconds_sum{job="opencloud",status="success"}', values: '0 10 20 30 40' }], promql_expr_test: [{ expr: expr(420), eval_time: '1m', exp_samples: expected(10, '{status="success"}') }] });
const result = Bun.spawnSync(['docker', 'run', '--rm', '-i', '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=1m', '--entrypoint', '/bin/sh', image, '-c', 'cat > /tmp/tests.json && /bin/promtool test rules /tmp/tests.json'], { stdin: Buffer.from(JSON.stringify({ evaluation_interval: '15s', tests: cases })), stdout: 'pipe', stderr: 'pipe' });
process.stdout.write(result.stdout); process.stderr.write(result.stderr); if (result.exitCode !== 0) process.exit(result.exitCode);
console.log(`${cases.length} actual dashboard PromQL cases passed`);
