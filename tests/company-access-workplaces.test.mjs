import test from 'node:test';
import assert from 'node:assert/strict';
import {locate} from '../scripts/company-access/workplaces/precision.mjs';
import {tierView} from '../web/src/company-access/tiers.js';
test('use the best supported anchor, then fall back only within the same disclosed site',()=>{
 const opts=['campus','address','building'].map(precision=>({precision,ref:precision}));
 const way=new Map([['campus',{way_id:1,name:'campus',coordinates:[121.6,31.1]}]]);
 const pin={longitude:121.6,latitude:31.1,company_name:'anchor'};
 const pins=new Map([['building',pin],['address',pin],['unrelated',pin]]);
 assert.equal(locate(opts,pins,way).precision,'building');
 pins.delete('building');assert.equal(locate(opts,pins,way).precision,'address');
 pins.delete('address');assert.equal(locate(opts,pins,way).precision,'campus');
 assert.equal(locate(opts,pins,new Map()),null);
 assert.throws(()=>locate([{precision:'building',ref:'campus'}],pins,way));
});
test('a campus counts only in its own layer and exact reach; disabling it never changes office totals',()=>{
 const rows=[{id:'factory',tier:'workplace',reach_minutes:[20,30,40,50]},{id:'office',tier:'mapped',reach_minutes:[10,20,30,40,50]}],enabled=new Set(['mapped','workplace']);
 assert.equal(tierView(rows,10,enabled).groups.workplace.length,0);
 assert.equal(tierView(rows,20,enabled).shown.length,2);
 enabled.delete('workplace');const v=tierView(rows,'all',enabled);assert.deepEqual(v.shown.map(x=>x.id),['office']);assert.equal(v.groups.mapped.length,1);
});
