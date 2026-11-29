"""Shown magazine held from behind: python mag_wrap.py <in.json> <gear> <out.json> [params.json]

The magazine's back broad face (+x, away from the camera) lies flat on the palm, the fingers run up it toward the -z edge and
curl round that edge, the thumb crosses the +z edge onto the face toward the camera. Every off key in the @mag frame gets this
grip (pos from the posed palm: keys and rows differ in origin, so the key is moved until the posed palm's middle sits on the
target)."""
import json, math, sys
from pathlib import Path
import numpy as np
HERE = Path(__file__).resolve()
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "layer"))
import inspect_motion as im
import owner_grips as og
im.usage(__doc__, 3)

P = {"tilt": 40.0, "y": -0.11, "z": -0.035, "palm": 0.018, "probe": 1.75,
     "fingers": {"thumb": [0.35, 0.35, 0.3], "index": [0.1, 0.55, 0.6], "middle": [0.1, 0.55, 0.6], "ring": [0.12, 0.55, 0.6],
                 "little": [0.15, 0.55, 0.6], "spread": 0.05}}
src, gear, out = sys.argv[1], int(sys.argv[2]), Path(sys.argv[3])
if len(sys.argv) > 4:
    P.update(json.loads(Path(sys.argv[4]).read_text(encoding="utf-8")))
clip = json.loads(Path(src).read_text(encoding="utf-8"))
lo, hi, pivot = og.part_box(gear, {"nodes": ["@mag"], "pivot": "node"})
th = math.radians(P["tilt"])
ahead = np.array([0.0, math.cos(th), -math.sin(th)])  # up, toward the -z edge
y_palm = np.array([1.0, 0.0, 0.0])  # the palm faces -x (the magazine): palm frame -y = face
x_palm = -ahead
rot = im.unit(im.m2q(np.column_stack([x_palm, y_palm, np.cross(x_palm, y_palm)])))
target = np.array([hi[0] + P["palm"], P["y"], P["z"]])  # box frame (origin: pivot)
keys = [k for k in clip["off"] if k.get("in") == "@mag"]
w = np.array(keys[len(keys) // 2]["pos"], float)
for it in range(6):
    for k in keys:
        k["pos"], k["rot"] = im.r5(w), im.r6(rot)
        k["fingers"] = {**k.get("fingers", {}), **P["fingers"]}
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(clip, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    _, rows, _ = im._replay(str(out), gear, f"{P['probe']:.6f}", "mkwrap")
    r = rows[0]
    q, a = im._q(r["parts"][0]["rot"]), im._v(r["parts"][0]["at"])
    b = {n: im._bone_at(v) for n, v in r["bones"].items()}
    palm = im.qrot(im.qinv(q), (b["LeftHand"] + b["LeftMiddle1"]) / 2 - a)
    miss = target - palm
    print(f"iter {it}: miss {np.linalg.norm(miss) * 1000:.1f} mm")
    if np.linalg.norm(miss) < 0.002:
        break
    w = w + miss
print("box lo", np.round(lo, 4), "hi", np.round(hi, 4), "target", np.round(target, 4), "key", im.r5(w), "rot", im.r6(rot))
