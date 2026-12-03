from pathlib import Path
import sys
from datetime import date
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts/company-access/bulk/corporate'))
from survey import mapped,workplaces,gleif
from assess import classify

def test_mapped_civic_does_not_imply_verified_or_industry():
    r=dict(tags={'office':'company','addr:street':'测试路','addr:housenumber':'22'},name='测试有限公司',xy=[121.5,31.2],id='node/example',stamp='2026-10-03',large=False)
    out=mapped(r,date(2026,12,3));assert out['reason'] is None and out['anchor']['precision']=='mapped'
    for altered in [dict(large=True),dict(stamp='2016-12-01'),dict(tags={**r['tags'],'industrial':'factory'}),dict(tags={'office':'company'})]:
        assert mapped({**r,**altered},date(2026,12,3))['reason']

def test_job_requires_single_employer_worksite():
    s='<p>示例有限公司</p><p>招募岗位：</p><p>软件工程师</p><p>工作地址：甲路1号</p><p>工作地址：乙路2号</p>'
    assert list(workplaces(s.encode()))[0]['reason']=='missing_unique_worksite'

def test_gleif_registered_address_is_not_headquarters_evidence():
    h={'addressLines':['测试路1号'],'country':'CN','region':'CN-SH'}
    row={'id':'example','attributes':{'registration':{'status':'ISSUED','corroborationLevel':'FULLY_CORROBORATED'},'entity':{'headquartersAddress':h,'legalAddress':dict(h),'legalName':{'name':'测试有限公司'},'status':'ACTIVE','category':'GENERAL'}}}
    assert list(gleif({'data':[row]}))[0]['reason']=='headquarters_repeats_registration'

def test_place_category_or_brand_is_not_proof():
    r={'taxonomy':{'primary':'corporate_or_business_office'},'names':{'primary':'Demo'},'sources':[{'property':'','license':'CC0-1.0','provider':'alltheplaces'}],'addresses':[{'country':'CN','freeform':'Example tower'}],'operating_status':'open'}
    assert classify(r)[0]=='unconfirmed_brand_identity'
    assert classify(dict(r,operating_status='permanently_closed'))[0]=='not_open'
    assert classify(dict(r,taxonomy={'primary':'restaurant'}))[0]=='non_target_category'
    assert classify(dict(r,sources=[]))[0]=='unresolved_source_rights'
