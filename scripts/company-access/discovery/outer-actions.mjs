// This is an offline manual review job. No browser runtime or deployment code.
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {requireManualReviewRun,assertKeyFree} from '../amap/actions-pilot.mjs';
import {CAMPAIGN,WORKFLOW,STEP,makeOuterPlan} from './outer-plan.mjs';
import {acquireOuter,outerReport,validateOuter} from './outer-acquire.mjs';
import {previousTargetedArtifact} from './resume-targeted.mjs';
import {stable,fail} from '../common.mjs';

const folder='offline-output/company-access',resumeFile=path.join(folder,CAMPAIGN+'-resume.json');
const areasFile='web/public/data/reach-areas.geojson';
export const emptySnapshot=(plan,date)=>({version:CAMPAIGN,collected_at:date,plan,responses:[],attempts:[]});
export async function restoreOuter(context,getJSON,readArtifact,plan,date){
  const artifact=await previousTargetedArtifact(context,getJSON,{workflowName:WORKFLOW,campaign:CAMPAIGN,stepName:STEP});
  return validateOuter(artifact?await readArtifact(artifact):emptySnapshot(plan,date),plan);
}
async function restore(context,areas){
  requireManualReviewRun(context);
  const root='https://api.github.com/repos/FelixVVu/jinke';
  const get=async url=>{const r=await fetch(url,{headers:{Authorization:'Bearer '+context.GITHUB_TOKEN,Accept:'application/vnd.github+json'}});if(!r.ok)fail('HISTORY_UNAVAILABLE');return r;};
  await fs.mkdir(folder,{recursive:true});
  const readArtifact=async artifact=>{
    if(!Number.isSafeInteger(artifact.id)||artifact.size_in_bytes>20e6)fail('INVALID_ARTIFACT');
    const bytes=await (await get(root+'/actions/artifacts/'+artifact.id+'/zip')).arrayBuffer();
    if(bytes.byteLength>20e6)fail('INVALID_ARTIFACT');
    const file=path.join(folder,CAMPAIGN+'-restore.zip');await fs.writeFile(file,Buffer.from(bytes),{flag:'wx',mode:0o600});
    const script="import sys,zipfile\nwith zipfile.ZipFile(sys.argv[1]) as z:\n p=z.getinfo('provider-cache/snapshot.json')\n if p.file_size>10000000: raise ValueError()\n sys.stdout.buffer.write(z.read(p))";
    return JSON.parse(execFileSync('python3',['-c',script,file],{maxBuffer:10000000}));
  };
  const previous=await restoreOuter(context,async url=>(await get(url)).json(),readArtifact,makeOuterPlan(areas),new Date().toISOString());
  await fs.writeFile(resumeFile,stable(previous),{flag:'wx',mode:0o600});
}
export async function executeOuter({context,key,areas,previous,root=folder,dependencies={},signal=async()=>{}}){
  requireManualReviewRun(context);if(!key?.trim())fail('AMAP_NOT_CONFIGURED');
  const plan=makeOuterPlan(areas);validateOuter(previous,plan);
  const dir=path.join(root,CAMPAIGN+'-checkpoint'),file=path.join(dir,'provider-cache/snapshot.json');
  await fs.mkdir(root,{recursive:true});await fs.mkdir(dir);await fs.mkdir(path.dirname(file));
  const checkpoint=async s=>{const bytes=stable(s);assertKeyFree(bytes,key);await fs.writeFile(file+'.next',bytes,{mode:0o600});await fs.rename(file+'.next',file);};
  await checkpoint(previous);await signal('checkpoint_ready');
  const {snapshot}=await acquireOuter({areas,previous,env:{JINKE_AMAP_KEY:key},...dependencies,checkpoint,assertSafe:p=>assertKeyFree(stable(p),key)});
  validateOuter(snapshot,plan);
  const {bundle,report,excluded,candidates}=outerReport(snapshot,areas);
  const outputs={'review/review-bundle.json':bundle,'audit/acquisition-report.json':report,'audit/query-coverage.geojson':report.coverage,'audit/exclusions.json':excluded,'normalized/candidates.json':candidates,'provider-cache/snapshot.json':snapshot};
  const artifact=path.join(root,CAMPAIGN+'-artifact');await fs.mkdir(artifact);
  for(const [name,value] of Object.entries(outputs)){const bytes=stable(value);assertKeyFree(bytes,key);const dst=path.join(artifact,name);await fs.mkdir(path.dirname(dst),{recursive:true});await fs.writeFile(dst,bytes,{flag:'wx',mode:0o600});}
  await signal('artifact_ready');return {report,artifact};
}
async function main(){
  const context=process.env,mode=process.argv[2];requireManualReviewRun(context);
  if(process.argv.length!==3||!['restore','acquire'].includes(mode))fail('INVALID_COMMAND');
  const areas=JSON.parse(await fs.readFile(areasFile));
  if(mode==='restore')return restore(context,areas);
  const {report:r}=await executeOuter({context,areas,key:context.JINKE_AMAP_KEY,previous:JSON.parse(await fs.readFile(resumeFile)),signal:name=>fs.appendFile(context.GITHUB_OUTPUT,name+'=true\n')});
  const summary='## Company Access: outer reach\n\n'+r.stop_reason+' · '+r.api_requests_this_execution+'/12 attempts this run · '+r.api_requests_total+'/48 lifetime · '+r.new_pending+' pending · 0 automatic approvals.\n\nOnly EXECUTION_BUDGET calls for another fresh manual dispatch on the same branch. On completion, download company-access-'+CAMPAIGN+'-'+context.GITHUB_RUN_ID+' and append review/review-bundle.json in the existing Review Console. No CSV required.\n';
  assertKeyFree(summary,context.JINKE_AMAP_KEY);await fs.appendFile(context.GITHUB_STEP_SUMMARY,summary);
  if(!['EXECUTION_BUDGET','REQUEST_BUDGET','REQUEST_BUDGET_OR_RETRY_CAP','PLAN_COMPLETE','PLAN_COMPLETE_WITH_GAPS'].includes(r.stop_reason))process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main().catch(()=>{console.error('OUTER_STAGE_STOPPED: inspect run/checkpoint. No fresh quota. Provider bodies and credentials are never logged.');process.exitCode=1;});
