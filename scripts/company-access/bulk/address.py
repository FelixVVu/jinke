"""Shanghai building-level geocoding: parse separately from evidence resolution. No network."""
from collections import defaultdict
from dataclasses import dataclass
from functools import lru_cache
import gzip
import hashlib
import json
from pathlib import Path
import re
import unicodedata

HERE=Path(__file__).parent
DISTRICTS="浦东新区 黄浦区 徐汇区 长宁区 静安区 普陀区 虹口区 杨浦区 闵行区 宝山区 嘉定区 金山区 松江区 青浦区 奉贤区 崇明区".split()
TR=str.maketrans("號樓層棟幢區東園廣廈滬臺","号楼层栋栋区东园广厦沪台")
HAN="〇零一二三四五六七八九十百千两"
DIGITS="零一二三四五六七八九"
def number(s):
    s=s.replace('两','二').replace('〇','零')
    if all(c in DIGITS for c in s):return ''.join(str(DIGITS.index(c)) for c in s)
    # Reject malformed strings rather than inventing a civic number.
    if not re.fullmatch(r'(?:[一二三四五六七八九]千)?(?:零?[一二三四五六七八九]百)?(?:零?[一二三四五六七八九]?十)?(?:零?[一二三四五六七八九])?',s):return s
    n=cur=0
    for c in s:
        if c in DIGITS:cur=DIGITS.index(c)
        else:n+=(cur or 1)*{'十':10,'百':100,'千':1000}[c];cur=0
    return str(n+cur)

def norm(s):
    s=re.sub(r'\s+','',unicodedata.normalize('NFKC',str(s or '')).translate(TR)).upper()
    return re.sub('['+HAN+']+(?=号|弄|栋|座|层|室|楼)',lambda m:number(m[0]),s)

SUITE=r'(?:第?\d{1,4}(?:[-~至]\d{1,4})?(?:楼|层|F)|(?:[A-Z]?\d{1,5}[A-Z]?(?:[-~至]\d{1,5}[A-Z]?)?|[A-Z])(?:单元|室))'
def units(s):return not s or re.fullmatch(r'[,，]?'+SUITE+r'(?:(?:[,，、]|和|以及)?'+SUITE+r'){0,8}',s) is not None
@dataclass(frozen=True)
class Address:
    district:str
    road:str
    civic:str
    tail:str

def parse(s):
    s=norm(s)
    s=re.sub(r'^(?:中国\(上海\)自由贸易试验区|中国上海市|上海市|上海(?=浦东新区))','',s,count=1)
    d=next((d for d in DISTRICTS if s.startswith(d)), '')
    if d:s=s[len(d):]
    # Administrative subdivisions are stripped only after a known city district.
    if d:s=re.sub(r'^[\u3400-\u9fff]{2,8}(?:街道|镇)(?=[\u3400-\u9fff]{2,}(?:路|街|道))','',s,count=1)
    m=re.fullmatch(r'([\u3400-\u9fff·]{2,25}(?:路|道|街|巷))(\d{1,6}(?:弄\d{1,5})?号)(.*)',s)
    if not m or re.search(r'另址|分址|[;；/]|\d{1,6}(?:弄|号)(?!楼|栋)',m[3]):return None
    return Address(d,m[1],m[2],m[3].lstrip(','))

class Geocoder:
    def __init__(self,base,catalog):
        self.sites=catalog['sites'];self.civic=catalog['civic'];self.block=set(catalog['blocked'])
        self.names=defaultdict(list)
        for i,site in self.sites.items():
            for alias in site['aliases']:self.names[alias].append(i)
        self.base=base; self.directory=catalog.get('directory',{})

    def match(self,address,family=None):
        a=parse(address)
        if not a:return None,'unparsed_or_multiple_civic'
        k=a.road+a.civic
        if k in self.block:return None,'ambiguous_civic_evidence'
        refs=self.civic.get(k,{})
        ids=set(refs)
        if k in self.base:ids.add(self.base[k]['site'])
        tail=a.tail
        # Only remove a suite suffix after consuming the whole attested building/child name.
        hits=set()
        if tail and not units(tail):
            full=[tail[:n] for n in range(1,len(tail)+1) if tail[:n] in self.names and units(tail[n:])]
            if not full:return None,'unbound_building_or_tower'
            for name in full:hits.update(self.names[name])
        if len(ids)>1:
            child=hits & ids
            if len(child)==1 and re.search(r'(?:[A-Z0-9东南西北]+(?:座|栋|塔)|[0-9]+号楼|T[0-9]+)',tail):
                ids=child
            else:return None,'competing_civic_footprints'
        if hits and ids and not hits.intersection(ids):return None,'name_civic_conflict'
        if ids:pool=ids
        elif hits:pool={i for i in hits if a.road in self.sites[i]['roads']}
        else:return None,'no_corroborated_footprint'
        if len(pool)!=1:return None,'ambiguous_or_nonadjacent_building'
        i=next(iter(pool));s=self.sites.get(i) or self.base.get(k)
        if not s or (a.district and a.district!=s['district']):return None,'district_conflict'
        if any(s.get(key) and s[key]!=val for key,val in [('street',a.road),('number',a.civic)]):return None,'building_address_conflict'
        if re.search('园区|园$|校区|校园|基地$',s['name']) and not re.search(r'[A-Z0-9东南西北]+(?:座|栋|塔)|[0-9]+号楼',s['name']):
            return None,'campus_requires_specific_building'
        if not ids:
            # A different publisher's explicitly named building at the very same civic number
            # can corroborate a named/adjacent match. Never allow self-corroboration.
            other=self.directory.get(k,{})
            proofs=[ref for fam,ref in other.get(i,[]) if family and fam!=family]
            if set(other)=={i} and proofs:
                return dict(site=i,xy=s['xy'],district=s['district'],name=s['name'],anchors=sorted({i,s['roads'][a.road],*proofs}),method='corroborated_directory'),None
            # Named footprint + independently adjacent road, but the number is not corroborated.
            # Useful for review/diagnostics, never admitted as a proven civic match.
            method='named_road_only'
            evidence=[s['roads'][a.road]]
        else:
            method='confirmed_civic'
            evidence=list(refs.get(i,[]))+([*self.base[k]['anchors']] if k in self.base else [])
        return dict(site=i,xy=s['xy'],district=s['district'],name=s['name'],anchors=sorted({i,*evidence}),method=method),None

@lru_cache(maxsize=1)
def load():
    catalog=HERE/'address-index.json.gz'
    if hashlib.sha256(catalog.read_bytes()).hexdigest()!=(HERE/'address-index.sha256').read_text().strip():raise ValueError('Address catalog seal mismatch')
    return Geocoder(json.loads((HERE/'osm-addresses.json').read_bytes())['rows'],json.loads(gzip.decompress(catalog.read_bytes())))
