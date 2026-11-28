"""Bounded Fudan operator directory; affiliation is not precise tenant occupancy."""
from pathlib import Path
from urllib.parse import urljoin,urlsplit
from concurrent.futures import ThreadPoolExecutor
from lxml import html
from scale_law import dump,sha
import fcntl,subprocess,re,json,sys
BASE='https://www.fudanusp.com'
def run(root):
    root.mkdir(parents=True,exist_ok=True);(root/'pages').mkdir(exist_ok=True)
    with (root/'.lock').open('w') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX);p=root/'checkpoint.json'; book=json.loads(p.read_bytes()) if p.exists() else {}
        def path(u):return root/'pages'/sha(u.encode())
        def get(u):
            file=path(u);tmp=file.with_suffix('.part');r=subprocess.run(['curl','--proto','=https','-fsS','--max-time','12','--max-filesize','2000000',u,'-o',str(tmp)],capture_output=True)
            if r.returncode:return {'state':'unavailable'}
            tmp.replace(file);return {'state':'ok','sha256':sha(file.read_bytes())}
        def capture(urls):
            todo=sorted(set(urls)-book.keys())[:max(0,64-len(book))]
            for u in todo:book[u]={'state':'reserved'}
            dump(p,book)
            with ThreadPoolExecutor(3) as pool:
                for u,result in zip(todo,pool.map(get,todo)):book[u]=result;dump(p,book)
        def parse(u):
            b=path(u).read_bytes()
            if sha(b)!=book[u]['sha256']:raise ValueError('Park source changed')
            return html.fromstring(b.decode('utf-8-sig'))
        roots=[BASE+'/case/list-'+str(n)+'.html' for n in (25,26,27)];roster=BASE+'/news/803.html'
        capture(roots+[roster])
        links=set(); profiles={}
        for u in roots:
            if book[u]['state']!='ok':continue
            for v in parse(u).xpath('//div[@class="blcu_li"]'):
                names=v.xpath('.//div[@class="std_title4"]//text()')
                n=''.join(names).strip()
                if n:profiles[u+'#'+str(len(profiles)+1)]=dict(title=n,sha256=book[u]['sha256'],reason='registration_only' if '注册地' in v.text_content() else 'operator_profile_requires_entity_specific_operating_address')
            for a in parse(u).xpath('//a[@href]'):
                t=urljoin(u,a.get('href'))
                if re.fullmatch(re.escape(BASE)+r'/case/\d+.html',t):links.add(t)
        capture(links)
        for u in sorted(links):
            if book.get(u,{}).get('state')=='ok':
                pdoc=parse(u);title=' '.join(''.join(pdoc.xpath('//title/text()')).split()).split('-')[0]
                profiles[u]=dict(title=title,reason='operator_profile_requires_entity_specific_operating_address',sha256=book[u]['sha256'])
        names=[]
        if book[roster]['state']=='ok':
            for t in parse(roster).xpath('//text()'):
                t=t.strip()
                if re.fullmatch(r'[\u3400-\u9fff（）()A-Za-z0-9·]{3,45}有限公司',t) and t!='上海复旦科技园股份有限公司':names.append(t)
        dump(root/'leads.json',{'profiles':profiles,'dated_roster':sorted(set(names)),'source':roster,'caveat':'Multiple campuses; no tenant-to-building assignment without corroboration.'})
        dump(root/'report.json',{'operator_pages_captured':sum(b['state']=='ok' for b in book.values()),'profiles':len(profiles),'dated_roster_names':len(set(names)),'admissions':0})
if __name__=='__main__':run(Path(sys.argv[1]))
