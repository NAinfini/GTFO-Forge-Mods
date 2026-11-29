"""Adds an elbow-goal offset (view axes, m) to a hand track's existing hold keys inside a window, weighted by smootherstep in and
out, keeping the keys' hand pose and fingers. Keys in the window without an elbow get one.
usage: elbow_add.py src dst --track grip|off --elbow x,y,z --win a,b,c,d"""
import sys, json, argparse
from pathlib import Path
TOOLS = Path(__file__).resolve().parents[1]
WT = TOOLS.parents[2]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402
ap = argparse.ArgumentParser(); ap.add_argument("src"); ap.add_argument("dst"); ap.add_argument("--track", default="grip")
ap.add_argument("--elbow", required=True); ap.add_argument("--win", required=True)
x = ap.parse_args()
E = [float(v) for v in x.elbow.split(",")]; a, b, c, d = [float(v) for v in x.win.split(",")]
w = lambda t: im.window(t, a, b, c, d)
clip = json.loads(Path(x.src).read_text(encoding="utf-8-sig"))
n = 0
for k in clip[x.track]:
    if k.get("in") == "hold" and w(k["t"]) > 0:
        e = k.get("elbow", [0, 0, 0])
        k["elbow"] = im.r6([e[i] + E[i] * w(k["t"]) for i in range(3)]); n += 1
Path(x.dst).write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8", newline="")
print("keys changed", n)
