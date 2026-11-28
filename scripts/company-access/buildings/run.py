"""One review-only job: bounded capture -> extraction -> canonical release with the pinned private baseline."""
import datetime as dt, os, pathlib, subprocess, sys
from capture import capture,REGISTRY
from extract import extract
import json
def main(cache,base,outer,asof):
    if not (base/'audit/human-review.json').is_file() or not (outer/'provider-cache/snapshot.json').is_file():raise ValueError("Private review baseline and completed outer snapshot required before acquisition")
    # Up to 5 requests per checkpoint; at most 20 distinct source slots per epoch.
    for _ in range(4):
        state=capture(cache)
        if len(state['sources'])==len(json.loads(REGISTRY.read_text())):break
    # build-review re-extracts every assertion from the captured source bytes.
    env={**os.environ,'JINKE_EVIDENCE_AS_OF':asof.isoformat(),'JINKE_BUILDING_REVIEW_INPUT':str(cache.resolve()),'JINKE_OUTER_REVIEW_INPUT':str(outer.resolve())}
    subprocess.run(['node','scripts/company-access/build-review.mjs',str(base)],env=env,check=True)
if __name__=='__main__':
    if len(sys.argv)!=5:sys.exit('Usage: run.py CHECKPOINT BASELINE OUTER YYYY-MM-DD')
    main(*(pathlib.Path(p) for p in sys.argv[1:4]),dt.date.fromisoformat(sys.argv[4]))

