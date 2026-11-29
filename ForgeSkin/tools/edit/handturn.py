"""Turn the off hand about one of its own axes (x fingers-back, y palm-back, z thumb side) on view keys in [t0, t1], wrist kept,
eased in over r before t0 and out over r after t1 (smoothstep).
usage: python handturn.py <in> <out> <axis x|y|z> <deg> <t0> <t1> <r>"""
import json, sys
import numpy as np
from scipy.spatial.transform import Rotation as R
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402
im.usage(__doc__, 7)

src, out, ax, deg = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4])
t0, t1, r = (float(v) for v in sys.argv[5:8])
e = {"x": [1, 0, 0], "y": [0, 1, 0], "z": [0, 0, 1]}[ax]
d = json.load(open(src, encoding="utf-8"))
n = 0
for k in d["off"]:
    if k.get("in") != "view" or "rot" not in k:
        continue
    t = k["t"]
    w = 1.0 if t0 <= t <= t1 else max(0.0, 1 - (t0 - t) / r) if t < t0 else max(0.0, 1 - (t - t1) / r)
    w = w * w * (3 - 2 * w)
    if w <= 0:
        continue
    k["rot"] = [round(float(v), 6) for v in (R.from_quat(k["rot"]) * R.from_rotvec(np.radians(deg * w) * np.array(e))).as_quat()]
    n += 1
json.dump(d, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(out, "keys", n)
