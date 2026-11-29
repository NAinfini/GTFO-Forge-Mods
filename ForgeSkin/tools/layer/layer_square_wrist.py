"""Keep the hand square to the forearm over a view span, through local view entries in the layer:
python layer_square_wrist.py <motion> <hand> <a> <b> [iterations] [--write]

On the built clip it reads, at every view key in (a, b), the forearm's line (roll bone to hand, the game's roll-bone aim) and the
hand's Z; where Z leans off square to that line (the wrist deviated: the roll bones' aim loses its side and they turn fast) the
key is turned in the view by that lean about Z x line, so Z is square again. The hand's place stays. Iterates on the posed clip
(the arm settles differently once the hand turns). Earlier view entries of this hand in (a, b) are replaced by the result; the
keys at a and b stay. --write writes Core and saves the layer."""
import json, sys
from pathlib import Path
import numpy as np
from lay_common import L, PROJECT, WT, frame_at, finish, motion_file, seen, im
im.usage(__doc__, 4)

args = [x for x in sys.argv[1:] if x != "--write"]
write = "--write" in sys.argv
m, hand, a, b = args[0], args[1], float(args[2]), float(args[3])
its = int(args[4]) if len(args) > 4 else 3
side = "Left" if hand == "off" else "Right"
gear = json.loads(motion_file(m).read_text(encoding="utf-8"))["gear"][0]
s0 = seen(m)
base, layer, base_bytes = L.base_of(PROJECT, m, motion_file(m))
fa = frame_at(m)
tmp = im.WORK / "inspect-layer" / m / f"{m}-square.json"
tmp.parent.mkdir(parents=True, exist_ok=True)
for it in range(its):
    built = L.build(base, layer["entries"], lambda s: None, fa)
    keys = [k for k in sorted(built[hand], key=lambda k: k["t"]) if a + 1e-4 < k["t"] < b - 1e-4 and k.get("in") == "view"]
    tmp.write_text(json.dumps(built, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    _, rows, _ = im._replay(str(tmp), gear, ",".join(f"{k['t']:.6f}" for k in keys), "square")
    worst = 0.0
    for k, r in zip(keys, rows):
        bo = r["bones"]
        look = im.unit(im._bone_at(bo[side + "Hand"]) - im._bone_at(bo[side + "LowerArm_Roll2"]))
        z = im._bone_axes(bo[side + "Hand"])[:, 2]
        lean = np.degrees(np.arccos(np.clip(z @ look, -1, 1))) - 90.0
        worst = max(worst, abs(lean))
        ax = np.cross(z, look)
        if np.linalg.norm(ax) < 1e-6:
            continue
        c, s = np.cos(np.radians(lean) / 2), np.sin(np.radians(lean) / 2)
        q = np.r_[im.unit(ax) * s, c]  # turns Z toward the line by `lean` (negative: away from it)
        e = {"time": round(k["t"], 4), "hand": hand, "in": "view", "pos": [float(x) for x in k["pos"]],
             "rot": [float(x) for x in L.qnorm(L.qmul(list(q), L.qnorm(k["rot"])))], "by": "mag lane: hand square to the forearm"}
        if "elbow" in k:
            e["elbow"] = [float(x) for x in k["elbow"]]
        L.put(layer, e)
    print(f"iter {it}: worst lean {worst:.1f} deg over {len(keys)} keys")
tmp.unlink()
finish(m, base, base_bytes, layer, fa, s0 if write else False)
