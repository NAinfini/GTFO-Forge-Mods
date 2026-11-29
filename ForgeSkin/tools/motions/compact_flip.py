"""Compact (SMG) left/right look, owner's 11-27 shape: turn to show the left side (muzzle to the screen's upper left, the
grip palm toward the eye), roll the gun 180 degrees about its own barrel counter-clockwise (seen along the gun) so the
right side shows (muzzle still upper left, back of the hand toward the eye), then back to the hold. The gun stays near
the hold point, whole in the picture. Writes the gun track (hold frame, 60 fps) into a copy of the clip; the grip hand
rides on the hold; the left hand is redone afterwards with drop_early.py.

usage: compact_flip.py <src clip> <out clip> --gear N [--json params]"""
import sys, json, math, argparse, subprocess, re
from pathlib import Path
import numpy as np
TOOLS = Path(__file__).resolve().parents[1]
WT = TOOLS.parents[2]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402

ap = argparse.ArgumentParser(); ap.add_argument("src"); ap.add_argument("dst"); ap.add_argument("--gear", type=int, required=True)
ap.add_argument("--json", default="{}")
a = ap.parse_args()
P = dict(barrel=[-0.62, 0.42, 0.66],   # muzzle direction in the view at the look poses (screen upper left, away from the eye)
         shift=[-0.01, 0.05, 0.05],    # grip point move from the hold at the look poses (m, view axes)
         t_out=(0.17, 0.85), settle_a=0.18, hold_a=0.4,
         flip=0.75, settle_b=0.18, hold_b=0.4, t_back=0.75, overshoot=5.0, end=3.5833, widen=2.6)
P.update(json.loads(Path(a.json).read_text()) if a.json.endswith(".json") else json.loads(a.json))

out = subprocess.run([sys.executable, str(TOOLS / "inspect_trace.py"), "hold", str(a.gear)], capture_output=True, text=True, cwd=WT).stdout
m = re.search(r'^gun\s+\{ "pos": \[([^\]]+)\], "rot": \[([^\]]+)\]', out, re.M)
p0 = np.array([float(x) for x in m.group(1).split(",")]); q0 = np.array([float(x) for x in m.group(2).split(",")])
R0 = np.column_stack([im.qrot(q0, e) for e in np.eye(3)])

f = im.unit(P["barrel"])
xA = im.unit(np.array([0, 0, 1.0]) - f * f[2])          # gun right (+x) away from the eye: the left side shows
yA = np.cross(f, xA)
RA = np.column_stack([xA, yA, f])
qA = im.m2q(RA)
def about(ax, deg):
    return im.axis(ax, deg)
# positive turn about f (numeric right-hand rule) is counter-clockwise on screen when f points into the screen
FD = P.get("flip_deg", 180.0)
fB = im.unit(P.get("barrel_b", P["barrel"]))   # the muzzle direction at B (screen slope kept like A when the gun sits elsewhere)
_ax = np.cross(f, fB); _ang = math.degrees(math.atan2(np.linalg.norm(_ax), float(f @ fB)))
def tilt(u):
    return np.array([0, 0, 0, 1.0]) if _ang < 1e-6 else about(im.unit(_ax), _ang * u)
def rollq(deg, u):   # rolled `deg` about the A barrel, then tilted a fraction u of the way to the B barrel
    return im.qmul(tilt(u), im.qmul(about(f, deg), qA))
qB = rollq(FD, 1.0)

def key_rot(qv):
    k = im.qmul(qv, im.qinv(q0))
    return k / np.linalg.norm(k)

t0, t1 = P["t_out"]; s1 = t1 + P["settle_a"]; h1 = s1 + P["hold_a"]
f1 = h1 + P["flip"]; s2 = f1 + P["settle_b"]; h2 = s2 + P["hold_b"]; b1 = h2 + P["t_back"]
assert b1 <= P["end"] + 1e-6, (b1, P["end"])
ov = P["overshoot"]
sm = im.smootherstep
shift = np.array(P["shift"]); shiftB = np.array(P.get("shift_b", P["shift"]))

def pose(t):
    """view turn and grip-point shift at t"""
    if t <= t1:
        u = sm((t - t0) / (t1 - t0))
        q = im.qpart(q0, im.qmul(about(f, -ov), qA), u)   # out to A, carried a little past (rolled back by ov)
        return q, shift * u
    if t <= s1:
        return im.qmul(about(f, -ov * (1 - sm((t - t1) / (s1 - t1)))), qA), shift
    if t <= h1:
        return qA, shift
    if t <= f1:
        u = sm((t - h1) / (f1 - h1))
        return rollq((FD + ov) * u, u), shift + (shiftB - shift) * u
    if t <= s2:
        return rollq(FD + ov * (1 - sm((t - f1) / (s2 - f1))), 1.0), shiftB
    if t <= h2:
        return qB, shiftB
    u = sm((t - h2) / (b1 - h2))
    if P.get("unroll", True):   # come back the way it went: roll back about the barrel while turning home
        return im.qpart(rollq(FD * (1 - u), 1 - u), q0, u), shiftB * (1 - u)
    return im.qpart(qB, q0, u), shiftB * (1 - u)

clip = json.loads(Path(a.src).read_text(encoding="utf-8-sig"))
keys = [{"t": 0.0}]
n = int(round((P["end"] - t0) * 60))
for i in range(n + 1):
    t = t0 + (P["end"] - t0) * i / n
    q, s = pose(t)
    keys.append({"t": round(t, 4), "in": "hold", "pos": im.r6(s), "rot": [round(float(c), 9) for c in key_rot(q)]})
keys.append({"t": clip["gun"][-1]["t"]})
def wide(t):
    if t <= t0: return 0.0
    if t <= t1: return sm((t - t0) / (t1 - t0))
    if t <= h2: return 1.0
    return 1 - sm((t - h2) / (b1 - h2))
T_end = clip["gun"][-1]["t"]
clip["itemFovScale"] = [{"t": 0.0, "scale": 1.0}] + [{"t": k["t"], "scale": round(1 + (P["widen"] - 1) * wide(k["t"]), 5)} for k in keys[1:-1]] + [{"t": T_end, "scale": 1.0}]
clip["gun"] = keys
Path(a.dst).write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8", newline="")
scr = lambda v: (v[0] / v[2], v[1] / v[2])
print("phases", dict(out=(t0, t1), A=(s1, h1), flip=(h1, f1), B=(s2, h2), back=(h2, b1)))
print("gun up at A", im.r5(yA), "at B", im.r5(-yA), "barrel", im.r5(f))
