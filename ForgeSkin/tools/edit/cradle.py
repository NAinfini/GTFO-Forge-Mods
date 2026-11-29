"""Off hand cradles a part from below on every gun-frame key: fingers along f, palm facing up (n = y made normal to f);
elbow = the wrist pulled back along f by FORE m (the hand continues the forearm), carried by each key's gun pose.
usage: python cradle.py <in> <out> <palm cx,cy,cz (gun frame)> <fx,fy,fz> [fingers.json] ; env FORE (0.26), BACK (0.06), DOWN (0.02), CORR=x,y,z
CORR is added to the gun key position to approximate the evaluated grip point."""
import json, os, sys
import numpy as np
from scipy.spatial.transform import Rotation as R
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402
im.usage(__doc__, 4)

src, out = sys.argv[1:3]
C = np.array([float(v) for v in sys.argv[3].split(",")])
f = np.array([float(v) for v in sys.argv[4].split(",")]); f /= np.linalg.norm(f)
F = json.load(open(sys.argv[5], encoding="utf-8")) if len(sys.argv) > 5 else None
fore, back, down = (float(os.environ.get(k, d)) for k, d in (("FORE", 0.26), ("BACK", 0.06), ("DOWN", 0.02)))
corr = np.array([float(v) for v in os.environ.get("CORR", "0,0,0").split(",")])
n = np.array([float(v) for v in os.environ.get("NRM", "0,1,0").split(",")]); n -= f * (f @ n); n /= np.linalg.norm(n)
x, y = -f, -n
Q = R.from_matrix(np.column_stack([x, y, np.cross(x, y)]))
P = C - f * back - n * down
d = json.load(open(src, encoding="utf-8"))
guns = sorted((k for k in d["gun"] if k.get("in", "view") == "view" and k.get("pos") and k.get("rot")), key=lambda k: k["t"])
gt = np.array([k["t"] for k in guns])


def gun_at(t):
    i = int(np.clip(np.searchsorted(gt, t), 1, len(gt) - 1))
    a, b = guns[i - 1], guns[i]
    u = float(np.clip((t - a["t"]) / (b["t"] - a["t"]), 0, 1))
    p = np.array(a["pos"]) + (np.array(b["pos"]) - np.array(a["pos"])) * u
    from scipy.spatial.transform import Slerp
    r = Slerp([0, 1], R.from_quat([a["rot"], b["rot"]]))(u)
    return p + corr, r


for k in d["off"]:
    if k.get("in") != "gun":
        continue
    k["pos"] = [round(float(v), 5) for v in P]
    k["rot"] = [round(float(v), 6) for v in Q.as_quat()]
    if F:
        k["fingers"] = F
    p, r = gun_at(k["t"])
    if os.environ.get("ELBV"):  # elbow = the wrist in the view + this view offset (low, inside, toward the camera)
        D = np.array([float(v) for v in os.environ["ELBV"].split(",")])
        if os.environ.get("ELBE"):  # ELBE offset at the first/last gun key, smoothstep to ELBV inside ELBW=a,b
            E = np.array([float(v) for v in os.environ["ELBE"].split(",")])
            wa, wb = (float(v) for v in os.environ["ELBW"].split(","))
            gks = [g for g in d["off"] if g.get("in") == "gun"]
            t0, t1, t = gks[0]["t"], gks[-1]["t"], k["t"]
            x = 1.0 if wa <= t <= wb else (t - t0) / (wa - t0) if t < wa else (t1 - t) / (t1 - wb)
            x = min(1.0, max(0.0, x)); x = x * x * (3 - 2 * x)
            D = E + (D - E) * x
        k["elbow"] = [round(float(v), 5) for v in p + r.apply(P) + D]
    else:
        k["elbow"] = [round(float(v), 5) for v in p + r.apply(P - f * fore)]
json.dump(d, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(out, "wrist", np.round(P, 4), "rot", np.round(Q.as_quat(), 4))
