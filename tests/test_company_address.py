import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts/company-access/bulk'))
from address import Geocoder,parse,load

def test_not_a_nearest_building_lookup():
    match=load().match
    for s in ('上海市浦东新区新金桥路58号未知B座2层','新金桥路58号、60号','黄浦区新金桥路58号22层','新金桥路58弄2号某园区'):
        assert not match(s)[0]
    assert match('上海市浦東新區新金桥路五十八號22層B室')[0]['site']=='way/10268111'

def test_child_identity_and_lane_number_are_not_interchangeable():
    sites={i:dict(name=n,aliases=[n,alias],xy=[121,31],district='浦东新区',roads={'测试路':'way/3'}) for i,n,alias in [('a','示例园区A座','示例一座'),('b','示例园区B座','示例二座')]}
    g=Geocoder({},dict(sites=sites,civic={'测试路18弄2号':{'a':['a'],'b':['b']}},blocked=[]))
    assert g.match('测试路18弄2号示例园区B座12层')[0]['site']=='b'
    assert not g.match('测试路18弄2号')[0]
    assert not g.match('测试路18弄2号示例园区C座')[0]
    assert parse('测试路18弄2号').civic!='18号'

def test_named_road_is_not_proven_house_number():
    s=dict(name='测试大厦',aliases=['测试大厦','TESTTOWER'],xy=[121,31],district='浦东新区',roads={'测试路':'way/1'})
    g=Geocoder({},dict(sites={'b':s},civic={},blocked=[],directory={'测试路8号':{'b':[['law-directory','doc:row']]}}))
    assert g.match('测试路8号Test Tower3楼','law-directory')[0]['method']=='named_road_only'
    assert g.match('测试路8号Test Tower3楼','cpa-directory')[0]['method']=='corroborated_directory'

def test_real_property_alias_and_tower_boundaries():
    from premises import resolve,register
    aliases=['香港兴业中心二座7楼705-708室','兴业太古汇香港兴业中心二座16楼1606室']
    for suffix in aliases:
        ref,reason=resolve('上海市静安区石门一路288号'+suffix,'fund-register')
        assert not reason and ref['precision']=='address' and ref['site']=='tec:shanghai-hkri-2'
        assert len(ref['anchors'])==2 and ref['name'] is None
    for addr in ['静安区石门一路288号','浦东新区石门一路288号香港兴业中心二座','石门一路288号香港兴业中心三座']:
        assert not resolve(addr,'fund-register')[0]
    controls=register()['controls']
    assert len(dict(controls))>=3 and max(m for _,m in controls)<=35

def test_campus_and_shop_are_not_office_geocodes():
    from premises import resolve
    engine=Geocoder({},dict(sites={},civic={},blocked=[]))
    n=dict(id='node/1',district='浦东新区',xy=[121,31],name='园区',kind='campus')
    reg=dict(nodes={'测试路1号':[n]},properties={})
    assert resolve('测试路1号','fund-register',reg,engine)[0]['precision']=='campus'
    n.update(kind='poi',name='停车场')
    assert not resolve('测试路1号','fund-register',reg,engine)[0]
    n.update(kind='address',name='')
    assert resolve('测试路1号201室','fund-register',reg,engine)[0]['precision']=='address'
    assert not resolve('测试路1号B栋','fund-register',reg,engine)[0]
    reg['nodes']['测试路1号'].append(dict(n,id='node/2'))
    assert not resolve('测试路1号201室','fund-register',reg,engine)[0]
