import {matchCivic} from './anchor.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {sha256,stable,distance} from '../common.mjs';
import {ingest,validateArtifacts} from '../ingest.mjs';
import {prepareReachAreas,reachMemberships} from '../../../web/src/company-access/model.js';
import {normalizeCoordinates} from '../coordinates.mjs';
import {aliasTerms} from '../../../web/src/company-access/aliases.js';
import {baseline} from '../discovery/outer-baseline.mjs';
import {guard,leads} from '../discovery/outer-plan.mjs';
import {loadOuterReview} from '../discovery/outer-review.mjs';
export const ruleVersion='building-first-review/1';
const read=p=>JSON.parse(fs.readFileSync(p)), key=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu,'');
const bands=[10,20,30,40,50], grid=([x,y])=>Math.floor(x*100)+':'+Math.floor(y*100);
const groupCount=arr=>Object.fromEntries([...new Set(arr)].sort().map(k=>[k,arr.filter(v=>v===k).length]));
export function footprintIndex(fc,reach){
  const frame=[],ids=new Set();
  for(const f of fc.features){
    const p=f.properties,c=f.geometry?.coordinates;if(f.geometry?.type!=='Point'||c.length!==2||!c.every(Number.isFinite))throw Error('Invalid footprint anchor');
    const membership=reachMemberships({longitude:c[0],latitude:c[1]},reach);if(!membership.includes(50))continue;
    const id=p.osm_way_id?'way/'+p.osm_way_id:'relation/'+p.osm_id;if(ids.has(id))throw Error('Duplicate OSM geometry');ids.add(id);
    const kind=p.building==='office'?'office_building':p.building==='research_institute'?'research_building':/科技园|软件园|研发|商务园/.test(p.name||'')?'park_lead':'commercial_use_unverified';
    frame.push({id,name:p.name||null,coordinates:c,kind,min:membership[0],grid:grid(c)});
  }
  return frame.sort((a,b)=>a.id.localeCompare(b.id));
}
const strip=s=>key(s).replace(/有限责任公司|股份有限公司|有限公司|上海市?|中国|代表处|公司$/gu,'');
const tokens=s=>strip(s).replace(/基金管理|人工智能科技|智能科技|投资管理|商务咨询|会计师事务所|普通合伙|合伙企业|信息技术|电子商务|律师事务所/gu,' ').match(/[a-z]{3,}|[\p{Script=Han}]{2,}/gu)||[];
export function historicalMatch(c,h,near=false){
 const names=[c.name,c.alias].filter(Boolean),prior=[h.company_name,...aliasTerms(h)].filter(Boolean);
 if(names.some(n=>prior.some(p=>key(p)===key(n))))return 'HISTORICAL_IDENTITY';
 if(!near)return null;
 // Similarity only vetoes admission. Never merge, rename or propagate an alias.
 for(const a of names.flatMap(tokens))for(const b of prior.flatMap(tokens)){
    if(a.includes(b)||b.includes(a))return 'POSSIBLE_EXISTING_OFFICE';
    if(a.length>=3&&b.length>=3&&Array.from({length:a.length-2},(_,i)=>a.slice(i,i+3)).some(t=>b.includes(t)))return 'POSSIBLE_EXISTING_OFFICE';
 }
 return null;
}
export function consensus(rows,reach){
 if(rows.length<3||new Set(rows.map(r=>r.amap_poi_id)).size<3)return null;
 const pts=rows.map(r=>normalizeCoordinates({longitude:+r.longitude_gcj02,latitude:+r.latitude_gcj02,coordinate_system:'GCJ02'}).coordinates);
 const tiers=pts.map(c=>reachMemberships({longitude:c[0],latitude:c[1]},reach).join(','));
 if(new Set(tiers).size!==1||!tiers[0].split(',').includes('50')||pts.some(a=>pts.some(b=>distance(a,b)>125)))return null;
 return pts.slice().sort((a,b)=>pts.reduce((s,p)=>s+distance(a,p)-distance(b,p),0)||a[0]-b[0]||a[1]-b[1])[0];
}
const buildingSpec={
 foresight:{street:'芳甸路1155号',terms:['42-43','嘉里城'],name:'浦东嘉里城办公楼'},
 wellthinic:{street:'康杉路308号',terms:['T6号楼','3楼'],name:null},
 metax:{street:'海科路999弄',terms:['8栋'],name:null}, // Do not equate 弄/号.
 comac:{street:'世博大道1919号',terms:[],name:'中国商飞总部大厦',osm:'way/524064453'}
};
export async function buildEvidenceRelease(base,outerRoot,folder,areas){
 if(stable(baseline(base))!==stable(guard))throw Error('Pinned baseline or human ledger changed');
 const outer=await loadOuterReview(outerRoot,areas);
 const rows=outer.batches.flatMap(b=>b.rows), index=new Map(rows.map(i=>[i.row.amap_poi_id,i]));
 const old=read(path.join(base,'frontend/company-offices.geojson')).features,history=read(path.join(base,'audit/review-history.json')).batches.flatMap(b=>b.rows.map(i=>i.row));
 const input=read(path.join(base,'approved/raw-input.json')), facts=read(path.join(folder,'facts.json')), receipts=read(path.join(folder,'checkpoint.json')).sources;
 if(sha256(fs.readFileSync(path.join(folder,'sites.json')))!==facts.sites_sha256||Object.keys(facts.sources).length!==Object.keys(receipts).length)throw Error('Footprint/source integrity mismatch');
 const reach=prepareReachAreas(areas),allSites=read(path.join(folder,'sites.json')),frame=footprintIndex(allSites,reach);
 const frameById=new Map(frame.map(f=>[f.id,f]));
 const germanPins=history.filter(h=>h.address.includes('科苑路88号')&&h.address.includes('德国中心'));
 const germanPoint=consensus(germanPins,reach);
 const held=[...facts.held],admissions=[],raw=[],linked=new Set(),ids=new Set();
 const allNamed=new Map();for(const f of allSites.features){const n=f.properties.name?.normalize('NFKC').trim();if(n){if(!allNamed.has(n))allNamed.set(n,[]);allNamed.get(n).push(f);}}
 const civicPins=[...history,...rows.map(i=>i.row)],civicClaims=[],civicOutside=[];
 for(const entry of facts.civic){const a=matchCivic(entry,allNamed,civicPins,distance,receipts);
   const stub={name:entry.name,address:entry.address,locator:'row:'+entry.number,docs:['accountants']};
   if(a.reason){held.push({...stub,reason:a.reason});continue;}
   if(!frameById.has(a.id)){civicOutside.push(entry.number);continue;}
   civicClaims.push({...stub,site:({'way/10691100':'swfc','way/165792123':'shanghai-tower'})[a.id]||'osm:'+a.id,docs:[...(a.official?[a.official]:[]),'accountants'],tier:'mapped',civic_anchor:a});
 }
 for(const c of [...facts.claims,...civicClaims]){
   const hold=reason=>held.push({...c,reason});let co,siteName,location=c.address,district='浦东新区',pin,associated=[],kind='verified_building';
   const docs=c.docs.map(k=>{const d=receipts[k];if(d?.state!=='ok'||d.sha256!==sha256(fs.readFileSync(path.join(folder,k))))throw Error('Evidence source changed');return {url:d.url,sha256:d.sha256,checked_at:d.checked};});
   if(c.site==='german-centre'){co=germanPoint;pin=germanPins.map(r=>r.amap_poi_id).sort();siteName='上海德国中心';kind='reviewed_campus';}
   else if(c.civic_anchor){const a=c.civic_anchor;co=a.coordinates;pin=[a.id,...a.pins];siteName=a.name;district=c.address.match(/(浦东新区|黄浦区|静安区|徐汇区|长宁区|虹口区|杨浦区|普陀区|闵行区|宝山区)/)?.[1]||null;}
   else if(c.site==='swfc'){const s=frameById.get('way/10691100');if(s?.name==='上海环球金融中心'){co=s.coordinates;pin=[s.id];siteName=s.name;}}
   else if(c.site==='shanghai-tower'){
     const s=frameById.get('way/165792123');if(s?.name==='上海中心大厦'){co=s.coordinates;pin=[s.id];siteName=s.name;}
   }else{
     const item=index.get(c.provider_id),r=item?.row,s=buildingSpec[c.site];
     if(!s||!r||r.review_status!=='pending'||key(r.company_name)!==key(c.name)||!r.address.includes(s.street)||s.terms.some(t=>!key(r.address).includes(key(t)))||r.possible_duplicate===true||String(r.possible_duplicate)==='true'){hold('PROVIDER_IDENTITY_ADDRESS_OR_DUPLICATE');continue;}
     co=normalizeCoordinates({longitude:+r.longitude_gcj02,latitude:+r.latitude_gcj02,coordinate_system:'GCJ02'}).coordinates;
     if(distance(co,[+r.longitude_wgs84,+r.latitude_wgs84])>0.1)throw Error('Provider conversion mismatch');
     location=r.address.split('(')[0];pin=[c.provider_id];siteName=s.name;district=r.district;associated=[c.provider_id];
     if(s.osm){
       const a=frameById.get(s.osm);if(!a||a.name!==s.name||distance(co,a.coordinates)>50){hold('BUILDING_PIN_CONFLICT');continue;}
       const peers=rows.filter(i=>i.row.address.includes(s.street)&&i.row.company_name.startsWith(c.name+'('));
       if(peers.some(i=>distance(a.coordinates,[+i.row.longitude_wgs84,+i.row.latitude_wgs84])>50)){hold('MULTIPLE_SITE_CONFLICT');continue;}
       co=a.coordinates;pin.push(a.id);associated.push(...peers.map(i=>i.row.amap_poi_id));
     }
   }
   if(!co){hold('NO_TRUSTWORTHY_BUILDING_ANCHOR');continue;}
   const membership=reachMemberships({longitude:co[0],latitude:co[1]},reach);
   if(!membership.includes(50)){hold('OUTSIDE_REACH');continue;}
   const conflicts=history.filter(h=>historicalMatch(c,h,distance(co,[+h.longitude_wgs84,+h.latitude_wgs84])<=160));
   if(conflicts.length){held.push({...c,reason:'HISTORICAL_IDENTITY_OR_LOCATION',matches:conflicts.map(h=>h.amap_poi_id)});continue;}
   const overlaps=rows.filter(i=>!associated.includes(i.row.amap_poi_id)&&historicalMatch(c,i.row,distance(co,[+i.row.longitude_wgs84,+i.row.latitude_wgs84])<=160));
   if(overlaps.length){hold('UNRESOLVED_OTHER_PROVIDER_ID');continue;}
   const id=sha256(stable([key(c.name),c.site]));if(ids.has(id))throw Error('Duplicate directory assertion');ids.add(id);
   const date=docs.map(d=>d.checked_at).sort().at(-1)+'T00:00:00Z',verified=c.tier==='verified',operator=c.site==='german-centre',url=docs.at(-1).url;
   raw.push({source_namespace:'building-evidence-v1',source_record_id:id,company_name:c.name,address:location,longitude:co[0],latitude:co[1],coordinate_system:'WGS84',district,building_name:kind==='reviewed_campus'?null:siteName,industry_code:null,sector:null,
     source_type:verified?'company_website':c.civic_anchor?'government':'building_directory',source_url:url,collected_at:date,verified_at:verified?date:null,
     source_evidence:{kind:verified?'official_office':'office_building',reviewed:true,description:ruleVersion+'; automatic rule validation; '+c.locator+'; '+docs.map(d=>d.sha256).join(',')},
     ...(siteName?{hub_candidates:[{id:c.site,name:siteName,kind,source_url:operator?docs[0].url:url,reviewed:true}]}:{})});
   admissions.push({id,company:c.name,site:c.site,building:siteName,address:location,confidence:verified?'verified':'building',reach:membership,anchor:pin,associated,docs,locator:c.locator,rule:verified?'PREFERRED_CORPORATE_OFFICE':c.civic_anchor?'CIVIC_OFFICE_DIRECTORY_AND_BUILDING':'OPERATOR_CURRENT_AND_DATED_NON_RESIDENTIAL',coordinates:co});
   associated.forEach(p=>linked.add(p));
 }
 // Never count two new claims with the same legal name in the same physical footprint.
 const namesAt=new Set();for(const a of admissions){const office=key(a.company)+'|'+a.coordinates.join(',');if(namesAt.has(office))throw Error('Ambiguous duplicate between sources');namesAt.add(office);}
 const output=ingest({...input,dataset_version:'building-first-'+facts.as_of,records:[...input.records,...raw]},areas);
 validateArtifacts(output,areas);const now=new Map(output.offices.features.map(f=>[f.id,stable(f)]));
 if(old.some(f=>now.get(f.id)!==stable(f))||now.size!==old.length+raw.length)throw Error('An original office changed or a canonical addition failed');
 const asGrid=(f)=>grid(f.geometry.coordinates), bandCounts=(f,n)=>f.filter(i=>i.properties.reach_minutes.includes(n)).length;
 const comparable=leads.map(l=>{const match=f=>l.terms.some(t=>key(f.properties.company_name).includes(key(t)))&&l.address_terms.some(t=>key(f.properties.address).includes(key(t)));return {lead:l.id,before:old.some(match),after:output.offices.features.some(match)};});
 const report={rule:ruleVersion,as_of:facts.as_of,baseline:old.length,final:now.size,admitted:raw.length,previous_decisions:history.length,quarantine_preserved:read(path.join(base,'audit/quarantined-accepts.json')).length,
 confidence:groupCount(admissions.map(a=>a.confidence)),building_frame:groupCount(frame.map(a=>a.kind)),
 band:bands.map(n=>({minutes:n,offices_before:bandCounts(old,n),offices_after:bandCounts(output.offices.features,n),frame_sites:frame.filter(s=>s.min===n).length,frame_cells:new Set(frame.filter(s=>s.min===n).map(s=>s.grid)).size,occupied_cells_before:new Set(old.filter(f=>f.properties.min_reach_minutes===n).map(asGrid)).size,occupied_cells_after:new Set(output.offices.features.filter(f=>f.properties.min_reach_minutes===n).map(asGrid)).size})),
 source_sites_with_additions:new Set(admissions.map(a=>a.site)).size,civic_rows:facts.civic.length,civic_outside:civicOutside.length,examined:held.length+admissions.length+civicOutside.length,held:held.length,holds:groupCount(held.map(r=>r.reason)),backlog_linked:linked.size,backlog_remaining:rows.length-linked.size,benchmark:comparable,
 previous:{candidates:rows.length,recommended:outer.discovery_report.groups.trusted,requests:outer.discovery_report.api_requests_total},sources:groupCount(Object.values(receipts).map(r=>r.state)),ineligible_versions:facts.ineligible_versions.map(k=>({source:k,edition:facts.dates[k]})),amap_requests:0};
 const officeBySource=new Map(output.offices.features.map(f=>[f.properties.source_id,f.id]));
 for(const a of admissions){a.office_id=officeBySource.get(JSON.stringify(['building-evidence-v1',a.id]));if(!a.office_id)throw Error('Lost admission provenance');}
 report.frame_total=frame.length;report.footprint_cells=new Set(frame.map(f=>f.grid)).size;
 const touched=new Set(admissions.flatMap(a=>a.anchor).filter(k=>/^(way|relation)\//.test(k)));
 report.frame_with_admissions=frame.filter(f=>touched.has(f.id)).length;
 const occupied=new Set(output.offices.features.map(asGrid));
 report.next_cells=Object.entries(groupCount(frame.filter(f=>!occupied.has(f.grid)&&f.kind!=='commercial_use_unverified').map(f=>f.grid))).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,15).map(([cell,buildings])=>({cell,buildings}));
 report.uncovered_frame_cells=new Set(frame.filter(f=>!occupied.has(f.grid)).map(f=>f.grid)).size;
 report.directory_yield={german_centre:{examined:[...held,...admissions].filter(x=>x.site==='german-centre').length,admitted:admissions.filter(x=>x.site==='german-centre').length},municipal_accountants:{examined:facts.civic.length,admitted:admissions.filter(x=>x.docs.some(d=>d.url===receipts.accountants.url)).length}};
 report.working_sources=Object.keys(receipts).length;report.historical_quarantine_reopened=0;
 report.footprint_cells_before=new Set(old.map(asGrid)).size;report.footprint_cells_after=new Set(output.offices.features.map(asGrid)).size;
 const investigation=read(path.join(outerRoot,'investigation.json')).records;
 const backlog=investigation.map(d=>({provider_id:d.poi_id,original_assessment:d.assessment,disposition:linked.has(d.poi_id)?'linked_to_rule_admission':'dormant',fingerprint:sha256(stable(d)),next_trigger:linked.has(d.poi_id)?null:'new entity-specific office evidence or independently validated building anchor'}));
 return {output,frame,admissions,held,report,backlog,linked:[...linked].sort()};
}

