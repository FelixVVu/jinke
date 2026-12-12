import {acquirePlan,prepareCachedCandidates} from '../amap/acquire.mjs';
import {reviewRows,COLUMNS} from '../amap/review.mjs';
import {validateRequestLedger} from './targeted.mjs';
import {CAMPAIGN,policy,guard,leads,makeOuterPlan} from './outer-plan.mjs';
import {providerDigest,officeDigest} from './targeted-baseline.mjs';
import {corporateType} from '../../../web/src/company-access/provider-types.js';
import {prepareReachAreas,reachMemberships} from '../../../web/src/company-access/model.js';
import {pointInGeoJson} from '../../../web/src/location-search.js';
import {suggest} from '../../../web/src/company-access/review-state.js';
import {TRIAGE_VERSION,validateSecondPass,triageItems,isPriority} from '../../../web/src/company-access/review-triage.js';
import {stable,sha256,fail} from '../common.mjs';
const digest=x=>sha256(stable(x));
const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'');
const matches=(p,l)=>l.terms.some(t=>norm(p.name).includes(norm(t)));
const totals=xs=>xs.reduce((v,k)=>(v[k]=(v[k]||0)+1,v),{});
export function validateOuter(s,plan){
 if(s?.version!==CAMPAIGN||stable(s.plan)!==stable(plan)||!/^\d{4}-\d{2}-\d{2}T.*Z$/.test(s.collected_at)||!Number.isFinite(Date.parse(s.collected_at))||!Array.isArray(s.responses)||!Array.isArray(s.attempts))fail('INVALID_OUTER_CHECKPOINT');
 return validateRequestLedger(s);
}
export function outerReport(s,areas,baseline=guard,targets=leads){
 const {plan}=s, reach=prepareReachAreas(areas),qs=new Map(plan.queries.map(q=>[q.id,q]));
 const known=new Set(baseline.ids),locations=new Set(baseline.locations),names=new Set(baseline.names);
 const prepared=prepareCachedCandidates(s,areas,{policy,limit:50,providerScope:(code,poi)=>corporateType(code)||targets.some(l=>matches(poi,l))});
 const candidates=[],excluded=[...prepared.exclusions],evidence=[],seeds=[];
 for(const c of prepared.candidates){
   const skip=reason=>excluded.push({amap_poi_id:c.amap_poi_id,reason,query_ids:c.query_ids});
   if(known.has(providerDigest(c.amap_poi_id))){skip('LOCKED_HISTORY');continue;}
   const pt=[c.longitude_wgs84,c.latitude_wgs84],members=reachMemberships({longitude:pt[0],latitude:pt[1]},reach),min=members[0];const band=min<=30?30:min;
   const hits=targets.filter(l=>matches(c.provider,l));
   const origins=c.query_ids.map(q=>qs.get(q).cell_id),inCell=plan.cells.filter(k=>k.band===band&&pointInGeoJson(pt,k.geometry));
   // A name search can locate a new target anywhere in the outer bands, but
   // inside 30 minutes only within a scheduled gap. Polygon overshoot never counts.
   if(!inCell.some(k=>origins.includes(k.id))&&!((band>30||inCell.length)&&hits.some(l=>origins.includes('name:'+l.id)))){skip('OUTSIDE_ASSIGNED_STREAM');continue;}
   const rowName=c.raw.company_name,address=c.raw.address;
   if(locations.has(officeDigest(rowName,address))||names.has(officeDigest(rowName,''))){c.possible_duplicate=true;c.duplicate_group='PRIOR_NAME_OR_OFFICE_REQUIRES_REVIEW';}
   c.discovery={campaign:CAMPAIGN,reach_minutes:members,min_reach_minutes:min,band,cell_ids:inCell.map(c=>c.id),lead_ids:hits.map(l=>l.id)};
   candidates.push(c);
   const exact=hits.filter(l=>l.address_terms.some(a=>norm(address).includes(norm(a))));
   if(hits.length)evidence.push({poi_id:c.amap_poi_id,company_name:rowName,address,assessment:exact.length?'identity_only':'address_conflict',
     summary:exact.length?'名称与来源门牌相符，尚须区分实际租户、附属设施与办公用途。':'名称命中；该 POI 地址与来源地址尚未对应。',scope:'Discovery benchmark only',limitations:'No automatic identity, current occupancy or physical office confirmation.',sources:hits.flatMap(l=>l.sources.map(src=>({...src,checked_at:'2026-11-22'})))});
   seeds.push({poi_id:c.amap_poi_id,company_name:rowName,address,decision:'pending',flags:['OUTER_REACH_V1','TARGETED_PRECISION_V1',...(hits.length?['OUTER_SOURCE_LEAD']:[])]});
 }
 const id=plan.plan_sha256,rows=reviewRows(candidates).map((row,i)=>({key:id+':'+row.amap_poi_id,row,locked:false,prior_review:null,suggestion:suggest(row),
   evidence:{source:'AMap · mapped candidate only',reference:row.source_reference,discovery:candidates[i].discovery,sources:targets.filter(l=>candidates[i].discovery.lead_ids.includes(l.id)).flatMap(l=>l.sources)}}));
 const batches=[{id,label:CAMPAIGN,columns:COLUMNS,rows}],bundle={schema_version:1,batches,bundle_id:digest(batches),campaign:CAMPAIGN};
 const pack={schema_version:1,version:TRIAGE_VERSION,bundle_id:bundle.bundle_id,seeds,evidence};validateSecondPass(bundle,pack);
 const items=triageItems(rows,evidence,seeds);
 const cache=new Map(s.responses.map(r=>[r.query_id,r])),streams=[...new Set(plan.queries.map(q=>q.cell_id))].map(id=>{
   const q=plan.queries.filter(q=>q.cell_id===id),pages=q.filter(q=>cache.has(q.id)).map(q=>({page:q.page,returned:cache.get(q.id).payload.pois.length})),attempts=s.attempts.filter(a=>q.some(q=>q.id===a.query_id));
   const last=pages.at(-1),failed=attempts.some(a=>a.outcome!=='success'&&!cache.has(a.query_id));
   return {cell_id:id,status:failed?'failed_incomplete':!last?'unsampled':last.returned<25?'sampled_partial':last.page===2?'saturated_incomplete':'pagination_incomplete',pages,attempts:attempts.length,
    pending:candidates.filter(c=>c.query_ids.some(qid=>qs.get(qid).cell_id===id)).length,inventory_complete:false,verified_empty:false};
 });
 const coverage={type:'FeatureCollection',features:plan.cells.map(c=>({type:'Feature',geometry:c.geometry,properties:{campaign:CAMPAIGN,...streams.find(s=>s.cell_id===c.id),band:c.band,bbox_wgs84:c.bbox_wgs84}}))};
 const report={campaign:CAMPAIGN,plan_sha256:id,policy,approved_preserved:453,history_preserved:1274,quarantine_preserved:284,eligible_outer_hint_cells:plan.eligible_outer_hint_cells,coverage,streams,
  ...s.execution,api_requests_total:s.attempts.length,new_pending:rows.length,pending_by_band:totals(candidates.map(c=>c.discovery.band)),groups:totals(items.map(i=>i.triage.group)),
  priority_exceptions:items.filter(isPriority).length,
  exclusions:totals(excluded.map(e=>e.reason)),raw_observations:prepared.counts.raw_poi_results,unique_provider_ids:prepared.counts.unique_amap_ids,automatic_approvals:0,
  benchmark:targets.map(l=>({id:l.id,name:l.name,sources:l.sources,discovered_ids:[...new Set(s.responses.flatMap(r=>r.payload.pois.filter(p=>matches(p,l)).map(p=>p.id)))],pending_ids:candidates.filter(c=>c.discovery.lead_ids.includes(l.id)).map(c=>c.amap_poi_id),identity_confirmed:false}))};
 return {report,candidates,excluded,bundle:{...bundle,coverage,second_pass:pack,discovery_report:report}};
}
export async function acquireOuter({areas,previous,collectedAt,...runtime}){
 const plan=makeOuterPlan(areas);
 return acquirePlan({...runtime,previous,collectedAt,policy,plan,validate:s=>validateOuter(s,plan),resumable:true,
   // The lifetime bound already limits the entire raw cache to 48 x 25. No noisy-POI count can starve later cells.
   prepare:()=>({candidates:[]})});
}
