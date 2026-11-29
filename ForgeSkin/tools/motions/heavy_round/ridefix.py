"""ridefix.py <clip> <gear> <a> <b> <rides x,y,z> [passes] [part]: the off hand's view keys in [a, b] were written `rides` (palm axes) off the
frame an "off" part should ride (round2.py's hand(), ridesAt in hj2.json); the plugin's arm does not land there exactly (1-4 cm,
most at full reach), so each key is moved by what the offline replay shows the part really riding, `passes` times, eased in and out
over 0.15 s of the carries either side (keys where the part is not in the hand, as in its flight, take the miss around them).
Writes the clip in place. After round2.py and detour.py: ridefix.py <clip> <gear> 0.54 3.64 -0.022,0.0077,0.0065 3"""
import sys, json
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation as R
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "layer"))
import lay_common as C
im = C.im
f, gear, a, b = Path(sys.argv[1]), int(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4])
rides = np.array([float(x) for x in sys.argv[5].split(",")])
passes = int(sys.argv[6]) if len(sys.argv) > 6 else 2
c = json.loads(f.read_text(encoding="utf-8"))
J = lambda x: json.loads(x) if isinstance(x, str) else x
RAMP = 0.15   # (and eases the move in and out over the carries either side)
keys = [k for k in c["off"] if a - RAMP < k["t"] < b + RAMP and k.get("in") == "view" and "pos" in k]
def wt(t):
    x = min(1.0, max(0.0, min((t - (a - RAMP)) / RAMP, ((b + RAMP) - t) / RAMP)))
    return x * x * (3 - 2 * x)
want = {k["t"]: np.array(k["pos"]) + R.from_quat(k["rot"]).apply(rides) for k in keys}   # where the riding frame should be
part = sys.argv[7] if len(sys.argv) > 7 else next(iter(c["move"]))   # (the part that rides the hand; the clip's first by default)
rk, pi = c["move"][part], list(c["parts"]).index(part)
for it in range(passes):
    f.write_text(json.dumps(c, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    _, rows, _ = im._replay(str(f), gear, ",".join(f"{k['t']:.4f}" for k in keys), "ridefix")
    worst, got = 0.0, {}
    for k, r in zip(keys, rows):
        m = C.L.value_at(rk, k["t"])
        if not m or m.get("in") != "off" or "pos" not in m or not m.get("show", True):
            continue
        p = J(r["parts"])[pi]
        sq = R.from_quat(p["rot"]) * R.from_quat(m["rot"]).inv()
        sa = np.array(p["at"]) - sq.apply(m["pos"])
        got[k["t"]] = want[k["t"]] - sa
        worst = max(worst, float(np.linalg.norm(got[k["t"]])))
    ts = sorted(got)   # (keys where the part is not in the hand, as in its flight, take the miss of the keys around them)
    for k in keys:
        miss = np.array([np.interp(k["t"], ts, [got[t][i] for t in ts]) for i in range(3)]) * (1.0 if a <= k["t"] <= b else wt(k["t"]))
        k["pos"] = [round(float(x), 5) for x in np.array(k["pos"]) + miss]
        if k.get("elbow"):
            k["elbow"] = [round(float(x), 5) for x in np.array(k["elbow"]) + miss]
    print("pass", it, "worst miss cm %.2f" % (worst * 100), flush=True)
f.write_bytes(json.dumps(c, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
