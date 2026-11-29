"""Forearms (and the wrist) inside gun meshes: points along LowerArm -> Hand, each a sphere of --radius m, against every mesh's
read-back box (as passthru.py does for the hand). Prints the stretches where a forearm sits deeper than --depth in a mesh.
usage: arm_in.py <clip> --gear N [--side Right|Left|both] [--radius 0.035] [--depth 0.01]"""
import sys, json, argparse
from pathlib import Path
import numpy as np
TOOLS = Path(__file__).resolve().parents[1]
WT = TOOLS.parents[2]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402
ap = argparse.ArgumentParser(); ap.add_argument("clip"); ap.add_argument("--gear", type=int, required=True)
ap.add_argument("--side", default="both"); ap.add_argument("--radius", type=float, default=0.035); ap.add_argument("--depth", type=float, default=0.01)
a = ap.parse_args()
rows, gunfile = im._posed(str(a.clip), a.gear)
gun = json.loads(Path(gunfile).read_text(encoding="utf-8"))
lo = [np.array(m["lo"]) for m in gun["meshes"]]; hi = [np.array(m["hi"]) for m in gun["meshes"]]
m4 = lambda v: np.array(v, float).reshape(4, 4) if len(v) == 16 else np.vstack([np.array(v, float).reshape(3, 4), [0, 0, 0, 1]])
sides = ["Right", "Left"] if a.side == "both" else [a.side]
hits = {}
for r in rows:
    t = im.row_time(r)
    for s in sides:
        A, B = im._bone_at(r["bones"][s + "LowerArm"]), im._bone_at(r["bones"][s + "Hand"])
        pts = [A + (B - A) * u for u in np.linspace(0.1, 0.65, 8)]
        for i, item in enumerate(r["items"]):
            if i >= len(lo) or np.any(hi[i] - lo[i] < 0.004):
                continue
            inv = np.linalg.inv(m4(item))
            sc = np.linalg.norm(inv[:3, 0])  # view -> mesh space scale
            d = max(float(min(((inv @ np.r_[p, 1])[:3] - lo[i]).min(), (hi[i] - (inv @ np.r_[p, 1])[:3]).min())) / sc + a.radius for p in pts)
            if d > a.depth:
                hits.setdefault((s, gun["meshes"][i]["mesh"]), []).append((t, d))
for (s, m), v in sorted(hits.items()):
    ts = [x[0] for x in v]; dm = max(v, key=lambda x: x[1])
    # group into stretches
    spans, st = [], ts[0]
    for x, y in zip(ts, ts[1:]):
        if y - x > 0.05: spans.append((st, x)); st = y
    spans.append((st, ts[-1]))
    print(f"{s}\t{m}\t" + ",".join(f"{p:.2f}-{q:.2f}" for p, q in spans) + f"\tmax {dm[1]*1000:.0f} mm at {dm[0]:.2f}")
if "--curve" in sys.argv[0:0] or True:
    for (s, m), v in sorted(hits.items()):
        print(s, m, " ".join(f"{t:.1f}:{d*1000:.0f}" for t, d in v if abs(t * 10 - round(t * 10)) < 0.09))
if not hits:
    print("no forearm in a mesh")
