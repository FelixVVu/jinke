import test from 'node:test';import assert from 'node:assert/strict';
import {recheckReasons,duplicateChecks,coverageComparison} from '../scripts/company-access/discovery/recheck-quarantine.mjs';
const row={amap_poi_id:'SYNTHETIC',company_name:'Synthetic Labs',address:'测试路1号',longitude_wgs84:121.6,latitude_wgs84:31.2};
const report={amap_poi_id:row.amap_poi_id,raw_sha256:'synthetic',reason_codes:['ENTITY_UNRESOLVED']};
const checks={source_conflict:false,coordinate:{status:'CONVERSION_MATCH'},reach_minutes:[30,40,50],duplicate_matches:[]};
const evidence={poi_id:row.amap_poi_id,raw_sha256:'synthetic',company_name:row.company_name,address:row.address,checked_at:'2026-11-15',outcome:'recover',explanation:'Synthetic official office address match',sources:[{url:'https://example.org/contact',title:'Synthetic',fact:'测试路1号 office',kind:'official_company'}],identity_supported:true,office_use_supported:true,address_match:true,coordinate_action:'unchanged',resolves:['ENTITY_UNRESOLVED']};
test('recovery requires source-bound positive evidence, never merely human accept',()=>{assert.deepEqual(recheckReasons(report,row,null,checks),['ENTITY_UNRESOLVED']);assert.deepEqual(recheckReasons(report,row,evidence,checks),[]);assert.throws(()=>recheckReasons(report,row,{...evidence,raw_sha256:'changed'},checks),/BINDING/);assert.throws(()=>recheckReasons(report,row,{...evidence,office_use_supported:false},checks),/INSUFFICIENT/);});
test('public contact cannot override gates, coordinate errors or duplicates',()=>{assert.throws(()=>recheckReasons(report,row,{...evidence,resolves:['GATE_OR_ENTRANCE']},checks),/UNSAFE/);assert.deepEqual(recheckReasons(report,row,evidence,{...checks,source_conflict:true,duplicate_matches:[{}]}),['DUPLICATE_OFFICE_UNRESOLVED','SOURCE_ASSERTION_CONFLICT']);});
test('intersection directions need exact street number in immutable row and evidence',()=>{const r={...report,reason_codes:['VAGUE_ADDRESS']},e={...evidence,resolves:['VAGUE_ADDRESS'],exact_street_number:'测试路1号'};assert.deepEqual(recheckReasons(r,row,e,checks),[]);assert.throws(()=>recheckReasons(r,row,{...e,exact_street_number:'测试路2号'},checks),/PRECISE/);});
test('proximity alone does not merge unrelated occupants; parent and exact names flagged',()=>{const other={...row,amap_poi_id:'OTHER',company_name:'Unrelated'};assert.equal(duplicateChecks(row,[other],{}).length,0);assert.equal(duplicateChecks(row,[other],{parent:'OTHER'}).length,1);assert.equal(duplicateChecks(row,[{...other,company_name:row.company_name}],{}).length,1);});
test('empty geographic cell is not verified empty; reach comes from exact membership',()=>{const fc={features:[]},after={features:[{geometry:{coordinates:[121.6,31.2]},properties:{reach_minutes:[20,30,40,50]}}]};const r=coverageComparison(fc,after,[]);assert.equal(r.newly_occupied_cells,1);assert.equal(r.reach_after[10],0);assert.equal(r.cells[0].verified_empty,false);});

import {validateDocket,passInvestigation} from '../scripts/company-access/discovery/external-pass.mjs';
const stop={blocker:'office_use',detail:'This unit is documented only as a postal address.',followup:'await_specific_evidence',reopen_if:'Employer publishes this suite as a worksite.'};
const before=[{...report,investigation:{checked_at:'2026-11-15',sources:[]}}, {...report,amap_poi_id:'carried',investigation:{checked_at:'2026-11-15',sources:evidence.sources,explanation:'Prior finding'}}];
const pass={version:'external-evidence-pass-v2',checked_at:'2026-11-20',records:[{...evidence,outcome:'hold',checked_at:'2026-11-20',query:'Synthetic precise worksite',sources:[],stop}],carried:[{poi_id:'carried',raw_sha256:'synthetic',checked_at:'2026-11-15',stop}]};
test('new searches and carried records exactly partition the quarantine',()=>{
  validateDocket(before,pass);
  assert.throws(()=>validateDocket(before,{...pass,carried:[]}),/INCOMPLETE/);
  assert.throws(()=>validateDocket(before,{...pass,carried:[{...pass.carried[0],poi_id:'SYNTHETIC'}]}),/PARTITION/);
  assert.throws(()=>validateDocket(before,{...pass,records:[{...pass.records[0],raw_sha256:'different'}]}),/UNBOUND/);
  assert.throws(()=>validateDocket(before,{...pass,records:[{...pass.records[0],stop:null}]}),/STOP_REASON/);
});
test('unproductive searches document a hold; cannot release or repeat it',()=>{
  const e=pass.records[0],r=before[0];assert.deepEqual(recheckReasons(r,row,e,checks),r.reason_codes);
  assert.throws(()=>recheckReasons(r,row,{...e,outcome:'recover'},checks),/SOURCES/);
  const investigation=passInvestigation(r,e,null,r.reason_codes,pass);
  assert.equal(investigation.scope,'external_source_search_no_corroboration');
  assert.throws(()=>validateDocket([{...r,investigation},before[1]],pass),/REPEAT/);
});
test('carried findings retain their actual date and citations',()=>{
  const i=passInvestigation(before[1],null,pass.carried[0],['ENTITY_UNRESOLVED'],pass);
  assert.equal(i.checked_at,'2026-11-15');assert.equal(i.explanation,'Prior finding');
  assert.deepEqual(i.sources,evidence.sources);assert.equal(i.carry_forward,true);
});
