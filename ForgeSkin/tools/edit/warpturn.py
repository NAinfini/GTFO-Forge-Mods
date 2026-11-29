"""Slow a gun turn down: inside [a, b] the gun (view keys) is re-timed so its travel (degrees + centimetres) follows one smoothstep
from a to b instead of the template's quick bursts; the view elbows of both hands are re-timed the same way (keys in the gun ride along).
usage: python warpturn.py <in> <out> <a> <b>"""
import json, sys
import numpy as np
from scipy.spatial.transform import Rotation as R, Slerp
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402
im.usage(__doc__, 4)

src, out = sys.argv[1:3]
a, b = float(sys.argv[3]), float(sys.argv[4])
d = json.load(open(src, encoding="utf-8"))
gk = sorted((k for k in d["gun"] if k.get("in", "view") == "view" and k.get("rot") and k.get("pos")), key=lambda k: k["t"])
ts = np.array([k["t"] for k in gk])
rots = R.from_quat([k["rot"] for k in gk])
pos = np.array([k["pos"] for k in gk])
sl = Slerp(ts, rots)


def pose(t):
    t = float(np.clip(t, ts[0], ts[-1]))
    return np.array([np.interp(t, ts, pos[:, i]) for i in range(3)]), sl([t])[0]


grid = np.linspace(a, b, 601)
P = [pose(t) for t in grid]
step = [0.0] + [np.degrees((P[i][1] * P[i - 1][1].inv()).magnitude()) + 100 * np.linalg.norm(P[i][0] - P[i - 1][0]) for i in range(1, len(P))]
s = np.cumsum(step)
total = s[-1]


def warp(t):
    x = (t - a) / (b - a)
    return float(np.interp(x * x * (3 - 2 * x) * total, s, grid))


for k in gk:
    if a < k["t"] < b:
        p, r = pose(warp(k["t"]))
        k["pos"] = [round(float(v), 5) for v in p]
        k["rot"] = [round(float(v), 6) for v in r.as_quat()]
for hand in ("grip", "off"):
    ek = sorted((k for k in d[hand] if "elbow" in k), key=lambda k: k["t"])
    if len(ek) < 2:
        continue
    et = np.array([k["t"] for k in ek])
    E = np.array([k["elbow"] for k in ek])
    new = {id(k): [round(float(np.interp(warp(k["t"]), et, E[:, i])), 5) for i in range(3)] for k in ek if a < k["t"] < b}
    for k in ek:
        if id(k) in new:
            k["elbow"] = new[id(k)]
json.dump(d, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
sp = [np.degrees((pose(t + 0.1)[1] * pose(t)[1].inv()).magnitude()) for t in np.arange(a - 0.2, b + 0.2, 0.1)]
print(out, "travel %.0f" % total, "old peak/0.1s %.1f" % max(sp))
