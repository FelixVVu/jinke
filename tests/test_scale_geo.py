import pathlib,sys
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'scripts/company-access/buildings'))
from scale_geo import road_keys,tower_ids
def test_address_unit_and_ranges():
    assert road_keys('上海市浦东新区世纪大道100号',{'世纪大道'})[0][:3]==('世纪大道','100','号')
    assert road_keys('东昌路18-28号',{'东昌路'})==[]
    assert road_keys('新东昌路18号',{'东昌路'})==[]
    assert tower_ids('A座18楼')=={'A座'}
    assert tower_ids('88弄3号楼')=={'3号楼'}
