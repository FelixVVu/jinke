import {labels} from './tiers.js';
import {industryLabel} from './overview.js';
import {buildSearch,matchLabels,createCompanySearchIndex} from './search.js';
import {candidateStatusLabel} from './candidate-search.js';
export const searchOffices=(offices,query)=>createCompanySearchIndex(offices)(query);
const safeLink=value=>{try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)?u.href:null;}catch{return null;}};
const precision={building:'楼栋级 · Building',address:'经营门牌级 · Street address',campus:'园区代表点 · Campus'};
const typeTitle={verified:'Verified office',mapped:'Mapped office',candidate:'Unverified candidate',workplace:'Supported workplace'};
const pageSize=35;
export class CompanyDrawer {
  constructor({root,onHighlight=()=>{},onCandidate=()=>{},onClose=()=>{}}){
    Object.assign(this,{onHighlight,onCandidate,onClose,offices:[],inventory:[],candidates:[]});
    const doc=root.ownerDocument;
    this.element=doc.createElement('aside');this.element.className='company-drawer';this.element.hidden=true;
    this.element.setAttribute('role','dialog');this.element.setAttribute('aria-labelledby','companyDrawerHeading');
    this.element.innerHTML=`<header><div><p class="company-drawer-eyebrow">COMPANY ACCESS</p><h2 id="companyDrawerHeading"></h2></div><button type="button" aria-label="Close company details" class="company-drawer-close">×</button></header><div class="company-drawer-search"><label for="companyDrawerSearch">Search the full directory</label><input id="companyDrawerSearch" type="search" placeholder="Company or address · 公司名称或地址" autocomplete="off" enterkeyhint="search"><p class="company-drawer-count" role="status" aria-live="polite"></p></div><div class="company-drawer-list"></div><footer>Search includes locations beyond the selected reach. Candidates are not offices.</footer>`;
    root.append(this.element);
    this.heading=this.element.querySelector('h2');this.input=this.element.querySelector('input');this.list=this.element.querySelector('.company-drawer-list');this.count=this.element.querySelector('.company-drawer-count');this.dismiss=this.element.querySelector('button');
    this.dismiss.addEventListener('click',()=>this.close());
    this.input.addEventListener('input',()=>{this.cap=pageSize;this.list.scrollTop=0;this.render();});
    this.element.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();this.close();}});
  }
  setInventory(offices,candidates){this.inventory=offices;this.candidates=candidates;this.search=buildSearch([...offices,...candidates]);}
  open(selection){
    if(this.element.hidden)this.previousFocus=this.element.ownerDocument.activeElement;
    this.browse=selection.kind==='inventory';this.cluster=selection.kind==='cluster';this.activeTier=selection.tier;this.cap=pageSize;
    this.element.querySelector('label').textContent=this.cluster?'Find a company in this cluster':'Search the full directory';
    this.offices=['cluster','inventory'].includes(selection.kind)?selection.offices:[selection];
    this.selected=selection.kind==='cluster'?null:selection.id;
    this.heading.textContent=this.browse?'Company directory':selection.kind==='cluster'?this.offices.length+' locations in this cluster':'Location details';
    this.clusterSearch=this.cluster?buildSearch(this.offices):null;
    this.input.value='';this.element.hidden=false;this.render();this.list.scrollTop=0;
    (this.browse?this.input:this.dismiss).focus({preventScroll:true});
  }
  render(){
    const query=this.input.value.trim(), searching=query||this.browse;
    const hits=searching?(this.clusterSearch||this.search||buildSearch(this.offices))(query):this.offices.map(record=>({record}));
    // Within the same kind of match, lead with persistent supported locations.
    if(searching)hits.sort((a,b)=>(a.rank??0)-(b.rank??0)||Number(!a.record.tier||a.record.tier==='candidate')-Number(!b.record.tier||b.record.tier==='candidate'));
    const doc=this.element.ownerDocument;
    const text=(parent,tag,value,cls)=>{const el=doc.createElement(tag);el.textContent=value;if(cls)el.className=cls;parent.append(el);return el;};
    const names=hits.filter(h=>h.kind==='name').length;
    this.count.textContent=(searching?(this.cluster?'This cluster · ':'Full directory · '):'')+hits.length+' '+(hits.length===1?'location':'locations')+(query?' · '+names+(names===1?' name match':' name matches'):'');
    this.list.replaceChildren();
    if(!hits.length)text(this.list,'p','No matches. Try the Chinese name, an English alias, or a street address.','company-drawer-empty');
    for(const {record:r,kind} of hits.slice(0,this.cap)){
      const card=doc.createElement('button');card.type='button';card.className='company-office-card';card.dataset.companyId=r.id;card.dataset.match=kind||'';card.dataset.tier=r.tier||r.kind||'mapped';card.setAttribute('aria-pressed',String(this.selected===r.id));
      const candidate=r.kind==='candidate',t=r.tier||(candidate?'candidate':null);
      text(card,'strong',r.company_name,'company-office-name');
      text(card,'span',r.address||'Street address not supplied','company-office-address');
      const badge=t?typeTitle[t]+' · '+labels[t]:r.kind==='address'?'官网列址 · 未上图':'Identified office';
      text(card,'span',badge+(candidate?' · '+candidateStatusLabel(r):''),'company-review-badge');
      const reach=r.reach_minutes||[],n=this.limit==='all'?50:Number(this.limit);
      const meta=[r.district,reach.length?(reach.includes(n)?'From '+reach[0]+' min':'Outside selected reach · from '+reach[0]+' min'):null,r.building_name,industryLabel(r)];
      if(r.kind==='workplace')meta.push(r.facility_type,precision[r.location_precision]);
      text(card,'span',meta.filter(Boolean).join(' · '),'company-office-meta');
      if(kind)text(card,'span',matchLabels[kind],'company-match-label');
      if(r.kind==='address'){card.setAttribute('aria-label',r.company_name+' · Published address only');}
      card.addEventListener('click',()=>{this.selected=r.id;this.list.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed','false');card.setAttribute('aria-pressed','true');candidate?this.onCandidate(r):this.onHighlight(r.id,r);});
      this.list.append(card);
      const href=safeLink(r.source_url);
      if(href&&!searching&&this.offices.length===1){const src=text(this.list,'a','Location source ↗','company-review-link');src.href=href;src.target='_blank';src.rel='noopener';}
    }
    if(hits.length>this.cap){const more=text(this.list,'button','Show '+Math.min(pageSize,hits.length-this.cap)+' more','company-more');more.type='button';more.onclick=()=>{const start=this.cap;this.cap+=pageSize;this.render();this.list.querySelectorAll('.company-office-card')[start]?.focus({preventScroll:true});};}
  }
  mapOffset(){
    if(this.element.hidden)return [0,0];
    const map=this.element.parentElement.getBoundingClientRect(),drawer=this.element.getBoundingClientRect();
    return drawer.width>=map.width-2?[0,-(map.bottom-drawer.top)/2]:[-(map.right-drawer.left)/2,0];
  }
  sync(limit,visible){const changed=this.limit!==limit;this.limit=limit;if(this.element.hidden)return;if(this.tierMode&&!this.cluster&&(this.browse||this.input.value.trim())){if(changed)this.render();}else if(changed||!visible)this.close();}
  close(){if(this.element.hidden)return;this.element.hidden=true;this.onClose();if(this.previousFocus?.isConnected)this.previousFocus.focus({preventScroll:true});}
}
