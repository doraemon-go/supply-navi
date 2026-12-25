"""Exit 0 when a refreshed index.json is worth a commit, 1 when only the check time moved."""
import datetime as dt
import json
import subprocess
import sys
from pathlib import Path

KEEP=dt.timedelta(hours=20)  # still record one successful check a day

def worth(old,new):
    if any(old.get(k,"")!=new.get(k,"") for k in ("file","date","error")): return True
    return dt.datetime.fromisoformat(new["checked"])-dt.datetime.fromisoformat(old["checked"])>=KEEP

if __name__=="__main__":
    root=Path(__file__).resolve().parents[1]
    old=json.loads(subprocess.check_output(["git","show","HEAD:web/data/index.json"],cwd=root))
    new=json.loads((root/"web/data/index.json").read_bytes())
    sys.exit(0 if worth(old,new) else 1)
