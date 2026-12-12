"""Review-only edition replay. Acquisition is explicit, release fails closed."""
from pathlib import Path
import sys,subprocess,os,fcntl
ROOT=Path('offline-output/company-access')
BIN=Path(__file__).resolve().parent
def run(root,live=False):
    if live: raise ValueError('Legacy acquisition retired. Use bulk/run.py; offline replay is unchanged.')
    root.mkdir(parents=True,exist_ok=True)
    with (root/'.run.lock').open('w') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        stages=[('scale_law.py',[root/'law','--windows','30' if live else '0']),('scale_finance.py',[root/'finance']+(['--capture'] if live else [])),('scale_civic.py',[root]),('scale_issuers.py',[root/'issuers']+(['--capture'] if live else [])),('scale_geo.py',[root]),('scale_discovery.py',['report',root/'discovery'])]
        for script,args in stages:subprocess.run([sys.executable,BIN/script,*args],check=True)
        env={**os.environ,'JINKE_DIRECTORY_REVIEW_INPUT':str(root.resolve()),'JINKE_BUILDING_REVIEW_INPUT':str((root.parent/'building-v1').resolve()),'JINKE_OUTER_REVIEW_INPUT':str((root.parent/'outer-final-v1').resolve()),'JINKE_EVIDENCE_AS_OF':'2026-11-28'}
        subprocess.run(['node','scripts/company-access/build-review.mjs',root.parent/'external-pass-20261120-final'],env=env,check=True)
if __name__=='__main__':run(Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/'scale-v26','--capture' in sys.argv[2:])
