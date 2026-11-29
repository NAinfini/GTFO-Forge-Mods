"""Shared pieces of the bat inspect motions (gear 55, 69): the bat held in the right fist, poses designed in the view.

A pose of the right hand is its wrist W and palm turn H in the view; while the bat is in the fist the gun key is (W, H * qg^-1)
(the game's grip: the wrist is the grip point, the hand sits on the gun at pos 0 turned qg). `aim` builds a wrist-friendly
H from where the forearm comes from (two-bone IK from the shoulder, elbow bent toward a pole), a flex and deviation, and the
direction the bat should point. Every track is written in the view at 60 keys a second (interpolation linear)."""
import json, math, sys
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import inspect_motion as im
from inspect_motion import qmul, qinv, qrot, axis, qpart, r5, r6, smootherstep, unit, times

SH_R = np.array([0.1586, -0.1973, -0.0953])
SH_L = np.array([-0.2614, -0.1974, -0.0951])
UPPER, FORE = 0.33, 0.29
QG = np.array([-0.55102605, 0.64303964, 0.29542878, 0.44225803])     # the right hand on the gun (game's grip)
GRIP_IN = np.array([0.03895916, -0.069267645, -0.08981689])            # the grip point in the gun's frame
HOLD_ELBOW = np.array([0.349143, -0.323618, 0.142703])
OFF = {"pos": np.array([-0.254545, -0.223754, 0.3113]), "rot": np.array([-0.35492837, 0.8594442, 0.30537975, 0.20524321]),
       "elbow": np.array([-0.42523, -0.373286, 0.130979])}
BAT_IN_HAND = qrot(qinv(QG), [0, 1, 0])                                # the bat's axis in the palm frame
v = im.vec
seg = im.ramp


def hold(gear):
    """The game's hold (grip point, gun turn) per gear, as inspect_trace.py hold prints it."""
    return {55: (v([0.2967, -0.22, 0.4083]), v([0.148, 0.0991, 0.2026, 0.9629])),
            69: (v([0.2965, -0.2202, 0.408]), v([0.147, 0.0994, 0.2025, 0.9631]))}[gear]


def hold_hand(gear):
    p, g = hold(gear)
    return p, qmul(g, QG)


def gun_of(W, H):
    return np.asarray(W, float), qmul(H, qinv(QG))


def hand_of(G):
    return G[0], qmul(G[1], QG)


def forearm(W, pole):
    e = im.elbow_at(SH_R, W, UPPER, FORE, pole)
    if e is None:
        raise ValueError(f"wrist {np.round(W, 3)} out of reach ({np.linalg.norm(W - SH_R):.3f} m)")
    return unit(np.asarray(W) - e), e


def aim(W, pole, d, flex=-5.0, dev=-8.0, roll=0.0):
    """Palm turn for wrist W (elbow toward `pole`) with the bat pointing as near `d` as a hand running on from the forearm
    (bent `flex`, `dev`) allows; `roll` degrees more about the forearm (pronation +)."""
    a, _ = forearm(W, pole)
    ref = np.cross(a, [0, 1, 0]) if abs(a[1]) < 0.9 else np.cross(a, [1, 0, 0])
    H0 = im.palm_for(a, ref, flex, dev, side="Right")
    b0 = qrot(H0, BAT_IN_HAND)
    dd = unit(np.asarray(d, float))
    p = lambda x: x - a * np.dot(x, a)
    x0, y0 = unit(p(b0)), np.cross(a, unit(p(b0)))
    phi = math.degrees(math.atan2(np.dot(p(dd), y0), np.dot(p(dd), x0)))
    return qmul(axis(a, phi + roll), H0)


def twist_proxy(W, pole, H):
    """The palm's turn about the forearm against the elbow's bend plane, degrees (compare with the hold's; an estimate only)."""
    a, e = forearm(W, pole)
    n = unit(np.cross(e - SH_R, a))
    palm = qrot(H, [0, 1, 0])
    pp = unit(palm - a * np.dot(palm, a))
    return math.degrees(math.atan2(np.dot(np.cross(n, pp), a), np.dot(n, pp)))


def slerp_path(points):
    """[(t, W, H, elbow)] -> f(t): positions on a Catmull-Rom spline (stops at points marked by a 5th element "stop"), turns on
    TurnSpline, elbows on a spline."""
    ps = im.Spline([(p[0], p[1]) + ((p[4],) if len(p) > 4 else ()) for p in points])
    qs = im.TurnSpline([(p[0], p[2]) + ((p[4],) if len(p) > 4 else ()) for p in points])
    es = im.Spline([(p[0], p[3]) + ((p[4],) if len(p) > 4 else ()) for p in points])
    return lambda t: (ps.at(t), qs.at(t), es.at(t))


OPEN = {"thumb": [0.05, 0.1, 0.1], "index": [0.12, 0.12, 0.08], "middle": [0.14, 0.14, 0.08], "ring": [0.16, 0.16, 0.1],
        "little": [0.18, 0.18, 0.12], "spread": 0.55, "oppose": 0.1, "splay": [0.1, 0.0, -0.1, -0.2]}


def fingers_mix(shape, w):
    """A shape shown `w` over the game's grip (weight)."""
    return {**shape, "weight": round(float(min(1.0, max(0.0, w))), 3)}


import os
STOW_ROLL = float(os.environ.get("STOW_ROLL", "15"))


def stow_off(t, t_out, t_back, end):
    """The off hand: the bat is one-handed, so the left hand drops out of the picture and comes back at the end."""
    low_p, low_e = OFF["pos"] + v([0.03, -0.36, -0.16]), OFF["elbow"] + v([0.02, -0.14, -0.2])
    e = im.elbow_at(SH_L, low_p, UPPER, FORE, low_e)
    low_q = im.palm_for(unit(low_p - e), qrot(OFF["rot"], [0, -1, 0]), 5.0, 0.0, side="Left")
    low_q = qmul(axis(unit(low_p - e), STOW_ROLL), low_q)    # turned about the forearm so the lowered hand's twist stays low
    w = seg(t, *t_out) - seg(t, *t_back)
    dip = 0.0
    return OFF["pos"] + (low_p - OFF["pos"]) * w, qpart(OFF["rot"], low_q, w), OFF["elbow"] + (low_e - OFF["elbow"]) * w


def assemble(end, gun, grip, off=None, fov=None, head=None, cues=(), gear=55, t0=0.05, t1=None, hand_t0=None, hand_t1=None):
    """The clip: gun(t) -> (W, G); grip(t) -> (W, H, elbow, fingers or None); off(t) -> (pos, rot, elbow) or None; fov(t) -> k;
    head(t) -> (pos, euler) . Keys every 60th of a second between t0 and t1, bare keys at 0 and the end."""
    t1 = end - 0.05 if t1 is None else t1
    hand_t0 = t0 if hand_t0 is None else hand_t0
    hand_t1 = t1 if hand_t1 is None else hand_t1
    clip = {"gear": [gear], "interpolation": "linear"}
    clip["gun"] = [{"t": 0.0}] + [{"t": round(float(t), 4), "in": "view", "pos": r5(gun(t)[0]), "rot": r6(gun(t)[1])} for t in times(t0, t1)] + [{"t": end}]
    keys = []
    for t in times(hand_t0, hand_t1):
        W, H, e, f = grip(t)
        k = {"t": round(float(t), 4), "in": "view", "pos": r5(W), "rot": r6(H), "elbow": r5(e)}
        if f is not None:
            k["fingers"] = f
        keys.append(k)
    clip["grip"] = [{"t": 0.0}] + keys + [{"t": end}]
    if off is not None:
        keys = []
        for t in times(hand_t0, hand_t1):
            o = off(t)
            k = {"t": round(float(t), 4), "in": "view", "pos": r5(o[0]), "rot": r6(o[1]), "elbow": r5(o[2])}
            if len(o) > 3 and o[3] is not None:
                k["fingers"] = o[3]
            keys.append(k)
        clip["off"] = [{"t": 0.0}] + keys + [{"t": end}]
    if fov is not None:
        clip["itemFovScale"] = [{"t": 0.0, "scale": 1.0}] + [{"t": round(float(t), 4), "scale": round(float(fov(t)), 5)} for t in times(t0, t1)] + [{"t": end, "scale": 1.0}]
    if head is not None:
        im.put_head(clip, [{"t": 0.0}] + [{"t": round(float(t), 4), "pos": r5(head(t)[0]), "rot": [round(float(x), 3) for x in head(t)[1]]}
                                          for t in times(t0 + 0.05, t1 - 0.05, 1 / 20)] + [{"t": end}])
    clip["cues"] = [{"t": round(float(t), 3), "cue": c} for t, c in cues]
    return clip


def write(clip, out):
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
    print("wrote", out)


def params(path, gear):
    """A motion's params file: shared values with per-gear overrides under "gears"."""
    P = json.loads(Path(path).read_text(encoding="utf-8"))
    over = P.pop("gears", {}).get(str(gear), {})
    P.update(over)
    return P


def aim2(W, pole, tau=0.0, flex=-11.0, dev=-14.0):
    """Palm turn for wrist W (elbow toward `pole`): the forearm turned `tau` degrees from the hold's turn about its own length
    (pronation +, as `twist_proxy` reads it against the hold), the wrist bent `flex` and `dev`. The bat goes where this hand
    puts it (no search): the physical way to pose it."""
    a, e = forearm(W, pole)
    n = unit(np.cross(e - SH_R, a))
    pp = qrot(axis(a, -34.5 + tau), n)
    return im.palm_for(a, pp, flex, dev, side="Right")


HOLD_ARM = {"W": None, "pole": HOLD_ELBOW, "tau": 0.0, "flex": -11.4, "dev": -13.8}


def arm_path(gear, points, add=None):
    """The right arm along [(t, {W, pole, tau, flex, dev}[, "stop"])]: each value on its own spline (a point leaves out what it
    keeps from the one before; the first and last points are the hold). Returns f(t) -> (W, H, pole). The hand is aim2 of the
    values, corrected by the turn that makes aim2 of the hold the game's hold exactly (under 1.5 degrees)."""
    HW, HG = hold(gear)
    base = {**HOLD_ARM, "W": HW}
    fix = qmul(qmul(HG, QG), qinv(aim2(HW, HOLD_ELBOW, 0.0, base["flex"], base["dev"])))
    full, cur = [], dict(base)
    for p in points:
        cur = dict(base) if p[1] == "hold" else {**cur, **({} if p[1] is None else p[1])}
        full.append((p[0], dict(cur)) + tuple(p[2:]))
    sp = {k: im.Spline([(t, np.atleast_1d(np.array(d[k], float))) + tuple(rest) for t, d, *rest in full]) for k in base}

    def f(t):
        val = {k: s.at(t) for k, s in sp.items()}
        for k, x in (add(t) if add else {}).items():
            val[k] = val[k] + np.atleast_1d(np.array(x, float))
        W, pole = val["W"], val["pole"]
        H = qmul(fix, aim2(W, pole, float(val["tau"][0]), float(val["flex"][0]), float(val["dev"][0])))
        return W, H, pole
    return f


def left_hand_on(centre, normal, fingers_dir, palm_in_hand=(-0.065, -0.022, 0.0)):
    """A left hand whose palm centre is at `centre`, palm facing `normal`, fingers toward `fingers_dir`: (wrist, turn)."""
    n = unit(normal)
    f = unit(np.asarray(fingers_dir, float) - n * np.dot(fingers_dir, n))
    x, y = -f, -n                      # left palm frame: -x to the knuckles, palm faces -y
    q = im.m2q(np.column_stack([x, y, np.cross(x, y)]))
    return np.asarray(centre, float) - qrot(q, palm_in_hand), q
