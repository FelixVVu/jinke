// Overlay only a validated private release onto the reconstructed v27 Review package.
import fs from 'node:fs';
import path from 'node:path';
import {artifactNames,validateArtifacts} from '../ingest.mjs';
import {sha256} from '../common.mjs';
const [root,dist]=process.argv.slice(2),target=path.join(dist,'data/company-access-review');
const read=p=>JSON.parse(fs.readFileSync(p));
if(sha256(fs.readFileSync(path.join(target,artifactNames.offices)))!=='d3b7eef3b14e115bbda069e12405d334fe7960f9c5c1783ade7f007ac0da7f23')throw Error('Wrong Review baseline');
const files={},output={};
for(const [k,n] of Object.entries(artifactNames)){
  files[k]=path.join(root,['audit','review','rejected'].includes(k)?'audit':'frontend',n);
  output[k]=read(files[k]);
}
validateArtifacts(output,read('web/public/data/reach-areas.geojson'));
if(output.metadata.inventory_sha256!=='b98a54e6fc7392c6f2d04c73b1898c46c7610500e65675f36c51d42d5fa9b9d3')throw Error('Wrong canonical inventory');
for(const k of ['offices','summary','hubs','metadata'])fs.copyFileSync(files[k],path.join(target,artifactNames[k]));
// Keep the historical observatory evidence, denominators and decisions intact and label its edition.
const f=path.join(dist,'company-buildings.html'),html=fs.readFileSync(f,'utf8');
if(!html.includes('<main id="main"'))throw Error('Unknown observatory layout');
fs.writeFileSync(f,html.replace('<main id="main"','<section><h2>最新：678 家办公室</h2><p>地址名录新增 2 家，两处均有独立办公地址佐证；定位精度为门牌级。新增均在 30–40 分钟圈，未覆盖新网格。</p></section><h2>上期楼宇批次（截至 676 家）</h2><main id="main"'));
