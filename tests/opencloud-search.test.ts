import { expect, test } from 'bun:test';
const build=Bun.spawnSync([process.execPath,'src/opencloud-search.ts'],{stdout:'pipe',stderr:'pipe'});
test('builds the search dashboard with unique stable panel IDs',()=>{
 expect(build.exitCode).toBe(0);
 const d=JSON.parse(build.stdout.toString());
 expect(d.uid).toBe('opencloud-search'); expect(d.refresh).toBe('30s');
 expect(new Set(d.panels.map((p:any)=>p.id)).size).toBe(d.panels.length);
});
test('current state uses instant queries and explicit unknowns, never last non-null history',()=>{
 const d=JSON.parse(build.stdout.toString());
 const current=d.panels.filter((p:any)=>p.type==='stat'&&p.id<300);
 expect(current.length).toBeGreaterThan(4);
 for(const p of current){
  expect(p.targets.every((t:any)=>t.instant===true)).toBe(true);
  expect(p.options.reduceOptions.calcs).toEqual(['last']);
  expect(p.fieldConfig.defaults.noValue).toBe('Unknown');
 }
});
test('raw task/event gauges are not turned into file progress or counter rates',()=>{
 const d=JSON.parse(build.stdout.toString());
 const q=d.panels.flatMap((p:any)=>p.targets??[]).map((t:any)=>t.expr??'').join('\n');
 expect(q).not.toMatch(/(?:rate|increase)\(tika_status_(?:tasks_started|child_restarts)/);
 expect(q).not.toMatch(/(?:rate|increase)\(opencloud_search_events_redelivered/);
 expect(q).not.toContain('or vector(0)');
 expect(d.panels.some((p:any)=>p.type==='text'&&p.options.content.includes('not instrumented'))).toBe(true);
});
test('freshness checks cover missing, failed, stale and future measurement without client labels',()=>{
 const d=JSON.parse(build.stdout.toString());
 const health=d.panels.find((p:any)=>p.id===130).targets[0].expr;
 expect(health).toContain('count(up{job="tika-status"})');
 expect(health).toContain('>= bool 0'); expect(health).toContain('<= bool 90');
 expect(health).toContain('tika_status_collect_success');
 const errors=d.panels.filter((p:any)=>p.id>=500&&p.id<600&&p.targets?.length);
 expect(errors.length).toBe(4);
 for(const p of errors){
  const q=p.targets[0].expr;
  expect(q).toContain('service_name="opencloud"');
  expect(q).toContain('search_component="service"');
  expect(q).toContain('sum(count_over_time(');
  expect(p.type).not.toBe('logs');
 }
});
test('all stat missing values use a short native null/NaN mapping with neutral color',()=>{
 const d=JSON.parse(build.stdout.toString());
 const unknown={type:'special',options:{match:'null+nan',result:{text:'Unknown',color:'#8e8e8e'}}};
 for(const panel of d.panels.filter((p:any)=>p.type==='stat')){
  expect(panel.fieldConfig.defaults.noValue).toBe('Unknown');
  expect(panel.fieldConfig.defaults.mappings).toContainEqual(unknown);
 }
});
test('positive Search error counts are red while zero and negative baseline are neutral',()=>{
 const d=JSON.parse(build.stdout.toString());
 for(const panel of d.panels.filter((p:any)=>p.id>=500&&p.id<600&&p.type==='stat')){
  expect(panel.fieldConfig.defaults.color?.mode).toBe('thresholds');
  expect(panel.fieldConfig.defaults.thresholds.steps).toEqual([{color:'#8e8e8e',value:null},{color:'red',value:1}]);
  expect(panel.options.colorMode).toBe('value');
 }
});
test('mean walk duration uses a fixed neutral color and no numeric alarm threshold',()=>{
 const d=JSON.parse(build.stdout.toString()),mean=d.panels.find((p:any)=>p.id===420);
 expect(mean.fieldConfig.defaults.color).toEqual({mode:'fixed',fixedColor:'#8e8e8e'});
 expect(mean.fieldConfig.defaults.thresholds.steps).toEqual([{color:'#8e8e8e',value:null}]);
});

test('Tika4 activity panels use registered HTTP tasks and preserve source freshness gates',()=>{
 const d=JSON.parse(build.stdout.toString());
 const active=d.panels.filter((p:any)=>p.targets?.some((t:any)=>t.expr?.includes('tika_status_active_tasks')));
 expect(active.map((p:any)=>p.id).sort()).toEqual([210,260]);
 for(const panel of active){
  const query=panel.targets[0].expr;
  expect(query).toStartWith('tika_status_active_tasks{job="tika-status"} and on(job,instance)');
  for(const gate of [
   'up{job="tika-status"} == 1',
   'tika_status_collect_success{job="tika-status"} == 1',
   'tika_status_last_success_timestamp_seconds{job="tika-status"} > 0',
   '>= 0', '<= 90', 'count(up{job="tika-status"}) by (job) == 1'
  ]) expect(query).toContain(gate);
  expect(query).not.toMatch(/(?:rate|increase)\(/);
  expect(panel.title).toContain('HTTP');
  expect(panel.description).toContain('not');
 }
 const current=d.panels.find((p:any)=>p.id===210);
 expect(current.type).toBe('stat'); expect(current.targets[0].instant).toBe(true);
 expect(current.fieldConfig.defaults.noValue).toBe('Unknown');
 const history=d.panels.find((p:any)=>p.id===260);
 expect(history.type).toBe('timeseries');
 // The SDK omits these flags for Grafana's default range query.
 expect(history.targets[0].range).not.toBe(false);
 expect(history.targets[0].instant).not.toBe(true);
});
test('Tika4 panels omit unsupported child signals and child-lifetime claims',()=>{
 const d=JSON.parse(build.stdout.toString());
 const panels=d.panels.filter((p:any)=>p.id>=200&&p.id<300);
 const content=JSON.stringify(panels);
 expect(content).not.toMatch(/tika_status_(?:state|child_restarts)/);
 expect(content).not.toMatch(/child|OPERATING/);
 expect(JSON.stringify(d)).not.toContain('TRANSLATE');
 expect(d.panels.some((p:any)=>p.id===220)).toBe(false);
 expect(d.panels.find((p:any)=>p.id===230).title).toBe('Task starts');
 expect(d.panels.find((p:any)=>p.id===230).description).toContain('not successful files');
});
test('Tika4 current and history panels fill their rows without overlap',()=>{
 const d=JSON.parse(build.stdout.toString());
 for(const [ids,y] of [[[210,230,240],6],[[250,260],10]] as const){
  const panels=ids.map(id=>d.panels.find((p:any)=>p.id===id));
  let edge=0;
  for(const panel of panels){
   expect(panel.gridPos.y).toBe(y); expect(panel.gridPos.x).toBe(edge);
   edge+=panel.gridPos.w;
  }
  expect(edge).toBe(24);
 }
});
