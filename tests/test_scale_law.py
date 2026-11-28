import pathlib, sys, tempfile, unittest
from unittest.mock import patch
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'scripts/company-access/buildings'))
from scale_law import BASE,parse,replay,sha

def page(n=1,address='示例路99号三楼',status='正常',label='办公地址：'):
    return f'<h4 class="list-title">共有 8 条律所信息</h4><div class="list-base"><a href="lawfirm.jsp?id=f123456789a" class="list-item list-lawfirm"><dd class="name">合成律师事务所</dd><dd class="info"><span>{label}</span>{address}</dd><li><div class="credit-level">{status}</div><div class="credit-type">执业状态</div></li><li><div class="credit-level">正常</div><div class="credit-type">年度考核</div></li></a></div><div class="pagination"><a class="active ">{n}</a></div>'.encode()
class ShanghaiBarDirectoryTests(unittest.TestCase):
    def test_practice_status_is_not_annual_assessment_and_address_not_registration(self):
        self.assertTrue(parse(page(),1)[1][0]['eligible'])
        self.assertFalse(parse(page(status='注销'),1)[1][0]['eligible'])
        self.assertFalse(parse(page(label='注册地址：'),1)[1][0]['eligible'])
        with self.assertRaises(ValueError):parse(page(),2)
    def test_offline_replay_excludes_conflicting_firm_identity_and_checks_source(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d);(root/'pages').mkdir();book={'pages':{}}
            def save(n,b):
                f=f'pages/{n:03}.html';(root/f).write_bytes(b)
                book['pages'][str(n)]=dict(status='ok',source_file=f,source_url=BASE+str(n),sha256=sha(b))
            save(1,page());save(2,page(2))
            self.assertEqual(replay(root,book)['claims'],1)
            save(2,page(2,'另一路88号'));self.assertEqual(replay(root,book)['conflicting_ids'],['f123456789a'])
            (root/'pages/002.html').write_text('replacement')
            with self.assertRaisesRegex(ValueError,'digest'):replay(root,book)
