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
