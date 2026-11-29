"""Replace the off hand's view keys strictly between two kept keys with a direct path through given view points.
usage: python exitpath.py <in> <out> <t_a> <t_b> <t1:x,y,z> [<t2:x,y,z> ...]
rot and elbow slerp/lerp from key t_a to key t_b, fingers come from key t_b."""
import json, sys
import numpy as np
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402
im.usage(__doc__, 5)

src, out = sys.argv[1], sys.argv[2]
ta, tb = float(sys.argv[3]), float(sys.argv[4])
pts = [(float(a.split(":")[0]), [float(v) for v in a.split(":")[1].split(",")]) for a in sys.argv[5:]]
d = json.load(open(src, encoding="utf-8"))
A = next(k for k in d["off"] if abs(k["t"] - ta) < 1e-4)
B = next(k for k in d["off"] if abs(k["t"] - tb) < 1e-4)
assert A.get("in") == "view" and B.get("in") == "view"

def slerp(q0, q1, u):
    q0, q1 = np.array(q0), np.array(q1)
    if q0 @ q1 < 0: q1 = -q1
    w = np.arccos(min(1.0, abs(q0 @ q1)))
    if w < 1e-6: return q0
    return (np.sin((1 - u) * w) * q0 + np.sin(u * w) * q1) / np.sin(w)

keys = []
for t, p in pts:
    u = (t - ta) / (tb - ta)
    keys.append({"t": t, "in": "view", "pos": [round(v, 6) for v in p], "rot": [round(float(v), 6) for v in slerp(A["rot"], B["rot"], u)],
                 "fingers": B["fingers"], "elbow": [round(float(a + (b - a) * u), 5) for a, b in zip(A["elbow"], B["elbow"])]})
d["off"] = sorted([k for k in d["off"] if not (ta < k["t"] < tb)] + keys, key=lambda k: k["t"])
json.dump(d, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(out, [k["t"] for k in d["off"] if ta <= k["t"] <= tb])
