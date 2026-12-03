"""Offline premises register. Independent evidence of occupancy must be supplied by the caller."""
import gzip, hashlib, json, math, re, subprocess
from collections import defaultdict
from pathlib import Path
from functools import lru_cache
from address import HERE, parse, norm, units, load
def dist(p,q):
    return math.hypot((p[0]-q[0])*95300,(p[1]-q[1])*111200)
def dig(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def alias(s):return norm(s).replace('上海国金中心','国金中心').replace('二期','2期')
def suite(s):
    return units(s) or bool(re.fullmatch(r'\d{1,4}[A-Z](?:室)?',s))
def office_name(s):return bool(re.search('大厦|大楼|商务中心|写字楼|办公楼',s))
def compile_register(root,operator,owner):
    doors=root.parent/'address-map/doors.geojson'
    if dig(doors)!='0848728d7d66b48eb618c9acd8f34cec3a7052bb6899fcb3c3d7463758e361c3':raise ValueError('OSM edition')
    from shapely.geometry import Point,shape
    regions=[(f['properties']['district'],shape(f['geometry'])) for f in json.loads(Path('data/economy/shanghai-district-boundaries.geojson').read_bytes())['features']]
    refs=defaultdict(list)
    for f in json.loads(doors.read_bytes())['features']:
        p=f['properties'];tags=dict(re.findall(r'"([^"]+)"=>"([^"]*)"',p['other_tags']));rd=norm(tags.get('addr:street'));n=norm(tags.get('addr:housenumber')).removesuffix('号')
        if not rd or not re.fullmatch(r'\d+(?:弄\d+)?',n):continue
        xy=f['geometry']['coordinates'];district=[d for d,g in regions if g.contains(Point(xy))]
        if len(district)!=1:continue
        name=p['name'] or '';complex_site=bool(re.search('园区|园$|校区|基地',name))
        plain=not name and not any(k in tags for k in ['shop','amenity','office','tourism','leisure','barrier','public_transport','railway','historic'])
        refs[rd+n+'号'].append(dict(id='node/'+p['osm_id'],district=district[0],xy=xy,name=name,kind='campus' if complex_site else 'address' if plain or (office_name(name) and not {'shop','amenity','barrier','tourism','leisure','public_transport','railway'}.intersection(tags)) else 'poi'))
    pubhash=dig(operator)
    if pubhash!='ed0a38750d80b017eaa62e6d25a0e980c649019f01a7b9a4801770ce6dc7f5f1':raise ValueError('Operator edition')
    prop=defaultdict(list); seen=set();sites=load().sites
    for m in re.finditer(r'self\.__next_f\.push\(\[1,("(?:\\.|[^"\\])*")\]\)',operator.read_text()):
        t=json.loads(m[1])
        if '"centreMap":{' not in t:continue
        for slug,v in json.JSONDecoder().raw_decode(t.split('"centreMap":',1)[1])[0].items():
            c=v.get('centreCore',{});s=(c.get('displayAddressWithLevel') or {}).get('zhHans') or ''
            if c.get('status')!='Public' or c.get('isDeleted') or '中国上海' not in s:continue
            a=parse(s.replace('中国上海浦东','上海市浦东新区').removeprefix('中国').split('邮编')[0])
            if not a:continue
            k=a.road+a.civic; name=re.sub(r'\d+(?:-\d+)?楼$','',a.tail)
            if not name:continue
            tag=(k,name)
            if tag in seen:continue
            seen.add(tag)
            # Never assume either vendor coordinate field is WGS84. Select an independently
            # named OSM location only when one of the two pins corroborates it within 35m.
            pins=[[p['longitude'],p['latitude']] for p in (c['mapboxCoordinates'],c['chinaCoordinates']) if p]
            pools=[(i,x) for i,x in sites.items() if x['district']==a.district and alias(name) in {alias(z) for z in x['aliases']} and min(dist(x['xy'],p) for p in pins)<=35 and (not x.get('street') or x['street']==a.road) and (not x.get('number') or x['number']==a.civic)]
            prop[k].append(dict(name=name,aliases=sorted({alias(name),alias(re.sub(r'\d+(?:-\d+)?楼$','',(c.get('localizedName') or {}).get('zhHans') or name))}),slug=slug,
                                district=a.district,site=pools[0][0] if len(pools)==1 else None,pins=pins))
    props=[p for entries in prop.values() for p in entries]
    errs=json.loads(subprocess.check_output(['node',HERE/'coordinate-pairs.mjs'],input=json.dumps([p['pins'] for p in props]).encode()))
    # The property owner names the shorter tower alias and civic number explicitly.
    owner_sha=dig(owner)
    if owner_sha!='99d10c68c8f15940b00f07c63d5a1197e94c2346a9ded7112673f06b8ff07516':raise ValueError('Owner edition')
    html=owner.read_text()
    if '<h2>香港兴业中心二座</h2>' not in html or '<p>石门一路288号</p>' not in html:raise ValueError('Owner address')
    torre=next(p for p in prop['石门一路288号'] if p['slug']=='shanghai-hkri-2')
    torre['aliases']=sorted(set(torre['aliases'])|{alias('香港兴业中心二座')})
    torre['owner']=owner_sha
    controls=[]
    for p,err in zip(props,errs):
        _,xy=p.pop('pins')
        # Two fields are a datum check, not two independent witnesses of occupancy.
        if err<=5 and any(d==p['district'] and g.contains(Point(xy)) for d,g in regions):
            if p['site'] and dist(sites[p['site']]['xy'],xy)<=35:controls.append((p['site'],round(dist(sites[p['site']]['xy'],xy),1)))
            p['xy']=xy
    if len(dict(controls))<3:raise ValueError('Insufficient independent datum controls')
    return dict(controls=sorted(set(controls)),owner=owner_sha,osm=dig(doors),operator=pubhash,license='OSM © OpenStreetMap contributors, ODbL 1.0',nodes=refs,properties=prop)
@lru_cache(maxsize=1)
def register():
    p=HERE/'premises.json.gz'
    if dig(p)!=(HERE/'premises.sha256').read_text().strip():raise ValueError('Register digest')
    return json.loads(gzip.decompress(p.read_bytes()))

def resolve(s,family,reg=None,engine=None):
    a=parse(s)
    if not a:return None,'invalid_address'
    reg=register() if reg is None else reg
    engine=load() if engine is None else engine
    k=a.road+a.civic; nodes=reg['nodes'].get(k,[]); props=reg['properties'].get(k,[])
    def hit(i,xy,d,level,evidence,name=None):
        return dict(site=i,xy=xy,district=d,precision=level,method='premises_'+level,anchors=evidence,name=name),None
    selected=[p for p in props if any(alias(a.tail).startswith(v) and suite(alias(a.tail)[len(v):]) for v in p['aliases'])]
    if len(selected)==1 and selected[0]['site']:
        p=selected[0];i=p['site'];x=engine.sites[i]
        if not a.district or x['district']==a.district:return hit(i,x['xy'],x['district'],'building',[i,reg['operator']+':'+p['slug']],x['name'])
    if len(selected)==1 and selected[0].get('xy'):
        p=selected[0]
        # A contradictory same-name mapped site is a hold, even with a valid datum.
        if any(dist(engine.sites[i]['xy'],p['xy'])>100 for v in p['aliases'] for i in engine.names.get(v,[])):
            return None,'property_coordinate_conflict'
        if not a.district or a.district==p['district']:
            return hit('tec:'+p['slug'],p['xy'],p['district'],'address',[reg['operator']+':'+p['slug']]+([p['owner']] if p.get('owner') else []))
    if len(nodes)!=1:return None,'multiple_or_missing_address_points'
    n=nodes[0]
    if a.district and a.district!=n['district']:return None,'district_conflict'
    if n['kind']=='campus':return hit(n['id'],n['xy'],n['district'],'campus',[n['id']])
    if len(props)>1 or len(engine.civic.get(k,{}))>1:return None,'shared_complex'
    if n['kind']=='address' and (suite(a.tail) or (n['name'] and alias(a.tail).startswith(alias(n['name'])) and suite(alias(a.tail)[len(alias(n['name'])):]))):
        return hit(n['id'],n['xy'],n['district'],'address',[n['id']])
    # An incidental POI alone is never a door-number geocode. Require a separately
    # documented building at the exact number, and independent spatial agreement.
    bindings=engine.directory.get(k,{})
    if len(bindings)==1:
        i,docs=next(iter(bindings.items()));x=engine.sites[i];proofs=[v for f,v in docs if f!=family]
        if proofs and x['district']==n['district'] and dist(x['xy'],n['xy'])<=35 and (suite(a.tail) or any(alias(a.tail).startswith(alias(v)) and suite(alias(a.tail)[len(alias(v)):]) for v in x['aliases'])):
            return hit(i,x['xy'],x['district'],'building',[n['id'],i,*proofs],x['name'])
    return None,'unconfirmed_specific_premises'

if __name__=='__main__':
    import sys
    dest=HERE/'premises.json.gz'
    d=compile_register(Path(sys.argv[1]),Path(sys.argv[2]),Path(sys.argv[3]))
    dest.write_bytes(gzip.compress(json.dumps(d,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode(),mtime=0))
    (HERE/'premises.sha256').write_text(dig(dest)+'\n')
