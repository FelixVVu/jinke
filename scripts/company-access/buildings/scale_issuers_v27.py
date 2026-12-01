"""Next sealed CNINFO issuer epoch: 2025 annual reports, bounded to 64 new issuers."""
import fcntl,json,os,re,subprocess,sys,time
from concurrent.futures import ThreadPoolExecutor,as_completed
from pathlib import Path
from urllib.parse import urlencode
import pandas as pd
from scale_law import dump,sha
from scale_issuers import parse

BASE='https://www.cninfo.com.cn/new/hisAnnouncement/query'
MAX_ISSUERS=64
def fetch(args,target,limit):
    tmp=target.with_suffix(target.suffix+'.part')
    p=subprocess.run(['curl','--proto','=https','-fsS','--max-time','25','--max-filesize',str(limit),*args,'-o',str(tmp)],capture_output=True)
    if p.returncode:tmp.unlink(missing_ok=True);return False
    os.replace(tmp,target);return True
def run(root,previous,live=False):
    if live: raise ValueError('Legacy acquisition retired. Use bulk/run.py; offline replay is unchanged.')
    root.mkdir(parents=True,exist_ok=True);docs=root/'pages';docs.mkdir(exist_ok=True)
    old=json.loads((previous/'checkpoint.json').read_bytes())
    ids={r['code']:r['orgId'] for r in json.loads((previous/'issuers.json').read_bytes())['stockList']}
    register=previous.parent/'finance/sources/c7669068.xlsx'
    if sha(register.read_bytes())!='de80c731ff0956eac493b9942724f4125efeff617c78a5808e3c6a14dbe95be9':raise ValueError('Issuer register changed')
    rows=pd.read_excel(register,dtype=str).fillna('').to_dict('records')
    target_district=re.compile('浦东|黄浦|徐汇|长宁|静安|杨浦|虹口|普陀')
    office_roads=re.compile('张江|祖冲之|科苑|蔡伦|金科|郭守敬|碧波|盛夏|海科|陆家嘴|银城|世纪大道|金桥|浦东南|龙东|芳甸|花木|杨高|东方路|向城')
    rows=sorted(rows,key=lambda r:(not bool(office_roads.search(r['注册地址'])),not bool(target_district.search(r['注册地址'])),r['证券代码']))
    plan=[(r['证券代码'][:6],r['公司中文名称']) for r in rows if r['证券代码'][:6] in ids and r['证券代码'][:6] not in old][:MAX_ISSUERS]
    cp=root/'checkpoint.json'
    with (root/'.lock').open('w') as lock:
      fcntl.flock(lock,fcntl.LOCK_EX);book=json.loads(cp.read_bytes()) if cp.exists() else {}
      def acquire(code,name):
        query=urlencode(dict(pageNum=1,pageSize=12,column='sse' if code.startswith('6') else 'szse',tabName='fulltext',stock=code+','+ids[code],category='category_ndbg_szsh;',seDate='2026-03-01~2026-05-31'))
        index=docs/(code+'.json')
        if not fetch(['--data',query,BASE],index,180000):return {'state':'index_unavailable'}
        data=json.loads(index.read_bytes())
        items=[x for x in data.get('announcements') or [] if x.get('secCode')==code and
          re.fullmatch(r'(?:.*?[:：])?2025\s*年(?:年度报告|年报)(?:全文)?',x.get('announcementTitle','')) and
          re.fullmatch(r'finalpage/2026-\d\d-\d\d/\d+\.PDF',x.get('adjunctUrl',''),re.I)]
        if len(items)!=1:return {'state':'no_unique_full_report','index_sha256':sha(index.read_bytes())}
        url='https://static.cninfo.com.cn/'+items[0]['adjunctUrl'];pdf=docs/(code+'.pdf')
        if not fetch([url],pdf,18_000_000):return {'state':'pdf_unavailable','url':url,'index_sha256':sha(index.read_bytes())}
        return {'state':'ok','url':url,'sha256':sha(pdf.read_bytes()),'index_sha256':sha(index.read_bytes())}
      todo=[x for x in plan if x[0] not in book] if live else []
      for offset in range(0,len(todo),6):
        chunk=todo[offset:offset+6]
        for code,_ in chunk:book[code]={'state':'reserved'};dump(cp,book)
        with ThreadPoolExecutor(max_workers=3) as pool:
          futures={}
          for code,name in chunk:futures[pool.submit(acquire,code,name)]=code;time.sleep(.3)
          for future in as_completed(futures):
            try:result=future.result()
            except (ValueError,KeyError,json.JSONDecodeError):result={'state':'malformed'}
            book[futures[future]]=result;dump(cp,book)
        if sum(book[c]['state']=='index_unavailable' for c,_ in chunk)>=4:break
      claims=[]
      for code,name in plan:
        row=book.get(code,{})
        if row.get('state')!='ok':continue
        pdf=docs/(code+'.pdf');index=docs/(code+'.json')
        if sha(pdf.read_bytes())!=row['sha256'] or sha(index.read_bytes())!=row['index_sha256']:raise ValueError('Sealed issuer evidence changed')
        address=parse(pdf,name)
        if address:claims.append(dict(name=name,address=address,source_url=row['url'],source_file='pages/'+pdf.name,
          sha256=row['sha256'],locator=code+':公司中文名称/公司办公地址',office_basis='operating_directory'))
      dump(root/'claims.json',claims)
      states={k:sum(r['state']==k for r in book.values()) for k in sorted({r['state'] for r in book.values()})}
      dump(root/'report.json',{'epoch':'issuer-annual-2025-v27','planned':len(plan),'attempted':len(book),'states':states,'claims':len(claims),'distinct_source_url_cap':65})
if __name__=='__main__':
    run(Path(sys.argv[1]),Path(sys.argv[2]),'--capture' in sys.argv[3:])
