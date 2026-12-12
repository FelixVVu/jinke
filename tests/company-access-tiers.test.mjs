import test from 'node:test';
import assert from 'node:assert/strict';
import {tierInventory,tierView,TierLayers} from '../web/src/company-access/tiers.js';
import {createCompanySearchIndex} from '../web/src/company-access/search.js';
const row=(id,tier,reach_minutes)=>({id,tier,company_name:id,longitude:121.5,latitude:31.2,reach_minutes});
test('history, source aliases and unverified candidate references remain distinct',()=>{
 const original={...row('a','verified',[10,20]),location_confidence:'verified'};
 const base={offices:{features:[{properties:original}]}};
 const mapped={...row('b','mapped',[20]),company_name:'示例软件',aliases:['Example Software']};
 const cand={...row('c','candidate',[10,20]),review_status:'needs_review',kind:'candidate'};
 const rows=tierInventory(base,[mapped],[],['c'],[cand]);
 assert.equal(createCompanySearchIndex(rows)('example-software')[0].company_name,'示例软件');
 assert.equal(tierView(rows,10,new Set(['mapped','candidate'])).shown.length,1);
 assert.deepEqual(tierView(rows,20,new Set(['verified','mapped'])).shown.map(r=>r.id),['a','b']);
 for(const x of [{...cand,review_status:'reject'},{...cand,validation_status:'quarantined'}])assert.throws(()=>tierInventory(base,[],[],['c'],[x]));
 assert.throws(()=>tierInventory(base,[{...mapped,id:'a'}],[],[],[]));
});
test('tier-specific clusters, point clicks, stale leaves and style restoration',async()=>{
 const sources=new Map(),layers=new Map(),handlers=new Map();
 const map={getStyle:()=>({}),getCanvas:()=>({style:{}}),getSource:k=>sources.get(k),getLayer:k=>k==='station-circle'||layers.get(k),
 addSource:(k,s)=>sources.set(k,{...s,setData(data){this.data=data;}}),addLayer:l=>layers.set(l.id,l),setLayoutProperty(){},
 on:(e,l,h)=>{assert.ok(!handlers.has(e+l));handlers.set(e+l,h);}};
 const records=[row('a','verified',[10,20]),row('b','mapped',[20]),row('c','candidate',[10,20])],sel=[];
 const ctrl=new TierLayers(map,r=>sel.push(r)),enabled=new Set(['mapped','candidate']);
 const render=(n,key)=>ctrl.setView(tierView(records,n,enabled),enabled,true,key);
 render(20,'1');assert.equal(sources.get('tier-verified').data.features.length,0);
 assert.deepEqual(sources.get('tier-mapped').data.features.map(f=>f.id),['b']);
 assert.equal(sources.get('tier-candidate').cluster,true);
 await handlers.get('clicktier-candidate-point')({features:[{properties:{id:'c'}}]});assert.equal(sel.at(-1).tier,'candidate');
 let release;sources.get('tier-mapped').getClusterLeaves=()=>new Promise(r=>release=r);
 const pending=handlers.get('clicktier-mapped-cluster')({features:[{properties:{cluster_id:1,point_count:1}}]});
 render(10,'2');release([{properties:{id:'b'}}]);await pending;assert.equal(sel.length,1);
 sources.clear();layers.clear();render(10,'2');assert.equal(sources.get('tier-mapped').data.features.length,0);assert.equal(sources.get('tier-candidate').data.features.length,1);
});
