"""Code-driven, cache-only address batch; acquisition queue and campus holds stay offline."""
from collections import Counter,defaultdict
from datetime import date
from functools import lru_cache
from pathlib import Path
import json,sys,subprocess,time
from premises import HERE,parse,norm,resolve,dig
from sources import ADAPTERS
from address import load

def batch(cache,ledger,out):
    out.mkdir(parents=True,exist_ok=True);start=time.monotonic();rows=[];freq=Counter();counts=Counter()
    manifest=json.loads((HERE/'editions.json').read_bytes())
    for e in manifest:
        if e['edition'] not in {'municipal-2026-04','c7671465'}:continue
        doc=e['documents'][0];p=cache/(doc['sha256']+Path(doc['file']).suffix)
        if dig(p)!=doc['sha256']:raise ValueError('Directory source changed')
        records=ADAPTERS[e['family']]([p],e,date(2026,12,1));names=Counter(norm(r['name']) for r in records)
        for r in records:
            if r['reason'] or names[norm(r['name'])]!=1:continue
            prev,why=load().match(r['address'],e['family'])
            if prev and prev['method']!='named_road_only':continue
            a=parse(r['address'])
            if a:freq[(a.district,a.road,a.civic)]+=1
            if why in ('district_conflict','building_address_conflict','name_civic_conflict'):continue
            rows.append(dict(r,family=e['family'],url=doc['url'],digest=doc['sha256']))
    cache_match=lru_cache(maxsize=None)(resolve)
    # Sort demand keys once. Preserve the exact child/suite within a shared civic key.
    def priority(r):
        a=parse(r['address'])
        k=(a.district,a.road,a.civic) if a else ('','','')
        return (-freq[k],k,r['address'],r['locator'])
    holds=[]
    matches=[]
    for r in sorted(rows,key=priority):
        anchor,why=cache_match(r['address'],r['family'])
        if not anchor or anchor['precision']=='campus':
            reason='campus_only' if anchor else why
            holds.append(dict(locator=r['locator'],family=r['family'],address=r['address'],reason=reason,anchor=anchor))
            counts[reason]+=1;continue
        matches.append(dict(r,anchor=anchor))
    dump=lambda f,d:(out/f).write_text(json.dumps(d,ensure_ascii=False,sort_keys=True))
    queue=[dict(district=d,road=s,civic=n,rows=c,rd_priority=bool(d=='浦东新区' and s in {'科苑路','祖冲之路','张江路','碧波路','盛夏路','蔡伦路','哈雷路','金科路'})) for (d,s,n),c in freq.items()]
    dump('address-demand.json',sorted(queue,key=lambda x:(-x['rows'],-x['rd_priority'],x['district'],x['road'],x['civic'])))
    dump('holds.json',holds)
    dump('matches.json',matches)
    checked=json.loads(subprocess.check_output(['node',HERE/'check.mjs',out/'matches.json',ledger]))
    dump('checked.json',checked);counts.update(r['reason'] for r in checked)
    subprocess.run(['node',HERE/'premises_release.mjs',ledger/'v27-sealed',out/'release'],input=json.dumps(sorted(checked,key=lambda r:(r['family'],r['locator']))).encode(),check=True)
    print(dict(matches=len(matches),addresses=len(freq),precision=dict(Counter(r['anchor']['precision'] for r in checked)),dispositions=dict(counts),seconds=round(time.monotonic()-start,3)))
if __name__=='__main__':batch(*(Path(x) for x in sys.argv[1:]))
