"""Read-only replay of the one sealed regional edition. No candidates are published."""
import argparse
from pathlib import Path
from collections import Counter
from overture import run
from survey import read, digest
from assess import classify
if __name__=='__main__':
    cli=argparse.ArgumentParser();cli.add_argument('cache',type=Path);root=cli.parse_args().cache
    result=run(root);seal=read(Path(__file__).with_name('benchmark.json'))
    if digest(root/'overture-window.json')!=seal['exact_point_projection_sha256']:raise ValueError('Projected evidence drift')
    reasons=Counter(classify(r)[0] for r in read(root/'overture-window.json'))
    reasons.pop('non_target_category')
    if dict(reasons)!=seal['assessment']['overture_target_reasons'] or result!=seal['transfer']:raise ValueError('Batch or triage drift')
    print(result,dict(reasons))
