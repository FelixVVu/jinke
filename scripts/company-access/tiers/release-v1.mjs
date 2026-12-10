// Build the frozen map release on the existing restricted Review Site. No acquisition.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const root=path.resolve(process.argv[2]),dist=path.join(root,'dist');
const read=p=>JSON.parse(fs.readFileSync(p));
if(read(path.join(root,'.openai/hosting.json')).project_id!=='appgprj_6a95783541008191a7ad8846aac0c401')throw Error('Expected existing Review Site');
const hashes=read(new URL('./release-v1-hashes.json',import.meta.url));
for(const [n,h] of Object.entries(hashes))if(createHash('sha256').update(fs.readFileSync(path.join(dist,n))).digest('hex')!==h)throw Error('Frozen file differs: '+n);
if(!fs.readFileSync(path.join(dist,'index.html'),'utf8').includes('content="tiers-v1"'))throw Error('Wrong base edition');
for(const n of ['main.js','map-utils.js','style.css','company-access/overview.js','company-access/tiers.js','company-access/drawer.js']){
 const p='web/src/'+n;fs.copyFileSync(p,path.join(dist,p));
}
console.log('v1.0 presentation staged; verified '+Object.keys(hashes).length+' unchanged data files.');

// The map gets a display projection, never decision notes, validation reasons or evidence dossiers.
const {tierInventory}=await import('../../../web/src/company-access/tiers.js');
const {companyDirectory}=await import('../../../web/src/company-access/directory.js');
const {aliasTerms}=await import('../../../web/src/company-access/aliases.js');
const data=n=>read(path.join(dist,'data',n));
const base=n=>data('company-access-review/'+n), tier=n=>base('tiers/'+n+'.json');
const {loadCompanyReview}=await import('../../../web/src/company-access/review-loader.js');
const {validateCandidateSearch}=await import('../../../web/src/company-access/candidate-search.js');
const history=validateCandidateSearch(base('candidate-search.json')), areas=data('reach-areas.geojson');
const checked=await loadCompanyReview({enabled:true,areas,fetchJson:base});
const rows=tierInventory(checked,tier('osm'),tier('overture'),tier('candidate-refs'),history);
const directory=companyDirectory([...rows,...tier('workplaces')],history,areas);
const keys='id company_name address district longitude latitude tier kind reach_minutes location_confidence sector building_name hub_id hub_name source_url provider provider_type facility_type location_precision review_status validation_status amap_poi_id'.split(' ');
const records=directory.records.map(r=>({...Object.fromEntries(keys.filter(k=>r[k]!=null).map(k=>[k,r[k]])),aliases:[...new Set([...(r.aliases||[]),...aliasTerms(r)])]}));
const totals=Object.fromEntries(['verified','mapped','workplace','candidate'].map(t=>[t,records.filter(r=>r.tier===t&&r.reach_minutes.includes(50)).length]));
if(JSON.stringify(Object.values(totals))!=='[9,698,32,780]')throw Error('Unexpected v1 inventory');
const hubs={type:'FeatureCollection',features:base('company-hubs.geojson').features.map(({geometry,properties:p})=>({type:'Feature',geometry,properties:{hub_id:p.hub_id,hub_name:p.hub_name,hub_kind:p.hub_kind}}))};
fs.writeFileSync(path.join(dist,'data/company-access-v1.json'),JSON.stringify({version:'1.0',records,hubs})+'\n');
const index=path.join(dist,'index.html'),html=fs.readFileSync(index,'utf8');
if(!html.includes('name="jinke-company-access"'))fs.writeFileSync(index,html.replace('<head>','<head><meta name="jinke-company-access" content="1.0">'));
console.log('Frozen map projection:',totals);
