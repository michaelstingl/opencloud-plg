// Exercise the actual generated dashboard expressions with the deployment engine.
import { readFileSync } from 'node:fs';
const image=process.argv[2];
if (!image || !/^prom\/prometheus:v\d+\.\d+\.\d+(?:@sha256:[a-f0-9]{64})?$/.test(image)) throw new Error('Pass the pinned Prometheus deployment image');
const dashboard=JSON.parse(readFileSync(new URL('../grafana/provisioning/dashboards/opencloud-search.json',import.meta.url),'utf8'));
const expr=(id:number)=>dashboard.panels.find((p:any)=>p.id===id).targets[0].expr.replaceAll('$__range','5m');
const sample=(name:string,value:number)=>({series:`${name}{job="tika-status",instance="tika-status:9401"}`,values:`${value}x9`});
const base=(last=59,success=1,up=1)=>[sample('up',up),sample('tika_status_collect_success',success),sample('tika_status_last_success_timestamp_seconds',last)];
const expected=(value:number)=>[{labels:'{}',value}];
const cases:any[]=[];
for(const [name,series,value,at] of [
 ['normal',base(),1,'1m'], ['source failed',base(59,0),0,'1m'], ['scrape failed',base(59,1,0),0,'1m'],
 ['stale',base(1),0,'2m'], ['future',base(61),0,'1m'], ['before first success',base(0),0,'1m'],
 ['missing status',[sample('up',1)],null,'1m'], ['missing all',[],null,'1m'],
 ['duplicate target',[...base(),{series:'up{job="tika-status",instance="second:9401"}',values:'1x9'}],0,'1m']
] as const) cases.push({name,interval:'15s',input_series:series,promql_expr_test:[{expr:expr(130),eval_time:at,exp_samples:value===null?[]:expected(value)}]});
cases.push({name:'source gauges disappear after source failure',interval:'15s',input_series:[...base(59,0),sample('tika_status_tasks_started',12)],promql_expr_test:[{expr:expr(230),eval_time:'1m',exp_samples:[]}]});
cases.push({name:'raw task reset remains one task, not a rate',interval:'15s',input_series:[...base(),{series:'tika_status_tasks_started{job="tika-status",instance="tika-status:9401"}',values:'12 12 1 1 1'}],promql_expr_test:[{expr:expr(230),eval_time:'1m',exp_samples:[{labels:'tika_status_tasks_started{job="tika-status",instance="tika-status:9401"}',value:1}]}]});
for(const [name,series,active,at] of [
 ['active HTTP tasks',base(),3,'1m'], ['idle HTTP tasks',base(),0,'1m'],
 ['HTTP source failed',base(59,0),null,'1m'], ['HTTP scrape failed',base(59,1,0),null,'1m'],
 ['HTTP stale source',base(1),null,'2m'], ['HTTP future source',base(61),null,'1m'],
 ['HTTP missing source',[],null,'1m'],
 ['HTTP duplicate source',[...base(),{series:'up{job="tika-status",instance="second:9401"}',values:'1x9'}],null,'1m']
] as const) cases.push({name,interval:'15s',input_series:[...series,sample('tika_status_active_tasks',active??3)],promql_expr_test:[210,260].map(id=>({expr:expr(id),eval_time:at,exp_samples:active===null?[]:[{labels:'tika_status_active_tasks{job="tika-status",instance="tika-status:9401"}',value:active}]}))});
cases.push({name:'healthy source with missing HTTP activity remains unknown',interval:'15s',input_series:base(),promql_expr_test:[210,260].map(id=>({expr:expr(id),eval_time:'1m',exp_samples:[]}))});
const ocup={series:'up{job="opencloud",instance="opencloud:9205"}',values:'1x9'};
cases.push({name:'no completed observations has unknown mean',interval:'15s',input_series:[ocup,{series:'opencloud_search_index_duration_seconds_count{job="opencloud",status="success"}',values:'0x9'},{series:'opencloud_search_index_duration_seconds_sum{job="opencloud",status="success"}',values:'0x9'}],promql_expr_test:[{expr:expr(420),eval_time:'1m',exp_samples:[]}]});
cases.push({name:'mean uses completed observations',interval:'15s',input_series:[ocup,{series:'opencloud_search_index_duration_seconds_count{job="opencloud",status="success"}',values:'0 1 2 3 4'},{series:'opencloud_search_index_duration_seconds_sum{job="opencloud",status="success"}',values:'0 10 20 30 40'}],promql_expr_test:[{expr:expr(420),eval_time:'1m',exp_samples:[{labels:'{status="success"}',value:10}]}]});
const result=Bun.spawnSync(['docker','run','--rm','-i','--network','none','--read-only','--tmpfs','/tmp:rw,size=1m','--entrypoint','/bin/sh',image,'-c','cat > /tmp/tests.json && /bin/promtool test rules /tmp/tests.json'],{stdin:Buffer.from(JSON.stringify({evaluation_interval:'15s',tests:cases})),stdout:'pipe',stderr:'pipe'});
process.stdout.write(result.stdout);process.stderr.write(result.stderr);if(result.exitCode!==0)process.exit(result.exitCode);
console.log(`${cases.length} actual dashboard PromQL cases passed`);
