import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {classifyLocation} from '../scripts/company-access/classify.mjs';
import {consensus,footprintIndex,historicalMatch} from '../scripts/company-access/buildings/release.mjs';
import {matchCivic} from '../scripts/company-access/buildings/anchor.mjs';
import {distance} from '../scripts/company-access/common.mjs';
import {prepareReachAreas} from '../web/src/company-access/model.js';
const reach=prepareReachAreas(JSON.parse(readFileSync('web/public/data/reach-areas.geojson')));
const f=(name='测试办公大厦',id='123')=>({properties:{name,osm_way_id:id,building:'office',other_tags:'"addr:street"=>"迎新路","addr:housenumber"=>"15"'},geometry:{type:'Point',coordinates:[121.594,31.211]}});
test('municipal professional listing requires the same building AND an independent street number',()=>{
 const a=f(),map=new Map([[a.properties.name,[a]]]),c={name:'样例会计师事务所',address:'上海市浦东新区迎新路15号测试办公大厦12层'};
 assert.equal(matchCivic(c,map,[],distance,{}).id,'way/123');
 assert.equal(matchCivic({...c,address:c.address.replace('15号','25号')},map,[],distance,{}).reason,'no_independent_street_building_anchor');
 assert.equal(matchCivic({...c,address:c.address.replace('12层','')},map,[],distance,{}).reason,'city_directory_missing_unit_or_identity');
 assert.equal(matchCivic(c,new Map([[a.properties.name,[a,f(a.properties.name,'987')]]]),[],distance,{}).reason,'no_unique_named_footprint');
});
test('building coverage uses reach polygons and refuses duplicate objects; commercial landmarks are leads',()=>{
 const a=f(),b=f('商厦','11'),c=f('远方','12');b.properties.building='commercial';c.geometry.coordinates=[0,0];
 const entries=footprintIndex({features:[a,b,c]},reach);assert.deepEqual(entries.map(i=>i.kind).sort(),['commercial_use_unverified','office_building']);assert.ok(entries.every(i=>[10,20,30,40,50].includes(i.min)));
 assert.throws(()=>footprintIndex({features:[a,a]},reach),/Duplicate/);
});
test('existing names and reviewed brand aliases veto admission; co-location alone does not merge tenants',()=>{
 assert.ok(historicalMatch({name:'思爱普有限公司'},{company_name:'思爱普有限公司'}));
 assert.ok(historicalMatch({name:'SAP'},{company_name:'思爱普有限公司',amap_poi_id:'B0FFG951GY'}));
 assert.ok(historicalMatch({name:'特必思软件贸易(上海)有限公司',alias:'Tebis Software Trading (Shanghai) Co., Ltd.'},{company_name:'Tebis中国总部'},true));
 assert.equal(historicalMatch({name:'睿远基金管理有限公司'},{company_name:'国金基金管理有限公司'},true),null);
});
test('building consensus refuses scattered, single-identity or out-of-reach points',()=>{
 const make=(id,x=121.586,y=31.211)=>({amap_poi_id:id,longitude_gcj02:x,latitude_gcj02:y});
 assert.ok(consensus([make('a'),make('b'),make('c')],reach));assert.equal(consensus([make('a'),make('a'),make('a')],reach),null);
 assert.equal(consensus([make('a'),make('b'),make('c',121.57)],reach),null);
 assert.equal(consensus([make('a',119),make('b',119),make('c',119)],reach),null);
});
test('government professional directory supports mapped confidence, never physical verification',()=>{
 const a={source_namespace:'building-evidence-v1',source_type:'government',verified_at:'2026-11-28T00:00:00Z',source_evidence:{kind:'office_building',reviewed:true}};
 assert.equal(classifyLocation(a).location_confidence,'building');a.source_evidence.reviewed=false;assert.equal(classifyLocation(a).location_confidence,'approximate');
});
