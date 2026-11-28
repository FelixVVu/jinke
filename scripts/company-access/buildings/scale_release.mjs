import fs from 'node:fs';
import path from 'node:path';
import {ingest,validateArtifacts} from '../ingest.mjs';
import {stable,sha256,distance} from '../common.mjs';
import {leads} from '../discovery/outer-plan.mjs';
import {historicalMatch} from './release.mjs';
import {prepareReachAreas,reachMemberships} from '../../../web/src/company-access/model.js';
const read=p=>JSON.parse(fs.readFileSync(p)),grid=([x,y])=>Math.floor(x*100)+':'+Math.floor(y*100);
const key=o=>stable([o.family,o.source_url,o.locator,o.name,o.address]);
const norm=x=>x.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu,'');
const digestFeatures=fs=>sha256(stable(fs.map(f=>[f.id,sha256(stable(f))]).sort()));
export function assertAppend(previous,next,n){
 const now=new Map(next.map(f=>[f.id,stable(f)]));
 if(now.size!==previous.length+n||previous.some(f=>now.get(f.id)!==stable(f)))throw Error('Non-additive release; canonical identity or previous feature changed');
}
export function scaleRelease(r,area,root,base,pending){
 const old=r.output.offices.features, dates=r.report.as_of;
 const seal=read(new URL('./scale-seal.json',import.meta.url));if(digestFeatures(old)!==seal.baseline)throw Error('v25 inventory mismatch');
 const geo=path.join(root,'geo'), summary=read(path.join(geo,'summary.json')), valid=new Map(), hashes=new Map();
 const publishers={issuers:['static.cninfo.com.cn','company_website'],law:['credit.lawyers.org.cn','other'],finance:['www.csrc.gov.cn','government'],civic:['english.shanghai.gov.cn','government']};
 for(const [family,digest] of Object.entries(summary.inputs)){
   if(!Object.hasOwn(publishers,family))throw Error('Unknown source adapter '+family);
   const dir=path.join(root,family),file=path.join(dir,'claims.json');if(sha256(fs.readFileSync(file))!==digest)throw Error('Source changed since geometry pass');
   for(const c of read(file)){
    const d=path.resolve(dir,c.source_file);if(!d.startsWith(path.resolve(dir)+'/')||new URL(c.source_url).hostname!==publishers[family][0]||c.office_basis!=='operating_directory')throw Error('Invalid directory evidence');
    if(!hashes.has(d))hashes.set(d,sha256(fs.readFileSync(d)));if(hashes.get(d)!==c.sha256)throw Error('Evidence receipt changed');
    c.family=family;if(valid.has(key(c)))throw Error('Repeated statement');valid.set(key(c),c);
   }
 }
 const matches=read(path.join(geo,'matches.json')),holds=read(path.join(geo,'holds.json')),seen=new Set();
 for(const x of [...matches,...holds]){const k=key(x);if(!valid.has(k)||seen.has(k))throw Error('Unbound or repeated geometry result');seen.add(k);}
 if(seen.size!==valid.size)throw Error('Geometry results incomplete');
 const reach=prepareReachAreas(area),history=read(path.join(base,'audit/review-history.json')).batches.flatMap(b=>b.rows.map(i=>i.row));
 const current=[...history,...pending,...old.map(({properties:p})=>({...p,longitude_wgs84:p.longitude,latitude_wgs84:p.latitude}))];
 const previousRaw=r.output.audit.accepted.flatMap(a=>a.sources.map(s=>s.raw_record)).concat(r.output.rejected.records.map(s=>s.raw_record));
 const raw=[],admissions=[],tested=new Map(),newNames=new Map();
 for(const m of matches){const k=norm(m.name);if(!newNames.has(k))newNames.set(k,new Set());newNames.get(k).add(m.site);}
 for(const m of matches.sort((a,b)=>key(a).localeCompare(key(b)))){
    const c=valid.get(key(m)),co=m.coordinates,why=reason=>holds.push({...m,reason});
    if(!Array.isArray(co)||co.length!==2||!co.every(Number.isFinite)||!m.anchor?.length)throw Error('Invalid geometry');
    const tiers=reachMemberships({longitude:co[0],latitude:co[1]},reach);
    if(!tiers.includes(50)){why('outside_reach');continue;}
    if(newNames.get(norm(c.name)).size>1){why('multi_site_identity_unresolved');continue;}
    if(current.some(h=>historicalMatch(c,h,distance(co,[+h.longitude_wgs84,+h.latitude_wgs84])<160))){why('historical_or_pending_identity_overlap');continue;}
    const id=sha256(stable([norm(c.name),m.site]));if(tested.has(id)){why('duplicate_directory_claim');continue;}tested.set(id,true);
    const type=publishers[c.family][1],doc={url:c.source_url,sha256:c.sha256,checked_at:dates};
    raw.push({source_namespace:'directory-batch-v1',source_record_id:id,company_name:c.name,address:c.address,building_name:m.building||null,district:m.district,
      longitude:co[0],latitude:co[1],coordinate_system:'WGS84',industry_code:null,sector:null,source_type:type,source_url:c.source_url,collected_at:dates+'T00:00:00Z',verified_at:null,
      source_evidence:{kind:'office_building',reviewed:true,description:'Mapped office: '+c.locator+'; '+doc.sha256+'; '+m.method+'; '+m.anchor.join(',')},
      ...(m.building?{hub_candidates:[{kind:'mapped_building',id:m.site,name:m.building,source_url:'https://www.openstreetmap.org/'+m.anchor[0],reviewed:true}]}:{})});
    admissions.push({id,company:c.name,address:c.address,site:m.site,building:m.building,coordinates:co,confidence:'building',reach:tiers,anchor:m.anchor,docs:[doc],locator:c.locator,rule:m.method,family:c.family,associated:[]});
 }
 const output=ingest({schema_version:1,dataset_kind:'candidate',dataset_version:'directory-batch-'+dates,records:[...previousRaw,...raw]},area);validateArtifacts(output,area);assertAppend(old,output.offices.features,raw.length);
 const now=output.offices.features,lookup=new Map(now.map(f=>[f.properties.source_id,f.id]));
 for(const a of admissions){a.office_id=lookup.get(JSON.stringify(['directory-batch-v1',a.id]));if(!a.office_id)throw Error('Lost office');}
 if(seal.admissions){const expected=new Map(now.map(f=>[f.id,sha256(stable(f))]));for(const [id,h] of seal.admissions)if(expected.get(id)!==h)throw Error('Existing batch admission changed');}
 const occupied=new Set(now.map(f=>grid(f.geometry.coordinates))),gaps=new Set(r.frame.filter(f=>!occupied.has(f.grid)).map(f=>f.grid)),touched=new Set(admissions.map(a=>a.anchor[0]));
 const cnt=(a,fn)=>a.reduce((o,x)=>{const k=fn(x);o[k]=(o[k]||0)+1;return o;},{});
 const report={...r.report,rule:'directory-batch/1',baseline:old.length,final:now.length,admitted:raw.length,confidence:cnt(admissions,a=>a.confidence),examined:valid.size,held:holds.length,holds:cnt(holds,h=>h.reason),uncovered_frame_cells:gaps.size,frame_with_admissions:r.frame.filter(f=>touched.has(f.id)).length,
   next_cells:Object.entries(cnt(r.frame.filter(f=>gaps.has(f.grid)&&f.kind!=='commercial_use_unverified'),f=>f.grid)).sort((a,b)=>b[1]-a[1]).slice(0,15).map(([cell,buildings])=>({cell,buildings})),
   benchmark:leads.map(l=>{const match=f=>l.terms.some(t=>norm(f.properties.company_name).includes(norm(t)))&&l.address_terms.some(t=>norm(f.properties.address).includes(norm(t)));return {lead:l.id,before:old.some(match),after:now.some(match)};}),
   source_sites_with_additions:new Set(admissions.map(a=>a.site)).size,working_sources:hashes.size,
   footprint_cells_before:new Set(old.map(f=>grid(f.geometry.coordinates))).size,footprint_cells_after:occupied.size,
   directory_yield:Object.fromEntries(Object.keys(summary.inputs).map(k=>[k,{examined:[...valid.values()].filter(c=>c.family===k).length,admitted:admissions.filter(c=>c.family===k).length}])),
   admission_sites:new Set(admissions.map(a=>a.site)).size,source_rows:cnt([...valid.values()],c=>c.family),source_yield:cnt(admissions,c=>c.family),geometry_matches:matches.length,previous_gap_cells:r.report.uncovered_frame_cells,
   band:r.report.band.map(b=>({...b,offices_before:b.offices_after,offices_after:now.filter(f=>f.properties.reach_minutes.includes(b.minutes)).length,occupied_cells_before:b.occupied_cells_after,occupied_cells_after:new Set(now.filter(f=>f.properties.min_reach_minutes===b.minutes).map(f=>grid(f.geometry.coordinates))).size})),
   discovery:read(path.join(root,'discovery/metrics.json'))};
 for(const stale of ['civic_rows','civic_outside','sources','ineligible_versions'])delete report[stale];
 return {output,report,admissions,held:holds};
}
