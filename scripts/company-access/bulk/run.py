"""Deterministic bulk screening. Emits staging rows locally; never imports or deploys."""
import argparse
from collections import Counter
from datetime import date
import fcntl
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import tempfile
import time
from urllib.parse import urlsplit

from sources import ADAPTERS, clean
from address import load as load_geocoder
from capture import dump

B=Path(__file__).resolve().parent
VERSION='bulk/1'
MAX_REQUESTS=6
MAX_BYTES=3_000_000
LIMIT_ROWS=1000
HOSTS={'cpa-directory':'english.shanghai.gov.cn','fund-register':'www.csrc.gov.cn','single-site-tenants':'www.germancentreshanghai.com'}
def fingerprint(value):
    return sha256(json.dumps(value,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
def identity(value):
    # Never strip legal suffixes or infer affiliates; loose matches are veto-only below.
    return re.sub(r'\s+','',clean(value)).casefold()

def get(doc,family,folder,db,save,metrics,cache):
    u=urlsplit(doc['url']);expected=doc.get('sha256')
    # Only the audited single-address operator has rotating, first-seen editions.
    if expected is None:
        allowed=json.loads((B.parent/'buildings/sources.json').read_bytes())
        if family!='single-site-tenants' or doc['file'] not in ('rolling.pdf','gc-cn.html') or allowed[doc['file']]!=doc['url'] or not re.fullmatch(r'20[0-9]{2}-(0[1-9]|1[0-2])',doc.get('month','')):
            raise ValueError('Unpinned directory document')
    k=expected or fingerprint([doc['url'],doc['month']])
    if u.scheme!='https' or u.netloc!=HOSTS[family] or u.fragment or not re.fullmatch('[0-9a-f]{64}',k):
        raise ValueError('Unapproved directory document')
    suffix=Path(doc['file']).suffix
    dest=folder/(k+suffix)
    if not dest.exists():
        if cache:
            data=(cache/doc['file']).read_bytes()
        else:
            if k in db['spent']:raise ValueError('Reserved document has no recoverable bytes')
            if metrics['requests']>=MAX_REQUESTS:raise ValueError('Request budget exhausted')
            db['spent'][k]='reserved';save()     # before any HTTP call, including failures
            metrics['requests']+=1
            temp=dest.with_suffix('.part')
            res=subprocess.run(['curl','--silent','--show-error','--proto','=https','--max-time','18',
                                '--max-filesize',str(MAX_BYTES),'--write-out','%{http_code}','--output',str(temp),doc['url']],
                               capture_output=True)
            if res.returncode or res.stdout!=b'200':raise ValueError('Publisher unavailable or redirected')
            data=temp.read_bytes();temp.unlink()
            metrics['download_bytes']+=len(data)
        if len(data)>MAX_BYTES or (expected and sha256(data).hexdigest()!=expected):raise ValueError('Changed or oversize source')
        temp=dest.with_suffix('.part');temp.write_bytes(data);temp.replace(dest)
        db['spent'][k]=sha256(data).hexdigest();save()
    if sha256(dest.read_bytes()).hexdigest()!=(expected or db['spent'].get(k)):raise ValueError('Corrupt source cache')
    return dest

def candidates(edition,paths,index,asof,private):
    rows=ADAPTERS[edition['family']](paths,edition,asof)
    if not 0<len(rows)<=LIMIT_ROWS or len({r['locator'] for r in rows})!=len(rows):raise ValueError('Row integrity/volume')
    for r in rows:
        if r['reason']:continue
        if edition['family']=='single-site-tenants':
            r['anchor']=index['operator']
        else:
            anchor,reason=load_geocoder().match(r['address'],edition['family'])
            if anchor and anchor['method']=='named_road_only':
                r['suggested_site']=anchor['site'];reason='street_number_not_corroborated'
            elif anchor:r['anchor']=anchor
            r['reason']=reason
    names=Counter(identity(r['name']) for r in rows)
    for r in rows:
        if not r['reason'] and names[identity(r['name'])]>1:
            r.pop('anchor',None);r['reason']='repeated_identity'
    with tempfile.NamedTemporaryFile(mode='w') as f:
        json.dump(rows,f,ensure_ascii=False);f.flush()
        return json.loads(subprocess.check_output(['node',B/'check.mjs',f.name,*([str(private)] if private else [])],timeout=45))

def run(root,asof,cache=None,private=None,editions=None,current_operator=False,carry_benchmark=False):
    root.mkdir(parents=True,exist_ok=True)
    index_path=B/'osm-addresses.json'
    if sha256(index_path.read_bytes()).hexdigest()!='b25da919622ced4bd46f5b8ff0f50c520d786163c5482a3c26e64138903ccf35':
        raise ValueError('Anchor seal mismatch')
    index=json.loads(index_path.read_bytes())
    # Pin policy, geometry and the absence/presence of the private veto in separate checkpoints.
    guard=fingerprint([VERSION, bool(private), carry_benchmark, *[sha256(p.read_bytes()).hexdigest() for p in
        [index_path,B/'address.py',B/'address-index.sha256',B/'sources.py',B/'check.mjs',B/'run.py', B.parent/'buildings/civic.py', B.parent/'buildings/extract.py',
         B.parent/'buildings/release.mjs',B.parent/'common.mjs',Path('web/src/company-access/model.js'),
         Path('web/public/data/reach-areas.geojson')]]])
    manifest=editions if editions is not None else json.loads((B/'editions.json').read_bytes())
    if current_operator:
        month=asof.strftime('%Y-%m')
        template=next(e for e in manifest if e['family']=='single-site-tenants')
        if month>template['edition'][-7:]:
            manifest=[*manifest,dict(family=template['family'],edition='german-centre-'+month,month=month,
                documents=[dict(url=d['url'],file=d['file'],month=month) for d in template['documents']])]
    if len(manifest)>10 or len({e['edition'] for e in manifest})!=len(manifest):raise ValueError('Manifest not bounded or unique')
    with (root/'lock').open('w') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        t=time.monotonic();ledger=root/'checkpoint.json'
        db=json.loads(ledger.read_bytes()) if ledger.exists() else dict(guard=guard,spent={},editions={},families={},seen={})
        if not ledger.exists() and carry_benchmark:
            seed=json.loads((B/'closed-editions.json').read_bytes())
            db.update(editions=seed['editions'],families=seed['families'],seen=seed['seen'])
            dump(ledger,db)
        old={ (False,True):'e23bf7eb6c23ce79c724c554fbb9da162c611f3639f63922bd22422e7fb76128',
              (False,False):'a71220a9474cd23f7de4a9da15aadd1c9c7169acb984c6c65be5af5f92402fbc',
              (True,True):'edb6235d273db04f8e9dd957ef0fa78b942d212d3a7f8229ec00a25740018c95',
              (True,False):'e8362dfd447d2994eb6f6e273025eff0da0f88a4d8a064bc3e19926140d12d0e'}
        if db['guard']==old[(bool(private),carry_benchmark)]:
            db.update(previous_guard=db['guard'],guard=guard);dump(ledger,db)
        if db['guard']!=guard:raise ValueError('Policy/input change: explicit checkpoint migration required')
        save=lambda: dump(ledger,db)
        metrics=dict(requests=0,download_bytes=0,processed_rows=0,skipped_editions=0,low_yield_skips=0)
        receipt={}; locators=db.setdefault('locators',[])
        for e in manifest:
            name=e['edition'];family=e['family']
            if not re.fullmatch('[a-z0-9-]{1,64}',name) or family not in ADAPTERS:raise ValueError('Unknown directory')
            signature=fingerprint(e)
            if name in db['editions']:
                prev=db['editions'][name]
                if prev['signature']!=signature:raise ValueError('Sealed edition changed')
                metrics['skipped_editions']+=1;receipt[name]=prev;continue
            if db['families'].get(family)=='paused':
                metrics['low_yield_skips']+=1;receipt[name]={'state':'paused_family'};continue
            docs=e['documents']
            if not 1<=len(docs)<=2 or any(Path(d['file']).name!=d['file'] for d in docs):raise ValueError('Unexpected source manifest')
            slot=db['editions'][name]=dict(state='reserved',signature=signature);save()
            try:
                paths=[get(d,family,root,db,save,metrics,cache) for d in docs]
                rows=candidates(e,paths,index,asof,private)
            except Exception as ex:
                slot.update(state='failed',error=str(ex)[:240]);db['families'][family]='paused';save()
                receipt[name]=slot
                break   # no further requests after source corruption, layout drift or transport failure
            for r in rows:
                if r['reason'] not in ['staged_mapped_office','private_validation_required']:continue
                k=fingerprint(identity(r['name']))
                if k in db['seen']:r['reason']='cross_directory_identity_hold'
                else:db['seen'][k]=name
            for r in rows:
                if r['reason'] in ['staged_mapped_office','private_validation_required']:
                    locators.append(dict(edition=name,locator=r['locator'],anchor=r['anchor']['site'],reach=r['reach'],
                                         sources=[dict(url=d['url'],sha256=sha256(p.read_bytes()).hexdigest()) for d,p in zip(docs,paths)]))
            reasons=dict(Counter(r['reason'] for r in rows))
            usable=sum(reasons.get(k,0) for k in ['staged_mapped_office','private_validation_required'])
            # Lower bound on productivity, evaluated before opening another edition in this family.
            if not usable or (len(rows)>=50 and usable/len(rows)<.01):db['families'][family]='paused'
            metrics['processed_rows']+=len(rows)
            dump(root/(name+'.rows.json'),dict(edition=name,evidence=[dict(d,sha256=sha256(p.read_bytes()).hexdigest()) for d,p in zip(docs,paths)],records=rows))
            slot.update(state='screened',rows=len(rows),dispositions=reasons,
                        geographic_matches=sum(50 in r.get('reach',[]) for r in rows),usable=usable)
            receipt[name]=slot;save()
        metrics['elapsed_seconds']=round(time.monotonic()-t,3)
        report=dict(metrics=metrics,editions=receipt,source_states=db['families'],promoted=0,
                    incomplete=any(r['state'] in {'failed','reserved'} for r in receipt.values()))
        dump(root/'candidate-locators.json',locators)
        dump(root/'metrics.json',report)
        return report

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('state',type=Path);p.add_argument('--cached-dir',type=Path);p.add_argument('--private-root',type=Path)
    p.add_argument('--as-of',type=date.fromisoformat,default=date.today())
    p.add_argument('--current-operator',action='store_true')
    p.add_argument('--carry-benchmark',action='store_true')
    a=p.parse_args();r=run(a.state,a.as_of,a.cached_dir,a.private_root,current_operator=a.current_operator,carry_benchmark=a.carry_benchmark)
    print(json.dumps(r,ensure_ascii=False,indent=2))
    raise SystemExit(2 if r['incomplete'] else 0)
