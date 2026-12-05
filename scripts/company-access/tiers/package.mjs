// Review overlay only. Refuse any other checkout, edition or unsealed projection.
import {buildWorkplaces} from '../workplaces/build.mjs';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';import path from 'node:path';
import {sha256} from '../common.mjs';
const [root,batch]=process.argv.slice(2),read=p=>JSON.parse(fs.readFileSync(p));
if(read(path.join(root,'.openai/hosting.json')).project_id!=='appgprj_6a95783541008191a7ad8846aac0c401')throw Error('Wrong site');
const dist=path.join(root,'dist'),target=path.join(dist,'data/company-access-review'),manifest=read(path.join(root,'review-pilot-manifest.json'));
if(manifest.office_count!==679)throw Error('Wrong baseline');
for(const [name,h] of Object.entries(manifest.frontend_sha256))if(sha256(fs.readFileSync(path.join(target,name)))!==h)throw Error('Changed history');
const seal=read(new URL('./hashes.json',import.meta.url));
for(const [n,h] of Object.entries(seal))if(sha256(fs.readFileSync(path.join(batch,n)))!==h)throw Error('Changed projection');
const dst=path.join(target,'tiers');fs.mkdirSync(dst,{recursive:true});
for(const n of Object.keys(seal))fs.copyFileSync(path.join(batch,n),path.join(dst,n));
fs.cpSync('scripts/company-access/tiers/licenses',path.join(dst,'licenses'),{recursive:true});
fs.copyFileSync('scripts/company-access/tiers/sources.html',path.join(dst,'sources.html'));
for(const n of ['main.js','company-access/tiers.js','company-access/directory.js','company-access/search.js','company-access/drawer.js'])
 fs.copyFileSync('web/src/'+n,path.join(dist,'web/src',n));
const index=path.join(dist,'index.html'),html=fs.readFileSync(index,'utf8');
if(!/content="(?:directory-v27|tiers-v1)"/.test(html))throw Error('Expected existing review');
fs.writeFileSync(index,html.replace('content="directory-v27"','content="tiers-v1"'));

buildWorkplaces(dist,path.join(batch,'../workplace-audit'));
execFileSync('python',['scripts/company-access/tiers/acceptance.py',dist],{stdio:'inherit'});
