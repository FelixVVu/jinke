"""Screen a bounded rectangle from one immutable Overture release. No global download."""
import argparse
from pathlib import Path
from urllib.request import Request,urlopen
import hashlib,json,os,struct,tempfile,fcntl
import pyarrow.parquet as pq
from survey import dump,digest
RELEASE='2026-11-18.0'
INDEX='https://stac.overturemaps.org/'+RELEASE+'/collections.parquet'
BOX=(121.43,31.12,121.67,31.28)
def overlaps(b):
    x,y,X,Y=BOX
    return b['xmin']<=X and x<=b['xmax'] and b['ymin']<=Y and y<=b['ymax']

def run(root):
    root.mkdir(parents=True,exist_ok=True)
    lock=(root/'ranges.lock').open('a');fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    receipt=root/'range-log.json';log=json.loads(receipt.read_bytes()) if receipt.exists() else []
    def get(url,start,end,size):
        n=end-start+1;k=hashlib.sha256(f'{url} {start} {end}'.encode()).hexdigest();p=root/k
        prev=next((e for e in log if e['k']==k),None)
        if prev:
            if not p.exists() or digest(p)!=prev.get('sha'):raise ValueError('Unfinished or invalid range; stop')
            return p.read_bytes()
        if len(log)>=28 or sum(i['reserved_bytes'] for i in log)+n>32_000_000:raise ValueError('Batch budget reached')
        entry=dict(k=k,reserved_bytes=n,start=start,end=end);log.append(entry)
        def save():
            tmp=receipt.with_suffix('.tmp');dump(tmp,log);os.replace(tmp,receipt)
        save()
        # Distinct query keys also prevent range-insensitive intermediary caches.
        with urlopen(Request(url+f'?x-range={start}-{end}',headers={'Range':f'bytes={start}-{end}','Accept-Encoding':'identity'}),timeout=18) as resp:
            if resp.status!=206 or resp.headers.get('Content-Range')!=f'bytes {start}-{end}/{size}':raise ValueError('Server did not honor exact range')
            raw=resp.read(n+1)
        if len(raw)!=n:raise ValueError('Incomplete range')
        p.write_bytes(raw);entry['sha']=digest(p);save();return raw
    index=root/'ov-index.parquet'
    if not index.exists():
        (root/'index.reserved').open('x').close()
        with urlopen(INDEX,timeout=18) as resp:raw=resp.read(1_000_001)
        if len(raw)>1_000_000:raise ValueError('Index too large')
        index.write_bytes(raw)
    if digest(index)!=INDEX_SHA:raise ValueError('Index edition changed')
    items=[r for r in pq.read_table(index).to_pylist() if r['collection']=='place' and overlaps(r['bbox'])]
    if len(items)!=1:raise ValueError('Unbounded partition set')
    a=items[0]['assets']['aws'];url=a['href'];size=a['file:size']
    if not url.startswith('https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/'+RELEASE+'/theme=places/type=place/'):raise ValueError('Untrusted asset')
    # Read only overlapping row groups. Sparse file is temporary; the checkpoint stores bounded ranges.
    result=[];total_groups=0
    with tempfile.TemporaryFile() as f:
        f.truncate(size);f.write(b'PAR1')
        tail=get(url,size-8,size-1,size);ml=struct.unpack('<I',tail[:4])[0]
        if tail[4:]!=b'PAR1' or ml>4_000_000:raise ValueError('Unexpected parquet footer')
        f.seek(size-8-ml);f.write(get(url,size-8-ml,size-9,size)+tail);f.flush()
        pf=pq.ParquetFile(f);meta=pf.metadata
        for i in range(meta.num_row_groups):
            rg=meta.row_group(i)
            cols={rg.column(j).path_in_schema:rg.column(j) for j in range(rg.num_columns)}
            box={k:getattr(cols['bbox.'+k].statistics,'min' if k.endswith('min') else 'max') for k in BOX_KEYS}
            if not overlaps(box):continue
            total_groups+=1
            starts=[min(c.data_page_offset,c.dictionary_page_offset if c.has_dictionary_page else c.data_page_offset) for c in cols.values()]
            end=max(s+c.total_compressed_size for s,c in zip(starts,cols.values()))
            f.seek(min(starts));f.write(get(url,min(starts),end-1,size));f.flush()
            for r in pf.read_row_group(i,columns=['id','geometry','bbox','names','addresses','taxonomy','sources','websites','operating_status','confidence']).to_pylist():
                if not overlaps(r['bbox']):continue
                raw=r.pop('geometry')
                if len(raw)!=21 or raw[:5]!=bytes.fromhex('0101000000'):raise ValueError('Expected a WKB point')
                x,y=struct.unpack('<dd',raw[5:])
                if BOX[0]<=x<=BOX[2] and BOX[1]<=y<=BOX[3]:
                    r['xy']=[x,y];result.append(r)
    dump(root/'overture-window.json',result)
    return dict(rows=len(result),row_groups=total_groups,ranges=len(log),bytes=sum(e['reserved_bytes'] for e in log))
BOX_KEYS=('xmin','ymin','xmax','ymax')
INDEX_SHA='1291c9621e79c3fa65a029621ce2474fb235dbcc10aa18e7a7f323dff3f10b1c'
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('root',type=Path);print(run(p.parse_args().root))
