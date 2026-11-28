"""Replay the already captured municipal practising CPA directory against improved anchors."""
import hashlib, json, os, pathlib, shutil, sys
from civic import firms
def replay(root):
    cache=root.parent/'building-v1'
    source=cache/'accountants'
    receipt=json.loads((cache/'checkpoint.json').read_text())['sources']['accountants']
    data=source.read_bytes()
    if hashlib.sha256(data).hexdigest()!=receipt['sha256']:raise ValueError('Changed municipal register')
    dest=root/'civic'; dest.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(source,dest/'directory.html')
    claims=[dict(name=r['name'],address=r['address'],locator='row:'+str(r['number']),
                 source_url=receipt['url'],sha256=receipt['sha256'],source_file='directory.html',
                 office_basis='operating_directory') for r in firms(data.decode('utf-8-sig'))
            if '会计师事务所' in r['name'] and r['address']]
    temp=dest/'claims.next';temp.write_text(json.dumps(claims,ensure_ascii=False));os.replace(temp,dest/'claims.json')
if __name__=='__main__':replay(pathlib.Path(sys.argv[1]).resolve())
