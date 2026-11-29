"""tipfix.py <clip> <gear> <part> <t_rel> <t_in> <mouth x,y,z gun axes from the round's rest> <push-back> <push-off x,y,z> [passes] [bone] [follow[:wall_x[:lift]]]:
after the round is let go in the mouth at t_rel, moves the off hand keys in (t_rel, t_in] so the index tip (the posed bone, as the
replay shows it) goes from where it let go to behind the round's base (push-back behind its origin along it, push-off more, gun
axes) over the first 40% and then follows the base along the bore only, staying at the mouth across it.
With "follow" it follows the round across the port too (the round slides in from the mouth), stopping at the port face
x = wall_x (gun axes), and arcs lift metres out of the port on its way from the pinch to the base. The rifles use
follow:-0.042:0.015 with push-back 0.04 and push-off -0.004,-0.002,0 (the @round pivot is the round's middle)."""
import json, sys
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation as R
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import inspect_motion as im
f, gear, part, t_rel, t_in = Path(sys.argv[1]), int(sys.argv[2]), sys.argv[3], float(sys.argv[4]), float(sys.argv[5])
mouth = np.array([float(x) for x in sys.argv[6].split(",")]); back = float(sys.argv[7]); off = np.array([float(x) for x in sys.argv[8].split(",")])
passes = int(sys.argv[9]) if len(sys.argv) > 9 else 3
bone = sys.argv[10] if len(sys.argv) > 10 else "LeftIndex4"   # (LeftThumb4 for a thumb push)
FOLLOW = len(sys.argv) > 11 and sys.argv[11].startswith("follow")
_fp = sys.argv[11].split(":") if FOLLOW else []
WALL = float(_fp[1]) if len(_fp) > 1 else None
LIFT = float(_fp[2]) if len(_fp) > 2 else 0.0   # ("follow:x:lift": the tip arcs lift metres out of the port (-x) on its way from the pinch to the base)   # ("follow:x": the tip stops at the port face x, gun axes)   # (the tip follows the base across the port too, as the round slides in from the mouth)
J = lambda x: json.loads(x) if isinstance(x, str) else x
for p in range(passes):
    c = json.loads(f.read_text(encoding="utf-8"))
    keys = [k for k in c["off"] if t_rel < k["t"] <= t_in + 1e-4 and k.get("in") == "view" and "pos" in k]
    ts = [t_rel] + [k["t"] for k in keys]
    _, rows, _ = im._replay(str(f), gear, ",".join(f"{t:.4f}" for t in ts), "tipfix")
    idx = list(c["parts"]).index(part)
    def at(r):
        G = R.from_quat(r["gun"]["rot"]); g = np.array(r["gun"]["at"])
        pr = J(r["parts"])[idx]
        tip = np.array(r["bones"][bone]).reshape(4, 4)[:3, 3]
        return G, g, G.inv().apply(np.array(pr["at"]) - g), G.inv() * R.from_quat(pr["rot"]), G.inv().apply(tip - g)
    G0, g0, r0, q0, tip0 = at(rows[0])
    rel0 = tip0 - r0
    along = q0.apply([0.0, 0.0, 1.0])
    m_l = r0   # (it sits in the mouth at t_rel)
    rel1 = q0.apply([0.0, 0.0, -back]) + off
    worst = 0.0
    for k, r in zip(keys, rows[1:]):
        G, g, rl, ql, tipl = at(r)
        u = min(1.0, (k["t"] - t_rel) / ((t_in - t_rel) * 0.4)); u = u * u * (3 - 2 * u)
        out_l = (rl + rel1) if FOLLOW else (m_l + rel1 + along * np.dot(rl - m_l, along))
        if WALL is not None:
            out_l = out_l.copy(); out_l[0] = min(out_l[0], WALL)
        want = (rl + rel0) * (1 - u) + out_l * u
        uu = min(1.0, (k["t"] - t_rel) / ((t_in - t_rel) * 0.4)); want[0] -= LIFT * np.sin(np.pi * uu)
        d = G.apply(want - tipl)
        worst = max(worst, float(np.linalg.norm(d)))
        k["pos"] = [round(float(x), 5) for x in np.array(k["pos"]) + d]
        if k.get("elbow"):
            k["elbow"] = [round(float(x), 5) for x in np.array(k["elbow"]) + d]
    f.write_text(json.dumps(c, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"tipfix pass {p} worst move cm {worst * 100:.2f}")
