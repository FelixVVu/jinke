import fs from 'node:fs';
import {prepareReachAreas,reachMemberships} from '../../../../web/src/company-access/model.js';
const areas=prepareReachAreas(JSON.parse(fs.readFileSync('web/public/data/reach-areas.geojson')));
const bins={};const cells=new Set();
for(const {xy:[longitude,latitude]} of JSON.parse(fs.readFileSync(process.argv[2]))){
 const band=reachMemberships({longitude,latitude},areas)[0]??'outside';
 bins[band]=(bins[band]||0)+1;
 if(band!=='outside')cells.add(Math.floor(longitude*100)+':'+Math.floor(latitude*100));
}
console.log(JSON.stringify({target_points_by_min_reach:bins,in_reach_sample_cells:cells.size}));
