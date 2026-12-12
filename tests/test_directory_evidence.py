import pathlib,sys
from unittest.mock import patch
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'scripts/company-access/buildings'))
from scale_issuers import parse
from scale_discovery import trusted
def test_issuer_clauses_must_be_office_and_entity_specific():
    def office(t):
        with patch('scale_issuers.subprocess.check_output',return_value=t.encode()):
            return parse('fixture.pdf','测试有限公司')
    name='公司的中文名称    测试有限公司\n'
    assert office(name+'公司办公地址    上海市示例路88号B楼\n')=='上海市示例路88号B楼'
    assert not office(name+'公司注册地址    上海市示例路88号B楼\n')
    assert not office(name+'公司办公地址    上海市示例路88号\n公司办公地址    上海市不同路1号\n')
    assert not office('公司的中文名称    别家企业\n测试有限公司\n公司办公地址    上海市示例路88号\n')
def test_discovery_does_not_fetch_lookalike_operator_or_credentials():
    assert trusted('https://www.fudanusp.com/news/803.html')
    assert not trusted('https://fudanusp.com.example.com/a')
    assert not trusted('https://viewer:password@www.fudanusp.com/a')
