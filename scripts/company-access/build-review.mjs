// Explicit review packaging only. The default build never includes real offices.
import {readFile,writeFile,mkdir,cp,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {artifactNames,validateArtifacts} from './ingest.mjs';
import {writeReviewBundle} from './amap/console.mjs';
import {coverageReport} from './amap/pilot3-workflow.mjs';
import {attachReviewHistory} from '../../web/src/company-access/review-history.js';
import {validateSecondPass} from '../../web/src/company-access/review-triage.js';
import {appendPending,appendDiscovery} from '../../web/src/company-access/review-append.js';
import {createSession} from '../../web/src/company-access/review-state.js';
import {candidateSearchRecords} from '../../web/src/company-access/candidate-search.js';
const input=process.argv[2];if(!input)throw Error('Approved import directory required');
const root=resolve(input),artifacts={};
for(const [key,name] of Object.entries(artifactNames))artifacts[key]=JSON.parse(await readFile(join(root,['audit','rejected','review'].includes(key)?'audit':'frontend',name),'utf8'));
const areas=JSON.parse(await readFile('web/public/data/reach-areas.geojson','utf8'));validateArtifacts(artifacts,areas);
const review=JSON.parse(await readFile(join(root,'audit/human-review.json'),'utf8'));
const accepted=new Set(review.decisions.filter(d=>d.decision==='accept').map(d=>d.amap_poi_id));
if(artifacts.metadata.dataset_kind!=='candidate')throw Error('Candidate import required');
for(const office of artifacts.audit.accepted)for(const source of office.sources)if(!accepted.has(source.raw_record.source_record_id)||source.raw_record.source_evidence.reviewed!==true)throw Error('Unaccepted source in approved output');
const build=spawnSync(process.execPath,['scripts/build.mjs'],{env:{...process.env,VITE_BASE:'/'},stdio:'inherit'});if(build.status!==0)process.exit(build.status||1);
await rm('dist-review',{recursive:true,force:true});await cp('dist','dist-review',{recursive:true});
const target='dist-review/data/company-access-review';await mkdir(target,{recursive:true});
for(const key of ['offices','hubs','summary','metadata'])await cp(join(root,'frontend',artifactNames[key]),join(target,artifactNames[key]));
await cp('docs/company-access-sampling-coverage.svg',join(target,'sampling-coverage.svg'));
try{await cp(join(root,'audit/inventory-validation-report.json'),join(target,'inventory-validation-report.json'));}catch(e){if(e.code!=='ENOENT')throw e;}
const history=await writeReviewBundle(root,join(target,'review-bundle.json'));
let pilot3Snapshot=null;
try{pilot3Snapshot=JSON.parse(await readFile(join(root,'source-imports/pilot-3/provider-cache/snapshot.json'),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
await writeFile(join(target,'pilot3-coverage.geojson'),JSON.stringify(coverageReport(areas,pilot3Snapshot)));
// An explicit extra input packages pending candidates only for this review site.
// Never copies provider snapshots, raw evidence files or any real data to git.
if(process.argv[3]){
  const pendingRoot=resolve(process.argv[3]);
  const incoming=JSON.parse(await readFile(join(pendingRoot,'pending-review-bundle.json'),'utf8'));
  if(incoming.batches.flatMap(b=>b.rows).some(i=>i.locked||i.row.review_status!=='pending'))throw Error('Pending-only review input required');
  const pack=JSON.parse(await readFile(join(pendingRoot,'second-pass.json'),'utf8'));
  validateSecondPass(attachReviewHistory(incoming,history),pack);
  for(const name of ['pending-review-bundle.json','second-pass.json','pilot3-coverage.geojson'])await cp(join(pendingRoot,name),join(target,name));
  for(const name of ['coverage-diagnostics.json','discovery-plan.json'])try{await cp(join(pendingRoot,name),join(target,name));}catch(e){if(e.code!=='ENOENT')throw e;}
}
if(process.argv[4])await cp(resolve(process.argv[4]),join(target,'targeted-readiness.json'));
if(process.argv[5]){
  if(!process.argv[3])throw Error('Recovery queue required before targeted append');
  const addedRoot=resolve(process.argv[5]),incoming=JSON.parse(await readFile(join(addedRoot,'targeted-review-bundle.json'),'utf8'));
  const pack=JSON.parse(await readFile(join(addedRoot,'targeted-second-pass.json'),'utf8'));validateSecondPass(incoming,pack);
  const old=attachReviewHistory(JSON.parse(await readFile(join(target,'pending-review-bundle.json'),'utf8')),history);
  appendPending(old,incoming,history,createSession(old));
  for(const name of ['targeted-review-bundle.json','targeted-second-pass.json','targeted-readiness.json'])await cp(join(addedRoot,name),join(target,name));
}

if(process.argv[6]){
  const folder=resolve(process.argv[6]),incoming=JSON.parse(await readFile(join(folder,'continuation-review-bundle.json'),'utf8'));
  const old=attachReviewHistory(JSON.parse(await readFile(join(target,'pending-review-bundle.json'),'utf8')),history);
  const targeted=JSON.parse(await readFile(join(target,'targeted-review-bundle.json'),'utf8'));
  const current=appendPending(old,targeted,history,createSession(old));
  appendDiscovery(current.bundle,incoming,history,current.session);
  await cp(join(folder,'continuation-review-bundle.json'),join(target,'continuation-review-bundle.json'));
  await cp(join(folder,'targeted-readiness.json'),join(target,'targeted-readiness.json'));
}
// Only this pinned private release gets the outer-stage launch diagnostics.
if(artifacts.offices.features.length===453){
  const {baseline}=await import('./discovery/outer-baseline.mjs');
  const {guard,makeOuterPlan}=await import('./discovery/outer-plan.mjs');
  const {stable}=await import('./common.mjs');
  if(stable(baseline(root))!==stable(guard))throw Error('Outer acquisition release/ledger mismatch');
  const {emptySnapshot}=await import('./discovery/outer-actions.mjs');
  const {outerReport}=await import('./discovery/outer-acquire.mjs');
  const snapshot=emptySnapshot(makeOuterPlan(areas),'2026-11-22T00:00:00Z');
  const {report}=outerReport(snapshot,areas);
  await writeFile(join(target,'targeted-readiness.json'),JSON.stringify({...report,stop_reason:'READY_NOT_DISPATCHED'}));
}
await cp('scripts/company-access/review-console.html','dist-review/company-review.html');
let searchBundle=history;
if(process.argv[3])searchBundle=attachReviewHistory(JSON.parse(await readFile(join(target,'pending-review-bundle.json'),'utf8')),history);
if(process.argv[5])searchBundle=appendPending(searchBundle,JSON.parse(await readFile(join(target,'targeted-review-bundle.json'),'utf8')),history,createSession(searchBundle)).bundle;
if(process.argv[6])searchBundle=appendDiscovery(searchBundle,JSON.parse(await readFile(join(target,'continuation-review-bundle.json'),'utf8')),history,createSession(searchBundle)).bundle;
if(process.env.JINKE_OUTER_REVIEW_INPUT){
  if(artifacts.offices.features.length!==453||process.argv[3])throw Error('Pinned v22 baseline required');
  const {loadOuterReview}=await import('./discovery/outer-review.mjs');
  const outer=await loadOuterReview(resolve(process.env.JINKE_OUTER_REVIEW_INPUT),areas);
  const next=appendDiscovery(history,outer,history,createSession(history));
  if(next.bundle.batches.flatMap(b=>b.rows).filter(i=>i.locked).length!==1274)throw Error('Incomplete locked history');
  await writeFile(join(target,'outer-review-bundle.json'),JSON.stringify(outer));
  await writeFile(join(target,'targeted-readiness.json'),JSON.stringify(outer.discovery_report));
  searchBundle=next.bundle;
}
let searchRows=candidateSearchRecords(searchBundle,areas),officeTotal=artifacts.offices.features.length;
if(process.env.JINKE_BUILDING_REVIEW_INPUT){
  if(!process.env.JINKE_OUTER_REVIEW_INPUT)throw Error('Building stage requires pinned outer backlog');
  const folder=resolve(process.env.JINKE_BUILDING_REVIEW_INPUT);
  const checked=spawnSync('python',['scripts/company-access/buildings/extract.py',folder,process.env.JINKE_EVIDENCE_AS_OF||new Date().toISOString().slice(0,10)],{stdio:'inherit'});if(checked.status!==0)throw Error('Could not replay evidence from source bytes');
  const {buildEvidenceRelease}=await import('./buildings/release.mjs');
  const {stable,sha256}=await import('./common.mjs');
  const r=await buildEvidenceRelease(root,resolve(process.env.JINKE_OUTER_REVIEW_INPUT),folder,areas);
  const seal=JSON.parse(await readFile(new URL('./buildings/release-guard.json',import.meta.url)));
  const current=new Map(r.output.offices.features.map(f=>[f.id,sha256(stable(f))]));
  for(const [id,digest] of seal.offices)if(current.get(id)!==digest)throw Error('A previously admitted office changed; stop release');
  await writeFile(join(folder,'backlog-dispositions.json'),stable(r.backlog));
  if(process.env.JINKE_DIRECTORY_REVIEW_INPUT){
    const dir=resolve(process.env.JINKE_DIRECTORY_REVIEW_INPUT), outer=JSON.parse(await readFile(join(target,'outer-review-bundle.json')));
    const {scaleRelease}=await import('./buildings/scale_release.mjs');
    const next=scaleRelease(r,areas,dir,root,outer.batches.flatMap(b=>b.rows.map(i=>i.row)));
    for(const k of ['audit','rejected','review'])await writeFile(join(dir,artifactNames[k]),stable(next.output[k]));
    await writeFile(join(dir,'admissions.json'),stable(next.admissions));
    await writeFile(join(dir,'holds.json'),stable(next.held));
    Object.assign(r,next);
  }
  const excluded=new Set(r.linked);searchRows=searchRows.filter(i=>!excluded.has(i.amap_poi_id));
  for(const k of ['offices','hubs','metadata','summary'])await writeFile(join(target,artifactNames[k]),stable(r.output[k]));
  if(!process.env.JINKE_DIRECTORY_REVIEW_INPUT)for(const k of ['audit','rejected','review'])await writeFile(join(folder,artifactNames[k]),stable(r.output[k]));
  if(!process.env.JINKE_DIRECTORY_REVIEW_INPUT)await writeFile(join(folder,'rule-admissions.json'),stable(r.admissions));
  if(!process.env.JINKE_DIRECTORY_REVIEW_INPUT)await writeFile(join(folder,'evidence-holds.json'),stable(r.held));
  const proof={...r.report,linked:r.linked,admissions:r.admissions,sites:r.frame.map(({id,name,kind,coordinates,min})=>({id,name,kind,coordinates,min}))};
  await writeFile(join(target,'building-evidence.json'),JSON.stringify(proof));
  await cp('scripts/company-access/buildings/observatory.html','dist-review/company-buildings.html');
  let consoleHTML=await readFile('dist-review/company-review.html','utf8');
  consoleHTML=consoleHTML.replace(/<p class="notice">[^<]*<\/p>/,'<p class="notice">楼宇证据库：已核验的办公地点按规则纳入。存量 POI 队列保留备查，无需再次逐条确认。 <a href="company-buildings.html">查看楼宇覆盖、纳入依据与待补证项</a></p>');
  await writeFile('dist-review/company-review.html',consoleHTML);
  officeTotal=r.report.final;
}
await writeFile(join(target,'candidate-search.json'),JSON.stringify(searchRows));
let html=await readFile('dist-review/index.html','utf8');html=html.replace('<head>','<head>\n<meta name="jinke-company-review" content="approved-pilots">');await writeFile('dist-review/index.html',html);
console.log(`Review build ready: ${officeTotal} canonical offices; no raw evidence copied.`);
