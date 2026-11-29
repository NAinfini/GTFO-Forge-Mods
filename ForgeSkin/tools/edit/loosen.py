"""Blends a hand track's finger curls toward a looser ring (the item turns inside the fingers) over a window, smootherstep in
and out; keys without fingers in the window are left alone.   usage: loosen.py src dst --track grip --win a,b,c,d [--ring JSON]"""
import sys, json, argparse
from pathlib import Path
TOOLS = Path(__file__).resolve().parents[1]
WT = TOOLS.parents[2]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402
ap = argparse.ArgumentParser(); ap.add_argument("src"); ap.add_argument("dst"); ap.add_argument("--track", default="grip"); ap.add_argument("--win", required=True)
ap.add_argument("--ring", default='{"thumb":[0.1,0.25,0.25],"index":[0.35,0.4,0.3],"middle":[0.45,0.5,0.4],"ring":[0.45,0.5,0.4],"little":[0.45,0.5,0.4],"oppose":0.45}')
x = ap.parse_args()
a, b, c, d = [float(v) for v in x.win.split(",")]; R = json.loads(x.ring)
w = lambda t: im.window(t, a, b, c, d)
clip = json.loads(Path(x.src).read_text(encoding="utf-8-sig")); n = 0
for k in clip[x.track]:
    f, wt = k.get("fingers"), w(k["t"])
    if f and wt > 0:
        for name, v in R.items():
            if name in f:
                f[name] = [round(p + (q - p) * wt, 4) for p, q in zip(f[name], v)] if isinstance(v, list) else round(f[name] + (v - f[name]) * wt, 4)
        n += 1
Path(x.dst).write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8", newline="")
print("keys loosened", n)
