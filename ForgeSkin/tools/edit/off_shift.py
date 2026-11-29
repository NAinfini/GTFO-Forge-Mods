"""Moves a hand by an offset given in the gun's own axes over a window (smootherstep in and out): "gun" keys get it as it is,
"view" keys get it turned by the gun's posed rotation at that time (read from a posed trace of the source), so the hand keeps
riding the gun and only slides off the part it was sunk into. Several --shift may be given.
usage: off_shift.py src dst --gear N [--track off] --shift x,y,z:a,b,c,d [--shift ...]"""
import sys, json, argparse
from pathlib import Path
import numpy as np
TOOLS = Path(__file__).resolve().parents[1]
WT = TOOLS.parents[2]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402
ap = argparse.ArgumentParser(); ap.add_argument("src"); ap.add_argument("dst"); ap.add_argument("--gear", type=int, required=True)
ap.add_argument("--track", default="off"); ap.add_argument("--shift", action="append", required=True)
ap.add_argument("--view", action="store_true", help="the shift is in view axes: gun and hold keys get it turned into the gun's axes")
a = ap.parse_args()
S = [(np.array([float(v) for v in s.split(":")[0].split(",")]), [float(v) for v in s.split(":")[1].split(",")]) for s in a.shift]
w = lambda t, W: im.window(t, *W)
rows, _ = im._posed(str(a.src), a.gear)
T = np.array([im.row_time(r) for r in rows])
def gun_R(t):
    return im.gun_frame(rows[int(np.argmin(np.abs(T - t)))])[0]
clip = json.loads(Path(a.src).read_text(encoding="utf-8-sig")); n = 0
for k in clip[a.track]:
    off = sum((v * w(k["t"], W) for v, W in S), np.zeros(3))
    if not np.any(off) or k.get("in") not in ("gun", "view", "hold"):
        continue
    if a.view:
        d = off if k["in"] == "view" else gun_R(k["t"]).T @ off
    else:
        d = off if k["in"] in ("gun", "hold") else gun_R(k["t"]) @ off
    k["pos"] = im.r6(np.array(k["pos"]) + d); n += 1
Path(a.dst).write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8", newline="")
print("keys moved", n)
