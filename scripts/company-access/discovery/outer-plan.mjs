import fs from 'node:fs';
import '../../../web/src/vendor/polygon-clipping.umd.min.js';
import {wgs84ToGcj02} from '../../../web/src/location-search.js';
import {prepareReachAreas} from '../../../web/src/company-access/model.js';
import {sha256,stable} from '../common.mjs';
export const CAMPAIGN='outer-reach-v1',WORKFLOW='Company Access outer reach v1 (manual review only)',STEP='Acquire bounded outer reach v1';
export const policy=Object.freeze({version:CAMPAIGN,page_size:25,max_pages:2,max_requests:48,max_requests_per_execution:12,max_candidates:1200,pacing_ms:1500,retry_ms:3000});
const read=url=>JSON.parse(fs.readFileSync(new URL(url,import.meta.url),'utf8'));
export const guard=read('./outer-baseline.json'),leads=read('./outer-leads.json');
const box=b=>[[[b[0],b[1]],[b[2],b[1]],[b[2],b[3]],[b[0],b[3]],[b[0],b[1]]]];
function envelope(b){
  const pts=[];for(let i=0;i<=16;i++){const x=b[0]+(b[2]-b[0])*i/16,y=b[1]+(b[3]-b[1])*i/16;pts.push([x,b[1]],[x,b[3]],[b[0],y],[b[2],y]);}
  const gcj=pts.map(p=>wgs84ToGcj02(...p)),xs=gcj.map(p=>p[0]),ys=gcj.map(p=>p[1]);
  return [(Math.min(...xs)-.0001).toFixed(6)+','+(Math.max(...ys)+.0001).toFixed(6),(Math.max(...xs)+.0001).toFixed(6)+','+(Math.min(...ys)-.0001).toFixed(6)].join('|');
}
// Density is only a planning hint. All returned POIs undergo exact polygon tests.
export function makeOuterPlan(areas){
 const reach=prepareReachAreas(areas),pc=globalThis.polygonClipping,lower={40:30,50:40};
 const cell=(id,band,bbox,weight)=>{const clip=n=>pc.intersection(box(bbox),reach.get(n).geometry.coordinates);let g=clip(band);if(lower[band])g=pc.difference(g,clip(lower[band]));if(!g.length)throw Error('Empty sampling cell '+id);
   return {id,band,bbox_wgs84:bbox,weight,geometry:{type:'MultiPolygon',coordinates:g},operation:'polygon',parameters:{polygon:envelope(bbox),types:'170000|141100',show_fields:'indoor'}};};
 const hints=read('../../../web/public/data/office-density-display.geojson'),scores={40:new Map(),50:new Map()};
 for(const f of hints.features){const p=f.geometry.coordinates;if(reach.contains(p,30))continue;const band=reach.contains(p,40)?40:reach.contains(p,50)?50:null;if(!band)continue;
   const x=Math.floor(p[0]*100),y=Math.floor(p[1]*100),id=x+':'+y,m=scores[band];const c=m.get(id)||{x,y,id,weight:0};c.weight+=f.properties.w;m.set(id,c);
 }
 const chosen={};for(const n of [40,50]){const remaining=[...scores[n].values()],selected=[];
   // Greedy coverage of separated employment clusters. The first cell is highest-weight;
   // subsequent choices discount cells near an existing selection (including the other band).
   while(selected.length<8&&remaining.length){const prior=[...(chosen[40]||[]),...selected];
    const score=c=>c.weight*(prior.length?Math.min(1,...prior.map(p=>Math.hypot(.86*(p.x-c.x),p.y-c.y)/5)):1);
    remaining.sort((a,b)=>score(b)-score(a)||a.id.localeCompare(b.id));selected.push(remaining.shift());}
   chosen[n]=selected;
 }
 const gaps=guard.gapCells.map(c=>cell('gap:'+c.id,30,c.bbox,c.held)),outer=n=>chosen[n].map(c=>cell(n+':'+c.id,n,[c.x/100,c.y/100,(c.x+1)/100,(c.y+1)/100],c.weight));
 const bands=[outer(40),outer(50),gaps],cells=bands.flat(),names=leads.map(l=>({id:'name:'+l.id,operation:'text',parameters:{keywords:l.name,region:'上海市',city_limit:'true',show_fields:'indoor'}}));
 const streams=[];for(let i=0;i<Math.max(...bands.map(b=>b.length),names.length);i++)for(const group of [...bands,names])if(group[i])streams.push(group[i]);
 const queries=[1,2].flatMap(page=>streams.map(s=>{const parameters={...s.parameters,page_size:'25',page_num:String(page)};return {id:sha256(stable({operation:s.operation,parameters})),cell_id:s.id,page,operation:s.operation,parameters};}));
 const plan={campaign:CAMPAIGN,policy,reach_sha256:sha256(stable(areas)),baseline_sha256:sha256(stable(guard)),sources_sha256:sha256(stable(leads)),eligible_outer_hint_cells:{40:scores[40].size,50:scores[50].size},cells,queries};
 return {...plan,plan_sha256:sha256(stable(plan))};
}
