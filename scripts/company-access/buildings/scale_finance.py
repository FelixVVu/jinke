"""Replay Shanghai CSRC's October register. Never fall back to registered or unspecified addresses."""
from pathlib import Path
import hashlib,json,sys,subprocess,os
from urllib.parse import urlsplit
import pandas as pd
REG=Path(__file__).with_name('finance-sources.json')
def extract(folder,acquire=False):
    rows=[]; reports={}
    for r in json.loads(REG.read_text()):
        f=folder/r['file']; f.parent.mkdir(exist_ok=True,parents=True)
        if urlsplit(r['url']).hostname!='www.csrc.gov.cn':raise ValueError('unexpected authority')
        if not f.exists() and acquire:
            tmp=f.with_suffix('.part')
            subprocess.run(['curl','--proto','=https','--max-time','25','--max-filesize','4000000','-fsS',r['url'],'-o',str(tmp)],check=True)
            if hashlib.sha256(tmp.read_bytes()).hexdigest()!=r['sha256']:raise ValueError('source edition changed')
            os.replace(tmp,f)
        if hashlib.sha256(f.read_bytes()).hexdigest()!=r['sha256']:raise ValueError('source edition changed')
        src=pd.read_excel(f,header=None,keep_default_na=False);headers=None
        for n,rec in enumerate(src.itertuples(index=False,name=None),1):
            rec=[str(s).strip() for s in rec]
            if '序号' in rec:headers=rec;continue
            if not headers or not rec[0].isdigit():continue
            if '办公地址' not in headers and not ('经营场所' in headers and f.stem=='c7669648'):continue
            m=dict(zip(headers,rec));addr=m.get('办公地址',m.get('经营场所'));name=m.get('公司名称') or m.get('代表处中文名') or m.get('机构全称')
            if name and addr and '营业部' not in name:
                rows.append(dict(name=name,address=addr,source_file=r['file'],source_url=r['url'],locator=f'Sheet1!row:{n}',sha256=r['sha256'],office_basis='operating_directory'))
        reports[f.name]=dict(rows=len(src),explicit_office=sum(c['source_file']==r['file'] for c in rows))
    for fn,data in [('claims',rows),('report',reports)]:
        p=folder/(fn+'.tmp');p.write_text(json.dumps(data,ensure_ascii=False));os.replace(p,folder/(fn+'.json'))
if __name__=='__main__':extract(Path(sys.argv[1]),'--capture' in sys.argv[2:])
