"""Coverage-driven *building*, not company, search. Results are leads, never occupancy.
The search transport supplies the response to a reserved query via standard input.
All stages are idempotent; reserved/interrupted queries remain charged.
"""
import argparse, collections, contextlib, fcntl, hashlib, json, math, os, pathlib, re, subprocess, tempfile
import urllib.parse as url
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser

VERSION = 'building-discovery/v26.1'
MAX_QUERIES, MAX_SOURCES = 128, 96
OPERATORS = frozenset(('fudansoftwarepark.com','fudanusp.com','shlingang.com','swfc-shanghai.com','shanghaitower.com','shkp.com','hanglung.com','shkp.com.cn','concoragroup.com','sk.com','hkland.com','kerryprops.com','lcpp.cn','zhangjiang.net','ascendas.com','capitaland.com','suiibe.edu.cn'))
SIGNAL = re.compile('租户名录|入驻企业|进驻企业|园区企业|在孵企业|孵化企业|楼宇企业|办公地址|工作地址|tenant directory|office address',re.I)
TOWER = re.compile('研发|科技|产业园|商务园|大厦|写字楼|商务楼|创业园|创意园|软件园|办公|信息港|总部')
GENERIC = re.compile(r'^[A-Z]?\d+号?[栋幢楼座]?$|^[A-Za-z]座$|^办公[楼区]$|^研发[楼区]$')
def read(p): return json.loads(p.read_bytes())
def h(b):return hashlib.sha256(b).hexdigest()
def write(p,obj):
    p.parent.mkdir(exist_ok=True,parents=True)
    with tempfile.NamedTemporaryFile(dir=p.parent,delete=False,mode='w') as f:
        json.dump(obj,f,ensure_ascii=False,sort_keys=True);f.flush();os.fsync(f.fileno())
    os.replace(f.name,p)
@contextlib.contextmanager
def lock(out):
    out.mkdir(exist_ok=True,parents=True)
    with (out/'.lock').open('w') as f:
        fcntl.flock(f,fcntl.LOCK_EX);yield
def grid(c):return ':'.join(str(math.floor(a*100)) for a in c)
def osm_id(p):return ('way/'+str(p['osm_way_id'])) if p.get('osm_way_id') else ('relation/'+str(p['osm_id']))
def root_domain(host,domain):return bool(host) and (host==domain or host.endswith('.'+domain))
def safe(u):
    try:
        a=url.urlsplit(u)
        return a.scheme=='https' and a.port in (None,443) and not a.username and not a.password and a.hostname and re.fullmatch('[a-z0-9.-]+',a.hostname) and not re.search(r'[\x00-\x20\\]',u)
    except (ValueError,TypeError):return False
def trusted(u):
    if not safe(u):return False
    host=url.urlsplit(u).hostname
    return any(root_domain(host,d) for d in (*OPERATORS,'gov.cn','edu.cn'))
def plan(report,offices,raw):
    occupied={grid(f['geometry']['coordinates']) for f in offices['features']}
    tags={osm_id(r['properties']):dict(re.findall(r'"([^"]+)"=>"([^"]+)"',r['properties'].get('other_tags') or '')) for r in raw['features']}
    rows=[]
    for s in report['sites']:
        if s['id'] not in tags:raise ValueError('OSM frame drift')
        a=tags[s['id']]; name=s['name']; g=grid(s['coordinates'])
        meaningful=bool(name and len(name)>2 and not GENERIC.fullmatch(name))
        research=bool(meaningful and (TOWER.search(name) or s['kind']!='commercial_use_unverified'))
        rows.append(dict(id=s['id'],cell=g,name=name,kind=s['kind'],minutes=s['min'],uncovered=g not in occupied,
                         operator=a.get('operator'),osm_website=a.get('website') or a.get('contact:website'),eligible=research))
    counts=collections.Counter(r['cell'] for r in rows if r['eligible'])
    ordered=sorted((r for r in rows if r['eligible']),key=lambda r:(not r['uncovered'],r['minutes']<=30,r['kind'] not in ('park_lead','office_building','research_building'),-counts[r['cell']],r['cell'],r['id']))
    # Round robin between cells inside each priority stratum. Duplicate names share one discovery request,
    # but the footprints retain distinct identities. Same-name hits never resolve the footprint.
    seen=set(); buckets=collections.defaultdict(lambda:collections.defaultdict(list));eligible=[]
    for r in ordered:
        if r['name'] in seen:continue
        seen.add(r['name']);buckets[(not r['uncovered'],r['minutes']<=30)][r['cell']].append(r)
    for _,groups in sorted(buckets.items()):
        while any(groups.values()):
            for v in groups.values():
                if v:eligible.append(v.pop(0))
    queries=[]
    for r in eligible:
        q='上海 "'+r['name']+'" (园区企业 OR 入驻企业 OR 楼宇企业 OR 办公地址 OR 在孵企业) (site:gov.cn OR site:edu.cn OR 园区官网)'
        queries.append(dict(id=h(q.encode())[:20],name=r['name'],cell=r['cell'],query=q))
    return {'version':VERSION,'rows':rows,'queries':queries}
def initialize(out,report,offices,raw):
    with lock(out):
        target=out/'plan.json'; state=out/'search.json'
        register=plan(read(report),read(offices),read(raw))
        if target.exists() and read(target)!=register:raise ValueError('Change discovery epoch for new input')
        if not target.exists():write(target,register)
        if not state.exists():write(state,{'version':VERSION,'plan':h(target.read_bytes()),'queries':{}})
def reserve(out,n):
    with lock(out):
        p=read(out/'plan.json');s=read(out/'search.json');old=s['queries']
        if s['plan']!=h((out/'plan.json').read_bytes()):raise ValueError('Plan mismatch')
        todo=[q for q in p['queries'] if q['id'] not in old][:max(0,min(n,8,MAX_QUERIES-len(old)))]
        for q in todo:old[q['id']]={'state':'reserved'}
        write(out/'search.json',s);return todo
def record(out,results):
    with lock(out):
        s=read(out/'search.json')
        for i,p in results.items():
            if i not in s['queries'] or s['queries'][i]['state']!='reserved':raise ValueError('Query not reserved or already sealed')
            hits=[{'url':k['url'],'title':k['title'][:300]} for k in p['hits'][:10] if safe(k['url'])]
            s['queries'][i]={'state':'complete' if p.get('success') else 'failed','hits':hits}
        write(out/'search.json',s)
def annotate(blob,site):
    class Visible(HTMLParser):
        def __init__(self):
            super().__init__();self.depth=0;self.parts=[]
        def handle_starttag(self,tag,attrs):
            if tag in ('script','style','nav','header','footer'):self.depth+=1
        def handle_endtag(self,tag):
            if tag in ('script','style','nav','header','footer'):self.depth=max(0,self.depth-1)
        def handle_data(self,data):
            if not self.depth:self.parts.append(data)
    parser=Visible()
    try:decoded=blob.decode('utf-8-sig')
    except UnicodeDecodeError:decoded=blob.decode('gb18030',errors='replace')
    parser.feed(decoded);text=' '.join(parser.parts);name=site.lower()
    return {'exact_name_visible':name in text.lower(),'directory_language':sorted(set(SIGNAL.findall(text)))[:12],'state':'parsed'}
def fetch(out,u,names):
    tmp=out/('source-'+h(u.encode())+'.tmp')
    p=subprocess.run(['curl','--proto','=https','--silent','--max-time','12','--compressed','--max-filesize','2000000','--write-out','%{http_code} %{content_type}','-o',str(tmp),u],capture_output=True)
    code,_,mime=p.stdout.decode(errors='replace').partition(' ')
    if p.returncode or code!='200' or not tmp.exists() or 'html' not in mime.lower():
        tmp.unlink(missing_ok=True);return {'state':'unavailable_or_not_html','http':code,'mime':mime}
    blob=tmp.read_bytes();dig=h(blob);tmp.replace(out/('source-'+dig))
    return {'state':'captured','sha256':dig,'bindings':{name:annotate(blob,name) for name in names}}
def capture(out,limit):
    with lock(out):
        target=out/'capture.json';s=read(target) if target.exists() else {}
        for r in s.values():
            if r['state']=='captured' and h((out/('source-'+r['sha256'])).read_bytes())!=r['sha256']:raise ValueError('Captured bytes changed')
        state=read(out/'search.json'); names={q['id']:q['name'] for q in read(out/'plan.json')['queries']}
        by=collections.defaultdict(set)
        for k,r in state['queries'].items():
            for hit in r.get('hits',[]):
                if trusted(hit['url']):by[hit['url']].add(names[k])
        todo=[u for u in sorted(by) if u not in s][:max(0,min(limit,12,MAX_SOURCES-len(s)))]
        for u in todo:s[u]={'state':'reserved'}
        write(target,s)
        with ThreadPoolExecutor(max_workers=3) as pool:
            futures={u:pool.submit(fetch,out,u,sorted(by[u])) for u in todo}
            for u,f in futures.items():
                try:s[u]=f.result()
                except (ValueError,OSError):s[u]={'state':'unavailable_or_malformed'}
                write(target,s)
        return len(todo)
def report(out):
    p=read(out/'plan.json'); s=read(out/'search.json')['queries']; c=read(out/'capture.json') if (out/'capture.json').exists() else {}
    done=[q for q in p['queries'] if s.get(q['id'],{}).get('state')=='complete']
    return {'footprints':len(p['rows']),'gap_cells':len({r['cell'] for r in p['rows'] if r['uncovered']}),'named_queries':len(p['queries']),
        'search_budget':MAX_QUERIES,'queries_reserved':len(s),'queries_completed':len(done),'cells_searched':len({q['cell'] for q in done}),
        'indexed_hits':sum(len(r.get('hits',[])) for r in s.values()),'sources_attempted':len(c),'sources_captured':sum(r['state']=='captured' for r in c.values()),
        'exact_site_and_directory_language':sum(any(v['exact_name_visible'] and v['directory_language'] for v in r.get('bindings',{}).values()) for r in c.values()),
        'next_query':next((q for q in p['queries'] if q['id'] not in s),None),'automatic_offices_from_search_hits':0}
if __name__=='__main__':
    import sys
    cmd=sys.argv[1];out=pathlib.Path(sys.argv[2])
    if cmd=='init':initialize(out,*map(pathlib.Path,sys.argv[3:]))
    elif cmd=='reserve':print(json.dumps(reserve(out,int(sys.argv[3])),ensure_ascii=False))
    elif cmd=='record':record(out,json.load(sys.stdin))
    elif cmd=='capture':print(capture(out,int(sys.argv[3])))
    elif cmd=='report':
        value=report(out);write(out/'metrics.json',value);print(json.dumps(value,ensure_ascii=False))
    else:sys.exit('init/reserve/record/capture/report')
