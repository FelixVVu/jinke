"""Published CPA directory. Parse bilingual table cells; never copy phone numbers."""
import re
from html.parser import HTMLParser
class Table(HTMLParser):
    def __init__(self):super().__init__();self.rows=[];self.row=None;self.cell=None
    def handle_starttag(self,t,a):
        if t=='tr':self.row=[]
        if t in ('td','th') and self.row is not None:self.cell=[]
        if t in ('p','br') and self.cell is not None:self.cell.append('\n')
    def handle_data(self,s):
        if self.cell is not None:self.cell.append(s)
    def handle_endtag(self,t):
        if t in ('td','th') and self.cell is not None:self.row.append(''.join(self.cell));self.cell=None
        if t=='tr' and self.row is not None:self.rows.append(self.row);self.row=None
def firms(data):
    table=Table();table.feed(data)
    result=[]
    for cells in table.rows:
        if len(cells)!=4 or not cells[0].strip().isdigit():continue
        n=int(cells[0].strip())
        def first_cn(val):
            parts=[''.join(v.split()) for v in val.splitlines() if re.search(r'[\u4e00-\u9fff]',v)]
            return parts[0] if len(parts)==1 else ''
        result.append({'number':n,'name':first_cn(cells[1]),'address':first_cn(cells[2])})
    if not 50<=len(result)<=800 or [r['number'] for r in result]!=list(range(1,len(result)+1)): raise ValueError("Unsupported government directory pagination/numbering")
    return result
