import test from 'node:test';import assert from 'node:assert/strict';
import {industryLabel,reachOverview} from '../web/src/company-access/overview.js';
test('reach comparisons include only offices in office totals; unknown industries and unnamed sites stay unknown',()=>{
 const rows=[{tier:'verified',reach_minutes:[10,20,30,40,50],building_name:'One',sector:'Research'},{tier:'mapped',reach_minutes:[20,30,40,50],company_name:'Example Legal',hub_id:'cluster'},...['workplace','candidate'].map(tier=>({tier,reach_minutes:[20,30,40,50]}))];
 const r=reachOverview(rows,20,[{properties:{hub_id:'cluster',hub_name:'Unnamed cluster',hub_kind:'spatial_cluster'}}]);
 assert.deepEqual(r.current,{minutes:20,offices:2,workplaces:1,candidates:1});assert.equal(r.delta,1);assert.equal(r.unclassified,1);assert.deepEqual(r.buildings,[['One',1]]);assert.deepEqual(r.industries,[['Research',1]]);
 assert.equal(reachOverview(rows,'all').current.minutes,50);
 assert.equal(industryLabel({source_url:'https://credit.lawyers.org.cn/lawFirm-list.jsp?page=3'}),'Legal services');
 assert.equal(industryLabel({source_url:'https://elsewhere.invalid/lawFirm-list.jsp',company_name:'Law'}),null);
});
