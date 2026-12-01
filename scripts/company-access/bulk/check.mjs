// The same geometry and conservative identity veto used by directory releases.
// Without sealed private ledgers this reports geographic candidates only.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {prepareReachAreas,reachMemberships} from '../../../web/src/company-access/model.js';
import {historicalMatch} from '../buildings/release.mjs';
import {distance} from '../common.mjs';
const read=p=>JSON.parse(fs.readFileSync(p));
const [rowsPath,privateRoot]=process.argv.slice(2);
const areas=prepareReachAreas(read('web/public/data/reach-areas.geojson'));
let existing=null;
if(privateRoot){
 const sealed=(name,digest)=>{
   const bytes=fs.readFileSync(privateRoot+'/'+name);
   if(createHash('sha256').update(bytes).digest('hex')!==digest)throw Error('Ledger edition mismatch: '+name);
   return JSON.parse(bytes);
 };
 const offices=sealed('v27-sealed/frontend/company-offices.geojson','d3b7eef3b14e115bbda069e12405d334fe7960f9c5c1783ade7f007ac0da7f23');
 const ledgers=[['external-pass-20261120-final/audit/review-history.json','9ab670bea697b096c9ab11ddb756535608fd914ab30445fefdc84baf76c6cadc'],
 ['outer-actions-v1/review/review-bundle.json','9facf14c6cd1c73bfbff4415eb4166997d57c66f2d69f277372b81b1681b8636']];
 existing=[...offices.features.map(f=>({...f.properties,longitude_wgs84:f.geometry.coordinates[0],latitude_wgs84:f.geometry.coordinates[1]})),
 ...ledgers.flatMap(([p,h])=>sealed(p,h).batches.flatMap(b=>b.rows.map(i=>i.row)))];
}
console.log(JSON.stringify(read(rowsPath).map(r=>{
 if(!r.anchor)return r;
 const [longitude,latitude]=r.anchor.xy;
 const tiers=reachMemberships({longitude,latitude},areas);
 if(!tiers.includes(50))return {...r,reach:tiers,reason:'outside_50'};
 const duplicate=existing?.some(h=>historicalMatch(r,h,distance([longitude,latitude],[+h.longitude_wgs84,+h.latitude_wgs84])<=160));
 return {...r,reach:tiers,reason:duplicate?'prior_identity_overlap':existing?'staged_mapped_office':'private_validation_required'};
})));
