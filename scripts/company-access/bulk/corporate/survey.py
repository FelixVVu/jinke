"""Whole-edition corporate-office screen; no individual lookups or paid geocoding."""
import argparse
from collections import Counter
from datetime import date
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unicodedata
from lxml import html

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from address import load, norm
from premises import resolve
PBF = '266810d74d268c58f37685c0e33efe22547d347bcfc7c93944371d25c8833301'
TYPES = {'company','it','research','consulting','advertising_agency','architect','engineer','publisher','logistics'}
COMPANY = re.compile(r'(有限公司|股份公司|合伙企业|分公司)$')
EXCLUDE = re.compile(r'停车|门岗|营业厅|事务所|厂房|生产基地|派遣|人力资源|劳务|餐饮|物业|厂区|宿舍|代理店|物流园|[大广]厦$|大楼$|园区$')
def digest(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(p,x): p.write_text(json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(',',':'))+'\n')
def read(p): return json.loads(p.read_bytes())
def editions(): return read(HERE/'editions.json')

def capture(root,entries):
    """One reservation per URL; no redirects/retries or automatic edition rollover."""
    for key,e in entries.items():
        p=root/key
        if not p.exists():
            with (root/(key+'.reserved')).open('x') as f:f.write(e['url'])
            part=root/(key+'.part')
            subprocess.run(['curl','--fail','--silent','--show-error','--proto','=https','--max-time','18','--max-filesize',str(e['max_bytes']),e['url'],'-o',str(part)],check=True)
            if digest(part)!=e['sha256']:raise ValueError('edition drift: '+key)
            part.replace(p)
        if digest(p)!=e['sha256']:raise ValueError('edition drift: '+key)

def address_anchor(address,family):
    a,why=load().match(address,family)
    if a and a['method']!='named_road_only':return dict(a,precision='building')
    if why in {'district_conflict','building_address_conflict','name_civic_conflict'}:return None
    a,_=resolve(address,family)
    return a if a and a['precision'] in {'building','address'} else None

def gleif(page):
    for r in page['data']:
        a=r['attributes'];e=a['entity'];h=e['headquartersAddress'];l=e['legalAddress']
        n=e['legalName']['name'];s=''.join(h['addressLines'])
        if h['country']!='CN' or h['region']!='CN-SH':why='outside_shanghai'
        elif e['status']!='ACTIVE' or e['category']!='GENERAL' or a['registration']['status']!='ISSUED':why='not_current_general_entity'
        elif a['registration']['corroborationLevel']!='FULLY_CORROBORATED':why='identity_not_corroborated'
        elif norm(s)==norm(''.join(l['addressLines'])):why='headquarters_repeats_registration'
        elif not COMPANY.search(n) or EXCLUDE.search(n+s) or not s:why='identity_or_site_unsuitable'
        else:why=None
        yield dict(name=n,address=s,locator=r['id'],reason=why)

def workplaces(doc):
    lines=[p.text_content().strip() for p in html.fromstring(doc.decode('utf8')).xpath('//p') if p.text_content().strip()]
    for i,t in enumerate(lines):
        if t!='招募岗位：':continue
        name=lines[i-1];end=next((j for j in range(i+1,len(lines)) if lines[j]==t),len(lines))
        addresses=[x.split('：',1)[1].strip() for x in lines[i+1:end] if x.startswith('工作地址：')]
        role=lines[i+1];address=addresses[0] if len(addresses)==1 else ''
        why=None
        if not COMPANY.search(name) or EXCLUDE.search(name+address):why='not_corporate_office'
        elif not re.search(r'研发|设计|运营|软件|工程师|助理|翻译|单证',role) or re.search(r'现场|驻场|操作工|维修|安装|销售员',role):why='worksite_role_uncertain'
        elif not address:why='missing_unique_worksite'
        yield dict(name=name,address=address,locator=str(i),role=role,reason=why)

def osm_extract(pbf):
    if digest(pbf)!=PBF:raise ValueError('Unsealed Shanghai PBF')
    queries={
      'node':"""SELECT osm_id,osm_timestamp,name,barrier,other_tags FROM points WHERE name IS NOT NULL AND other_tags LIKE '%"office"=>%'""",
      'area':"""SELECT osm_id,osm_way_id,osm_timestamp,name,office,barrier,landuse,shop,amenity,building,other_tags,ST_PointOnSurface(geometry) AS geometry,ST_MaxX(geometry)-ST_MinX(geometry) AS dx,ST_MaxY(geometry)-ST_MinY(geometry) AS dy FROM multipolygons WHERE office IS NOT NULL AND name IS NOT NULL"""}
    with tempfile.TemporaryDirectory() as td:
        td=Path(td);cfg=td/'osmconf.ini'
        base=Path('/usr/share/gdal/osmconf.ini')
        cfg.write_text(base.read_text().replace('osm_timestamp=no','osm_timestamp=yes'))
        for k,q in queries.items():
            p=td/(k+'.json')
            subprocess.run(['ogr2ogr','-oo','CONFIG_FILE='+str(cfg),'-f','GeoJSON',*(['-dialect','SQLite'] if k=='area' else []),str(p),str(pbf),'-sql',q],check=True,timeout=90)
            for f in read(p)['features']:
                props=f['properties'];tags=dict(re.findall(r'"([^"]+)"=>"([^"]*)"',props.get('other_tags') or ''))
                loc=('way/'+props['osm_way_id'] if props.get('osm_way_id') else ('relation/' if k=='area' else 'node/')+props['osm_id'])
                yield dict(id=loc,xy=f['geometry']['coordinates'],name=props['name'],tags={**tags,**{s:str(v) for s,v in props.items() if s in ('office','barrier','landuse','shop','amenity','building') and v}},
                           stamp=(props.get('osm_timestamp') or '')[:10],large=max(props.get('dx',0),props.get('dy',0))>0.0015)

def mapped(r,asof):
    t=r['tags'];name=t.get('name:zh-Hans') or t.get('name:zh') or r['name'];name=unicodedata.normalize('NFKC',name)
    kind=t.get('office');rd=t.get('addr:street','');no=t.get('addr:housenumber','')
    uncertain=any(k in t for k in ('shop','amenity','barrier','disused:office','abandoned:office','construction','demolished:office','industrial')) or t.get('landuse')=='industrial' or t.get('building') in {'factory','industrial','warehouse','construction'}
    if kind not in TYPES:why='other_office_type'
    elif r['large'] or uncertain or EXCLUDE.search(name):why='not_specific_office'
    elif not COMPANY.search(name):why='no_unambiguous_corporate_identity'
    elif not re.fullmatch(r'.{1,24}(路|道|街|巷)',rd) or not re.fullmatch(r'\d+(?:弄\d+)?号?',no.strip()):why='no_specific_civic_address'
    elif not r['stamp'] or not 0<=(asof-date.fromisoformat(r['stamp'])).days<=1096:why='old_or_undated_map_feature'
    else:why=None
    return dict(name=name,alias=t.get('name:en'),address=rd+no.strip().removesuffix('号')+'号' if rd and no else '',locator=r['id'],type=kind,stamp=r['stamp'],
                reason=why,anchor={'xy':r['xy'],'precision':'mapped','site':r['id']} if not why else None)

def screen(root,pbf=None):
    root.mkdir(parents=True,exist_ok=True)
    entries=editions()
    corp={k:v for k,v in entries.items() if v['adapter'] in ('gleif','workplaces')}
    capture(root,corp)
    counts={};rows=[]
    for key,e in corp.items():
        batch=list(gleif(read(root/key)) if e['adapter']=='gleif' else workplaces((root/key).read_bytes()))
        if not batch:raise ValueError('Unexpected empty directory')
        for r in batch:
            if not r['reason']:
                r['anchor']=address_anchor(r['address'],e['adapter'])
                if not r['anchor']:r['reason']='no_precise_geocode'
            r.update(family=e['adapter'],source_url=e['url'],digest=e['sha256'])
        rows.extend(batch);counts[key]=dict(Counter(r['reason'] or 'located' for r in batch))
    if pbf:
        batch=[mapped(x,date(2026,12,3)) for x in osm_extract(pbf)]
        for r in batch:r.update(family='osm',source_url='https://www.openstreetmap.org/'+r['locator'],digest=PBF)
        rows.extend(batch);counts['osm']=dict(Counter(r['reason'] or 'located' for r in batch))
    dump(root/'screen.json',[r for r in rows if not r['reason']]);dump(root/'dispositions.json',rows);dump(root/'counts.json',counts)
    return counts
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('root',type=Path);p.add_argument('--osm',type=Path);args=p.parse_args()
    print(json.dumps(screen(args.root,args.osm),indent=2))
