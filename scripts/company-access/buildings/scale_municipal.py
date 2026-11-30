"""Use the Pudong public building register to locate buildings, never their occupants."""
import hashlib, re, subprocess
from collections import defaultdict
URL='https://jpg.zfcg.sh.gov.cn/sh-gov-open-doc/1108QZ/58ad6c4d-21e2-49f1-828b-420264b8e51a.pdf'
HASH='258d57a13731a2f172e3685634a741cfe8ded71cf52366a0f8f29e0fc9d45382'
def parse_text(txt):
    lines=txt.splitlines()
    groups=defaultdict(set)
    for line in lines:
        cols=re.split(r'\s{2,}',line.strip())
        if len(cols)<4 or not cols[0].isdigit() or cols[3] not in ('新建','既有'):continue
        m=re.fullmatch(r'(?:上海市)?(?:浦东新区)?([\u3400-\u9fff]{2,15}(?:路|道|街))(\d+)号',cols[2].replace(' ',''))
        if m:groups[m.groups()].add(cols[1].strip())
    # Some rows wrap the address above and below the numbered row. Recover only
    # rows whose status is present but whose address column is empty; the row
    # number and building name still come from the tabular line itself.
    wrapped=re.compile(r'^\s*(\d+)\s+(.+?)\s{2,}(新建|既有)\s*$')
    civic=re.compile(r'(?:.*园区)?([\u3400-\u9fff]{2,15}(?:路|道|街))\s*(\d+)\s*号')
    for i,line in enumerate(lines):
        row=wrapped.match(line)
        if not row:continue
        context=''.join(lines[max(0,i-1):i]+lines[i+1:i+2]).replace(' ','')
        m=civic.search(context)
        if m:groups[m.groups()].add(row.group(2).strip())
    return groups

def pairs(p):
    if not p.exists():
        p.parent.mkdir(exist_ok=True,parents=True);tmp=p.with_suffix('.part')
        subprocess.run(['curl','--proto','=https','-fsS','--max-time','30','--max-filesize','4000000',URL,'-o',str(tmp)],check=True)
        if hashlib.sha256(tmp.read_bytes()).hexdigest()!=HASH:raise ValueError('Municipal source changed')
        tmp.replace(p)
    if hashlib.sha256(p.read_bytes()).hexdigest()!=HASH:raise ValueError('Municipal register mismatch')
    groups=parse_text(subprocess.check_output(['pdftotext','-layout',str(p),'-']).decode())
    if len(groups)<30:raise ValueError('Municipal register layout changed')
    return groups
