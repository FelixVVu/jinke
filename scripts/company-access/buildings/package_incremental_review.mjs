// Rebuild the private Review Site from a sealed additive directory release.
// Private evidence remains offline; only canonical data, ledgers and summaries ship.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {artifactNames,validateArtifacts} from '../ingest.mjs';
import {appendDiscovery} from '../../../web/src/company-access/review-append.js';
import {createSession} from '../../../web/src/company-access/review-state.js';
import {candidateSearchRecords} from '../../../web/src/company-access/candidate-search.js';
import {prepareReachAreas} from '../../../web/src/company-access/model.js';
import {footprintIndex} from './release.mjs';

const read=p=>JSON.parse(fs.readFileSync(p));
const copy=(a,b)=>{fs.mkdirSync(path.dirname(b),{recursive:true});fs.copyFileSync(a,b);};
const count=(rows,key)=>rows.reduce((o,x)=>{const k=key(x);o[k]=(o[k]||0)+1;return o;},{});
const grid=([x,y])=>Math.floor(x*100)+':'+Math.floor(y*100);
const [sealed,historyRoot,outerRoot,scale26,scale27,buildingRoot,out='dist-review']=process.argv.slice(2);
if(!buildingRoot)throw Error('Usage: package_incremental_review.mjs SEALED HISTORY OUTER SCALE26 SCALE27 BUILDING [OUT]');

const areas=read('web/public/data/reach-areas.geojson'),artifacts={};
for(const [key,name] of Object.entries(artifactNames))artifacts[key]=read(path.join(sealed,['audit','rejected','review'].includes(key)?'audit':'frontend',name));
validateArtifacts(artifacts,areas);
const build=spawnSync(process.execPath,['scripts/build.mjs'],{env:{...process.env,VITE_BASE:'/'},stdio:'inherit'});
if(build.status!==0)process.exit(build.status||1);
fs.rmSync(out,{recursive:true,force:true});fs.cpSync('dist',out,{recursive:true});
const target=path.join(out,'data/company-access-review');fs.mkdirSync(target,{recursive:true});
for(const key of ['offices','hubs','summary','metadata'])copy(path.join(sealed,'frontend',artifactNames[key]),path.join(target,artifactNames[key]));

const history=read(path.join(historyRoot,'audit/review-history.json'));
const outer=read(path.join(outerRoot,'review/review-bundle.json'));
const merged=appendDiscovery(history,outer,history,createSession(history));
fs.writeFileSync(path.join(target,'review-bundle.json'),JSON.stringify(history));
fs.writeFileSync(path.join(target,'outer-review-bundle.json'),JSON.stringify(outer));
fs.writeFileSync(path.join(target,'candidate-search.json'),JSON.stringify(candidateSearchRecords(merged.bundle,areas)));
copy(path.join(outerRoot,'audit/query-coverage.geojson'),path.join(target,'pilot3-coverage.geojson'));
copy('scripts/company-access/review-console.html',path.join(out,'company-review.html'));

const oldAdmissions=read(path.join(scale26,'admissions.json')),newAdmissions=read(path.join(scale27,'admissions.json'));
const admissions=[...oldAdmissions,...newAdmissions],v27=read(path.join(scale27,'report.json'));
const features=artifacts.offices.features,newIds=new Set(admissions.map(a=>a.office_id)),baseline=features.filter(f=>!newIds.has(f.id));
if(features.length!==676||baseline.length!==486||admissions.length!==190)throw Error('Unexpected additive review inventory');
const reach=prepareReachAreas(areas),frame=footprintIndex(read(path.join(buildingRoot,'sites.json')),reach);
const occupiedBefore=new Set(baseline.map(f=>grid(f.geometry.coordinates))),occupiedAfter=new Set(features.map(f=>grid(f.geometry.coordinates)));
const frameCells=count(frame,x=>x.grid),nextCells=Object.entries(frameCells).filter(([c])=>!occupiedAfter.has(c)).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,15).map(([cell,buildings])=>({cell,buildings}));
const oldHolds=read(path.join(scale26,'holds.json')),newHolds=read(path.join(scale27,'holds.json'));
const linked=read(path.join(buildingRoot,'backlog-dispositions.json')).filter(x=>x.disposition==='linked_to_rule_admission').map(x=>x.provider_id).sort();
const band=[10,20,30,40,50].map(minutes=>({minutes,
  offices_before:baseline.filter(f=>f.properties.reach_minutes.includes(minutes)).length,
  offices_after:features.filter(f=>f.properties.reach_minutes.includes(minutes)).length,
  frame_sites:frame.filter(s=>s.min===minutes).length,
  occupied_cells_before:new Set(baseline.filter(f=>f.properties.min_reach_minutes===minutes).map(f=>grid(f.geometry.coordinates))).size,
  occupied_cells_after:new Set(features.filter(f=>f.properties.min_reach_minutes===minutes).map(f=>grid(f.geometry.coordinates))).size}));
const proof={rule:'directory-increment/2',as_of:v27.as_of,baseline:486,final:676,admitted:190,confidence:count(admissions,x=>x.confidence),band,
  previous:{requests:48,candidates:378,recommended:17},examined:2505,geometry_matches:239,
  source_rows:{law:2069,finance:366,civic:40,issuers:52},source_yield:count(admissions,x=>x.family),
  holds:count([...oldHolds,...newHolds],x=>x.reason),frame_total:frame.length,frame_with_admissions:new Set(admissions.map(a=>a.site)).size,
  uncovered_frame_cells:new Set(frame.filter(f=>!occupiedAfter.has(f.grid)).map(f=>f.grid)).size,previous_gap_cells:187,
  footprint_cells_before:occupiedBefore.size,footprint_cells_after:occupiedAfter.size,next_cells:nextCells,benchmark:[],
  discovery:{cells_searched:93},admissions,sites:frame,linked};
fs.writeFileSync(path.join(target,'building-evidence.json'),JSON.stringify(proof));
copy('scripts/company-access/buildings/observatory.html',path.join(out,'company-buildings.html'));
let html=fs.readFileSync(path.join(out,'company-review.html'),'utf8');
html=html.replace(/<p class="notice">[^<]*<\/p>/,'<p class="notice">楼宇证据批次已自动核验并增量纳入；历史决定和隔离记录保持不变。 <a href="company-buildings.html">查看楼宇覆盖、证据与待补证项</a></p>');
fs.writeFileSync(path.join(out,'company-review.html'),html);
html=fs.readFileSync(path.join(out,'index.html'),'utf8').replace('<head>','<head>\n<meta name="jinke-company-review" content="directory-v27">');
fs.writeFileSync(path.join(out,'index.html'),html);
console.log(JSON.stringify({offices:features.length,candidates:candidateSearchRecords(merged.bundle,areas).length,frame:frame.length,linked:linked.length}));
