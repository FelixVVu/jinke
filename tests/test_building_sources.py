import pathlib,sys,tempfile,unittest
from unittest.mock import patch
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'scripts/company-access/buildings'))
from civic import firms
from extract import roster
from capture import capture
import json
class EvidenceTest(unittest.TestCase):
    def test_bilingual_table_ignores_contacts_and_fails_closed_on_gaps(self):
        row=lambda n:f'<tr><td>{n}</td><td><p>样例会计师事务所</p><p>Example</p></td><td><p>样例路1号2楼</p><p>English</p></td><td>private phone</td></tr>'
        data='<table>'+''.join(row(n) for n in range(1,52))+'</table>'
        self.assertEqual(firms(data)[0],{'number':1,'name':'样例会计师事务所','address':'样例路1号2楼'})
        with self.assertRaises(ValueError):firms(data.replace(row(5),''))
    def test_future_edition_and_apartment_marker_survive_extraction(self):
        text='Tenant-List, December 2026\n88 Ke Yuan Road\n* Tenant in Service Apartment\n'+''.join(f"  {n}{'*' if n==2 else ''}       Example       Industry\n" for n in range(1,11))
        date,rows=roster(text);self.assertEqual(date.isoformat(),'2026-12-01');self.assertTrue(rows[1]['residential'])
        with self.assertRaises(ValueError):roster(text.replace('  3       ','  5       '))
    def test_interrupted_capture_never_retries_reserved_or_exhausted_slots(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d);reg=root/'urls.json';reg.write_text(json.dumps({str(i):'https://example.org/'+str(i) for i in range(8)}))
            class Failure: returncode=22;stdout=b'503'
            with patch('capture.REGISTRY',reg),patch('capture.time.sleep'),patch('capture.subprocess.run',return_value=Failure()) as run:
                state=capture(root);self.assertEqual(run.call_count,5)
                state['sources']['0']['state']='reserved';(root/'checkpoint.json').write_text(json.dumps(state))
                capture(root);capture(root);self.assertEqual(run.call_count,8)
if __name__=='__main__':unittest.main()
