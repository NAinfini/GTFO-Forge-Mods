"""Smooths one hand track's hold keys over a window with a Gaussian in time (pos, rot, elbow), tapered in and out, to remove
key-to-key steps. --scan only prints the largest key-to-key speeds of every track.
usage: smooth_keys.py src [dst] [--track off] [--win a,b,c,d] [--sigma 0.03] [--scan]"""
import sys, json, argparse
from pathlib import Path
import numpy as np
TOOLS = Path(__file__).resolve().parents[1]
WT = TOOLS.parents[2]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402
ap = argparse.ArgumentParser(); ap.add_argument("src"); ap.add_argument("dst", nargs="?"); ap.add_argument("--track", default="off")
ap.add_argument("--win"); ap.add_argument("--sigma", type=float, default=0.03); ap.add_argument("--scan", action="store_true")
x = ap.parse_args()
clip = json.loads(Path(x.src).read_text(encoding="utf-8-sig"))
if x.scan:
    for tr in ("gun", "grip", "off"):
        K = [k for k in clip.get(tr, []) if k.get("in") == "hold" and "pos" in k]
        sp = [(np.linalg.norm(np.subtract(b["pos"], a["pos"])) / max(b["t"] - a["t"], 1e-6), b["t"]) for a, b in zip(K, K[1:])]
        sp.sort(reverse=True)
        print(tr, " ".join(f"{v:.2f}@{t:.3f}" for v, t in sp[:4]))
    sys.exit()
a, b, c, d = [float(v) for v in x.win.split(",")]
w = lambda t: im.window(t, a, b, c, d)
K = [k for k in clip[x.track] if k.get("in") == "hold"]
T = np.array([k["t"] for k in K])
P = np.array([k["pos"] for k in K]); E = np.array([k.get("elbow", [0, 0, 0]) for k in K])
Q = np.array([k["rot"] for k in K], float)
for i in range(1, len(Q)):
    if np.dot(Q[i], Q[i - 1]) < 0: Q[i] = -Q[i]
n = 0
new = []
for i, k in enumerate(K):
    wt = w(k["t"])
    if wt <= 0: new.append(None); continue
    g = np.exp(-0.5 * ((T - k["t"]) / x.sigma) ** 2); g /= g.sum()
    new.append((P.T @ g, im.unit(Q.T @ g), E.T @ g, wt))
for k, v in zip(K, new):
    if v is None: continue
    p, q, e, wt = v
    k["pos"] = im.r6(np.array(k["pos"]) * (1 - wt) + p * wt)
    q0 = np.array(k["rot"], float); q0 = q0 if np.dot(q0, q) >= 0 else -q0
    k["rot"] = [round(float(z), 9) for z in im.unit(q0 * (1 - wt) + q * wt)]
    if "elbow" in k: k["elbow"] = im.r6(np.array(k["elbow"]) * (1 - wt) + e * wt)
    n += 1
Path(x.dst).write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8", newline="")
print("keys smoothed", n)
