// Offline only. Consume the freshly reproduced, sealed private batch; no publishing.
import fs from 'node:fs';
import path from 'node:path';
import {ingest,artifactNames,validateArtifacts} from '../../ingest.mjs';
import {sha256,stable} from '../../common.mjs';
import {prepareReachAreas,reachMemberships} from '../../../../web/src/company-access/model.js';
import {execFileSync} from 'node:child_process';
import {historicalMatch} from '../../buildings/release.mjs';
import {distance} from '../../common.mjs';
import {pointInGeoJson} from '../../../../web/src/location-search.js';
const [base,out,screen,ledgers]=process.argv.slice(2);
const districts=JSON.parse(fs.readFileSync('data/economy/shanghai-district-boundaries.geojson')).features;
const sealed=(file,hash)=>{
  const bytes=fs.readFileSync(path.join(base,file));
  if(sha256(bytes)!==hash)throw Error('Baseline mismatch: '+file);
  return JSON.parse(bytes);
};
const old=sealed('frontend/company-offices.geojson','87fd150f22b415a5a23baccc1746e8180e5e27d6a0041b3ae3d8dd48b99ea294').features;
const audit=sealed('audit/company-ingestion-audit.json','5554b5bb109f45e1f13c2e81a0bbf4c02ccb8a040ec237acdcb7496d85a6e424');
const rejected=sealed('audit/company-rejected-records.json','1b8b4c0b6f6ad1d32565952720bc004eeb1f188f62045e4d5525ae2af8c78432');
if(sha256(fs.readFileSync(screen))!=='7de61b27a7ab2d863f2e5b2b6e1378bca08cea46890ce37809e08f6bb53148a8')throw Error('Wrong screened edition');
if(!ledgers)throw Error('Historical ledgers required');
const rows=JSON.parse(execFileSync(process.execPath,['scripts/company-access/bulk/check.mjs',screen,ledgers]));
const area=JSON.parse(fs.readFileSync('web/public/data/reach-areas.geojson')),reach=prepareReachAreas(area);
const added=[],holds=[];
for(const r of rows){
  if(r.reason!=='staged_mapped_office')continue;
  const {xy}=r.anchor;
  if(r.family!=='osm'||r.anchor.site!==r.locator||r.anchor.precision!=='mapped')throw Error('Wrong mapped edition');
  const region=districts.filter(f=>pointInGeoJson(xy,f));
  if(region.length!==1)throw Error('Ambiguous district');
  const district=region[0].properties.district;
  if(old.some(f=>historicalMatch(r,f.properties,distance(xy,f.geometry.coordinates)<=160))){holds.push({locator:r.locator,reason:'prior_office'});continue;}
  const [longitude,latitude]=xy;
  const tiers=reachMemberships({longitude,latitude},reach);
  if(!tiers.includes(50)||stable(tiers)!==stable(r.reach))throw Error('Reach mismatch');
  // Conservative buffer: a 35m address uncertainty disk must not touch any ring, including holes.
  const nearBoundary=area.features.some(({geometry:g})=>(g.type==='Polygon'?[g.coordinates]:g.coordinates).some(poly=>poly.some(ring=>ring.slice(1).some((b,i)=>{
    const a=ring[i],sx=111000*Math.cos(latitude*Math.PI/180);
    const ax=(a[0]-longitude)*sx, ay=(a[1]-latitude)*110800,dx=(b[0]-a[0])*sx,dy=(b[1]-a[1])*110800;
    const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1)));
    return Math.hypot(ax+t*dx,ay+t*dy)<=35;
  }))));
  if(nearBoundary){holds.push({locator:r.locator,reason:'reach_boundary_uncertainty'});continue;}
  added.push({source_namespace:'corporate-bulk-map-v1',source_record_id:r.locator,company_name:r.name,address:r.address,
    building_name:null,district,longitude,latitude,coordinate_system:'WGS84',industry_code:null,sector:null,
    source_type:'osm',source_url:r.source_url,collected_at:'2026-12-03T00:00:00Z',verified_at:null,source_evidence:{reviewed:true,
    kind:'map_poi',description:stable({feature:r.locator,edition_sha256:r.digest,office_tag:r.type,feature_edit:r.stamp,precision:'mapped',license:'ODbL-1.0'})}});
}
const records=audit.accepted.flatMap(a=>a.sources.map(s=>s.raw_record)).concat(rejected.records.map(r=>r.raw_record),added);
const dataset=ingest({schema_version:1,dataset_kind:'candidate',dataset_version:'corporate-sources-v1',records},area);
validateArtifacts(dataset,area);
const now=dataset.offices.features,byId=new Map(now.map(f=>[f.id,stable(f)]));
if(old.length!==678||old.some(f=>byId.get(f.id)!==stable(f))||now.length!==678+added.length)throw Error('Non-additive delta');
const cells=fs=>new Set(fs.map(({geometry:{coordinates:[x,y]}})=>Math.floor(x*100)+':'+Math.floor(y*100)));
const report={before:old.length,after:now.length,added:added.length,holds,bands:[10,20,30,40,50].map(minutes=>[minutes,...[old,now].map(ff=>ff.filter(f=>f.properties.reach_minutes.includes(minutes)).length)]),
  cells_before:cells(old).size,cells_after:cells(now).size,inventory_sha256:dataset.metadata.inventory_sha256};
for(const [k,n] of Object.entries(artifactNames)){
  const dir=path.join(out,['audit','rejected','review'].includes(k)?'audit':'frontend');
  fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,n),stable(dataset[k]));
}
fs.writeFileSync(path.join(out,'report.json'),stable(report));console.log(stable(report));
