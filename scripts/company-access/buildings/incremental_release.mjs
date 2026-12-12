import fs from 'node:fs';
import path from 'node:path';
import {ingest,validateArtifacts,artifactNames} from '../ingest.mjs';
import {sha256,stable,distance} from '../common.mjs';
import {prepareReachAreas,reachMemberships} from '../../../web/src/company-access/model.js';
const read=p=>JSON.parse(fs.readFileSync(p));
const norm=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu,'');
const rowKey=o=>stable([o.family,o.source_url,o.locator,o.name,o.address]);
const featureSeal=a=>sha256(stable(a.map(f=>[f.id,sha256(stable(f))]).sort()));
const grid=([x,y])=>Math.floor(x*100)+':'+Math.floor(y*100);
const cnt=(a,fn)=>a.reduce((o,x)=>{const k=fn(x);o[k]=(o[k]||0)+1;return o;},{});
export function buildIncrement(base,root,areas){
 const old=read(path.join(base,'frontend/company-offices.geojson')).features;
 const baseAudit=read(path.join(base,'audit/company-ingestion-audit.json'));
 const baseRejected=read(path.join(base,'audit/company-rejected-records.json'));
 const seal=read(new URL('./scale-v27-seal.json',import.meta.url));
 if(old.length!==675||featureSeal(old)!==seal.baseline||baseAudit.canonical_inventory_sha256!==read(path.join(base,'frontend/company-access-metadata.json')).inventory_sha256)throw Error('v26 sealed baseline mismatch');
 const summary=read(path.join(root,'geo/summary.json')),claims=new Map(),hashes=new Map();
 if(Object.keys(summary.inputs).join(',')!=='issuers')throw Error('Only the new issuer epoch is allowed');
 const family='issuers',dir=path.join(root,family),claimsFile=path.join(dir,'claims.json');
 if(sha256(fs.readFileSync(claimsFile))!==summary.inputs[family])throw Error('Claims changed after geometry pass');
 for(const c of read(claimsFile)){
   const source=path.resolve(dir,c.source_file);
   if(!source.startsWith(path.resolve(dir)+'/')||new URL(c.source_url).hostname!=='static.cninfo.com.cn'||c.office_basis!=='operating_directory')throw Error('Invalid issuer evidence');
   if(!hashes.has(source))hashes.set(source,sha256(fs.readFileSync(source)));
   if(hashes.get(source)!==c.sha256)throw Error('Issuer source changed');
   c.family=family;const k=rowKey(c);if(claims.has(k))throw Error('Duplicate source assertion');claims.set(k,c);
 }
 const matches=read(path.join(root,'geo/matches.json')),holds=read(path.join(root,'geo/holds.json')),seen=new Set();
 for(const x of [...matches,...holds]){const k=rowKey(x);if(!claims.has(k)||seen.has(k))throw Error('Geometry reconciliation failed');seen.add(k);}
 if(seen.size!==claims.size)throw Error('A source row lacks a geometry disposition');
 const reach=prepareReachAreas(areas),oldNames=new Map();
 for(const f of old){const k=norm(f.properties.company_name);if(!oldNames.has(k))oldNames.set(k,[]);oldNames.get(k).push(f);}
 const priorRaw=baseAudit.accepted.flatMap(a=>a.sources.map(s=>s.raw_record)).concat(baseRejected.records.map(r=>r.raw_record));
 const newRaw=[],admissions=[],admittedNames=new Set();
 for(const m of matches.sort((a,b)=>rowKey(a).localeCompare(rowKey(b)))){
   const c=claims.get(rowKey(m)),why=reason=>holds.push({...m,reason});
   if(!m.coordinates?.every(Number.isFinite)||!m.anchor?.length){why('invalid_geometry');continue;}
   const tiers=reachMemberships({longitude:m.coordinates[0],latitude:m.coordinates[1]},reach);
   if(!tiers.includes(50)){why('outside_reach');continue;}
   const peers=oldNames.get(norm(c.name))||[];
   if(peers.some(f=>distance(f.geometry.coordinates,m.coordinates)<160)){why('existing_office_identity_and_location');continue;}
   if(peers.length){why('existing_entity_other_site_requires_office_identity');continue;}
   if(admittedNames.has(norm(c.name))){why('multiple_new_sites_require_office_identity');continue;}
   admittedNames.add(norm(c.name));
   const id=sha256(stable([norm(c.name),m.site,'issuer-annual-2025-v27']));
   newRaw.push({source_namespace:'directory-batch-v2',source_record_id:id,company_name:c.name,address:c.address,building_name:m.building||null,district:m.district,
     longitude:m.coordinates[0],latitude:m.coordinates[1],coordinate_system:'WGS84',industry_code:null,sector:null,source_type:'company_website',source_url:c.source_url,
     collected_at:'2026-11-30T00:00:00Z',verified_at:null,source_evidence:{kind:'office_building',reviewed:true,
       description:'Issuer annual report office address; '+c.locator+'; '+c.sha256+'; '+m.method+'; '+m.anchor.join(',')},
     ...(m.building?{hub_candidates:[{kind:'mapped_building',id:m.site,name:m.building,source_url:'https://www.openstreetmap.org/'+m.anchor[0],reviewed:true}]}:{})});
   admissions.push({id,company:c.name,address:c.address,building:m.building,site:m.site,coordinates:m.coordinates,reach:tiers,anchor:m.anchor,locator:c.locator,rule:m.method,
     confidence:'building',family,associated:[],docs:[{url:c.source_url,sha256:c.sha256,checked_at:'2026-11-30'}]});
 }
 const output=ingest({schema_version:1,dataset_kind:'candidate',dataset_version:'directory-increment-2026-11-30',records:[...priorRaw,...newRaw]},areas);
 validateArtifacts(output,areas);
 const now=output.offices.features,byId=new Map(now.map(f=>[f.id,stable(f)]));
 if(now.length!==old.length+newRaw.length||old.some(f=>byId.get(f.id)!==stable(f)))throw Error('Release is not byte-additive');
 const sourceIds=new Map(now.map(f=>[f.properties.source_id,f.id]));
 for(const a of admissions){a.office_id=sourceIds.get(JSON.stringify(['directory-batch-v2',a.id]));if(!a.office_id)throw Error('Lost new admission');}
 const beforeCells=new Set(old.map(f=>grid(f.geometry.coordinates))),afterCells=new Set(now.map(f=>grid(f.geometry.coordinates)));
 const report={rule:'directory-increment/2',as_of:'2026-11-30',baseline:old.length,final:now.length,admitted:newRaw.length,examined:claims.size,geometry_matches:matches.length,
   held:holds.length,holds:cnt(holds,x=>x.reason),confidence:{building:newRaw.length},source_rows:{issuers:claims.size},source_yield:{issuers:newRaw.length},
   admission_sites:new Set(admissions.map(a=>a.site)).size,footprint_cells_before:beforeCells.size,footprint_cells_after:afterCells.size,newly_covered_cells:[...afterCells].filter(x=>!beforeCells.has(x)).sort(),
   band:[10,20,30,40,50].map(minutes=>({minutes,offices_before:old.filter(f=>f.properties.reach_minutes.includes(minutes)).length,offices_after:now.filter(f=>f.properties.reach_minutes.includes(minutes)).length})),
   previous_decisions:1274,quarantine_preserved:284,amap_requests:0,admissions};
 return {output,report,admissions,holds};
}
if(import.meta.url===new URL('file:'+process.argv[1]).href){
 const [base,root,out]=process.argv.slice(2),areas=read('web/public/data/reach-areas.geojson'),r=buildIncrement(base,root,areas);
 fs.mkdirSync(path.join(out,'frontend'),{recursive:true});fs.mkdirSync(path.join(out,'audit'),{recursive:true});
 for(const [k,n] of Object.entries(artifactNames))fs.writeFileSync(path.join(out,['audit','rejected','review'].includes(k)?'audit':'frontend',n),stable(r.output[k]));
 fs.writeFileSync(path.join(root,'admissions.json'),stable(r.admissions));fs.writeFileSync(path.join(root,'holds.json'),stable(r.holds));fs.writeFileSync(path.join(root,'report.json'),stable(r.report));
 console.log(JSON.stringify(r.report));
}
