import datetime as dt
import json
from pathlib import Path
import sys
from unittest.mock import patch

import pytest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts/company-access/bulk'))
import run as bulk_run
from sources import match, finance
from restore import previous
from openpyxl import Workbook

def test_exact_binding_and_competing_tower():
    index={'金科路42号':{'name':'测试大厦','district':'浦东新区'}}
    assert match('上海市浦东新区金科路４２号测试大厦8层',index)[0]
    for address in ['金科路42号B座','金科路42号测试大厦2号楼','新金科路42号','金科路42号、44号','黄浦区金科路42号']:
        assert not match(address,index)[0]

def test_workbook_registration_and_layout_are_not_operating_addresses(tmp_path):
    p=tmp_path/'sheet.xlsx';w=Workbook();w.active.title='Sheet1'
    w.active.append(['测试公开名录']);w.active.append(['序号','公司名称','注册地址'])
    w.active.append([1,'测试公司','上海市测试路1号']);w.save(p)
    with pytest.raises(ValueError,match='office column'):finance([p],{'title':'测试公开名录'},dt.date.today())

def test_stop_and_resume_without_refetching(tmp_path,monkeypatch):
    root=tmp_path/'run';d={'url':'https://www.csrc.gov.cn/test','file':'x.xlsx','sha256':'1'*64}
    e={'family':'fund-register','edition':'sample','documents':[d]}
    def acquire(*args):
        assert json.loads((root/'checkpoint.json').read_text())['editions']['sample']['state']=='reserved'
        return __file__
    monkeypatch.setattr(bulk_run,'get',lambda *args:Path(acquire(*args)))
    monkeypatch.setattr(bulk_run,'candidates',lambda *args:[{'reason':'outside_50'}])
    es=[e,{**e,'edition':'sample-2'}];r=bulk_run.run(root,dt.date.today(),editions=es)
    assert r['metrics']['low_yield_skips']==1 and r['promoted']==0
    with patch.object(bulk_run,'get',side_effect=AssertionError):
        assert bulk_run.run(root,dt.date.today(),editions=es)['metrics']['processed_rows']==0
        with pytest.raises(ValueError,match='changed'):bulk_run.run(root,dt.date.today(),editions=[{**e,'documents':[]}])
def test_failed_fetch_is_charged_and_interrupted_slot_is_not_replayed(tmp_path):
    d={'url':'https://www.csrc.gov.cn/test','file':'x.xlsx','sha256':'2'*64}
    e={'family':'fund-register','edition':'bad','documents':[d]}
    with patch.object(bulk_run.subprocess,'run') as fetch:
        fetch.return_value.returncode=1
        a=bulk_run.run(tmp_path,dt.date.today(),editions=[e]);assert a['incomplete'] and fetch.call_count==1
        b=json.loads((tmp_path/'checkpoint.json').read_text());assert b['spent'][d['sha256']]=='reserved'
        b['editions']['bad']['state']='reserved';(tmp_path/'checkpoint.json').write_text(json.dumps(b))
        assert bulk_run.run(tmp_path,dt.date.today(),editions=[e])['incomplete'] and fetch.call_count==1
def test_action_never_restores_an_older_success_over_failure():
    a=dict(head_branch='review/company-access-scaffold',head_repository={'full_name':'FelixVVu/jinke'},run_number=1,conclusion='success')
    assert previous([a,{**a,'run_number':2,'conclusion':'failure'},{**a,'run_number':3,'head_branch':'main'}],4)['run_number']==2

def test_issuer_capture_retired_before_io():
    sys.path.insert(0,str(bulk_run.B.parent/'buildings'))
    import scale_issuers_v27
    with pytest.raises(ValueError,match='retired'):scale_issuers_v27.run(None,None,live=True)

def test_tenant_roster_requires_identity_nonresidential_use_and_edition(tmp_path,monkeypatch):
    import sources
    rows=[dict(number=i,name_lines=[name],residential=apt,sectors=[]) for i,(name,apt) in enumerate([
        ('甲软件公司',False),('乙软件公司',True),('丙软件公司',False),('丁实业公司',False)],1)]
    monkeypatch.setattr(sources,'roster',lambda _:(dt.date(2026,12,1),rows))
    monkeypatch.setattr(sources.subprocess,'check_output',lambda *a,**k:b'layout')
    page=tmp_path/'roster.html'
    page.write_text('<h1>上海德国中心租户概览</h1><p>商务写字楼</p><li>甲软件公司</li><li>乙软件公司</li><li>丁实业公司</li>')
    def reasons(month):
        return [r['reason'] for r in sources.tenants([page,page],{'edition':'operator-'+month},dt.date(2026,12,1))]
    assert reasons('2026-12')==[None,'service_apartment','no_exact_operator_identity','office_use_unspecified']
    assert set(reasons('2026-11'))=={'ineligible_edition'}
