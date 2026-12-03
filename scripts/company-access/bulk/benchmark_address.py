"""Replay an address-only projection; private mode also repeats historical identity vetoes."""
import argparse
from collections import Counter
import json
from pathlib import Path
import subprocess
import tempfile
import time
from address import HERE,load
from sources import match
from premises import resolve

def benchmark(private=None):
    rows=json.loads((HERE/'address-benchmark.json').read_bytes())
    old=json.loads((HERE/'osm-addresses.json').read_bytes())['rows']
    names=[]
    if private:
        for p in sorted(private[0].glob('*.rows.json')):
            names.extend(json.loads(p.read_bytes())['records'])
        assert len(names)==len(rows)
    result={}
    operator_matches=sum(f=='operator' and reason in {'prior_identity_overlap','staged_mapped_office'} for f,_,reason,_ in rows)
    for version in ['before','after','register']:
        start=time.perf_counter()
        engine=load() if version!='before' else None
        counts=Counter();out=[]
        for n,(fam,addr,prev,gold) in enumerate(rows):
            if private:assert names[n]['address']==addr and names[n]['reason']==prev
            if fam=='operator' or prev=='missing_office_fields':continue
            s,why=engine.match(addr,fam) if engine else match(addr,old)
            if version=='register' and (not s or s.get('method')=='named_road_only') and why not in ('district_conflict','building_address_conflict','name_civic_conflict'):
                candidate,_=resolve(addr,fam)
                if candidate and candidate['precision']!='campus':
                    s=candidate;counts['new_'+s['precision']]+=1
            if gold:counts['reference_rows']+=1
            if not s:continue
            if s.get('method')=='named_road_only':
                counts['uncorroborated']+=1;continue
            counts['bound']+=1
            if gold:counts['agree' if gold==s['site'] else 'wrong']+=1
            if prev=='no_unique_addressed_footprint':counts['of_398']+=1
            out.append(dict(name=names[n]['name'] if private else '',anchor=s,prior=prev))
        with tempfile.NamedTemporaryFile('w') as f:
            json.dump(out,f);f.flush()
            res=json.loads(subprocess.check_output(['node',HERE/'check.mjs',f.name,*([str(private[1])] if private else [])]))
        counts['in_reach']=sum(50 in r['reach'] for r in res)+operator_matches
        counts['cells_civic']=len({(int(r['anchor']['xy'][0]*100),int(r['anchor']['xy'][1]*100)) for r in res if 50 in r['reach']})
        if private:counts.update(r['reason'] for r in res if r['prior'] in ('unbound_building_or_unit','no_unique_addressed_footprint'))
        result[version]=dict(counts,seconds=round(time.perf_counter()-start,4))
    assert len(rows)==554 and result['before']['in_reach']==38
    assert not result['after'].get('wrong') and result['after']['bound']>result['before']['bound']
    assert result['register']['in_reach']==45 and not result['register'].get('wrong')
    return result
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--private',nargs=2,type=Path)
    print(json.dumps(benchmark(p.parse_args().private),indent=2))
