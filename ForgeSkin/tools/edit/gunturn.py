"""Turn the gun about its grip point (view axis) between t0 and t1, eased in and out over `ramp` s. View keys and hold keys (a hold
key's turn is about the view's axes too, so the same turn applies) are turned.
usage: python gunturn.py <in> <out> <ax,ay,az> <deg> <t0> <t1> <ramp>"""
import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402
im.usage(__doc__, 7)
from inspect_motion import qmul, axis, smootherstep, r6  # noqa: E402

src, out, ax, deg, t0, t1, ramp = sys.argv[1], sys.argv[2], [float(v) for v in sys.argv[3].split(",")], float(sys.argv[4]), float(sys.argv[5]), float(sys.argv[6]), float(sys.argv[7])
d = json.load(open(src, encoding="utf-8"))
n = 0
for k in d["gun"]:
    if k.get("rot") is None or len(k["rot"]) != 4 or k.get("in", "view") not in ("view", "hold"):
        continue
    t = k["t"]
    w = min(smootherstep(min(1, max(0, (t - t0) / ramp))), smootherstep(min(1, max(0, (t1 - t) / ramp))))
    if w > 0:
        k["rot"] = r6(qmul(axis(ax, deg * w), k["rot"])); n += 1
json.dump(d, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(out, n, "keys turned")
