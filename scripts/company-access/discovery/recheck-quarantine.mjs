// Offline evidence recheck: human decisions, immutable provider assertions and
// canonical ingestion are distinct. No network, geocoder or acquisition here.
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {stable,sha256,distance} from '../common.mjs';
import {ingest,artifactNames,validateArtifacts} from '../ingest.mjs';
import {loadApproved} from '../amap/pilot3-workflow.mjs';
import {writeReviewBundle} from '../amap/console.mjs';
import {validateSnapshot,prepareCachedCandidates} from '../amap/acquire.mjs';
import {reviewRows} from '../amap/review.mjs';
import {validateTargeted} from './targeted.mjs';
import {validateContinuation} from './continuation.mjs';
import {coordinateCheck} from '../../../web/src/company-access/identity-audit.js';
import {prepareReachAreas,reachMemberships} from '../../../web/src/company-access/model.js';
import {normalizeSearch} from '../../../web/src/company-access/aliases.js';
import {validateDocket,passInvestigation} from './external-pass.mjs';
const read=async p=>JSON.parse(await fs.readFile(p,'utf8'));
const assert=(ok,reason)=>{if(!ok)throw Error(reason);};
const same=(a,b,reason)=>assert(stable(a)===stable(b),reason);
const counts=values=>values.reduce((a,k)=>(a[k]=(a[k]||0)+1,a),{});
const soft=new Set(['ENTITY_UNRESOLVED','OFFICE_ADDRESS_DETAIL_REQUIRED','PROVIDER_USE_UNRESOLVED']);
export function recheckReasons(report,row,evidence,checks){
 const reasons=new Set(report.reason_codes);
 if(checks.source_conflict)reasons.add('SOURCE_ASSERTION_CONFLICT');
 if(checks.coordinate.status!=='CONVERSION_MATCH')reasons.add('COORDINATE_CONVERSION_MISMATCH');
 if(!checks.reach_minutes.includes(30))reasons.add('OUTSIDE_30_MINUTES');
 if(checks.duplicate_matches.length)reasons.add('DUPLICATE_OFFICE_UNRESOLVED');
 if(!evidence)return [...reasons].sort();
 assert(evidence.poi_id===report.amap_poi_id&&evidence.raw_sha256===report.raw_sha256&&evidence.company_name===row.company_name&&evidence.address===row.address,'EVIDENCE_BINDING_MISMATCH');
 assert(['recover','hold'].includes(evidence.outcome)&&evidence.explanation?.trim()&&/^\d{4}-\d{2}-\d{2}$/.test(evidence.checked_at),'INVALID_EVIDENCE');
 assert(Array.isArray(evidence.sources)&&(evidence.sources.length>0 || (evidence.outcome==='hold' && evidence.query?.trim() && evidence.stop?.reopen_if)),'EVIDENCE_SOURCES_REQUIRED');
 for(const s of evidence.sources){const u=new URL(s.url);assert(['https:','http:'].includes(u.protocol)&&!u.username&&!u.password&&s.fact?.trim()&&s.title?.trim(),'INVALID_EVIDENCE_SOURCE');}
 if(evidence.outcome==='hold'){for(const r of evidence.additional_reasons||[])reasons.add(r);return [...reasons].sort();}
 assert(evidence.identity_supported===true&&evidence.office_use_supported===true&&evidence.address_match===true&&evidence.coordinate_action==='unchanged','INSUFFICIENT_RECOVERY_EVIDENCE');
 assert(evidence.sources.some(s=>s.kind==='official_company'||s.kind==='official_park'||s.kind==='government'),'PRIMARY_SOURCE_REQUIRED');
 for(const r of evidence.resolves||[]){
  // Never resolve a gate/factory/duplicate/coordinate conflict by generic contact evidence.
  assert(soft.has(r)||r==='VAGUE_ADDRESS','UNSAFE_REASON_OVERRIDE');
  if(r==='VAGUE_ADDRESS'){
   const token=evidence.exact_street_number;
   assert(typeof token==='string'&&/\d+号/.test(token)&&row.address.includes(token)&&evidence.sources.some(s=>s.fact.includes(token)),'PRECISE_ADDRESS_NOT_IN_SOURCE');
  }
  reasons.delete(r);
 }
 return [...reasons].sort();
}
export function duplicateChecks(row,rows,provider){
 const name=normalizeSearch(row.company_name),address=normalizeSearch(row.address),p=[+row.longitude_wgs84,+row.latitude_wgs84];
 return rows.filter(r=>r.amap_poi_id!==row.amap_poi_id).flatMap(other=>{
  const n=normalizeSearch(other.company_name),a=normalizeSearch(other.address),metres=distance(p,[+other.longitude_wgs84,+other.latitude_wgs84]);
  const parent=typeof provider?.parent==='string'&&provider.parent===other.amap_poi_id;
  // Proximity alone never establishes identity or triggers a merge.
  const exact=name===n&&(address===a||metres<30);
  return exact||parent?[{poi_id:other.amap_poi_id,name:other.company_name,address:other.address,distance_m:Math.round(metres*10)/10,reason:parent?'PROVIDER_PARENT_RELATION':'EXACT_NAME_SAME_ADDRESS_OR_NEARBY'}]:[];
 });
}
export function coverageComparison(before,after,reports){
 // Fixed ~480m x 556m cells; diagnostics only, never reach approximation.
 const key=p=>`${Math.floor(p[0]/.005)}:${Math.floor(p[1]/.005)}`;
 const cells=new Map();
 const get=p=>{const id=key(p);if(!cells.has(id)){const [x,y]=id.split(':').map(Number);cells.set(id,{cell_id:id,bbox:[x*.005,y*.005,(x+1)*.005,(y+1)*.005],approved_before:0,approved_after:0,quarantined:0,investigated:0,verified_empty:false});}return cells.get(id);};
 for(const f of before.features)get(f.geometry.coordinates).approved_before++;
 for(const f of after.features)get(f.geometry.coordinates).approved_after++;
 for(const r of reports){const c=get(r.checks.coordinate.stored_wgs84);c.investigated++;if(r.validation_status==='quarantined')c.quarantined++;}
 const reach=fc=>Object.fromEntries([10,20,30,40,50].map(n=>[n,fc.features.filter(f=>f.properties.reach_minutes.includes(n)).length]));
 return {cell_degrees:.005,notice:'Existing inventory and validation gaps; no new sampling. A zero office count is not verified empty.',reach_before:reach(before),reach_after:reach(after),newly_occupied_cells:[...cells.values()].filter(c=>!c.approved_before&&c.approved_after).length,cells:[...cells.values()].sort((a,b)=>a.approved_before-b.approved_before||b.quarantined-a.quarantined||a.cell_id.localeCompare(b.cell_id))};
}
export async function recheckQuarantine(base,pack){
 const baseline=await loadApproved(base),areas=await read('web/public/data/reach-areas.geojson');validateArtifacts(baseline.artifacts,areas);
 same(ingest(baseline.envelope,areas).offices,baseline.artifacts.offices,'BASELINE_REBUILD_FAILED');
 const originalReports=await read(path.join(base,'audit/individual-validation.json'));
 const held=originalReports.filter(r=>r.validation_status==='quarantined');
 const history=await read(path.join(base,'audit/review-history.json')),rows=history.batches.flatMap(b=>b.rows.map(i=>i.row));
 const ledger=new Map(baseline.decisions.map(d=>[d.amap_poi_id,d])),rowById=new Map(rows.map(r=>[r.amap_poi_id,r]));
 assert(ledger.size===baseline.decisions.length&&rowById.size===rows.length,'DUPLICATE_LEDGER_ID');
 const complete=pack.version==='external-evidence-pass-v2';
 if(complete)validateDocket(held,pack);
 const carried=new Map((pack.carried||[]).map(e=>[e.poi_id,e]));
 assert((complete||pack.version==='quarantine-evidence-v1')&&pack.base_inventory_sha256===sha256(stable(baseline.artifacts.offices)),'EVIDENCE_BASELINE_MISMATCH');
 assert(pack.human_ledger_sha256===sha256(stable(baseline.decisions)),'HUMAN_LEDGER_CHANGED');
 const evidence=new Map(pack.records.map(e=>[e.poi_id,e]));assert(evidence.size===pack.records.length,'DUPLICATE_EVIDENCE_ID');
 for(const id of evidence.keys())assert(held.some(r=>r.amap_poi_id===id),'EVIDENCE_OUTSIDE_QUARANTINE');
 const imports=path.join(base,'source-imports'),snapshots=[];
 for(const f of (await fs.readdir(imports)).sort()){
  if(/^pilot-\d+$/.test(f))snapshots.push(await read(path.join(imports,f,'provider-cache/snapshot.json')));
  else if(f.startsWith('coverage-'))try{snapshots.push(await read(path.join(imports,f,'snapshot.json')));}catch(e){if(e.code!=='ENOENT')throw e;}
 }
 const versions=new Set(snapshots.map(s=>s.version));for(const v of ['amap-pilot-1','amap-pilot-2','amap-pilot-3','amap-targeted-30-v1','targeted-30-continuation-v1'])assert(versions.has(v),'MISSING_SOURCE_SNAPSHOT:'+v);
 const candidates=new Map(),observations=new Map();
 for(const s of snapshots){
  if(s.version==='targeted-30-continuation-v1')validateContinuation(s,areas);else if(s.version==='amap-targeted-30-v1')validateTargeted(s,areas);else validateSnapshot(s,areas);
  const sourceHash=sha256(stable(s));
  const prepared=prepareCachedCandidates(s,areas,{policy:{max_candidates:100000},limit:30,providerScope:()=>true});
  for(const c of prepared.candidates){const a=candidates.get(c.amap_poi_id)||[];a.push({...c,snapshot_sha256:sourceHash});candidates.set(c.amap_poi_id,a);}
  for(const response of s.responses)for(const poi of response.payload.pois){if(!poi.id)continue;const a=observations.get(poi.id)||[];a.push({poi,snapshot_sha256:sourceHash,query_id:response.query_id});observations.set(poi.id,a);}
 }
 const reach=prepareReachAreas(areas),reports=[],newRecords=[];
 for(const r of held){
  const d=ledger.get(r.amap_poi_id),row=rowById.get(r.amap_poi_id);assert(d?.decision==='accept'&&r.human_status==='accept'&&row?.review_status==='accept','HUMAN_ACCEPT_REQUIRED');
  same(d.raw_sha256,r.raw_sha256,'REVIEW_HASH_CHANGED');same(d.notes,r.notes,'REVIEW_NOTES_CHANGED');
  const c=candidates.get(r.amap_poi_id)?.find(c=>sha256(stable(c.raw))===r.raw_sha256);assert(c,'ORIGINAL_SOURCE_NOT_RECONCILED:'+r.amap_poi_id);
  const reconstructed=reviewRows([c])[0];for(const k of ['company_name','address','amap_type','amap_typecode','district','longitude_gcj02','latitude_gcj02','longitude_wgs84','latitude_wgs84','source_reference'])same(row[k],reconstructed[k],'SOURCE_ROW_CHANGED:'+r.amap_poi_id+':'+k);
  const obs=observations.get(r.amap_poi_id),identity=p=>stable([p.name,p.address,p.location,p.adcode,p.typecode]);
  const checks={source_sha256:c.snapshot_sha256,raw_sha256:r.raw_sha256,source_occurrences:obs.length,source_conflict:new Set(obs.map(o=>identity(o.poi))).size>1,coordinate:coordinateCheck(row),reach_minutes:reachMemberships({longitude:+row.longitude_wgs84,latitude:+row.latitude_wgs84},reach),duplicate_matches:duplicateChecks(row,rows,c.provider)};
  const e=evidence.get(r.amap_poi_id)||null,reason_codes=recheckReasons(r,row,e,checks);
  // No evidence entry is not a recovery. Every recovery needs positive identity,
  // physical office use and address support, not merely absence of bad keywords.
  const eligible=e?.outcome==='recover'&&!reason_codes.length;
  const investigation=complete?passInvestigation(r,e,carried.get(r.amap_poi_id),reason_codes,pack):{checked_at:pack.checked_at,scope:e?'original_snapshot_and_public_sources':'original_snapshot_coordinates_reach_and_duplicate_checks',explanation:e?.explanation||'原始POI及坐标、精确可达圈已复核；现有证据仍不能解除以下问题。保持人工Accept，暂不上图。',sources:e?.sources||[],remaining_reasons:reason_codes,prior_reasons:r.reason_codes};
  reports.push({...r,checks,investigation,reason_codes,validation_status:eligible?'eligible':'quarantined'});
  if(eligible)newRecords.push({...c.raw,source_evidence:{...c.raw.source_evidence,reviewed:true,description:`Human-reviewed mapped office; original reviewer ${d.reviewer}. Independent source-backed recheck ${pack.checked_at}; evidence ${sha256(stable(e))}.`}});
 }
 const envelope={...baseline.envelope,dataset_version:`quarantine-recheck-${sha256(stable(pack)).slice(0,16)}`,records:[...baseline.envelope.records,...newRecords]};
 let artifacts=ingest(envelope,areas);const priorIds=new Set(baseline.envelope.records.map(r=>r.source_record_id)),blocked=new Map();
 for(const r of artifacts.rejected.records){assert(!priorIds.has(r.raw_record.source_record_id),'BASELINE_CANONICAL_CONFLICT');blocked.set(r.raw_record.source_record_id,r.reason_codes);}
 // Never silently collapse a second source or alter an existing representative.
 for(const a of artifacts.audit.accepted)if(a.sources.length>1)for(const s of a.sources)if(!priorIds.has(s.raw_record.source_record_id))blocked.set(s.raw_record.source_record_id,['CANONICAL_DUPLICATE_HELD']);
 for(const r of reports)if(blocked.has(r.amap_poi_id)){r.validation_status='quarantined';r.reason_codes.push(...blocked.get(r.amap_poi_id));r.investigation.remaining_reasons=r.reason_codes;}
 envelope.records=envelope.records.filter(r=>!blocked.has(r.source_record_id));artifacts=ingest(envelope,areas);validateArtifacts(artifacts,areas);assert(!artifacts.rejected.records.length,'UNRESOLVED_CANONICAL_CONFLICT');
 const final=new Map(artifacts.offices.features.map(f=>[f.id,f]));for(const f of baseline.artifacts.offices.features)same(final.get(f.id),f,'BASELINE_OFFICE_CHANGED');
 const incorporated=new Map(artifacts.audit.accepted.flatMap(a=>a.sources.map(s=>[s.raw_record.source_record_id,a.office_id])));
 for(const r of reports)if(r.validation_status==='eligible'){assert(incorporated.has(r.amap_poi_id),'RECOVERY_NOT_IN_OUTPUT');r.validation_status='incorporated';r.office_id=incorporated.get(r.amap_poi_id);}
 const byId=new Map(reports.map(r=>[r.amap_poi_id,r])),decisions=baseline.decisions.map(d=>{const r=byId.get(d.amap_poi_id);return r?{...d,validation_status:r.validation_status,validation_reasons:r.reason_codes,investigation:r.investigation}:d;});
 const human=d=>{const {validation_status,validation_reasons,investigation,...original}=d;return original;};same(decisions.map(human),baseline.decisions.map(human),'HUMAN_DECISIONS_CHANGED');
 const coverage=coverageComparison(baseline.artifacts.offices,artifacts.offices,reports),remaining=reports.filter(r=>r.validation_status==='quarantined');
 if(complete)for(const r of remaining)assert(r.investigation.stop,'MISSING_FINAL_BLOCKER:'+r.amap_poi_id);
 const summary={...(complete?{new_external_lookups:pack.records.length,with_cited_sources:pack.records.filter(e=>e.sources.length).length,carried_investigations:carried.size,blockers:counts(remaining.map(r=>r.investigation.stop.blocker)),followup:counts(remaining.map(r=>r.investigation.stop.followup)),unoccupied_cells_with_holds:coverage.cells.filter(c=>!c.approved_after&&c.quarantined).length}:{}),checked_at:pack.checked_at,prior_offices:baseline.artifacts.offices.features.length,final_offices:artifacts.offices.features.length,recovered:reports.length-remaining.length,investigated:reports.length,remaining_quarantined:remaining.length,public_source_investigated:pack.records.length,new_api_requests:0,duplicates_collapsed:0,history_records:decisions.length,reach_counts:coverage.reach_after,newly_occupied_cells:coverage.newly_occupied_cells,remaining_reason_counts:counts(remaining.flatMap(r=>r.reason_codes)),source_hashes:snapshots.map(s=>sha256(stable(s))).sort(),confidence:'reviewed mapped office; unchanged coordinates; no upgrade to verified',evidence_pack_sha256:sha256(stable(pack))};
 return {baseline,artifacts,envelope,decisions,reports,summary,coverage,originalReports};
}
export async function releaseRecheck(base,packFile,output){
 assert(path.dirname(path.resolve(output))===path.resolve('offline-output/company-access'),'FRESH_OFFLINE_OUTPUT_REQUIRED');
 const pack=await read(packFile),r=await recheckQuarantine(base,pack);
 await fs.mkdir(output);await fs.cp(base,output,{recursive:true});
 const write=(p,v)=>fs.writeFile(path.join(output,p),stable(v)+'\n');
 for(const [key,name]of Object.entries(artifactNames))await write(path.join(['audit','rejected','review'].includes(key)?'audit':'frontend',name),r.artifacts[key]);
 // Append, never replace the prior release's validation trail.
 const archive=path.join(output,'audit','previous-validation',pack.base_inventory_sha256);
 await fs.mkdir(path.dirname(archive),{recursive:true});await fs.mkdir(archive);
 for(const name of await fs.readdir(path.join(base,'audit'),{withFileTypes:true}))if(name.isFile())
   await fs.copyFile(path.join(base,'audit',name.name),path.join(archive,name.name));
 const byId=new Map(r.reports.map(x=>[x.amap_poi_id,x])),all=r.originalReports.map(x=>byId.get(x.amap_poi_id)||x);
 await write('approved/raw-input.json',r.envelope);await write('audit/human-review.json',{decisions:r.decisions});await write('audit/individual-validation.json',all);await write('audit/quarantined-accepts.json',r.reports.filter(x=>x.validation_status==='quarantined'));
 // Do not retain an obsolete CSV with old quarantine statuses.
 await fs.rm(path.join(output,'audit/quarantined-accepts.csv'),{force:true});
 await write('audit/quarantine-recheck.json',{summary:r.summary,records:r.reports,coverage:r.coverage});await write('audit/quarantine-evidence.json',pack);
 const prior=await read(path.join(base,'audit/inventory-validation-report.json'));await write('audit/inventory-validation-report.json',{...prior,final_offices:r.summary.final_offices,net_new_offices:r.summary.final_offices-prior.prior_offices,incorporated_accepts:prior.incorporated_accepts+r.summary.recovered,quarantined_accepts:r.summary.remaining_quarantined,recheck:r.summary});
 const history=await writeReviewBundle(output,path.join(output,'audit/review-history.json'));assert(history.batches.flatMap(b=>b.rows).length===r.decisions.length,'HISTORY_RECONCILIATION_FAILED');
 return r.summary;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){const [base,pack,output]=process.argv.slice(2);console.log(stable(await releaseRecheck(base,pack,output)));}
