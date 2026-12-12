import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {normalizeCoordinates} from '../coordinates.mjs';
const rows=[];
for(const [i,hash] of ['9ab670bea697b096c9ab11ddb756535608fd914ab30445fefdc84baf76c6cadc','9facf14c6cd1c73bfbff4415eb4166997d57c66f2d69f277372b81b1681b8636'].entries()){
 const bytes=fs.readFileSync(process.argv[2+i]);
 if(createHash('sha256').update(bytes).digest('hex')!==hash)throw Error('Unexpected AMap cache');
 for(const b of JSON.parse(bytes).batches)for(const {row:r} of b.rows){
  if(!r.amap_poi_id || ![false,'false',null,undefined,''].includes(r.possible_duplicate))continue;
  const {coordinates:xy}=normalizeCoordinates({longitude:+r.longitude_gcj02,latitude:+r.latitude_gcj02,coordinate_system:'GCJ02'});
  if(Math.max(Math.abs(xy[0]-r.longitude_wgs84),Math.abs(xy[1]-r.latitude_wgs84))>0.000001)continue;
  rows.push({address:r.address,district:r.district,id:r.amap_poi_id,xy});
 }
}
process.stdout.write(JSON.stringify(rows));
