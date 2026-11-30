"""Hard geocoding gates for the private directory release. No network, fuzzy names or park centroids.

Usage (from repo root): python scale_geo.py offline-output/company-access/scale-v26
Requires GDAL CLI with OSM/SQLite and the project's shapely>=2.
"""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile
import unicodedata

from scale_municipal import pairs, HASH as municipal_hash
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

OFFICE_BUILDINGS = {'yes','office','commercial','skyscraper','tower','research_institute','mixed_use','retail'}
# Named matches require a specific building, not a campus, neighborhood, podium or project.
NAMED = re.compile(r'大厦|大楼|写字楼|办公楼|办公塔|金融中心|商务中心|环球中心|国际中心|商务广场|国际广场|企业中心|广场|中心大楼')
DISALLOWED = re.compile(r'公寓|小区|住宅|宿舍|别墅|地铁站|停车场|在建|施工|厂房|社区|村委')
CIVIC = re.compile(r'([\u3400-\u9fffA-Za-z0-9·]{2,32}?(?:大道|公路|大街|路|街|道|巷))([0-9]{1,6})(号|弄)')
TOWER = re.compile(r'(?:[A-Z]|[一二三四五六七八九十\d]+)(?:号?(?:楼|栋|幢|塔|座))|(?:东|西|南|北|主|副)(?:塔|楼|座)|T\d+(?=\D|$)',re.I)
# A floor or a suite is not a separate building. 6楼 usually means sixth floor; 6号楼 means building six.
FLOOR = re.compile(r'^\d+楼$')
MULTI = re.compile(r'\d+\s*[-~至、]\s*\d+号|(?:号|弄)\s*[、;；/]\s*\d+号')
DIRS = ['浦东新区','黄浦区','徐汇区','长宁区','静安区','普陀区','虹口区','杨浦区','闵行区','宝山区','嘉定区','金山区','松江区','青浦区','奉贤区','崇明区']
BRAND_STOP = {'上海','中国','科技','集团','股份','有限','公司','中心','研发','办公','投资','发展'}


def norm(v):
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', str(v or '')))


def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def out(p,d):
    f=p.with_name(p.name+'.new')
    f.write_text(json.dumps(d,ensure_ascii=False,sort_keys=True,separators=(',',':')))
    f.replace(p)


def tags(s):
    return dict(re.findall(r'"([^"]+)"=>"([^"]*)"',s or ''))


def getjson(p):
    return json.loads(p.read_bytes())


def tower_ids(s):
    return {i.upper() for i in TOWER.findall(norm(s)) if not FLOOR.fullmatch(i)}

def brand_tokens(s):
    han=''.join(re.findall(r'[\u3400-\u9fff]+',norm(s)))
    return {han[i:i+n] for n in range(2,min(6,len(han))+1) for i in range(len(han)-n+1)
            if han[i:i+n] not in BRAND_STOP}


def road_keys(addr,roads):
    s=norm(addr)
    if MULTI.search(s):return []
    result=[]
    for m in CIVIC.finditer(s):
        # Remove explicit administrative prefixes only; never mistake 新浦东南路 for 浦东南路.
        t=re.split(r'上海市?|中国|浦东新区|[\u3400-\u9fff]{2,6}区|[\u3400-\u9fff]{2,12}街道|[\u3400-\u9fff]{2,8}镇',m[1])[-1]
        if t in roads:
            result.append((t,m[2],m[3],m.end()))
    return result


def named_refs(addr, start, byname):
    # A name must begin at the civic prefix (not a coincidental suffix inside another tower's name).
    tail=norm(addr)[start:].lstrip(',(（，、-')
    names=[v for v in byname if tail.startswith(v)]
    if not names:return []
    longest=max(names,key=len)
    return byname[longest]


def extract(pbf,folder):
    manifest=folder/'map-index.json'; h=digest(pbf)
    sources={
      'footprints':"""SELECT osm_id,osm_way_id,name,building,other_tags,geometry FROM multipolygons WHERE building IS NOT NULL""",
      'roads':"""SELECT osm_id,name,geometry FROM lines WHERE highway IS NOT NULL AND name IS NOT NULL""",
      'doors':"""SELECT osm_id,name,other_tags,geometry FROM points WHERE other_tags LIKE '%addr:housenumber%' AND other_tags LIKE '%addr:street%'""",
    }
    def sql_digest(s):return hashlib.sha256(s.encode()).hexdigest()
    meta=getjson(manifest) if manifest.exists() else {}
    valid=meta.get('pbf_sha256')==h
    for key,sql in sources.items():
        dest=folder/(key+'.geojson')
        old=meta.get('layers',{}).get(key,{}) if valid else {}
        if dest.exists() and old.get('sha256')==digest(dest) and old.get('query')==sql_digest(sql):continue
        with tempfile.TemporaryDirectory(dir=folder) as t:
            tmp=Path(t)/'features.geojson'
            subprocess.run(['ogr2ogr','-f','GeoJSON',str(tmp),str(pbf),'-dialect','SQLite','-sql',sql],check=True)
            tmp.replace(dest)
        meta.setdefault('layers',{})[key]={'sha256':digest(dest),'query':sql_digest(sql)}
    meta['pbf_sha256']=h
    out(manifest,meta)
    return meta


class Index:
    def __init__(self, footprints,roads,doors,districts):
        self.rows=[];self.geoms=[];self.xy=[];self.names=defaultdict(list);self.street=defaultdict(list)
        self.road_geoms=defaultdict(list);self.by_ids={};self.blocked=defaultdict(list)
        self.districts={f['properties']['district']:shape(f['geometry']) for f in districts}
        self.district_cache={}
        for f in roads:
            p=f['properties']; self.road_geoms[norm(p['name'])].append((p['osm_id'],shape(f['geometry'])))
        for f in footprints:
            p=f['properties'];g=shape(f['geometry'])
            if not g.is_valid or g.is_empty:continue
            c=g.representative_point();tag=tags(p.get('other_tags')); name=norm(p.get('name'))
            ident='way/'+p['osm_way_id'] if p.get('osm_way_id') else 'relation/'+p['osm_id']
            self.by_ids[ident]=len(self.rows)
            self.xy.append(c); self.geoms.append(g)
            self.rows.append((ident,name,p.get('building'),tag))
            slot=len(self.rows)-1
            if len(name)>=4 and NAMED.search(name) and not DISALLOWED.search(name):self.names[name].append(slot)
            rd,num=norm(tag.get('addr:street')),norm(tag.get('addr:housenumber'))
            if rd and re.fullmatch(r'\d+号?',num):
                self.street[(rd,num.rstrip('号'),'号')].append((slot,ident))
        tree=STRtree(self.geoms)
        for f in doors:
            p=f['properties'];tag=tags(p.get('other_tags')); rd,num=norm(tag.get('addr:street')),norm(tag.get('addr:housenumber'))
            if not rd or not re.fullmatch(r'\d+号?',num):continue
            point=shape(f['geometry']); key=(rd,num.rstrip('号'),'号'); ref='node/'+p['osm_id']
            hits=tree.query(point,predicate='intersects')
            if len(hits)==1:self.street[key].append((int(hits[0]),ref))
            else:self.blocked[key].append(ref)
        self.roadnames=set(self.road_geoms)|{k[0] for k in self.street}
        self.pins=defaultdict(list);self.municipal={};self.municipal_names={}
        self.aliases=[]
        for _,name,_,tag in self.rows:
            self.aliases.append({norm(x) for x in [name,tag.get('name:zh'),tag.get('name:en'),tag.get('brand'),tag.get('operator')] if x})

    def district(self,i):
        if i not in self.district_cache:
            ds=[k for k,g in self.districts.items() if g.covers(self.xy[i])]
            self.district_cache[i]=ds[0] if len(ds)==1 else None
        return self.district_cache[i]

    def add_historic(self,rows):
        # POIs bind an independent physical footprint only when the exact civic + exact
        # building name agree AND the original WGS84 pin lies inside that footprint.
        for r in rows:
            s=norm(r.get('address')); civil=road_keys(s,self.roadnames)
            if len(civil)!=1 or r.get('possible_duplicate') in (True,'true'):continue
            rd,num,mark,start=civil[0];irows=named_refs(s,start,self.names)
            if len(irows)!=1:continue
            i=irows[0]
            try:p=Point(float(r['longitude_wgs84']),float(r['latitude_wgs84']))
            except (KeyError,ValueError,TypeError):continue
            if self.geoms[i].covers(p) and self.district(i)==r.get('district'):
                self.pins[(i,rd,num,mark)].append(r['amap_poi_id'])

    def match(self,c):
        s=norm(c['address']); civil=road_keys(s,self.roadnames)
        if MULTI.search(s) or len(civil)!=1:return None,'single_civic_address_not_bound'
        rd,num,mark,start=civil[0]; key=(rd,num,mark)
        if mark=='弄':return None,'lane_or_campus_requires_subbuilding'
        if re.match(r'\d+号',s[start:]) or re.search(r'(?:另址|分址|地址二|[;；/])',s):return None,'multiple_addresses'
        if any(d in s for d in ('园区','产业园','工业园','科技园','软件园','孵化园','小区')):return None,'campus_requires_specific_building'
        hit=named_refs(s,start,self.names); tagsites=self.street.get(key,[])
        if self.blocked.get(key):return None,'ambiguous_address_nodes'
        cityids=self.municipal.get((rd,num),[])
        tripod=False
        if not hit and not cityids and (municipal:=self.municipal_names.get((rd,num))):
            tokens=brand_tokens(c['name'])
            candidates=[]
            for i,aliases in enumerate(self.aliases):
                common={t for t in tokens if any(t in norm(m) for m in municipal) and any(t in a for a in aliases)}
                if common:candidates.append((i,max(common,key=len)))
            if len(candidates)==1:
                cityids=[candidates[0][0]];tripod=True
        ids={x[0] for x in tagsites}|set(cityids)
        if len(ids)>1:return None,'multiple_buildings_at_address'
        if len(hit)>1:return None,'multiple_named_buildings'
        if hit and ids and hit[0] not in ids:return None,'address_and_building_disagree'
        if not hit and not ids:return None,'no_independent_building_match'
        i=hit[0] if hit else next(iter(ids))
        ident,name,btype,tag=self.rows[i]; district=self.district(i);point=self.xy[i]
        if btype not in OFFICE_BUILDINGS or DISALLOWED.search(name):return None,'ineligible_building_use'
        if not hit and NAMED.search(s[start:]):return None,'named_building_mismatch'
        if tower_ids(s[start:])-tower_ids(name):return None,'tower_not_corroborated'
        if self.geoms[i].area>.000015:return None,'large_footprint_requires_subbuilding'
        if not district or c.get('district') and c['district']!=district or any(d!=district and d in s for d in DIRS):return None,'district_conflict'
        if any(t in s for t in ['北京市','苏州市','江苏省','杭州市','浙江省']):return None,'city_conflict'
        # Explicit, contradictory OSM tags override any matching name/road.
        if tag.get('addr:street') and norm(tag['addr:street'])!=rd or tag.get('addr:housenumber') and norm(tag['addr:housenumber']).rstrip('号')!=num:return None,'building_address_conflict'
        anchors=[ident]
        if tripod:method='municipal_brand_tripod';anchors+=['pudong-register:'+municipal_hash]
        elif cityids and not tagsites:method='municipal_civic_and_named_footprint';anchors+=['pudong-register:'+municipal_hash]
        elif ids:method='exact_addressed_footprint';anchors += sorted({t[1] for t in tagsites if t[1]!=ident})
        elif pids:=self.pins.get((i,rd,num,mark)):method='named_footprint_and_inside_address_pin';anchors+=sorted(set(pids))
        else:
            # No street-address interpolation. A full name on the directory row and a
            # unique full building name on the map establish the physical building;
            # verify the named street passes within ~55 m of its edge.
            if not hit:return None,'no_named_footprint'
            matches=[(self.geoms[i].distance(line),id) for id,line in self.road_geoms.get(rd,())]
            if not matches or min(matches)[0]>.0005:return None,'named_street_not_adjacent'
            anchors+=['way/'+str(min(matches)[1])];method='unique_named_footprint_and_abutting_street'
        return {'site':'osm:'+ident,'building':name or None,'coordinates':[point.x,point.y],'district':district,'anchor':anchors,'method':method},None


def main(scale):
    folder=scale/'geo';folder.mkdir(parents=True,exist_ok=True)
    prior=scale.parent/'building-v1'; pbf=prior/'shanghai.osm.pbf'
    receipt=getjson(prior/'checkpoint.json')['sources']['shanghai.osm.pbf']
    if receipt['state']!='ok' or digest(pbf)!=receipt['sha256']:raise ValueError('Corrupt or unsealed Shanghai OSM archive')
    meta=extract(pbf,folder)
    ix=Index(*(getjson(folder/(k+'.geojson'))['features'] for k in ['footprints','roads','doors']),getjson(Path('data/economy/shanghai-district-boundaries.geojson'))['features'])
    history=getjson(scale.parent/'external-pass-20261120-final/audit/review-history.json')
    municipal_path=scale/'law/geo/municipal.pdf'
    if not municipal_path.exists():
        municipal_path=scale.parent/'scale-v26/law/geo/municipal.pdf'
    for addr,names in pairs(municipal_path).items():
        ix.municipal_names[addr]=names
        if len(names)!=1:continue
        ids=ix.names.get(next(iter(names)),[])
        if len(ids)==1 and ix.district(ids[0])=='浦东新区':ix.municipal[addr]=ids
    ix.add_historic(i['row'] for b in history['batches'] for i in b['rows'])
    m=[];h=[];inputfiles={}
    for p in sorted(scale.glob('*/claims.json')):
        inputfiles[p.parent.name]=digest(p)
        for claim in getjson(p):
            d={k:claim[k] for k in ['name','address','source_url','locator']};d['family']=p.parent.name
            match,reason=ix.match(claim)
            if match:m.append(dict(d,**match))
            else:h.append(dict(d,reason=reason))
    out(folder/'matches.json',m);out(folder/'holds.json',h)
    summary={'pbf_sha256':meta['pbf_sha256'],'footprints':len(ix.rows),'unique_street_numbers':len(ix.street),'historical_pin_bindings':len(ix.pins),'matched':len(m),'held':len(h),'methods':dict(Counter(v['method'] for v in m)),'holds':dict(Counter(v['reason'] for v in h)),'inputs':inputfiles}
    out(folder/'summary.json',summary);print(json.dumps(summary,ensure_ascii=False))
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('scale',type=Path);main(parser.parse_args().scale)
