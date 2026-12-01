"""Acquire issuer-authored reports in batches from CNINFO. Registration only orders the queue."""
import json,re,subprocess,sys,hashlib,fcntl,time
from pathlib import Path
from urllib.parse import urlencode
from concurrent.futures import ThreadPoolExecutor,as_completed
from scale_law import sha,dump
import pandas as pd
BASE='https://www.cninfo.com.cn/new/hisAnnouncement/query'
def fetch(cmd,f,limit):
    t=f.with_suffix('.part');p=subprocess.run(['curl','--proto','=https','-fsS','--max-time','22','--max-filesize',str(limit),*cmd,'-o',str(t)],capture_output=True)
    if p.returncode:t.unlink(missing_ok=True);return False
    t.replace(f);return True
def parse(file,name):
    txt=subprocess.check_output(['pdftotext','-f','1','-l','24','-layout',str(file),'-'],stderr=subprocess.DEVNULL).decode()
    n=lambda t:re.sub(r'\s','',t).replace('（','(').replace('）',')')
    if n(name) not in n(txt):return None
    names=re.findall(r'^\s*公司(?:的)?中文名称\s{2,}(.+)\s*$',txt,re.M)
    if not any(n(ne)==n(name) for ne in names):return None
    addrs=re.findall(r'^\s*公司(?:的)?办公地址\s{2,}([^\n]+)',txt,re.M)
    addrs={n(a) for a in addrs if '上海' in a and re.search(r'\d+\s*(号|弄)',a) and not re.search('注册地址|邮政编码|联系地址',a)}
    return next(iter(addrs)) if len(addrs)==1 else None
def run(root,live=False):
    if live: raise ValueError('Legacy acquisition retired. Use bulk/run.py; offline replay is unchanged.')
    root.mkdir(parents=True,exist_ok=True);docs=root/'pages';docs.mkdir(exist_ok=True)
    cp=root/'checkpoint.json'
    with (root/'.lock').open('w') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX);book=json.loads(cp.read_bytes()) if cp.exists() else {}
        master=root/'issuers.json';catalog='https://www.cninfo.com.cn/new/data/szse_stock.json'
        if not master.exists():
            if not live or not fetch([catalog],master,2000000):raise ValueError('Issuer directory unavailable')
        ids={r['code']:r['orgId'] for r in json.loads(master.read_bytes())['stockList']}
        reg=root.parent/'finance/sources/c7669068.xlsx'
        if sha(reg.read_bytes())!='de80c731ff0956eac493b9942724f4125efeff617c78a5808e3c6a14dbe95be9':raise ValueError('Issuer shortlist register changed')
        rows=pd.read_excel(reg,dtype=str).fillna('').to_dict('records')
        rows=sorted(rows,key=lambda r:(not bool(re.search('张江|祖冲之|祖沖之|科苑|蔡伦|金科|郭守敬|碧波|盛夏|海科|陆家嘴|银城|世纪大道|金桥',r['注册地址'])),r['证券代码']))
        plan=[(r['证券代码'][:6],r['公司中文名称']) for r in rows if r['证券代码'][:6] in ids][:48]
        def acquire(code,name):
            q=urlencode(dict(pageNum=1,pageSize=12,column='sse' if code.startswith('6') else 'szse',tabName='fulltext',stock=code+','+ids[code],category='category_bndbg_szsh;',seDate='2026-07-01~2026-09-30'))
            f=docs/(code+'.json')
            if not fetch(['--data',q,BASE],f,150000):return {'state':'index_unavailable'}
            items=[x for x in json.loads(f.read_bytes()).get('announcements') or [] if x['secCode']==code and re.fullmatch(r'(?:.*?[:：])?2026\s*年半年度报告(?:全文)?',x['announcementTitle']) and re.fullmatch(r'finalpage/2026-\d\d-\d\d/\d+\.PDF',x['adjunctUrl'],re.I)]
            if len(items)!=1:return {'state':'no_unique_full_report','index_sha256':sha(f.read_bytes())}
            url='https://static.cninfo.com.cn/'+items[0]['adjunctUrl'];pdf=docs/(code+'.pdf')
            if not fetch([url],pdf,16000000):return {'state':'pdf_unavailable','url':url}
            return {'state':'ok','url':url,'sha256':sha(pdf.read_bytes()),'index_sha256':sha(f.read_bytes())}
        todo=[(c,n) for c,n in plan if c not in book] if live else []
        for i in range(0,len(todo),6):
            chunk=todo[i:i+6]
            for c,n in chunk:book[c]={'state':'reserved'}
            dump(cp,book)
            with ThreadPoolExecutor(3) as pool:
                fut={}
                for c,n in chunk:fut[pool.submit(acquire,c,n)]=c;time.sleep(.25)
                for f in as_completed(fut):
                    try:r=f.result()
                    except (ValueError,KeyError):r={'state':'malformed'}
                    book[fut[f]]=r;dump(cp,book)
            if all(book[c]['state']=='index_unavailable' for c,n in chunk):break
        # Recover recognised issuer-prefixed titles from the same sealed index.
        # Reserve a distinct PDF only; never resubmit a completed announcement query.
        for code,name in plan:
            row=book.get(code,{})
            if not live or row.get('state')!='no_unique_full_report':continue
            f=docs/(code+'.json')
            if sha(f.read_bytes())!=row['index_sha256']:raise ValueError('Announcement list changed')
            options=[x for x in json.loads(f.read_bytes()).get('announcements') or [] if x.get('secCode')==code and x.get('announcementTitle') in [x.get('secName','')+t for t in ('2026年半年度报告','2026年半年度报告全文')] and re.fullmatch(r'finalpage/2026-\d\d-\d\d/\d+\.PDF',x.get('adjunctUrl',''),re.I)]
            if len(options)!=1:continue
            url='https://static.cninfo.com.cn/'+options[0]['adjunctUrl'];pdf=docs/(code+'.pdf');row.update(state='pdf_reserved',url=url);dump(cp,book)
            row.update(state='ok',sha256=sha(pdf.read_bytes())) if fetch([url],pdf,16000000) else row.update(state='pdf_unavailable')
            dump(cp,book)
        claims=[]
        for code,name in plan:
            row=book.get(code,{})
            if row.get('state')!='ok':continue
            path=docs/(code+'.pdf')
            if sha(path.read_bytes())!=row['sha256'] or sha((docs/(code+'.json')).read_bytes())!=row['index_sha256']:raise ValueError('Issuer evidence changed')
            addr=parse(path,name)
            if addr:claims.append(dict(name=name,address=addr,source_url=row['url'],source_file='pages/'+path.name,sha256=row['sha256'],locator=code+':公司中文名称/公司办公地址',office_basis='operating_directory'))
        dump(root/'claims.json',claims);dump(root/'report.json',{'planned':len(plan),'states':{k:sum(x['state']==k for x in book.values()) for k in sorted({r['state'] for r in book.values()})},'claims':len(claims)})
if __name__=='__main__':run(Path(sys.argv[1]),'--capture' in sys.argv[2:])
