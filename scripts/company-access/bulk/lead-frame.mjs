// Reuse the original exact 50-minute polygon membership and building-lead definition.
import fs from 'node:fs';
import {prepareReachAreas} from '../../../web/src/company-access/model.js';
import {footprintIndex} from '../buildings/release.mjs';
const read=p=>JSON.parse(fs.readFileSync(p));
const ids=footprintIndex(read(process.argv[2]),prepareReachAreas(read('web/public/data/reach-areas.geojson'))).map(x=>x.id);
if(ids.length!==1589)throw Error('Lead frame edition changed');
process.stdout.write(JSON.stringify(ids));
