"""Compile a reusable, public, building-only index. No company names or POI coordinates exported."""
import argparse
import ast
from collections import defaultdict
import gzip
import json
from pathlib import Path
import re
import subprocess
import sys
from shapely.geometry import Point
from shapely.strtree import STRtree
from address import HERE, norm, parse, units, Geocoder
sys.path.insert(0,str(HERE.parent/'buildings'))
from scale_geo import Index, extract, tags, DISALLOWED, OFFICE_BUILDINGS, NAMED, digest
from scale_municipal import pairs, HASH
from export_anchors import PBF

def build(root,cache,ledger,out):
    pbf=root/'building-v1/shanghai.osm.pbf'
    if digest(pbf)!=PBF:raise ValueError('OSM seal')
    cache.mkdir(parents=True,exist_ok=True);extract(pbf,cache)
    def features(p):return json.loads(p.read_bytes())['features']
    # Use exactly the historical lead extraction, without re-running its tenant research.
    sqls=[n.value.value for n in ast.walk(ast.parse((HERE.parent/'buildings/extract.py').read_bytes()))
          if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='sql' for t in n.targets)
          and isinstance(n.value,ast.Constant) and 'ST_PointOnSurface' in n.value.value]
    if len(sqls)!=1:raise ValueError('Unknown lead extraction edition')
    frame=cache/'leads.geojson'
    frame.unlink(missing_ok=True)
    subprocess.run(['ogr2ogr','-overwrite','-f','GeoJSON',str(frame),str(pbf),'-dialect','SQLite','-sql',sqls[0]],check=True)
    leads=set(json.loads(subprocess.check_output(['node',HERE/'lead-frame.mjs',frame])))
    ix=Index(*(features(cache/(n+'.geojson')) for n in ('footprints','roads','doors')),features(Path('data/economy/shanghai-district-boundaries.geojson')))
    roads=[(norm(n),i,line) for n,lines in ix.road_geoms.items() for i,line in lines]
    rt=STRtree([r[2] for r in roads]);ft=STRtree(ix.geoms)
    sites={}; civ=defaultdict(lambda:defaultdict(set)); byname=defaultdict(set)
    blocked={r+n+'号' for r,n,_ in ix.blocked}
    blocked.update(r+n+'号' for (r,n,_),items in ix.street.items() if len({i for i,_ in items})!=1)
    base=json.loads((HERE/'osm-addresses.json').read_bytes())['rows']
    wanted={s['site'] for s in base.values()}
    for i,(ident,name,kind,tag) in enumerate(ix.rows):
        g,pt=ix.geoms[i],ix.xy[i]
        raw=tag.get('addr:housenumber','')
        number=norm(raw)
        if number.isdigit():number+='号'
        street=norm(tag.get('addr:street',''))
        named=bool(NAMED.search(name) or ident in leads or kind in {'office','commercial','research_institute'})
        if not (named or ident in wanted or number):continue
        if kind not in OFFICE_BUILDINGS or DISALLOWED.search(name) or g.area>.000015 or not g.contains(pt) or not ix.district(i):
            if street and number:blocked.add(street+number)
            continue
        aliases=sorted({norm(x) for k in ('name','name:zh','name:en','official_name','alt_name','loc_name')
                        for x in ((name if k=='name' else tag.get(k,'')) or '').split(';') if 2<=len(norm(x))<=80})
        adjacent={}
        if aliases:
            for j in rt.query(g,predicate='dwithin',distance=.0005):
                rd,osm_id,line=roads[j]; val=(g.distance(line),'way/'+osm_id)
                if rd not in adjacent or val<adjacent[rd]:adjacent[rd]=val
        sites[ident]=dict(name=name,aliases=aliases,xy=[pt.x,pt.y],district=ix.district(i),street=street,number=number,
                          roads={k:v[1] for k,v in adjacent.items()})
        for a in aliases:byname[a].add(ident)
        if street and re.fullmatch(r'\d{1,6}(?:弄\d{1,5})?号',number):civ[street+number][ident].add(ident)
    for k,s in base.items():civ[k][s['site']].update(s['anchors'])
    municipal=root/'law/geo/municipal.pdf'
    if not municipal.exists():raise ValueError('Private municipal edition missing')
    for (rd,n),names in pairs(municipal).items():
        k=norm(rd)+n+'号'
        if len(names)!=1:blocked.add(k);continue
        ids=byname[norm(next(iter(names)))]
        if len(ids)>1:blocked.add(k);continue
        if len(ids)==1:
            ident=next(iter(ids))
            if sites[ident]['district']=='浦东新区':civ[k][ident].add('pudong-register:'+HASH)
    pins=json.loads(subprocess.check_output(['node',HERE/'cached-pins.mjs',ledger/'external-pass-20261120-final/audit/review-history.json',ledger/'outer-actions-v1/review/review-bundle.json']))
    # Only an exact building name and an interior, unique physical polygon can corroborate a number.
    import hashlib
    for r in pins:
        a=parse(r['address'])
        if not a or not a.tail:continue
        inside=ft.query(Point(r['xy']),predicate='within')
        if len(inside)!=1:continue
        ident=ix.rows[inside[0]][0];s=sites.get(ident)
        if not s or s['district']!=r['district'] or a.road not in s['roads']:continue
        if not any(a.tail.startswith(v) and units(a.tail[len(v):]) for v in s['aliases']):continue
        civ[a.road+a.civic][ident].add('cache:'+hashlib.sha256(r['id'].encode()).hexdigest())
    payload=dict(sites=sites,blocked=sorted(blocked),civic={k:{i:sorted(v) for i,v in obj.items()} for k,obj in civ.items()},
                 frame=len(leads),eligible_lead_footprints=len(leads.intersection(sites)),osm_sha256=PBF,license='© OpenStreetMap contributors, ODbL 1.0')
    # Cross-directory corroboration is building evidence only. Keep the publisher family
    # to bar reuse of the input directory as independent proof.
    engine=Geocoder(base,payload)
    directory=defaultdict(lambda:defaultdict(set))
    checked_sources={}
    for fam,adapter in [('law','law-directory'),('finance','fund-register'),('civic','cpa-directory')]:
        claims=root/fam/'claims.json'
        expected=json.loads((root/'geo/summary.json').read_bytes())['inputs'][fam]
        if digest(claims)!=expected:raise ValueError('Cached claims changed')
        for r in json.loads(claims.read_bytes()):
            a=parse(r['address'])
            if not a or not a.tail or units(a.tail):continue
            hit,_=engine.match(r['address'])
            if not hit or hit['method']!='named_road_only':continue
            if r.get('district') and r['district']!=hit['district']:continue
            source=root/fam/r['source_file']
            if not source.exists():continue
            if source not in checked_sources:checked_sources[source]=digest(source)
            if checked_sources[source]!=r['sha256']:continue
            directory[a.road+a.civic][hit['site']].add((adapter,r['sha256']+':'+r['locator']))
    payload['directory']={k:{i:sorted(v) for i,v in obj.items()} for k,obj in directory.items()}
    out.write_bytes(gzip.compress(json.dumps(payload,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode(),mtime=0))
    out.with_name('address-index.sha256').write_text(digest(out)+'\n')
    print(json.dumps({k:len(payload[k]) for k in ['sites','blocked','civic']}),payload['eligible_lead_footprints'])
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for k in ('root','cache','ledger','out'):p.add_argument(k,type=Path)
    build(**vars(p.parse_args()))
