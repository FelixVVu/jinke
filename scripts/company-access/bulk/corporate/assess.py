"""Screen the immutable sample once. Persist private reasons; publish only aggregate counts."""
from collections import Counter
from pathlib import Path
import argparse, re
from urllib.parse import urlparse
from survey import read,dump,digest,address_anchor,COMPANY,EXCLUDE,editions,capture
from premises import dist
from address import parse
OFFICE={'corporate_or_business_office','engineering_service','architect','architectural_designer','software_development',
       'medical_research_institute','information_technology_company','biotechnology_company','b2b_science_and_technology_service','business_consulting'}
def classify(r):
    t=(r.get('taxonomy') or {}).get('primary')
    if t not in OFFICE:return 'non_target_category',None
    s=[s for s in r['sources'] if s['property']=='']
    if len(s)!=1 or s[0]['license'] not in {'CC0-1.0','CDLA-Permissive-2.0','Apache-2.0'}:return 'unresolved_source_rights',None
    n=r['names']['primary']
    if re.search(r'事务所|会计|审计|^(EY|PwC|KPMG|Deloitte)$',n,re.I):return 'excluded_professional_services',None
    if r['operating_status'] and r['operating_status']!='open':return 'not_open',None
    a=r.get('addresses') or []
    if len(a)!=1 or a[0].get('country')!='CN' or not a[0].get('freeform'):return 'no_specific_cn_worksite',None
    a=a[0]['freeform']
    if not COMPANY.search(n):
        if s[0]['provider'] not in {'alltheplaces','pinmeto'}:return 'no_exact_corporate_identity',None
        domains=[(urlparse(w).hostname or '').lower() for w in r.get('websites') or []]
        tokens=re.findall(r'[a-z]{4,}',n.lower())
        if not any(word in host.split('.') for word in tokens for host in domains):return 'unconfirmed_brand_identity',None
        if not parse(a):return 'brand_worksite_not_independently_located',None
    if EXCLUDE.search(n+a) or not parse(a):return 'ambiguous_worksite',None
    # Never infer office occupancy from a general POI category. Require an office-specific
    # feature, named operator, recent brand-directory provenance and independent civic anchor.
    src=s[0]
    if t!='corporate_or_business_office' or src['provider'] not in {'alltheplaces','pinmeto'} or not src.get('record_id') or not '2026-01-01'<=str(src.get('update_time',''))[:10]<='2026-11-18':
        return 'no_current_operator_office_evidence',None
    anchor=address_anchor(a,'overture')
    if not anchor or dist(anchor['xy'],r['xy'])>75:return 'unconfirmed_civic_point',None
    return 'corroborated_location',dict(name=n,address=a,locator=r['id'],family='overture',anchor=anchor,provider=src)
def labs(pdf):
    import pdfplumber
    records=[]
    with pdfplumber.open(pdf) as doc:
        for page in doc.pages:
            tables=page.extract_tables()
            if len(tables)!=1:raise ValueError('Unrecognized lab edition')
            header=False
            for row in tables[0]:
                if len(row)!=5:raise ValueError('Unknown lab layout')
                seq,ident,name,addr,region=[re.sub(r'\s+','',s or '') for s in row]
                if seq=='序号':header=(name,addr)==('实验室名称','实验室地址');continue
                if not seq.isdecimal():continue
                if not header or int(seq)!=len(records)+1 or not ident or not addr:raise ValueError('Lab row alignment')
                reason='outside_shanghai'
                if '上海' in region or '上海' in addr:
                    if not COMPANY.search(name):reason='not_unambiguous_corporate_operator'
                    elif re.search('[;；/、]|厂房|生产|物流楼',addr) or not parse(addr):reason='multiple_or_ambiguous_worksites'
                    else:
                        anchor=address_anchor(addr,'cqc')
                        reason='testing_lab_only_no_office_or_rd_evidence' if anchor else 'no_precise_geocode'
                records.append(dict(id=ident,reason=reason))
    return records
def run(root):
    rows=read(root/'overture-window.json'); decisions=[]; targets=[]
    for r in rows:
        why,ok=classify(r)
        if why!='non_target_category':targets.append({'id':r['id'],'xy':r['xy'],'category':r['taxonomy']['primary'],'reason':why})
        if ok:decisions.append(ok)
    dump(root/'overture-targets.json',targets)
    dump(root/'overture-stage.json',decisions)
    if decisions:raise ValueError('New eligible directory locations require a separately sealed release')
    cqc=editions()['cqc.pdf'];capture(root,{'cqc.pdf':cqc})
    labrows=labs(root/'cqc.pdf')
    if not labrows:raise ValueError('No labs extracted')
    dump(root/'labs-dispositions.json',labrows)
    res={'overture_geometry_rows':len(rows),'overture_target_rows':len(targets),'overture_target_reasons':dict(Counter(r['reason'] for r in targets)),
         'cqc_labs':len(labrows),'cqc_reasons':dict(Counter(r['reason'] for r in labrows))}
    dump(root/'assessment.json',res);return res
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('root',type=Path);print(run(p.parse_args().root))
