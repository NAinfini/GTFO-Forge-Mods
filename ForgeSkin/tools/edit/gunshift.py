"""Shift gun view keys by a view offset between t0 and t1 (smooth ramps).
usage: python gunshift.py <in> <out> <dx,dy,dz> <t0> <t1> <ramp>"""
import json, os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402
im.usage(__doc__, 6)

src, out = sys.argv[1:3]
dv = [float(v) for v in sys.argv[3].split(",")]
t0, t1, r = (float(v) for v in sys.argv[4:7])
d = json.load(open(src, encoding="utf-8"))
ALL = os.environ.get("ALL")  # ALL=1: hands' view keys and both elbows move with the gun (the whole picture shifts)


def wt(t):
    w = 1.0 if t0 <= t <= t1 else max(0.0, 1 - (t0 - t) / r) if t < t0 else max(0.0, 1 - (t - t1) / r)
    return w * w * (3 - 2 * w)


for k in d["gun"]:
    if k.get("in", "view") not in ("view", "hold") or not k.get("pos"):  # a hold key's offset is in the view's axes too
        continue
    k["pos"] = [round(a + b * wt(k["t"]), 5) for a, b in zip(k["pos"], dv)]
if ALL:
    for hand in ("grip", "off"):
        for k in d.get(hand, []):
            if k.get("in") == "view" and k.get("pos"):
                k["pos"] = [round(a + b * wt(k["t"]), 5) for a, b in zip(k["pos"], dv)]
            if k.get("elbow"):
                k["elbow"] = [round(a + b * wt(k["t"]), 5) for a, b in zip(k["elbow"], dv)]
json.dump(d, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(out)
