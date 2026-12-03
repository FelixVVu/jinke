// Check field order against Jinke's shared GCJ inverse, offline. Do not call AMap.
import fs from 'node:fs';
import {normalizeCoordinates} from '../coordinates.mjs';
import {distance} from '../common.mjs';
const pairs=JSON.parse(fs.readFileSync(0));
console.log(JSON.stringify(pairs.map(([a,b])=>distance(normalizeCoordinates({longitude:a[0],latitude:a[1],coordinate_system:'GCJ02'}).coordinates,b))));
