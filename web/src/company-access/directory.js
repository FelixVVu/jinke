import {prepareReachAreas,reachMemberships} from './model.js';

// AMD's published Shanghai locations. The listing supplies addresses, not coordinates.
const amd={company_name:'AMD（超威半导体）',aliases:['AMD','Advanced Micro Devices','超威半导体'],district:'浦东新区',provider:'AMD 官网',source_url:'https://www.amd.com/en/corporate/locations.html',source_date:'2026-12-04'};
export function companyDirectory(rows,history,areas){
  const extra=[
    ['boyun','上海市浦东新区博云路2号浦软大厦601室'],
    ['zhangdong','上海市浦东新区张东路1387号'],
    ['huanke','上海市浦东新区环科路669号'],
  ].map(([key,address])=>({...amd,id:'amd-'+key,address,kind:'address',provider_type:'官网列址 · 尚无可靠坐标'}));
  // Use only named, same-doorplate WGS84 records from the existing inventory.
  // A split or missing address stays searchable without a pin.
  const anchors=rows.filter(r=>r.tier!=='candidate'&&r.address?.includes('博云路2号浦软大厦'));
  const distance=(a,b)=>Math.hypot((a.longitude-b.longitude)*95200,(a.latitude-b.latitude)*111200);
  if(anchors.length>=2 && anchors.every(a=>anchors.every(b=>distance(a,b)<80))){
    const cost=a=>anchors.reduce((s,b)=>s+distance(a,b),0);
    const anchor=anchors.slice().sort((a,b)=>cost(a)-cost(b)||a.id.localeCompare(b.id))[0];
    const p=extra[0];Object.assign(p,{longitude:anchor.longitude,latitude:anchor.latitude});
    p.reach_minutes=reachMemberships(p,prepareReachAreas(areas));
    if(p.reach_minutes.length)Object.assign(p,{tier:'mapped',kind:'office',provider_type:'官网办公地址 · 门牌级定位'});
  }
  const mapRows=[...rows,...extra.filter(r=>r.tier)];
  // Prefer the map projection only for the same stable ID. A search result is not admission.
  const index=new Map([...history,...mapRows,...extra].map(r=>[r.id,r]));
  return {mapRows,records:[...index.values()]};
}
