// Offline review packaging. Rebuild all rows from the final acquisition; apply findings only as suggestions.
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {stable,sha256} from '../common.mjs';
import {makeOuterPlan} from './outer-plan.mjs';
import {outerReport,validateOuter} from './outer-acquire.mjs';
import {triageItems,validateSecondPass,isPriority} from '../../../web/src/company-access/review-triage.js';
export function applyInvestigation(original,dossiers){
  const bundle=structuredClone(original),items=bundle.batches.flatMap(b=>b.rows),pack=bundle.second_pass;
  validateSecondPass(bundle,pack);
  const index=new Map(dossiers.map(d=>[d.poi_id,d]));if(index.size!==items.length||dossiers.length!==items.length)throw Error('Incomplete or duplicate investigation');
  const prior=new Map(triageItems(items,pack.evidence,pack.seeds).map(i=>[i.row.amap_poi_id,i.triage.group])),seeds=new Map(pack.seeds.map(s=>[s.poi_id,s]));
  const allowed=['office_address_match','relation_unresolved','identity_conflict','address_conflict','identity_only','mixed_site_office_match','manufacturing_only','registered_only','non_office_place','poi_non_office','no_corroboration'];
  pack.evidence=[];
  for(const i of items){
    const row=i.row,d=index.get(row.amap_poi_id);if(!d||i.locked||row.review_status!=='pending'||d.company_name!==row.company_name||d.address!==row.address||!allowed.includes(d.assessment)||!d.summary||
      !Array.isArray(d.queries)||!d.queries.length||!d.queries.every(q=>q.query?.trim()&&Number.isInteger(q.results)&&q.results>=0)||!Array.isArray(d.sources))throw Error('Investigation assertion mismatch');
    const flags=seeds.get(d.poi_id).flags;flags.push('OUTER_EVIDENCE_PASS');
    if(d.priority)flags.push('OUTER_REVIEW_PRIORITY');
    if(d.assessment==='poi_non_office')flags.push('OUTER_FACILITY');
    if(!['poi_non_office','no_corroboration'].includes(d.assessment)){
      if(!d.sources.length)throw Error('Missing supporting citation');
      pack.evidence.push({poi_id:d.poi_id,company_name:row.company_name,address:row.address,assessment:d.assessment,summary:d.summary,scope:'Office eligibility at the original provider point',limitations:'仅作审核建议；不校正坐标、不证明持续租用、不升级实体办公室置信级别。',sources:d.sources});
    }
    i.evidence={...i.evidence,investigation:{summary:d.summary,assessment:d.assessment,queries:d.queries,shared_pin_count:d.shared_pin_count}};
  }
  validateSecondPass(bundle,pack);
  const after=triageItems(items,pack.evidence,pack.seeds);
  const groups={trusted:0,exception:0,exclude:0},transition={},byBand={};
  for(const i of after){const g=i.triage.group,id=i.row.amap_poi_id,band=i.evidence.discovery.band;groups[g]++;(byBand[band]??={trusted:0,exception:0,exclude:0})[g]++;(transition[prior.get(id)]??={trusted:0,exception:0,exclude:0})[g]++;
    if(g==='trusted'&&i.triage.public_evidence?.assessment!=='office_address_match')throw Error('Unsubstantiated batch acceptance suggestion');
  }
  bundle.discovery_report={...bundle.discovery_report,original_groups:bundle.discovery_report.groups,groups,priority_exceptions:after.filter(isPriority).length,
    external_pass:{searched:items.length,records_with_sources:pack.evidence.length,usable_results:dossiers.filter(d=>d.queries.some(q=>q.results>0)).length,by_band:byBand,transition}};
  return bundle;
}
export async function loadOuterReview(folder,areas){
  const read=async p=>JSON.parse(await readFile(join(folder,p)));
  const bytes=await readFile(join(folder,'provider-cache/snapshot.json')),s=JSON.parse(bytes),plan=makeOuterPlan(areas);
  validateOuter(s,plan);if(s.execution?.stop_reason!=='REQUEST_BUDGET'||s.attempts.length!==plan.policy.max_requests)throw Error('Final outer checkpoint required');
  const {report,bundle,candidates,excluded}=outerReport(s,areas);
  for(const [file,value] of Object.entries({'normalized/candidates.json':candidates,'review/review-bundle.json':bundle,'audit/query-coverage.geojson':report.coverage,'audit/acquisition-report.json':report,'audit/exclusions.json':excluded}))
    if(stable(await read(file))!==stable(value))throw Error('Acquisition mismatch: '+file);
  const dossiers=await read('investigation.json');
  if(dossiers.version!==1||dossiers.snapshot_file_sha256!==sha256(bytes))throw Error('Investigation snapshot mismatch');
  const result=applyInvestigation(bundle,dossiers.records);
  result.discovery_report.external_pass.snapshot_file_sha256=dossiers.snapshot_file_sha256;
  result.discovery_report.external_pass.investigation_sha256=sha256(stable(dossiers));
  return result;
}
