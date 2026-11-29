"""heavy_mag_toss.py <core clip> <gear> <out> [json]: the heavy magazine toss redone on the Core clip, only inside one window.

The hand pushes the magazine up (accelerating, `push` m over `pushT` s) and lets go; the magazine flies a ballistic arc
(g 9.81) off the palm, turning `turns` about the turn axis the Core clip uses, through the box's middle, and lands back in the
palm, which gives under it (`dip`) and settles by the window's end. The open hand rides under the magazine, `gap` below it at
the flight's middle, meets it at the catch and goes down with it. Everything is authored in the view from the Core clip's own trace (the magazine's
and the hand's poses), then written back: the magazine's keys in the gun's frame, the hand's in the view. Keys outside the
window are the Core clip's, key for key (asserted)."""
import json, math, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402
from inspect_motion import qmul, qinv, qrot, axis, qpart, r5, r6  # noqa: E402
im.usage(__doc__, 3)

src, gear, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
O = {"w0": 1.93, "release": 2.02, "w1": 2.55, "push": 0.05, "turns": 1.0, "dip": 0.03, "gap": 0.045, "side": 0.03}
if len(sys.argv) > 4:
    O.update(json.loads(Path(sys.argv[4]).read_text(encoding="utf-8") if Path(sys.argv[4]).is_file() else sys.argv[4]))
G = 9.81
clip = json.loads(Path(src).read_text(encoding="utf-8"))
core = json.loads(json.dumps(clip))
rows, gunfile = im._posed(src, gear)
gun = json.loads(Path(gunfile).read_text(encoding="utf-8"))
T = np.array([im.row_time(r) for r in rows])


def row(t):
    return rows[int(np.argmin(np.abs(T - t)))]


def pose(d):
    return np.array(d["at"], float), np.array(d["rot"], float)


# the magazine mesh (largest Mag_ mesh) box middle in the part's frame
mi = max((i for i, m in enumerate(gun["meshes"]) if "Mag_" in m["mesh"] or "Drum" in m["mesh"]),
         key=lambda k: np.prod(np.array(gun["meshes"][k]["hi"]) - np.array(gun["meshes"][k]["lo"])))
c0 = (np.array(gun["meshes"][mi]["lo"]) + np.array(gun["meshes"][mi]["hi"])) / 2
m4 = lambda x: np.array(x, float).reshape(4, 4) if len(x) == 16 else np.vstack([np.array(x, float).reshape(3, 4), [0, 0, 0, 1]])
r0 = row(O["w0"])
pp, pq = pose(r0["parts"][0])
C_part = qrot(qinv(pq), (m4(r0["items"][mi]) @ np.r_[c0, 1])[:3] - pp)

# the turn axis the Core clip uses in the air (in the part's frame), from its own keys
keys = clip["move"]["@mag"]
kq = lambda t: np.array(min((k for k in keys if "rot" in k), key=lambda k: abs(k["t"] - t))["rot"], float)
dq = qmul(qinv(kq(2.0)), kq(2.05))
ax = dq[:3] / (np.linalg.norm(dq[:3]) + 1e-12) * (1 if dq[3] >= 0 else -1)
if "viewAxis" in O:
    # a turn about a fixed view axis instead (the view's x keeps the magazine's reach toward the palm beside it constant)
    ax = qrot(qinv(pq), np.array(O["viewAxis"], float))
    ax = ax / np.linalg.norm(ax)

w0, tr, w1 = O["w0"], O["release"], O["w1"]
pt = tr - w0
v0 = 2 * O["push"] / pt                                        # constant push from rest: up `push` over pt, leaving at v0
TF = (v0 + math.sqrt(v0 * v0 + 2 * G * O["push"])) / G          # lands back at the hold's height
tc = tr + TF
assert tc < w1 - 0.12, ("flight too long for the window", tc)
dip_t = w1 - tc


def lift(t):
    """the magazine's rise over its held place (view y)"""
    if t <= w0:
        return 0.0
    if t <= tr:
        s = (t - w0) / pt
        return O["push"] * s * s
    if t <= tc:
        s = t - tr
        return O["push"] + v0 * s - G * s * s / 2
    s = (t - tc) / dip_t
    return -O["dip"] * math.sin(math.pi * min(1.0, s / 0.8)) * (1 - s) ** 0.5 if s < 1 else 0.0


def angle(t):
    if t <= tr:
        return 0.0
    if t <= tc:
        return 360.0 * O["turns"] * (t - tr) / TF
    return 360.0 * O["turns"]


def hand_lift(t):
    """the hand: rides the push, follows through and sinks back, waits, rises to meet, goes down with the catch"""
    if t <= tr:
        return lift(t)
    if t <= tc:
        # the open palm stays under the magazine, falling behind it to `gap` at the flight's middle and meeting it at the catch
        return lift(t) - O["gap"] * math.sin(math.pi * (t - tr) / TF)
    return lift(t)


D = np.array(O.get("drift", [0, 0, 0]), float)   # the toss carries the magazine sideways by D at the catch (steady in the air)
VH = D / (pt / 2 + TF)


def drift(t):
    if t <= w0:
        return 0 * D
    if t <= tr:
        return VH * (t - w0) ** 2 / (2 * pt)
    if t <= tc:
        return VH * (pt / 2 + t - tr)
    s = min(1.0, (t - tc) / (w1 - tc))
    return D * (1 - s * s * (3 - 2 * s))


# the frames check: the Core key just before the window, rebuilt from the trace, must come back as written
kb = [k for k in keys if "pos" in k and k["t"] <= w0][-1]
rb = row(kb["t"])
gp, gq = pose(rb["gun"])
mp, mq = pose(rb["parts"][0])
# the clip's gun frame sits at a fixed offset from the trace's gun point (in the gun's frame); measured on one key, checked on two
OFF = qrot(qinv(gq), mp - gp) - np.array(kb["pos"])
for kc in [k for k in keys if "pos" in k and (k["t"] < w0 - 0.3 or k["t"] > w1 + 0.2)][::40]:
    rc = row(kc["t"])
    g2, q2_ = pose(rc["gun"])
    m2, _ = pose(rc["parts"][0])
    err = np.abs(qrot(qinv(q2_), m2 - g2) - OFF - np.array(kc["pos"])).max()
    assert err < 2e-3, ("trace gun/part frames do not rebuild the clip's gun-frame keys", kc["t"], err)
hb = [k for k in clip["off"] if k["t"] <= w0 and "pos" in k][-1]

new_mag, new_off = [], []
M0, M1 = pose(row(w0)["parts"][0]), pose(row(w1)["parts"][0])
H0, H1 = pose(row(w0)["ctl"]["off"]), pose(row(w1)["ctl"]["off"])
fo = [k for k in clip["off"] if "fingers" in k]
closed = [k for k in fo if k["t"] <= w0][-1]["fingers"]
openF = min(fo, key=lambda k: k["fingers"]["index"][0])["fingers"]
elbow = [k for k in clip["off"] if k["t"] <= w0 and "elbow" in k][-1]["elbow"]
for t in np.arange(w0 + 1 / 60, w1 - 1e-6, 1 / 60):
    t = round(float(t), 4)
    r = row(t)
    gp, gq = pose(r["gun"])
    # the held pose: the magazine and hand as they are at the window's start, eased into the Core poses at its end after the catch
    hs = min(1.0, max(0.0, (t - tc) / (w1 - tc)))
    hs = hs * hs * (3 - 2 * hs)
    mp, mq = M0[0] + (M1[0] - M0[0]) * hs, qpart(M0[1], M1[1], hs)
    # the held pose at time t moved: turned about the box middle, lifted
    R = axis(ax, angle(t))
    c = mp + qrot(mq, C_part)
    q2 = qmul(mq, R)
    p2 = c - qrot(q2, C_part) + np.array([0, lift(t), 0]) + drift(t)
    # back into the gun's frame (the trace's gun pose is what the clip's 'gun' frame keys are relative to)
    lp, lq = qrot(qinv(gq), p2 - gp) - OFF, qmul(qinv(gq), q2)
    new_mag.append({"t": t, "in": "gun", "pos": r5(lp), "rot": r6(lq)})
    hp, hq = H0[0] + (H1[0] - H0[0]) * hs, qpart(H0[1], H1[1], hs)
    s_open = min(1.0, max(0.0, (t - (tr - 0.02)) / 0.06)) * (1 - min(1.0, max(0.0, (t - (tc - 0.05)) / 0.05)))
    away = O["side"] * math.sin(math.pi * (t - tr) / TF) if tr < t < tc else 0.0   # the palm also gives way sideways, off the magazine
    new_off.append({"t": t, "in": "view", "pos": r5(hp + np.array([-away, hand_lift(t), 0]) + drift(t)), "rot": r6(hq),
                    "fingers": im.blend_fingers(closed, openF, s_open), "elbow": elbow})

inside = lambda k: w0 < k["t"] < w1
clip["move"]["@mag"] = [k for k in keys if not inside(k) or len(k) == 1] + new_mag
clip["move"]["@mag"].sort(key=lambda k: k["t"])
clip["off"] = sorted([k for k in clip["off"] if not inside(k) or len(k) == 1] + new_off, key=lambda k: k["t"])
for c in clip["cues"]:
    if c["cue"] == "toss":
        c["t"] = tr
    if c["cue"] == "catch":
        c["t"] = round(tc, 3)
# outside the window everything is the Core clip's, key for key
for tr_ in ("gun", "head", "itemFovScale"):
    assert clip[tr_] == core[tr_], tr_
for name, a, b in (("@mag", clip["move"]["@mag"], core["move"]["@mag"]), ("off", clip["off"], core["off"])):
    assert [k for k in a if not inside(k)] == [k for k in b if not inside(k)], name
Path(out).write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
print(f"ok {out}: push {O['push']} m to {v0:.2f} m/s, flight {TF:.3f} s, peak +{O['push'] + v0 * v0 / 2 / G:.3f} m, catch {tc:.3f}, axis {np.round(ax, 3)}, C_part {np.round(C_part, 3)}")
