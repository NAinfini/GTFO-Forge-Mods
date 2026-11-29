"""The off hand's way from the game's hold onto the slide for slide-rack-hook-*:
    python slide_approach.py <clip.json> <gear> <out.json> [params.json]

The off keys before `grip_t` (the first key on the slide part) are replaced: a key at `on` in the part frame equal to the game's
hold (so the bare start meets it without a blend), the hand stays there to `leave`, then goes onto the slide grip along a curve
in the part frame (it rides the gun as the gun is raised), out to the left and above by `via` (part frame, m) halfway, so it
clears the grip and the frame; the turn is the short slerp from the hold's turn to the grip's (no extra roll), the fingers blend
from the hold's to the grip's and the elbow goal from `elbow0` to the grip key's, all on one smootherstep. Keys at 60 fps."""
import json, math, re, subprocess, sys
from pathlib import Path
import numpy as np
TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im
im.usage(__doc__, 3)

P = {"part": "slide", "grip_t": 0.6, "on": 0.1, "leave": 0.18, "via": [-0.05, 0.05, 0.0], "elbow0": [-0.2, -0.6, 0.35],
     "turn_lag": 0.0}
src, gear, out = Path(sys.argv[1]), int(sys.argv[2]), Path(sys.argv[3])
if len(sys.argv) > 4:
    P.update(json.loads(Path(sys.argv[4]).read_text(encoding="utf-8")))
clip = json.loads(src.read_text(encoding="utf-8"))
part = P["part"]


def run(*a):
    return subprocess.run([sys.executable, str(TOOLS / "inspect_trace.py"), *map(str, a)], capture_output=True, text=True,
                          encoding="utf-8").stdout


at = run("at", src, 0, gear)
blk = at.split("\noff")[1]
m = re.search(r'\{ "in": "' + re.escape(part) + r'", "pos": (\[.*?\]), "rot": (\[.*?\]) \}', blk)
p0, q0 = np.array(json.loads(m.group(1))), im.unit(np.array(json.loads(m.group(2))))
hold = run("hold", gear)
f0 = json.loads(re.search(r'fingers\s+off\s+"fingers": (\{.*?\})\s+\(', hold).group(1))
grip = next(k for k in clip["off"] if k.get("in") == part and k["t"] >= P["grip_t"] - 1e-4)
p1, q1 = np.array(grip["pos"], float), im.unit(np.array(grip["rot"], float))
if np.dot(q0, q1) < 0:
    q1 = -q1
f1, e1 = grip["fingers"], np.array(grip["elbow"], float)
for k in set(f1) - set(f0):
    f0[k] = f1[k]  # what the hold's shape does not say (weight) is the grip's
e0 = np.array(P["elbow0"], float)
via = (p0 + p1) / 2 + np.array(P["via"], float)
ang = math.degrees(2 * math.acos(min(1.0, abs(float(np.dot(q0, q1))))))


def slerp(a, b, u):
    d = float(np.dot(a, b))
    if d > 0.9995:
        return im.unit(a + (b - a) * u)
    th = math.acos(d)
    return (math.sin((1 - u) * th) * a + math.sin(u * th) * b) / math.sin(th)


bump = np.array(P.get("bump", [0, 0, 0]), float)
if np.any(bump):
    # with a view-space bump the way is written in the view: the part's posed pose at each time carries the part-frame curve
    # into the view and the bump (scaled by sin(pi*s)) swings the hand out there, so it can go round the gun away from the eye
    rows, _ = im._posed(str(src), gear)
    T = np.array([im.row_time(r) for r in rows])
    pi = list(clip["parts"]).index(part)


def key(t, u):
    s = im.smootherstep(u)
    sr = im.smootherstep(min(1.0, max(0.0, (u - P["turn_lag"]) / (1 - P["turn_lag"])))) if P["turn_lag"] else s
    pos = (1 - s) ** 2 * p0 + 2 * (1 - s) * s * via + s * s * p1
    rot = slerp(q0, q1, sr)
    k = {"t": round(t, 4), "in": part, "pos": im.r5(pos), "rot": im.r6(rot),
         "elbow": im.r5(e0 + (e1 - e0) * s), "fingers": im.blend_fingers(f0, f1, s)}
    if np.any(bump):
        pr = rows[int(np.argmin(np.abs(T - t)))]["parts"][pi]
        qp = im._q(pr["rot"])
        k["in"] = "view"
        k["pos"] = im.r5(im._v(pr["at"]) + im.qrot(qp, pos) + bump * math.sin(math.pi * s))
        k["rot"] = im.r6(im.qmul(qp, rot))
    return k


t0, t1 = P["leave"], grip["t"]
keys = [clip["off"][0], {"t": P["on"], "in": part, "pos": im.r5(p0), "rot": im.r6(q0), "elbow": im.r5(e0), "fingers": f0}]
for t in im.times(t0, t1):
    if t >= t1 - 1e-4:
        break
    keys.append(key(t, (t - t0) / (t1 - t0)))
rest = [k for k in clip["off"] if k["t"] >= t1 - 1e-4]
if P.get("back"):
    # the way home mirrors the way in: off the grip key at `back[0]`, along the same curve back to the hold by `back[1]`; the
    # bare end key stays (at least 0.1 s later)
    b0, b1 = P["back"]
    last = rest[-1]
    rest = [k for k in rest if k["t"] <= b0 + 1e-4]
    for t in im.times(b0, b1)[1:]:
        k = key(t, 1 - (t - b0) / (b1 - b0))
        k["t"] = round(t, 4)
        rest.append(k)
    rest.append(last)
clip["off"] = keys + rest
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(clip, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"wrote {out}: hold -> grip turn {ang:.0f} deg over {t1 - t0:.2f} s, {len(keys) - 2} path keys")
