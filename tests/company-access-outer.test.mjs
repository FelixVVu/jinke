import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {CAMPAIGN,WORKFLOW,STEP,guard,leads,makeOuterPlan} from '../scripts/company-access/discovery/outer-plan.mjs';
import {emptySnapshot,restoreOuter,executeOuter} from '../scripts/company-access/discovery/outer-actions.mjs';
import {acquireOuter,outerReport,validateOuter} from '../scripts/company-access/discovery/outer-acquire.mjs';
import {providerDigest,officeDigest} from '../scripts/company-access/discovery/targeted-baseline.mjs';
import {sha256,stable} from '../scripts/company-access/common.mjs';
import {pointInGeoJson,wgs84ToGcj02} from '../web/src/location-search.js';
import {prepareReachAreas} from '../web/src/company-access/model.js';
import {createSession} from '../web/src/company-access/review-state.js';
import {appendDiscovery} from '../web/src/company-access/review-append.js';
import {insideCoverageCell} from '../web/src/company-access/coverage-panel.js';
const areas=JSON.parse(readFileSync('web/public/data/reach-areas.geojson')),plan=makeOuterPlan(areas),reach=prepareReachAreas(areas);
const date='2026-11-22T00:00:00Z',initial=()=>emptySnapshot(plan,date),context={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:'FelixVVu/jinke',GITHUB_REF:'refs/heads/review/company-access-scaffold',GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:'90',GITHUB_RUN_NUMBER:'9'};
const env={JINKE_AMAP_KEY:'SYNTHETIC_OUTER_TEST_KEY_ONLY'},sleep=async()=>{};
function sample(c){
 const [w,s,e,n]=c.bbox_wgs84;
 for(let d=12;d<150;d*=2)for(let i=1;i<d;i++)for(let j=1;j<d;j++){const pt=[w+(e-w)*i/d,s+(n-s)*j/d];if(pointInGeoJson(pt,c.geometry)&&reach.contains(pt,c.band)&&(c.band===30||!reach.contains(pt,c.band-10)))return pt;}
 throw Error('No interior sample for '+c.id);
}
const poi=(id,name,pt,fields={})=>({id,name,location:wgs84ToGcj02(...pt).join(','),address:'测试路123号 科技大厦8楼',typecode:'170200',type:'公司企业;公司',adname:'浦东新区',adcode:'310115',...fields});
function log(s,q,pois){const payload={status:'1',pois};s.responses.push({query_id:q.id,payload,payload_sha256:sha256(stable(payload))});s.attempts.push({query_id:q.id,outcome:'success'});}
test('plan pins exact annuli, ledger and historical gap set; first pages have coverage priority',()=>{
 assert.equal(plan.plan_sha256,makeOuterPlan(areas).plan_sha256);assert.equal(guard.ids.length,1274);assert.equal(guard.gapCells.length,23);
 for(const [n,k] of [[30,23],[40,8],[50,8]]){const cells=plan.cells.filter(c=>c.band===n);assert.equal(cells.length,k);for(const c of cells)sample(c);}
 assert.equal(new Set(plan.queries.map(q=>q.id)).size,92);assert.ok(plan.queries.slice(0,46).every(q=>q.page===1));assert.equal(plan.queries.filter(q=>q.operation==='text'&&q.page===1).length,7);
 assert.deepEqual(plan.queries.slice(0,4).map(q=>q.cell_id.split(':')[0]),['40','50','gap','name']);
 assert.ok(leads.every(l=>l.sources.length&&l.sources.every(s=>s.url.startsWith('https://')&&s.fact)));
});
test('exact clipping, locked historical IDs, duplicate exceptions, source leads and pending-only Console append',()=>{
 const s=initial(),q=plan.queries[0],cell=plan.cells.find(c=>c.id===q.cell_id),pt=sample(cell),another=sample(plan.cells.find(c=>c.band===50)),lead=leads[0];
 const rows=[poi('OLD','旧公司',pt),poi('SIM','模拟科技有限公司',pt),poi('MISS','其他测试有限公司',another),poi('GATE',lead.name+'北门',pt),poi('GOOD',lead.name,pt,{address:lead.address_terms[0]})];
 log(s,q,rows);log(s,plan.queries.find(q=>q.cell_id==='name:'+lead.id),[rows.at(-1)]);
 validateOuter(s,plan);
 const {report,bundle}=outerReport(s,areas,{ids:[providerDigest('OLD')],locations:[],names:[officeDigest('模拟科技有限公司','')]});
 assert.equal(report.new_pending,3);assert.equal(report.exclusions.LOCKED_HISTORY,1);assert.equal(report.exclusions.OUTSIDE_ASSIGNED_STREAM,1);assert.equal(report.automatic_approvals,0);
 assert.equal(report.benchmark[0].pending_ids.length,2);assert.equal(report.groups.exclude,1);assert.ok(report.priority_exceptions>=1);
 const items=bundle.batches[0].rows;assert.ok(items.every(i=>!i.locked&&i.row.review_status==='pending'&&i.evidence.discovery.min_reach_minutes===40&&i.row.inside_30_minute_reach===false));
 assert.equal(items.find(i=>i.row.amap_poi_id==='SIM').row.possible_duplicate,true);
 assert.ok(insideCoverageCell(items[0],report.coverage.features.find(f=>f.properties.cell_id===cell.id)));assert.equal(insideCoverageCell(items[0],report.coverage.features.find(f=>f.properties.band===50)),false);
 const h={schema_version:1,bundle_id:'history',batches:[{id:'old',columns:[],rows:[{key:'old:OLD',row:{amap_poi_id:'OLD',review_status:'reject'},locked:true}]}]};
 const next=appendDiscovery(h,bundle,h,createSession(h));assert.equal(next.session.decisions['old:OLD'].status,'reject');assert.equal(Object.values(next.session.decisions).filter(d=>d.status==='pending').length,3);
});
test('fresh dispatch, independent resume, expired/missing/changed checkpoint fails closed',async()=>{
 const run={name:WORKFLOW,id:89,run_number:8,status:'completed'},s=initial();
 assert.deepEqual(await restoreOuter(context,async()=>({workflow_runs:[]}),()=>assert.fail(),plan,date),s);
 const api=async url=>url.includes('workflows/')?{workflow_runs:[run]}:url.includes('artifacts?')?{artifacts:[{id:2,name:'company-access-'+CAMPAIGN+'-checkpoint-89'}]}:{jobs:[{steps:[{name:STEP,conclusion:'failure'}]}]};
 assert.deepEqual(await restoreOuter(context,api,async()=>s,plan,date),s);
 await assert.rejects(restoreOuter(context,async u=>u.includes('artifacts?')?{artifacts:[]}:api(u),()=>assert.fail(),plan,date),/checkpoint missing/);
 await assert.rejects(restoreOuter(context,api,async()=>({...s,version:'targeted-30-v1'}),plan,date));
 assert.throws(()=>validateOuter({...s,attempts:[{outcome:'uncertain',query_id:plan.queries.at(-1).id}]},plan),/INVALID_PAGINATION_LINEAGE/);
});
test('four mocked dispatches never replay completed pages and spend at most 48, including a failed retry pair',async()=>{
 let s=initial(),calls=0;const urls=new Map(),fake=async url=>{calls++;const k=String(url);urls.set(k,(urls.get(k)||0)+1);if(calls<=2)throw Error('synthetic network error');return Response.json({status:'1',pois:Array.from({length:25},(_,i)=>({id:'SYN-'+i}))});};
 for(let n=1;n<=4;n++){const res=await acquireOuter({areas,previous:s,env,fetchFn:fake,sleep});s=res.snapshot;validateOuter(s,plan);assert.equal(s.attempts.length,12*n);assert.equal(s.execution.api_requests_this_execution,12);assert.equal(s.execution.stop_reason,n===4?'REQUEST_BUDGET':'EXECUTION_BUDGET');}
 assert.equal([...urls.values()].filter(v=>v>1).length,1);assert.equal(s.attempts.filter(a=>a.outcome==='failure').length,2);
 const r=outerReport(s,areas).report;assert.equal(r.streams[0].status,'failed_incomplete');assert.ok(r.streams.some(k=>k.status==='pagination_incomplete'));assert.ok(r.streams.every(k=>!k.verified_empty));
 const done=await acquireOuter({areas,previous:s,env,sleep,fetchFn:()=>assert.fail('lifetime budget reset')});assert.equal(done.execution.api_requests_this_execution,0);
});
test('manual action reserves before I/O and emits only validated, key-free offline outputs',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'jinke-outer-')),signals=[];
 try{const {artifact,report}=await executeOuter({root,context,key:env.JINKE_AMAP_KEY,previous:initial(),areas,dependencies:{sleep,fetchFn:async()=>{
 const saved=JSON.parse(await readFile(path.join(root,CAMPAIGN+'-checkpoint/provider-cache/snapshot.json')));assert.equal(saved.attempts.at(-1).outcome,'uncertain');return Response.json({status:'1',pois:[]});}},signal:async s=>signals.push(s)});
 assert.deepEqual(signals,['checkpoint_ready','artifact_ready']);assert.equal(report.api_requests_total,12);assert.equal(report.new_pending,0);
 const bytes=await readFile(path.join(artifact,'review/review-bundle.json'),'utf8');assert.ok(!bytes.includes(env.JINKE_AMAP_KEY));assert.equal(JSON.parse(bytes).discovery_report.stop_reason,'EXECUTION_BUDGET');}
 finally{await rm(root,{recursive:true,force:true});}
});
test('crash reservation is spent and cannot be replayed; cross-cell outage stops without burning remaining quota',async()=>{
 let saved;await assert.rejects(acquireOuter({env,areas,previous:initial(),sleep,checkpoint:async s=>{saved=s;throw Error('runner interrupted');},fetchFn:()=>assert.fail('reservation must precede transport')}),/runner interrupted/);
 assert.equal(saved.attempts[0].outcome,'uncertain');const id=saved.attempts[0].query_id;
 const {snapshot}=await acquireOuter({env,areas,previous:saved,sleep,fetchFn:async()=>{throw Error('network down');}});
 assert.equal(snapshot.attempts.filter(a=>a.query_id===id).length,1);assert.equal(snapshot.execution.stop_reason,'AMAP_CONNECTIVITY_STOP');assert.equal(snapshot.attempts.length,5);
 const again=await acquireOuter({env,areas,previous:snapshot,sleep,fetchFn:()=>assert.fail('open circuit must block')});assert.equal(again.execution.api_requests_this_execution,0);
});

import {applyInvestigation} from '../scripts/company-access/discovery/outer-review.mjs';
import {secondPass,triageItems,confirmGroup} from '../web/src/company-access/review-triage.js';
test('final evidence pack preserves assertions, locks and pending decisions; batch accept requires cited evidence and human confirmation',()=>{
 const s=initial(),q=plan.queries[0],pt=sample(plan.cells.find(c=>c.id===q.cell_id));
 log(s,q,[poi('A','模拟软件科技有限公司',pt),poi('B','示例工程科技有限公司',pt),poi('C','模拟库房',pt)]);
 const {bundle}=outerReport(s,areas),rows=bundle.batches[0].rows;
 const ds=rows.map(i=>({poi_id:i.row.amap_poi_id,company_name:i.row.company_name,address:i.row.address,queries:[{query:'synthetic',results:1}],shared_pin_count:3,
  sources:i.row.amap_poi_id==='A'?[{title:'Synthetic company contact',url:'https://example.org/office',checked_at:date}]:[],summary:'Synthetic research',assessment:{A:'office_address_match',B:'no_corroboration',C:'poi_non_office'}[i.row.amap_poi_id]}));
 const updated=applyInvestigation(bundle,ds);assert.deepEqual(updated.batches[0].rows.map(i=>i.row),rows.map(i=>i.row));
 assert.deepEqual(updated.discovery_report.groups,{trusted:1,exception:1,exclude:1});
 assert.throws(()=>applyInvestigation(bundle,ds.slice(1)),/Incomplete/);assert.throws(()=>applyInvestigation(bundle,ds.map(d=>({...d,address:'swapped'}))),/mismatch/);
 assert.throws(()=>applyInvestigation(bundle,ds.map(d=>({...d,sources:[]}))),/citation/);
 const h={schema_version:1,bundle_id:'h',batches:[{id:'old',columns:[],rows:[{key:'old:X',row:{amap_poi_id:'X',review_status:'reject'},locked:true}]}]},n=appendDiscovery(h,updated,h,createSession(h)),r=n.bundle.batches.flatMap(b=>b.rows),items=triageItems(r,n.pack.evidence,n.pack.seeds);
 n.session.reviewer='Synthetic reviewer';assert.throws(()=>confirmGroup(n.bundle,n.session,items,'trusted',{}));
 const confirmed=confirmGroup(n.bundle,n.session,items,'trusted',{confirmed:true});assert.deepEqual(Object.values(confirmed.decisions).map(d=>d.status).sort(),['accept','pending','pending','reject']);
 assert.throws(()=>appendDiscovery(n.bundle,bundle,h,n.session,n.pack),/证据复核/);
});
test('a source address cannot override a wrong marker, prior duplicate or access gate',()=>{
 const row={amap_typecode:'170200',company_name:'模拟科技有限公司',address:'东路123号大厦8楼',longitude_wgs84:121.5,latitude_wgs84:31.2};
 const context={evidence:{assessment:'office_address_match'},seed_flags:['TARGETED_PRECISION_V1','OUTER_REACH_V1','OUTER_EVIDENCE_PASS']};
 for(const patch of [{address:'东路与西路交叉口'},{company_name:'模拟科技有限公司北门'},{possible_duplicate:true}])assert.notEqual(secondPass({...row,...patch},context).group,'trusted');
});
