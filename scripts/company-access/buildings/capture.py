"""Fixed source register; immutable per-run receipts. No AMap key, arbitrary URLs or retries."""
import datetime, fcntl, hashlib, json, os, pathlib, subprocess, sys, tempfile, time
REGISTRY = pathlib.Path(__file__).with_name("sources.json")
def digest(data): return hashlib.sha256(data).hexdigest()
def dump(path, data):
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as f:
        json.dump(data, f, ensure_ascii=False, sort_keys=True)
        f.flush(); os.fsync(f.fileno())
    os.replace(f.name, path)
def capture(folder, limit=5):
    folder.mkdir(parents=True, exist_ok=True)
    with (folder/".lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        receipts=folder/"checkpoint.json"; reg=json.loads(REGISTRY.read_text())
        checkpoint=json.loads(receipts.read_text()) if receipts.exists() else {"version":1,"register":digest(REGISTRY.read_bytes()),"sources":{}}
        if len(reg)>20 or any(reg.get(k)!=r["url"] for k,r in checkpoint["sources"].items()): raise ValueError("Source substitution or budget exceeded")
        checkpoint["register"]=digest(REGISTRY.read_bytes())
        for key,row in checkpoint["sources"].items():
            if row["state"]=="ok" and digest((folder/key).read_bytes())!=row["sha256"]: raise ValueError("Source digest mismatch: "+key)
        for key in [k for k in reg if k not in checkpoint["sources"]][:max(0,min(5,limit))]:
            row=checkpoint["sources"][key]={"url":reg[key],"checked":datetime.datetime.now(datetime.timezone.utc).date().isoformat(),"state":"reserved"}
            dump(receipts,checkpoint)
            # One fixed URL per attempt, no redirections or implicit HTTP retries.
            tmp=folder/(key+".part")
            proc=subprocess.run(["curl","--compressed","--proto","=https","--silent","--show-error","--max-time","105" if key.endswith(".pbf") else "22","--max-filesize",str(160_000_000 if key.endswith(".pbf") else 3_000_000),"--output",str(tmp),"--write-out","%{http_code}",reg[key]],capture_output=True)
            if proc.returncode==0 and proc.stdout==b"200" and tmp.stat().st_size:
                tmp.replace(folder/key);row.update(state="ok",sha256=digest((folder/key).read_bytes()))
            else: row.update(state="unavailable",http=proc.stdout.decode()[:3]);tmp.unlink(missing_ok=True)
            dump(receipts,checkpoint);time.sleep(.4)
        return checkpoint
if __name__=="__main__":
    state=capture(pathlib.Path(sys.argv[1]));print({k:v["state"] for k,v in state["sources"].items()})

