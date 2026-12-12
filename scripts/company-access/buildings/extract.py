"""Read pinned documents only. Produce assertions, never import decisions."""
import calendar, datetime as dt, gzip, html, json, pathlib, re, subprocess, sys, unicodedata
from civic import firms
from capture import REGISTRY,digest,dump
from html.parser import HTMLParser
def key(v):return re.sub(r'[\s\W_]+','',unicodedata.normalize('NFKC',v).casefold())
class Visible(HTMLParser):
    def __init__(self):super().__init__();self.parts=[];self.hide=0
    def handle_starttag(self,t,a):
        if t in ('script','style'):self.hide+=1
        if not self.hide and t in ('br','p','div','li','h1','h2','h3'):self.parts.append('\n')
    def handle_endtag(self,t):
        if t in ('script','style'):self.hide=max(0,self.hide-1)
        if not self.hide and t in ('p','div','li','h1','h2','h3'):self.parts.append('\n')
    def handle_data(self,d):
        if not self.hide:self.parts.append(d)
def roster(layout):
    m=re.search(r'Tenant-List,\s*([A-Za-z]+) (20\d\d)',layout)
    if not m or 'Tenant in Service Apartment' not in layout or '88 Ke Yuan Road' not in layout:raise ValueError("Unrecognized operator template")
    date=dt.date(int(m[2]),list(calendar.month_name).index(m[1]),1)
    parsed=[]
    for line in layout.replace('\f','\n').splitlines():
        new=re.match(r'^\s*(\d+)(\*?)\s{2,}(\S.*)',line)
        if new:
            if int(new[1])!=len(parsed)+1:raise ValueError("Nonsequential directory")
            parsed.append({'number':int(new[1]),'residential':bool(new[2]),'name_lines':[],'sectors':[]});line=new[3]
        if not parsed or 'German Centre for Industry and Trade Shanghai' in line or 'Service Apartment' in line:continue
        cells=re.split(r'\s{2,}',line.strip())
        if new or re.match(r'^\s{1,22}\S',line):
            if cells[0]:parsed[-1]['name_lines'].append(cells[0])
        parsed[-1]['sectors'].append(cells[-1])
    if not 10<=len(parsed)<=300:raise ValueError('Unexpected directory size')
    return date,parsed
# Every corporate rule names its subject and a single office-address clause.
# These are selectors over captured documents; a missing selector results in a hold.
RULES={
 'foresight':('睿远基金管理有限公司','芳甸路1155号浦东嘉里城办公楼42-43层','浦东嘉里城办公楼','B0FFJKKDTQ','office'),
 'wellthinic':('上海怀信智能科技有限公司','康杉路308号','T6','B0H1BSIASS','hq'),
 'metax':('沐曦集成电路（上海）股份有限公司','海科路999弄','8栋','B0J3S50SWO','hq'),
 'comac':('中国商用飞机有限责任公司','世博大道1919号中国商飞大厦','中国商飞大厦','B0FFG0NR6I','hq-comac'),
 'mizuho':('瑞穗银行（中国）有限公司','世纪大道100号上海环球金融中心','23楼',None,'swfc'),
 'amt':('日本安德森·毛利·友常律师事务所驻上海代表处','世纪大道100号上海环球金融中心','40层',None,'swfc'),
 'allbright':('上海市锦天城律师事务所','银城中路501号上海中心大厦','9、11、12层',None,'tower-office'),
 'sunhold':('上海申浩律师事务所','银城中路501号上海中心大厦','75层',None,'tower-office'),
 'unity':('UNITY Business Consulting (Shanghai) Co., Ltd.','Unit 752A, German Center','88 Keyuan Road',None,'directory-office'),
 'apis':('艾普斯信息技术(上海)有限公司','科苑路88号','653室',None,'directory-office'),
}
def extract(folder,asof):
    state=json.loads((folder/'checkpoint.json').read_text());reg=json.loads(REGISTRY.read_text());refs=state['sources']
    if state['register']!=digest(REGISTRY.read_bytes()) or set(refs)!=set(reg):raise ValueError('Incomplete source checkpoint')
    def content(k):
        r=refs[k]
        if r['url']!=reg[k] or r['state']!='ok':return None
        data=(folder/k).read_bytes()
        if digest(data)!=r['sha256'] or not 0<=(asof-dt.date.fromisoformat(r['checked'])).days<=30:raise ValueError('Stale or corrupted '+k)
        return gzip.decompress(data) if data[:2]==b'\x1f\x8b' else data
    def visible(k):
        data=content(k)
        if not data:return ''
        try:s=data.decode('utf-8')
        except UnicodeDecodeError:s=data.decode('gb18030')
        v=Visible();v.feed(s);return ''.join(v.parts)
    docs={k:{key:r[key] for key in ('url','checked','sha256','state') if key in r} for k,r in refs.items()}
    cn=visible('gc-cn.html');live=set(key(x) for x in cn.splitlines() if x.strip())
    usable=[];dates={};retired=[]
    for k in ['gcpast.pdf','rolling.pdf']:
        if not content(k):continue
        txt=subprocess.check_output(['pdftotext','-layout',str(folder/k),'-'],text=True);date,rows=roster(txt);dates[k]=str(date)
        if 0<=(asof-date).days<=365:usable.append((date,k,rows))
        else:retired.append(k)
    claims=[];holds=[]
    if usable and '上海德国中心租户概览' in cn and '商务写字楼' in cn:
        _,k,rows=max(usable)
        for row in rows:
            cnames=[x for x in row['name_lines'] if re.search('[\u4e00-\u9fff]',x)]
            name=cnames[0] if len(cnames)==1 else ''
            eng=' '.join(x for x in row['name_lines'] if not re.search('[\u4e00-\u9fff]',x))
            sector=' '.join(row['sectors'])
            reason='apartment' if row['residential'] else 'no_exact_live_legal_name' if not name or key(name) not in live else 'non_company_or_public_outlet' if re.search('心理咨询|营业部|支行|委员会|总领事馆|孵化中心|门店|健身',name) else 'office_use_unspecified' if not (re.search('咨询|软件|商务|会计师事务所|投资管理|基金管理|人力资源|信息技术|数据科技|研究|代表处',name) or 'IT Consultant' in sector) else None
            base={'site':'german-centre','name':name or eng,'alias':eng,'locator':f"row:{row['number']}",'docs':[k,'gc-cn.html']}
            if reason:holds.append(dict(base,reason=reason))
            else:claims.append(dict(base,tier='mapped',address='科苑路88号德国中心'))
    for doc,(name,street,unit,id,kind) in RULES.items():
        text=visible(doc);s=key(text);at=s.find(key(street));window=s[max(0,at-120):at+180] if at>=0 else ''
        if at<0 or key(name) not in s or key(unit) not in window or (kind=='hq' and not any(t in window for t in ['总部','办公'])) or (kind=='hq-comac' and key(name) not in window[:window.index(key(street))]):
            holds.append({'name':name,'reason':'official_address_clause_not_bound','docs':[doc]});continue
        if kind=='swfc':
            if key('上海市浦东新区世纪大道100号') in key(visible('swfc')) and (doc!='mizuho' or '总行地址' in window):
                claims.append({'site':'swfc','name':name,'address':'世纪大道100号上海环球金融中心'+unit,'docs':['swfc',doc],'tier':'verified','locator':street+unit})
            else:holds.append({'name':name,'reason':'building_operator_not_bound','docs':[doc,'swfc']})
            continue
        if kind=='tower-office':
            if key('办公楼地址：银城中路501号') in key(visible('tower')):
                claims.append({'site':'shanghai-tower','name':name,'address':'银城中路501号上海中心大厦'+unit,'docs':['tower',doc],'tier':'verified','locator':street+unit})
            else:holds.append({'name':name,'reason':'building_operator_not_bound','docs':[doc,'tower']})
            continue
        if kind=='directory-office':
            matches=[c for c in claims if key(name) in [key(c['name']),key(c.get('alias',''))]]
            if len(matches)==1:
                matches[0]['docs'].append(doc);matches[0]['tier']='verified'
                # APIS gives different suites across official pages: keep building precision.
            continue
        claims.append({'site':doc,'name':name,'address_term':street,'unit':unit,'provider_id':id,'docs':[doc],'tier':'verified','locator':street})
    citydata=content('accountants')
    civic=firms(citydata.decode('utf-8-sig')) if citydata else []
    if not content('shanghai.osm.pbf'):raise ValueError('Missing OSM coverage frame')
    sql="""SELECT osm_id,osm_way_id,name,building,landuse,other_tags,ST_PointOnSurface(geometry) AS geometry FROM multipolygons WHERE building IN ('office','commercial','research_institute') OR (building IS NOT NULL AND (name LIKE '%大厦' OR name LIKE '%金融中心' OR name LIKE '%商务中心' OR name LIKE '%办公楼')) OR (landuse IN ('commercial','industrial') AND (name LIKE '%科技园%' OR name LIKE '%软件园%' OR name LIKE '%研发%' OR name LIKE '%商务园%'))"""
    (folder/'sites.next.geojson').unlink(missing_ok=True)
    subprocess.run(['ogr2ogr','-overwrite','-f','GeoJSON',str(folder/'sites.next.geojson'),str(folder/'shanghai.osm.pbf'),'-dialect','SQLite','-sql',sql],check=True)
    (folder/'sites.next.geojson').replace(folder/'sites.json')
    dump(folder/'facts.json',{'as_of':str(asof),'sources':docs,'dates':dates,'ineligible_versions':retired,'claims':claims,'held':holds,'civic':civic,'sites_sha256':digest((folder/'sites.json').read_bytes())})
if __name__=='__main__':extract(pathlib.Path(sys.argv[1]),dt.date.fromisoformat(sys.argv[2]))

