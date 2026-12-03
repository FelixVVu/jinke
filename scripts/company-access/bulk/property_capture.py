"""Capture exactly two fixed public property editions once. Normal replays use no network."""
import hashlib,json,os,subprocess,sys
from pathlib import Path

def capture(root):
    root.mkdir(parents=True,exist_ok=True)
    editions=json.loads(Path(__file__).with_name('property_editions.json').read_bytes())
    if len(editions)>2:raise ValueError('Batch budget exceeded')
    for name,ref in editions.items():
        target=root/name
        if target.exists():
            if hashlib.sha256(target.read_bytes()).hexdigest()!=ref['sha256']:raise ValueError('Stored edition changed')
            continue
        # Atomic reservation persists on timeout, interruption, drift or an overlapping job.
        with (root/(name+'.reserved')).open('x') as receipt:
            json.dump(ref,receipt);receipt.flush();os.fsync(receipt.fileno())
        tmp=root/(name+'.part')
        subprocess.run(['curl','--silent','--show-error','--fail','--proto','=https','--max-time','18',
                        '--max-filesize','3000000','--output',str(tmp),ref['url']],check=True)
        if hashlib.sha256(tmp.read_bytes()).hexdigest()!=ref['sha256']:raise ValueError('New edition needs independent validation; stop')
        tmp.replace(target)

if __name__=='__main__': capture(Path(sys.argv[1]))
