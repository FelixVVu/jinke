// Offline only. Consume the freshly reproduced, sealed private batch; no publishing.
import fs from 'node:fs';
import path from 'node:path';
import {ingest,artifactNames,validateArtifacts} from '../ingest.mjs';
import {sha256,stable} from '../common.mjs';
import {prepareReachAreas,reachMemberships} from '../../../web/src/company-access/model.js';
const [base,out]=process.argv.slice(2);
const sealed=(file,hash)=>{
  const bytes=fs.readFileSync(path.join(base,file));
  if(sha256(bytes)!==hash)throw Error('Baseline mismatch: '+file);
  return JSON.parse(bytes);
};
const old=sealed('frontend/company-offices.geojson','d3b7eef3b14e115bbda069e12405d334fe7960f9c5c1783ade7f007ac0da7f23').features;
const audit=sealed('audit/company-ingestion-audit.json','557336df0b83efcfa8cc3568b3de97096be341ec803ef8432c1eb024326831a0');
const rejected=sealed('audit/company-rejected-records.json','1b8b4c0b6f6ad1d32565952720bc004eeb1f188f62045e4d5525ae2af8c78432');
const rows=JSON.parse(fs.readFileSync(0));
const expected=JSON.parse(fs.readFileSync(new URL('./premises-release-seal.json',import.meta.url)));
if(sha256(stable(rows))!==expected.checked_sha256)throw Error('Unsealed private batch');
const area=JSON.parse(fs.readFileSync('web/public/data/reach-areas.geojson')),reach=prepareReachAreas(area);
const added=[],holds=[];
for(const r of rows){
  if(r.reason!=='staged_mapped_office')continue;
  const {precision,xy,anchors,district}=r.anchor;
  if(!['building','address'].includes(precision)||!anchors.length)throw Error('Not an eligible premises');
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
  added.push({source_namespace:'premises-register-v1',source_record_id:sha256(stable([r.url,r.locator,r.name])),company_name:r.name,address:r.address,
    building_name:precision==='building'?r.anchor.name:null,district,longitude,latitude,coordinate_system:'WGS84',industry_code:null,sector:null,
    source_type:'government',source_url:r.url,collected_at:'2026-12-03T00:00:00Z',verified_at:null,source_evidence:{reviewed:true,
    kind:precision==='address'?'operating_address':'office_building',description:stable({row:r.locator,sha256:r.digest,register_anchors:anchors,precision})}});
}
const records=audit.accepted.flatMap(a=>a.sources.map(s=>s.raw_record)).concat(rejected.records.map(r=>r.raw_record),added);
const dataset=ingest({schema_version:1,dataset_kind:'candidate',dataset_version:'premises-register-v1',records},area);
validateArtifacts(dataset,area);
const now=dataset.offices.features,byId=new Map(now.map(f=>[f.id,stable(f)]));
if(old.length!==676||old.some(f=>byId.get(f.id)!==stable(f))||now.length!==676+added.length)throw Error('Non-additive delta');
const cells=fs=>new Set(fs.map(({geometry:{coordinates:[x,y]}})=>Math.floor(x*100)+':'+Math.floor(y*100)));
const report={before:old.length,after:now.length,added:added.length,holds,bands:[10,20,30,40,50].map(minutes=>[minutes,...[old,now].map(ff=>ff.filter(f=>f.properties.reach_minutes.includes(minutes)).length)]),
  cells_before:cells(old).size,cells_after:cells(now).size,inventory_sha256:dataset.metadata.inventory_sha256};
for(const [k,n] of Object.entries(artifactNames)){
  const dir=path.join(out,['audit','rejected','review'].includes(k)?'audit':'frontend');
  fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,n),stable(dataset[k]));
}
fs.writeFileSync(path.join(out,'report.json'),stable(report));console.log(stable(report));
