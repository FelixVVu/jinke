import {relationshipSearchTerms} from './identity-audit.js';
import {aliasTerms,normalizeSearch,reviewedAliases} from './aliases.js';

export const matchLabels={name:'公司名称 / 别名匹配',related:'关联实体匹配',address:'地址 / 地区匹配',other:'其他字段匹配'};
export function buildSearch(records,recordFor=r=>r,metadata=reviewedAliases){
  const terms=values=>values.filter(Boolean).map(normalizeSearch);
  const entries=records.map(record=>{
    const r=recordFor(record);
    return {record,name:terms([r.company_name,...(r.aliases||[]),...aliasTerms(r,metadata)]),related:terms(relationshipSearchTerms(r)),address:terms([r.address,r.district,r.building_name,r.building_name_if_available]),other:terms([r.sector,r.amap_poi_id])};
  });
  return query=>{
    const q=normalizeSearch(query);
    if(!q)return entries.map(({record})=>({record}));
    const result=[];
    for(const e of entries){
      for(const [i,kind] of ['name','related','address','other'].entries()){
        if(!e[kind].some(t=>t.includes(q)))continue;
        result.push({record:e.record,kind,rank:i*2+(e[kind].includes(q)?0:1)});break;
      }
    }
    return result.sort((a,b)=>a.rank-b.rank);
  };
}
export function createCompanySearchIndex(records,recordFor,metadata){
  const search=buildSearch(records,recordFor,metadata);
  return query=>search(query).map(hit=>hit.record);
}
export const createReviewSearchIndex=items=>createCompanySearchIndex(items,item=>item.row);
