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
