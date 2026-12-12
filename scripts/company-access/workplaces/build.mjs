// Offline review projection. The old ledger, candidate map and office analytics are read-only.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {locate} from './precision.mjs';
import {assertions,sameSite} from './assertions.mjs';
import {prepareReachAreas,reachMemberships} from '../../../web/src/company-access/model.js';
import {normalizeSearch} from '../../../web/src/company-access/aliases.js';
const hash=x=>createHash('sha256').update(x).digest('hex');
const read=f=>JSON.parse(fs.readFileSync(f));
export function buildWorkplaces(dist,auditDir){
 const dir=path.join(dist,'data/company-access-review'),file=n=>path.join(dir,n);
 const ledger=fs.readFileSync(file('review-bundle.json'));
 if(hash(ledger)!=='1026a747961c7daace8343907276c2efc174fe4e2a06a21fd59dae7f3ff04a85')throw Error('Historical evidence changed; reconcile before applying bindings');
 const history=JSON.parse(ledger).batches.flatMap(b=>b.rows).filter(r=>r.validation_status==='quarantined');
 const witnesses=new Map(history.map(r=>[r.row.amap_poi_id,r]));
 const candidates=read(file('candidate-search.json')),approved=read(file('company-offices.geojson')).features.map(f=>f.properties);
 const officeRows=[...approved,...['osm','overture'].flatMap(k=>read(file('tiers/'+k+'.json')).filter(r=>r.tier==='mapped'))];
 const pins=new Map([...candidates,...officeRows].map(r=>[r.id,r]));
 const osm=read(new URL('./osm-anchors.json',import.meta.url));
 const byWay=new Map(osm.map(r=>['osm:'+r.way_id,r]));
 const zones=prepareReachAreas(read(path.join(dist,'data/reach-areas.geojson')));
 const records=[],used=new Set(),audit=new Map(history.map(r=>[r.row.amap_poi_id,{status:'held',reason:r.investigation.stop.blocker}]));
 for(const [poi,indices,address,facility,precision,ref,entity,aliases=[]] of assertions){
   const d=witnesses.get(poi);if(!d?.locked||d.row.review_status!=='accept')throw Error('Missing frozen dossier '+poi);
   const name=entity||d.row.company_name,choices=[{precision,ref:ref||'candidate:'+poi}];
   // Only interchangeable anchors for this disclosed site. Never fall back to the old
   // intersection where the official site differs. A neighbouring tower is address-level only.
   const fallback={
     B0LA7UOCSL:[['address','candidate:B00150CD68'],['campus','osm:1286524234']],
     B0FFFV60W5:[['campus','candidate:B0FFFV60W5']],
     B0LGYH4ROD:[['campus','candidate:B0LGYH4ROD']],
     B0FFJAP0GP:[['campus','candidate:B0FFJAP0GP']],
     B0L2B5JOLL:[['campus','candidate:B0L2B5JOLL']],
     B0KDG4FIVE:[['campus','candidate:B0L2B5JOLL']],
     B0MBN6RWR5:[['campus','office-0c821d28a281ba07eebd64ef']],
   };
   for(const [level,id] of fallback[poi]||[])choices.push({precision:level,ref:id});
   const point=locate(choices,pins,byWay);
   if(!point){audit.set(poi,{status:'held',reason:'no_supported_site_anchor'});continue;}
   const {longitude,latitude}=point;
   const evidence=indices.map(i=>d.investigation.sources[i]);
   if(evidence.some(s=>!s?.fact||!/^https?:\/\//.test(s.url)))throw Error('Missing source '+poi);
   const key=normalizeSearch(name)+'|'+normalizeSearch(address);
   if(used.has(key))throw Error('Duplicate workplace');used.add(key);
   const names=[name,...aliases,d.row.company_name].map(normalizeSearch);
   if(officeRows.some(o=>[o.company_name,...(o.aliases||[])].some(n=>names.includes(normalizeSearch(n)))&&Math.hypot((o.longitude-longitude)*95000,(o.latitude-latitude)*111000)<350)){
     audit.set(poi,{status:'already_represented'});continue;
   }
   const id='workplace-'+hash(key).slice(0,18),reach_minutes=reachMemberships({longitude,latitude},zones);
   if(!reach_minutes.length){audit.set(poi,{status:'outside_reach'});continue;}
   const sources=evidence.map(s=>({title:s.title,url:s.url}));
   if(poi==='B0FFFPU5KX')sources.unshift({title:'上海华力总部与Fab 6',url:'https://www.hlmc.cn/contact'});
   records.push({id,kind:'workplace',tier:'workplace',company_name:name,aliases,address,district:'浦东新区',longitude,latitude,reach_minutes,facility_type:facility,location_precision:point.precision,source_url:sources[0].url,sources,provider:'公开经营场所证据',anchor_source:point.anchor_source,anchor_id:point.ref,anchor_label:point.anchor_label,provider_type:facility});
   // In particular the old Huali Gaosi Road POI is NOT evidence of an office there.
   const prev=audit.get(poi);audit.set(poi,{status:'separate_supported_site',sites:[...(prev.sites||[]),id],original_point_unchanged:true});
 }
 for(const [poi,peer] of Object.entries(sameSite))if(audit.get(peer)?.sites)audit.set(poi,{status:'same_site_no_extra_count',site:audit.get(peer).sites[0]});
 fs.writeFileSync(file('tiers/workplaces.json'),JSON.stringify(records));
 fs.copyFileSync(new URL('./osm-anchors.json',import.meta.url),file('tiers/workplace-osm-anchors.json'));
 fs.mkdirSync(auditDir,{recursive:true});fs.writeFileSync(path.join(auditDir,'workplace-assessment.json'),JSON.stringify(Object.fromEntries(audit),null,2));
 const bands=[10,20,30,40,50].map(n=>records.filter(r=>r.reach_minutes.includes(n)).length);
 console.log(JSON.stringify({examined:audit.size,workplaces:records.length,bands,dispositions:Object.fromEntries([...new Set([...audit.values()].map(r=>r.status))].map(k=>[k,[...audit.values()].filter(r=>r.status===k).length]))}));
 return records;
}
