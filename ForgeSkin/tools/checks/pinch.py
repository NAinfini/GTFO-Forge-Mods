"""Per-row thumb/index tip to shell surface (mm) from an inspect_trace motion jsonl (posed.jsonl of a trace run).
Usage: pinch.py <jsonl> [radius_mm halflen_mm]   (the shell as a cylinder; default 12.9 mm radius, 32.4 mm half length)"""
import json,sys
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402
from inspect_motion import qrot  # noqa: E402
im.usage(__doc__, 1)
R=float(sys.argv[2]) if len(sys.argv)>2 else 12.9; H=float(sys.argv[3]) if len(sys.argv)>3 else 32.4
def d(pt,c,ax):
    v=pt-c; a=np.dot(v,ax); rad=np.linalg.norm(v-a*ax)*1000-R; ov=abs(a)*1000-H
    return max(rad,ov) if ov<0 or rad<0 else np.hypot(max(rad,0),ov)
for l in open(sys.argv[1],encoding="utf-8"):
    r=json.loads(l); p=r["parts"][0]
    if not p.get("shown",True): continue
    c=np.array(p["at"]); ax=qrot(np.array(p["rot"]),np.array([0,0,1.0]))
    tip=lambda b: np.array(r["bones"][b][3::4][:3])
    mid=lambda b: np.array(r["bones"][b][3::4][:3])
    be=r["bones"]
    t=[d(tip(b),c,ax) for b in ("LeftThumb4","LeftThumb3","LeftIndex4","LeftIndex3")]
    bk=[x for x in r.get("contact",[]) if x["part"]=="shell"]
    bks=f" backend th {bk[0]['fingers'][0]*1000:.1f} ix {bk[0]['fingers'][1]*1000:.1f}" if bk else ""
    print(f"{r['clipTime']:.3f} thumbTip {t[0]:6.1f} thumbJ3 {t[1]:6.1f} indexTip {t[2]:6.1f} indexJ3 {t[3]:6.1f}{bks}")
