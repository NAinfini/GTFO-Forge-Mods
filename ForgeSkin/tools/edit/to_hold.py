"""Blends a hand track's hold keys toward the game's hold (no offset: pos 0, rot identity, elbow 0) over a window, smootherstep
in and out; fingers are kept, or blended toward --fingers when given. The hand comes back onto the part the game holds.
usage: to_hold.py src dst --track off --win a,b,c,d [--amount 1.0] [--fingers JSON]"""
import sys, json, argparse
from pathlib import Path
import numpy as np
TOOLS = Path(__file__).resolve().parents[1]
WT = TOOLS.parents[2]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402
ap = argparse.ArgumentParser(); ap.add_argument("src"); ap.add_argument("dst"); ap.add_argument("--track", default="off")
ap.add_argument("--win", required=True); ap.add_argument("--amount", type=float, default=1.0); ap.add_argument("--fingers")
x = ap.parse_args()
a, b, c, d = [float(v) for v in x.win.split(",")]
F = json.loads(x.fingers) if x.fingers else None
w = lambda t: im.window(t, a, b, c, d)
clip = json.loads(Path(x.src).read_text(encoding="utf-8-sig")); n = 0
for k in clip[x.track]:
    wt = w(k["t"]) * x.amount
    if k.get("in") != "hold" or wt <= 0:
        continue
    k["pos"] = im.r6(np.array(k["pos"]) * (1 - wt))
    q = np.array(k["rot"], float); q = q if q[3] >= 0 else -q
    k["rot"] = [round(float(v), 9) for v in im.unit(q * (1 - wt) + np.array([0, 0, 0, 1.0]) * wt)]
    if "elbow" in k: k["elbow"] = im.r6(np.array(k["elbow"]) * (1 - wt))
    if F and "fingers" in k:
        for name, v in F.items():
            if name in k["fingers"]:
                k["fingers"][name] = [round(p + (q2 - p) * wt, 4) for p, q2 in zip(k["fingers"][name], v)] if isinstance(v, list) else round(k["fingers"][name] + (v - k["fingers"][name]) * wt, 4)
    n += 1
Path(x.dst).write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8", newline="")
print("keys blended", n)
