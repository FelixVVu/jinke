// Offline staging only. Never publish or copy the review runtime configuration.
// Run after the normal static build, using the previously sealed private release.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
const [source,target]=process.argv.slice(2);
if(!source||!target||path.resolve(source)===path.resolve(target))throw Error('Expected separate sealed source and clean static build');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const index=path.join(target,'index.html'),html=fs.readFileSync(index,'utf8');
if(html.includes('jinke-company-')||fs.existsSync(path.join(target,'company-review.html'))||fs.existsSync(path.join(target,'data/company-access-review')))throw Error('Expected a clean target build');
const projection=fs.readFileSync(path.join(source,'data/company-access-v1.json'));
if(sha(projection)!=='89a91d7a890b1b23a7965c00733c2c5e21f62a9f24460cf248d19cc27a9d3c9d')throw Error('Not the frozen v1.0 map');
const seals=JSON.parse(fs.readFileSync(new URL('./release-v1-hashes.json',import.meta.url)));
const notices=['sources.html','osm.json','overture.json','workplace-osm-anchors.json','licenses/Apache-2.0.txt','licenses/CDLA-2.0.txt','licenses/Foursquare-NOTICE.txt'];
const files=notices.map(n=>{const rel='data/company-access-review/tiers/'+n,bytes=fs.readFileSync(path.join(source,rel));if(sha(bytes)!==seals[rel])throw Error('Changed attribution asset: '+n);return [rel,bytes];});
for(const [rel,bytes] of files){const p=path.join(target,rel);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,bytes);}
fs.writeFileSync(path.join(target,'data/company-access-v1.json'),projection);
fs.writeFileSync(index,html.replace('<head>','<head><meta name="jinke-company-access" content="1.0">'));
console.log('Staged Company Access 1.0. Contains restricted records; existing audience only unless wider distribution is cleared.');
