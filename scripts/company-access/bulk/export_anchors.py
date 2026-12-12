"""Build a small, public, ODbL address index once per OSM edition. No tenants."""
import hashlib
import json
import sys
from pathlib import Path
from shapely.geometry import Point

B = Path(__file__).resolve().parent
sys.path.insert(0, str(B.parent / 'buildings'))
from scale_geo import Index, OFFICE_BUILDINGS, DISALLOWED, digest, norm, extract

PBF = '266810d74d268c58f37685c0e33efe22547d347bcfc7c93944371d25c8833301'
def export(pbf, cache, target):
    if digest(pbf) != PBF:
        raise ValueError('Unreviewed map edition')
    cache.mkdir(exist_ok=True, parents=True)
    extract(pbf, cache)
    def features(path):
        return json.loads(path.read_bytes())['features']
    ix = Index(*(features(cache / (name + '.geojson')) for name in ('footprints','roads','doors')),
               features(Path('data/economy/shanghai-district-boundaries.geojson')))
    result = {}
    for key, entries in sorted(ix.street.items()):
        road, number, _ = key
        ids = {i for i, ref in entries}
        if len(ids) != 1 or ix.blocked.get(key):
            continue
        i = ids.pop()
        ident, name, kind, tags = ix.rows[i]
        geom, pt = ix.geoms[i], ix.xy[i]
        if (kind not in OFFICE_BUILDINGS or DISALLOWED.search(name) or not geom.contains(pt)
            or geom.area > .000015 or not ix.district(i)
            or (tags.get('addr:street') and norm(tags['addr:street']) != road)
            or (tags.get('addr:housenumber') and norm(tags['addr:housenumber']).rstrip('号') != number)):
            continue
        result[road+number+'号'] = dict(site=ident,name=name,district=ix.district(i),
            xy=[pt.x,pt.y],anchors=sorted({ident, *(ref for _,ref in entries)}))
    # v25's already-published single-address tenant site. Never transfer this
    # pin to another campus. Require its sealed point strictly inside the named way.
    i = ix.by_ids['way/10720724']
    pt = Point(121.58200652548429,31.21327516048374)
    if ix.rows[i][3].get('name:en') != 'German Center' or not ix.geoms[i].contains(pt):
        raise ValueError('Tenant site lost its independent interior anchor')
    operator=dict(site=ix.rows[i][0],name='德国中心',district=ix.district(i),
                  xy=[pt.x,pt.y],anchors=[ix.rows[i][0]])
    index=dict(operator=operator,osm_sha256=PBF, license='© OpenStreetMap contributors, ODbL 1.0', rows=result)
    target.write_text(json.dumps(index, ensure_ascii=False, separators=(',',':'),sort_keys=True)+'\n')
    print(len(result), hashlib.sha256(target.read_bytes()).hexdigest())
if __name__ == '__main__':
    export(*(Path(x) for x in sys.argv[1:]))
