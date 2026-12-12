"""Restore only the previous review-branch run's receipt. Never fall back past a lost run."""
import io
import json
import os
from pathlib import Path
import subprocess
import zipfile

REPO='FelixVVu/jinke'
BRANCH='review/company-access-scaffold'
def api(path):return subprocess.check_output(['gh','api',f'repos/{REPO}/'+path],timeout=30)
def previous(runs,number):
    return max((r for r in runs if r['run_number']<number and r['head_branch']==BRANCH
                and (r.get('head_repository') or {}).get('full_name')==REPO
                and r['conclusion']!='skipped'),key=lambda r:r['run_number'],default=None)
def restore(root):
    root.mkdir(parents=True,exist_ok=True)
    current=json.loads(api(f"actions/runs/{int(os.environ['GITHUB_RUN_ID'])}"))
    if current['head_branch']!=BRANCH or current['path'].split('@')[0]!='.github/workflows/company-access-bulk.yml':
        raise ValueError('Unexpected workflow or branch')
    runs=json.loads(api(f"actions/workflows/{int(current['workflow_id'])}/runs?branch=review%2Fcompany-access-scaffold&per_page=100"))
    run=previous(runs['workflow_runs'],int(os.environ['GITHUB_RUN_NUMBER']))
    if not run:
        if runs['total_count']>len(runs['workflow_runs']):raise ValueError('Unresolved older history')
        return
    if run['status']!='completed' or run['conclusion']!='success':
        raise ValueError('Prior execution did not seal successfully; inspect receipt before resuming')
    items=json.loads(api(f"actions/runs/{run['id']}/artifacts"))['artifacts']
    arts=[a for a in items if a['name']==f"bulk-receipt-{run['id']}" and not a['expired']]
    if len(arts)!=1 or arts[0]['size_in_bytes']>2_000_000:raise ValueError('Missing or oversized prior receipt; no fresh start')
    with zipfile.ZipFile(io.BytesIO(api(f"actions/artifacts/{arts[0]['id']}/zip"))) as z:
        if z.getinfo('checkpoint.json').file_size>4_000_000:raise ValueError('Checkpoint limit')
        raw=z.read('checkpoint.json');json.loads(raw);(root/'checkpoint.json').write_bytes(raw)
if __name__=='__main__':restore(Path('offline-output/bulk-action'))
