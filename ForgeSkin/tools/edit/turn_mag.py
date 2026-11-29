"""Turn a held magazine about the holding forearm's axis (pronation/supination only, the wrist's bend unchanged):
python turn_mag.py <in.json> <gear> <out.json> a b ramp deg [part]

Every gun-frame `move.<part>` key with a <= t <= b is turned `deg` (eased in and out over `ramp` s) about the left forearm's axis
through the left wrist, both read from the posed clip at that key's time. The off hand rides the part, so it turns with it. Prints
the mag mouth's lean toward the camera before and after at the middle key (positive: the mouth shows to the viewer)."""
import json, math, sys
from pathlib import Path
import numpy as np
HERE = Path(__file__).resolve()
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im
im.usage(__doc__, 7)

src, gear, out = sys.argv[1], int(sys.argv[2]), Path(sys.argv[3])
a, b, ramp, deg = (float(x) for x in sys.argv[4:8])
part = sys.argv[8] if len(sys.argv) > 8 else "@mag"
clip = json.loads(Path(src).read_text(encoding="utf-8"))
keys = [k for k in clip["move"][part] if k.get("in") == "gun" and a - 1e-4 <= k["t"] <= b + 1e-4]
_, rows, _ = im._replay(src, gear, ",".join(f"{k['t']:.6f}" for k in keys), "turnmag")
pi = 0  # the clip moves one part
mid = len(keys) // 2
for i, (k, r) in enumerate(zip(keys, rows)):
    G, at = im.gun_frame(r)
    bb = {n: im._bone_at(v) for n, v in r["bones"].items()}
    wrist, fore = bb["LeftHand"], im.unit(bb["LeftHand"] - bb["LeftLowerArm"])
    p = r["parts"][pi]
    P_row = G.T @ (im._v(p["at"]) - at)
    pivot_plus_pos = np.array(k["pos"], float)  # + pivot; pivot cancels below
    # key-frame point of the part pivot is pivot + pos; row-frame is P_row: the frames differ by c = (pivot + pos) - P_row
    W = G.T @ (wrist - at)  # row frame
    ax = G.T @ fore
    u = min(im.smootherstep((k["t"] - a) / ramp) if ramp else 1.0, im.smootherstep((b - k["t"]) / ramp) if ramp else 1.0)
    R = im.axis(ax, deg * u)
    # turn about W in the row frame; the same rigid turn in the key frame moves (pivot + pos) by R (P_row - W) + W - P_row
    d = im.qrot(R, P_row - W) + W - P_row
    k["pos"] = im.r5(np.array(k["pos"], float) + d)
    k["rot"] = im.r6(im.unit(im.qmul(R, im.unit(np.array(k["rot"], float)))))
    if i == mid:
        q0 = im._q(p["rot"])
        y0 = im.qrot(q0, [0, 1, 0])
        y1 = im.qrot(im.qmul(im.qmul(im.qmul(G_q := im.m2q(G), R), im.qinv(G_q)), q0), [0, 1, 0])
        print(f"t={k['t']:.3f} mouth toward camera: before {-y0[2]:+.2f} after {-y1[2]:+.2f} (turn {deg * u:+.0f})")
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(clip, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("wrote", out)
