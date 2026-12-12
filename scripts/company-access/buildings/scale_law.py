"""Paged Shanghai Bar Association practice directory. Private, bounded, offline-replayable.
Each source card distinguishes office address and practising status. No firm geolocation
or approval is implied. District in an association's membership filter is not an address.
"""
import argparse, collections, concurrent.futures, datetime, fcntl, hashlib, json, math, os
from pathlib import Path
import re, subprocess, tempfile, time
from lxml import html

BASE='https://credit.lawyers.org.cn/lawFirm-list.jsp?page='
MAX_PAGES=450
PER_PAGE=5
WINDOW=16
WORKERS=4
def dump(p,data):
    with tempfile.NamedTemporaryFile(mode='w',dir=p.parent,delete=False,encoding='utf-8') as f:
        json.dump(data,f,ensure_ascii=False,sort_keys=True,separators=(',',':')); f.flush(); os.fsync(f.fileno())
    os.replace(f.name,p)
def sha(data):return hashlib.sha256(data).hexdigest()
def parse(data,page):
    doc=html.fromstring(data.decode('utf-8-sig'))
    title=doc.xpath('string(//h4[@class="list-title"])')
    active=doc.xpath('string(//div[@class="pagination"]/a[contains(@class,"active")])').strip()
    tally=re.fullmatch(r'共有\s*(\d+)\s*条律所信息',title.strip())
    if not tally or active!=str(page):raise ValueError('wrong page or unknown directory template')
    rows=[]
    cards=doc.xpath('//div[@class="list-base"]/a[contains(concat(" ",normalize-space(@class)," ")," list-lawfirm ")]')
    if not 1<=len(cards)<=PER_PAGE:raise ValueError('unexpected page size')
    for c in cards:
        ident=re.fullmatch(r'lawfirm\.jsp\?id=([a-zA-Z0-9_-]{10,64})',c.get('href',''))
        n=c.xpath('string(.//dd[@class="name"])').strip()
        label=c.xpath('string(.//dd[@class="info"]/span)').strip()
        a=''.join(c.xpath('.//dd[@class="info"]/text()')).strip()
        status=c.xpath('.//li[div[@class="credit-type" and normalize-space(.)="执业状态"]]/div[contains(@class,"credit-level")]/text()')
        if not ident or not n or len(status)!=1:raise ValueError('incomplete practice card')
        eligible=label in ('办公地址：','办公地址:') and bool(a) and status[0].strip()=='正常' and bool(re.search(r'律师(?:[（(]上海[）)])?事务所(?:上海分所)?$',n))
        rows.append(dict(firm_id=ident.group(1),name=n,address=a,eligible=eligible,status=status[0].strip()))
    return int(tally.group(1)),rows

def get_page(root,num):
    key=f'pages/{num:03}.html'
    path=root/key
    tmp=path.with_suffix('.part')
    url=BASE+str(num)
    proc=subprocess.run(['curl','--proto','=https','--compressed','-sS','--max-time','18','--max-filesize','500000','-o',str(tmp),'-w','%{http_code}',url],capture_output=True)
    row=dict(source_file=key,source_url=url,checked_at=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='unavailable',http=proc.stdout.decode()[:3])
    if proc.returncode==0 and row['http']=='200':
        data=tmp.read_bytes()
        try:
            num_total,_=parse(data,num)
            tmp.replace(path);row.update(status='ok',sha256=sha(data),announced=num_total)
        except (ValueError,UnicodeError):row.update(status='unrecognized')
    tmp.unlink(missing_ok=True)
    return row
def replay(root,book):
    seen=collections.defaultdict(list); cards=0;inactive=0
    for k,r in sorted(book['pages'].items(),key=lambda x:int(x[0])):
        if r['status']!='ok':continue
        if r['source_file']!=f'pages/{int(k):03}.html' or r['source_url']!=BASE+k:raise ValueError('page receipt URL/path mismatch')
        data=(root/r['source_file']).read_bytes()
        if sha(data)!=r['sha256']:raise ValueError('source digest mismatch')
        for o in parse(data,int(k))[1]:
            seen[o['firm_id']].append((o,r));cards+=1;inactive+=not o['eligible']
    claims=[];conflicts=[]
    for fid,choices in sorted(seen.items()):
        if len({(v['name'],v['address'],v['status'],v['eligible']) for v,_ in choices})!=1:conflicts.append(fid);continue
        v,r=choices[0]
        if not v['eligible']:continue
        districts=re.findall(r'浦东新区|黄浦区|徐汇区|长宁区|静安区|普陀区|虹口区|杨浦区|闵行区|宝山区|嘉定区|金山区|松江区|青浦区|奉贤区|崇明区',v['address'])
        claims.append(dict(name=v['name'],address=v['address'],office_basis='operating_directory',
            locator='lawfirm.jsp?id='+fid,source_file=r['source_file'],source_url=r['source_url'],sha256=r['sha256'],
            district=districts[0] if len(set(districts))==1 else None))
    dump(root/'claims.json',claims)
    report=dict(source='上海市律师协会 · 执业诚信信息',announced=book.get('announced'),page_ceiling=book.get('plan_pages'),
                page_status=dict(collections.Counter(r['status'] for r in book['pages'].values())),raw_cards=cards,unique_ids=len(seen),nonoperating_or_incomplete_rows=inactive,
                claims=len(claims),duplicate_cards=cards-len(seen),conflicting_ids=conflicts)
    dump(root/'report.json',report)
    return report
def run(root,windows=0):
    root.mkdir(parents=True,exist_ok=True); (root/'pages').mkdir(exist_ok=True)
    with (root/'.lock').open('w') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX); p=root/'checkpoint.json'
        book=json.loads(p.read_text()) if p.exists() else {'version':1,'base':BASE,'pages':{}}
        if book['base']!=BASE or book['version']!=1:raise ValueError('wrong checkpoint')
        if windows and '1' not in book['pages']:
            book['pages']['1']={'status':'reserved'};dump(p,book)
            row=book['pages']['1']=get_page(root,1)
            if row['status']=='ok':
                book['announced']=row['announced'];book['plan_pages']=min(MAX_PAGES,math.ceil(row['announced']/PER_PAGE))
            dump(p,book)
        for _ in range(windows):
            plan=[i for i in range(2,book.get('plan_pages',0)+1) if str(i) not in book['pages']][:WINDOW]
            if not plan:break
            with concurrent.futures.ThreadPoolExecutor(WORKERS) as pool:
                futures={}
                for i in plan:
                    book['pages'][str(i)]={'status':'reserved'};dump(p,book)
                    futures[pool.submit(get_page,root,i)]=i
                    time.sleep(.27)
                failures=0
                for f in concurrent.futures.as_completed(futures):
                    i=futures[f];r=book['pages'][str(i)]=f.result();dump(p,book);failures+=r['status']!='ok'
            print(replay(root,book),flush=True)
            if failures>=len(plan)/2:break
        return replay(root,book)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('folder',type=Path);p.add_argument('--windows',type=int,choices=range(0,31),default=0);a=p.parse_args()
    print(run(a.folder,a.windows))
