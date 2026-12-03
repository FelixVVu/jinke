// Overlay only the four approved outputs; offer the ODbL component separately.
import fs from 'node:fs';
import path from 'node:path';
import {sha256} from '../../common.mjs';
import {artifactNames,validateArtifacts} from '../../ingest.mjs';
const [release,dist]=process.argv.slice(2), target=path.join(dist,'data/company-access-review');
const read=p=>JSON.parse(fs.readFileSync(p)), seal=read(new URL('./benchmark.json',import.meta.url)).release;
const current=fs.readFileSync(path.join(target,artifactNames.offices));
if(sha256(current)!=='87fd150f22b415a5a23baccc1746e8180e5e27d6a0041b3ae3d8dd48b99ea294')throw Error('Unexpected live baseline');
const out={},files={};
for(const [k,n] of Object.entries(artifactNames)){
 files[k]=path.join(release,['audit','review','rejected'].includes(k)?'audit':'frontend',n);out[k]=read(files[k]);
}
validateArtifacts(out,read('web/public/data/reach-areas.geojson'));
if(out.metadata.inventory_sha256!==seal.inventory_sha256)throw Error('Unsealed release');
for(const k of ['offices','summary','hubs','metadata'])fs.copyFileSync(files[k],path.join(target,artifactNames[k]));
const old=new Set(JSON.parse(current).features.map(f=>f.id)), features=out.offices.features.filter(f=>!old.has(f.id));
if(features.length!==1||features.some(f=>f.properties.source_type!=='osm'))throw Error('Unexpected OSM component');
fs.writeFileSync(path.join(target,'osm-corporate.geojson'),JSON.stringify({type:'FeatureCollection',license:'ODbL-1.0',attribution:'© OpenStreetMap contributors',features}));
const html=path.join(dist,'company-buildings.html'), prev=fs.readFileSync(html,'utf8'), marker='<section><h2>最新：678 家办公室</h2>';
if(!prev.includes(marker))throw Error('Unknown Review layout');
fs.writeFileSync(html,prev.replace(marker,'<section><h2>已识别 679 家办公室</h2><p>本期新增杨浦区 1 处地图标注办公室（30–40 分钟），覆盖网格由 67 增至 68。张江本期无新增；未将实验室、品牌或园区名单直接计作办公室。</p><p><a href="data/company-access-review/osm-corporate.geojson">下载本期 OSM 数据</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors · ODbL</a></p></section><section><h2>上期：678 家办公室</h2>'));
