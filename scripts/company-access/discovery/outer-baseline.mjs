// Offline derivation from an authorized private release. Only digests and aggregate gap cells leave this boundary.
import fs from 'node:fs';
import {stable,sha256} from '../common.mjs';
import {providerDigest,officeDigest} from './targeted-baseline.mjs';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
export function baseline(root){
  const read=p=>JSON.parse(fs.readFileSync(path.join(root,p)));
  const offices=read('frontend/company-offices.geojson'),decisions=read('audit/human-review.json').decisions,held=read('audit/quarantined-accepts.json');
  const history=read('audit/review-history.json').batches.flatMap(b=>b.rows.map(i=>i.row));
  const ids=[...new Set(decisions.map(d=>providerDigest(d.amap_poi_id)))].sort();
  const gapCells=read('audit/quarantine-recheck.json').coverage.cells.filter(c=>!c.approved_after&&c.quarantined).map(c=>({id:c.cell_id,bbox:c.bbox,held:c.quarantined}));
  if(offices.features.length!==453||ids.length!==1274||history.length!==1274||held.length!==284||gapCells.length!==23)throw Error('v22 baseline required');
  return {release:22,inventory:sha256(stable(offices)),ledger:sha256(stable(decisions)),quarantine:sha256(stable(held)),gapCells,ids,
    names:[...new Set(history.map(r=>officeDigest(r.company_name,"")))].sort(),
    locations:[...new Set(history.map(r=>officeDigest(r.company_name,r.address)))].sort()};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)fs.writeFileSync(new URL('./outer-baseline.json',import.meta.url),JSON.stringify(baseline(process.argv[2]),null,1)+'\n');
