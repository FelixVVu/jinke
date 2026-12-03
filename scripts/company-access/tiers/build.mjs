// Offline display projection. Never changes a review decision or canonical feature.
import fs from 'node:fs';
import path from 'node:path';
import {distance,sha256,stable} from '../common.mjs';
import {reachMemberships,prepareReachAreas} from '../../../web/src/company-access/model.js';
import {historicalMatch} from '../buildings/release.mjs';
import {aliasTerms} from '../../../web/src/company-access/aliases.js';
import {pointInGeoJson} from '../../../web/src/location-search.js';
import {TARGETED_LEADS} from '../discovery/targeted-leads.mjs';
const [cache,site,ledgers,out]=process.argv.slice(2);
const read=(p,h)=>{const bytes=fs.readFileSync(p);if(h&&sha256(bytes)!==h)throw Error('Edition mismatch '+p);return JSON.parse(bytes)};
const base=read(path.join(site,'company-offices.geojson'),'ac9ed0bfcc3b2403ae26a4d75ba65101fabf886f3056ae9a667c0bf63a4cba08').features.map(f=>f.properties);
const history=[...base,...[['outer-actions-v1/review/review-bundle.json','9facf14c6cd1c73bfbff4415eb4166997d57c66f2d69f277372b81b1681b8636'],['external-pass-20261120-final/audit/review-history.json','9ab670bea697b096c9ab11ddb756535608fd914ab30445fefdc84baf76c6cadc']].flatMap(([f,h])=>read(path.join(ledgers,f),h).batches.flatMap(b=>b.rows.map(i=>({...i.row,longitude:+i.row.longitude_wgs84,latitude:+i.row.latitude_wgs84}))))];
const areas=prepareReachAreas(read('web/public/data/reach-areas.geojson')),pool=[];
const districts=read('data/economy/shanghai-district-boundaries.geojson').features;
const bad=/^\d+号楼|路\d+号?$|总部湾$|创意大院$|国际中心$|国贸大楼$|管理处|寄存处|加油卡|充电站|民防工程|控制中心$|店[)）]?$|^Sales of |停车|宿舍|餐厅|食堂|营业厅|旗舰店|门卫|工地|项目部|生产基地|厂区|公寓|大厦$|广场$|中心大楼|产业园$|软件园|分行|支行|救助站|^(?:regus|shanghai \(aic\))$|\b(factory|parking|restaurant|store|warehouse|shop|bank|hotel)\b/i;
const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}]/gu,'');
function add(row,xy,tier){
 if(!xy?.every(Number.isFinite)||!row.company_name||bad.test(row.company_name))return;
 const [longitude,latitude]=xy,reach_minutes=reachMemberships({longitude,latitude},areas);
 if(!reach_minutes.includes(50))return;
 if(history.some(h=>historicalMatch({name:row.company_name,alias:row.aliases?.[0]},h,distance(xy,[h.longitude,h.latitude])<150)))return;
 const district=districts.filter(f=>pointInGeoJson(xy,f));if(district.length!==1)return;
 pool.push({...row,district:district[0].properties.district,tier,longitude,latitude,reach_minutes,kind:tier==='candidate'?'candidate':'mapped',review_status:tier==='candidate'?'pending':null});
}
const dates=new Map(read(path.join(cache,'dispositions.json'),'066934a4a0b14b5d16901cf5501a85c9a1a72a6069f456bec8276b381aa7117d').filter(x=>x.family==='osm').map(r=>[r.locator,r.stamp]));
for(const [file,hash] of [['nodes','4b57577c7f238c3d9e4a04231b82c892fa41890862977343461aae29a629967e'],['areas','c96ecdd1e7ed6ec055cd2debf68586ebaed46d5ae2bed2a25d0817b049413769']]){
 for(const f of read(path.join(cache,file+'.geojson'),hash).features){
  const p=f.properties,t={...Object.fromEntries([...String(p.other_tags).matchAll(/"([^"]+)"=>"([^"]*)"/g)].map(m=>m.slice(1))),...Object.fromEntries(Object.entries(p).filter(([,v])=>v!=null))};
  const id=p.osm_way_id?'way/'+p.osm_way_id:(file==='nodes'?'node/':'relation/')+p.osm_id,stamp=dates.get(id);
  if(!/^(company|it|research|consulting|engineer|architect|advertising_agency|logistics|publisher)$/.test(t.office)||t.shop||t.amenity||t.barrier||t.industrial||t.landuse==='industrial'||/industrial|factory|warehouse|construction/.test(t.building)||Object.keys(t).some(k=>/^(abandoned|disused|demolished|construction)/.test(k))||Math.max(p.dx||0,p.dy||0)>.002)continue;
  const name=t['name:zh']||p.name, aliases=[t['name:en'],t['name:zh-Hans'],p.name].filter(s=>s&&s!==name);
  add({id:'osm:'+id,company_name:name,aliases,address:[t['addr:street'],t['addr:housenumber']].filter(Boolean).join(''),source_url:'https://www.openstreetmap.org/'+id,provider:'OpenStreetMap',provider_type:t.office,source_date:stamp,license:'ODbL-1.0'},f.geometry.coordinates,stamp>='2023-12-03'&&/公司|事务所|\b(?:inc|ltd|corp)\b/i.test(name)?'mapped':'candidate');
 }
}
for(const r of read(path.join(cache,'overture-window.json'),'ba5e834547ed356f2e3f68f6e8056df1d156e0caa009d456cb66a88876d5bccf')){
 const t=r.taxonomy?.primary,s=r.sources.filter(x=>!x.property);
 if(!['corporate_or_business_office','information_technology_company','software_development','biotechnology_company','engineering_service'].includes(t)||s.length!==1||r.operating_status&&r.operating_status!=='open')continue;
 const v=s[0],rights={Foursquare:'Apache-2.0',AllThePlaces:'CC0-1.0',Microsoft:'CDLA-Permissive-2.0',meta:'CDLA-Permissive-2.0',PinMeTo:'CDLA-Permissive-2.0'};
 if(!v.record_id||rights[v.dataset]!==v.license||r.sources.some(d=>!['CC0-1.0','CDLA-Permissive-2.0','Apache-2.0'].includes(d.license)))continue;
 const name=r.names.primary,ambiguous=/银行|电信|联通|通信营业|中国移动|telecom|unicom|ralph lauren|aldi|奥乐齐|国际中心|联合办公|^CCP Shanghai$/i;
 if(ambiguous.test(name))continue;
 const named=/有限公司|\b(ltd|inc|company|group|office|hq|associates)\b/i.test(name)||v.dataset==='AllThePlaces'||(/^[a-z]/i.test(name)&&name.trim().split(/\s+/).length>=2)||/总部|研发中心/.test(name);
 add({id:'ov:'+r.id,company_name:name,aliases:(r.names.rules||[]).filter(x=>['official','common'].includes(x.variant)).map(x=>x.value),address:r.addresses?.[0]?.freeform||'',source_url:'https://explore.overturemaps.org/?id='+r.id,provider:v.dataset,provider_id:v.record_id,source_date:v.update_time,provider_type:t,license:v.license},r.xy,t==='corporate_or_business_office'&&named&&v.update_time>='2023-12-03'?'mapped':'candidate');
}
const additions=[];
for(const r of pool.sort((a,b)=>Number(b.tier==='mapped')-Number(a.tier==='mapped')||a.id.localeCompare(b.id))){
 const xy=[r.longitude,r.latitude];
 if(additions.some(h=>h.id===r.id||[h.company_name,...h.aliases].some(n=>[r.company_name,...r.aliases].some(m=>norm(n)===norm(m)))&&(distance(xy,[h.longitude,h.latitude])<180||r.address&&norm(r.address)===norm(h.address))))continue;
 additions.push(r);
}
// Reference only rows already authorized for private candidate display; never repackage provider evidence.
const pending=read(path.join(site,'candidate-search.json')),ids=[],existing=[...base,...additions];
for(const c of pending){
 if(!['pending','needs_review'].includes(c.review_status)||c.validation_status==='quarantined'||!c.reach_minutes.includes(50)||bad.test(c.company_name)||!/公司企业/.test(c.provider_type)||/工厂|餐饮|停车|商场|住宅|体育休闲|工业园|医疗保健|购物服务/.test(c.provider_type)||/门岗|[东西南北]门|\d号楼$|厂[)）]?$/.test(c.company_name))continue;
 if(existing.some(h=>historicalMatch({name:c.company_name},h,distance([c.longitude,c.latitude],[h.longitude,h.latitude])<=120)))continue;
 ids.push(c.id);existing.push(c);
}
fs.mkdirSync(out,{recursive:true});const save=(f,v)=>fs.writeFileSync(path.join(out,f),stable(v));
for(const [key,fn] of [['osm',r=>r.provider==='OpenStreetMap'],['overture',r=>r.provider!=='OpenStreetMap']])save(key+'.json',additions.filter(fn));
save('candidate-refs.json',ids);
const tiers={verified:base.filter(r=>r.location_confidence==='verified'),mapped:base.filter(r=>r.location_confidence!=='verified').concat(additions.filter(r=>r.tier==='mapped')),candidate:additions.filter(r=>r.tier==='candidate').concat(pending.filter(c=>ids.includes(c.id)))};
const boxes=read('scripts/company-access/discovery/targeted-regions.json').regions,zh=r=>boxes.some(({bbox_wgs84:[x,y,X,Y]})=>x<=r.longitude&&r.longitude<=X&&y<=r.latitude&&r.latitude<=Y);
const stats=rs=>({count:rs.length,reach:[10,20,30,40,50].map(n=>rs.filter(r=>r.reach_minutes.includes(n)).length),cells:new Set(rs.map(r=>Math.floor(r.longitude*100)+':'+Math.floor(r.latitude*100))).size,zhangjiang_boxes:rs.filter(zh).length,identity_hits:Object.fromEntries(TARGETED_LEADS.filter(r=>['smic','huahong','usi','amd','omnivision'].includes(r.id)).map(l=>[l.id,rs.filter(r=>[r.company_name,...(r.aliases||[]),...aliasTerms(r)].some(name=>l.terms.some(t=>/^[a-z]+$/i.test(t)?new RegExp('\\b'+t+'\\b','i').test(name):name.includes(t)))).length]))});
save('benchmark.json',{before:stats(base),tiers:Object.fromEntries(Object.entries(tiers).map(([k,v])=>[k,stats(v)])),office_union:stats([...tiers.verified,...tiers.mapped]),all:stats(Object.values(tiers).flat()),cached_refs:ids.length});
