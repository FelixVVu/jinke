"""Adapters return immutable office assertions or explicit holds. No entity lookups."""
import datetime as dt
import gzip
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

from openpyxl import load_workbook
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'buildings'))
from civic import firms
from extract import Visible, key, roster

def clean(s):
    return ' '.join(unicodedata.normalize('NFKC',str(s or '')).split())

def text_doc(path):
    data=path.read_bytes()
    if data.startswith(b'\x1f\x8b'):
        import io
        with gzip.GzipFile(fileobj=io.BytesIO(data)) as f:
            data=f.read(8_000_001)
    if len(data)>8_000_000: raise ValueError('Document limit')
    return data.decode('utf-8-sig')

def row(n,name,address,reason=None):
    return dict(locator=str(n),name=clean(name),address=clean(address),reason=reason)

def finance(paths,edition,asof):
    from zipfile import ZipFile
    with ZipFile(paths[0]) as z:
        if sum(f.file_size for f in z.infolist())>8_000_000: raise ValueError('Workbook limit')
    w=load_workbook(paths[0],read_only=True,data_only=True)
    try:
        if w.sheetnames!=['Sheet1']: raise ValueError('Workbook layout changed')
        records=iter(w.active.values)
        title=clean(next(records)[0])
        if edition['title'] not in title: raise ValueError('Wrong register or edition')
        header=[clean(x) for x in next(records)]
        if any(header.count(x)!=1 for x in ['序号','公司名称','办公地址']): raise ValueError('No unique office column')
        result=[]
        for n,values in enumerate(records,3):
            if not any(values): continue
            d=dict(zip(header,values))
            if str(d['序号']).strip()!=str(len(result)+1): raise ValueError('Unexpected numbering')
            name,address=d['公司名称'],d['办公地址']
            result.append(row(f'Sheet1:{n}',name,address,None if name and address and '营业部' not in name else 'missing_office_fields'))
        if not result: raise ValueError('Empty register')
        return result
    finally: w.close()

def accountants(paths,edition,asof):
    return [row(i['number'],i['name'],i['address'],None if '会计师事务所' in i['name'] and i['address'] else 'missing_office_fields')
            for i in firms(text_doc(paths[0]))]

def tenants(paths,edition,asof):
    text=subprocess.check_output(['pdftotext','-layout',str(paths[0]),'-'],timeout=10).decode()
    date,rows=roster(text)
    doc=Visible();doc.feed(text_doc(paths[1]));live=''.join(doc.parts)
    if not all(term in live for term in ['上海德国中心租户概览','商务写字楼']): raise ValueError('Operator site not bound')
    names={key(x) for x in live.splitlines() if x.strip()}
    result=[]
    for r in rows:
        cn=[s for s in r['name_lines'] if re.search('[\u4e00-\u9fff]',s)]
        name=cn[0] if len(cn)==1 else ''
        reason=None
        if date.strftime('%Y-%m')!=edition['edition'][-7:] or not 0 <= (asof-date).days <= 365: reason='ineligible_edition'
        elif r['residential']: reason='service_apartment'
        elif not name or key(name) not in names: reason='no_exact_operator_identity'
        elif re.search('心理咨询|营业部|支行|委员会|总领事馆|孵化中心|门店|健身',name): reason='public_outlet'
        elif not (re.search('咨询|软件|商务|会计师事务所|投资管理|基金管理|人力资源|信息技术|数据科技|研究|代表处',name) or 'IT Consultant' in ' '.join(r['sectors'])): reason='office_use_unspecified'
        result.append(row(r['number'],name,'科苑路88号德国中心',reason))
    return result

ADAPTERS={'fund-register':finance,'cpa-directory':accountants,'single-site-tenants':tenants}
DISTRICTS='浦东新区 黄浦区 徐汇区 长宁区 静安区 普陀区 虹口区 杨浦区 闵行区 宝山区 嘉定区 金山区 松江区 青浦区 奉贤区 崇明区'.split()
def match(addr,anchors):
    s=re.sub(r'\s+','',clean(addr)).removeprefix('中国(上海)自由贸易试验区').removeprefix('上海市')
    district=next((d for d in DISTRICTS if s.startswith(d)),None)
    if district:s=s[len(district):]
    m=re.fullmatch(r'([\u3400-\u9fff]{2,18}(?:路|道|街|巷)[0-9]{1,6}号)(.*)',s)
    if not m or not (anchor:=anchors.get(m[1])):return None,'no_unique_addressed_footprint'
    if district and district!=anchor['district']:return None,'district_conflict'
    tail=m[2]
    if anchor['name'] and tail.startswith(anchor['name']):tail=tail[len(anchor['name']):]
    # Only an exact building name followed by optional numeric floors/suites.
    # Never drop a tower designator, street range, campus, or second address.
    if not re.fullmatch(r'(?:(?:第?[0-9]{1,4}(?:层|楼)|[0-9]{1,5}[A-Z]?(?:室|单元))){0,3}',tail):
        return None,'unbound_building_or_unit'
    return anchor,None
