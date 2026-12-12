import pathlib,sys
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'scripts/company-access/buildings'))
from scale_geo import road_keys,tower_ids,brand_tokens
from scale_municipal import parse_text
def test_address_unit_and_ranges():
    assert road_keys('上海市浦东新区世纪大道100号',{'世纪大道'})[0][:3]==('世纪大道','100','号')
    assert road_keys('东昌路18-28号',{'东昌路'})==[]
    assert road_keys('新东昌路18号',{'东昌路'})==[]
    assert tower_ids('A座18楼')=={'A座'}
    assert tower_ids('88弄3号楼')=={'3号楼'}

def test_wrapped_municipal_address_and_distinctive_brand_tokens():
    text='''                          张江高科技园区上科路 88
27   豪威集团（原豪威科技研发中心）                      既有
                          号'''
    assert parse_text(text)[('上科路','88')]=={'豪威集团（原豪威科技研发中心）'}
    tokens=brand_tokens('豪威集成电路(集团)股份有限公司')
    assert '豪威' in tokens
    assert not {'上海','集团','公司'} & tokens
