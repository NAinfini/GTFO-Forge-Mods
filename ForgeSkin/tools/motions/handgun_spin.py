"""handgun_spin.py <gear> <base clip> <out.json> '<params>': the gunslinger spin (GUIDE.md, owner 11-27). The right index bends 90 at
the knuckle and goes through the trigger guard; it is the axle. The gun turns in the plane square to it, on the palm side, which
faces left: the gun turns on the hand's left, clockwise seen from the left (lying spin). Turning the forearm brings the palm round
to face the camera and the same turn becomes the upright spin in the picture's plane, clockwise seen from the camera, without the
speed dropping; then back. The other fingers lie flat out of the gun's way.

Hand: the base's grip position (its framing) and elbow goal; its turn is built from the forearm (elbow to wrist, read off the posed
base) and the wanted axle direction, so the wrist stays straight and only the forearm turns. Gun: on the axle, blended from and back
to the hold. Infinite clip (base "loop"): enter, loop = lying turns, forearm turn, upright turns, forearm back; exit slows, overshoots
a little and settles into the palm. The off hand, field of view and cues stay the base's."""
import json
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402
from inspect_motion import qmul, qinv, qrot, axis, qpart, r5, r6, smootherstep  # noqa: E402

im.usage(__doc__, 3)
gear, base_path, out = int(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
P = {"guardAt": 0.035, "lying": [-1.0, 0.0, -0.3], "upright": [-0.3, 0.0, -1.0], "turnsLying": 2, "turnsUp": 2, "over": 10.0,
     "lift": [0.0, 0.0, 0.0], "enter": 0.05, "entryRamp": 0.3, "catch": None,
     "fingers": {"index": [1.0, 0.15, 0.05], "thumb": [0, 0, 0], "middle": [0, 0.1, 0.05], "ring": [0, 0.1, 0.05],
                 "little": [0, 0.1, 0.05], "spread": 0, "oppose": 0, "splay": [0, 0, 0, 0]},
     **json.loads(sys.argv[4] if len(sys.argv) > 4 else "{}")}
base = json.loads(base_path.read_text(encoding="utf-8"))
v = lambda a: np.array(a, float)
unit = lambda a: np.asarray(a, float) / np.linalg.norm(a)
M = lambda q: np.column_stack([qrot(q, e) for e in np.eye(3)])


def pos(m):
    m = np.array(m, float)
    return m.reshape(4, 4)[:3, 3] if m.size == 16 else m[:3]


# ---- the base posed at 60 fps: the grip's position, elbow goal and forearm per time
rows, _ = im._posed(str(base_path), gear)
T = np.array([im.row_time(r) for r in rows])
BP = np.array([v(r["ctl"]["grip"]["at"]) for r in rows])
BE = np.array([v(r["ctl"]["grip"]["elbow"]) for r in rows])
BF = np.array([unit(pos(r["bones"]["RightHand"]) - pos(r["bones"]["RightLowerArm"])) for r in rows])
BQ = np.array([v(r["ctl"]["grip"]["rot"]) for r in rows])   # the base hand's own turn (a one-shot blends from and back to it)
r0 = rows[0]
HP, HQ = v(r0["ctl"]["grip"]["at"]), v(r0["ctl"]["grip"]["rot"])
GP, GQ = v(r0["ctl"]["gun"]["at"]), v(r0["ctl"]["gun"]["rot"])
GhP, GhQ = qrot(qinv(HQ), GP - HP), qmul(qinv(HQ), GQ)       # the gun in the hand at the hold
G_GUARD = qrot(qinv(GQ), pos(r0["bones"]["RightIndex4"]) - GP)  # the game's trigger fingertip in the gun: the guard is there
G_GUARD[0] = 0.0
at = lambda arr, t: arr[int(np.argmin(abs(T - t)))]
if P.get("path"):
    # the spin happens where another base holds it (a framing that shows the gun): blend to its grip path and elbow goal
    prow, _ = im._posed(P["path"][0], int(P["path"][1]))
    PT = np.array([im.row_time(r) for r in prow])
    pick = lambda arr_rows, key, t: v(arr_rows[int(np.argmin(abs(PT - t)))]["ctl"]["grip"][key])
    L0_, L1_ = base["loop"]
    END_ = base["gun"][-1]["t"]
    for i, t in enumerate(T):
        wgt = min(1.0, max(0.0, (t - P["enter"]) / (L0_ - P["enter"]))) if t < L0_ else (1.0 if t < L1_ + 0.3 else max(0.0, 1 - (t - L1_ - 0.3) / (END_ - 0.1 - L1_ - 0.3)))
        wgt = smootherstep(wgt)
        BP[i] = BP[i] * (1 - wgt) + pick(prow, "at", t) * wgt
        BE[i] = BE[i] * (1 - wgt) + pick(prow, "elbow", t) * wgt

# ---- the spin hand at the hold, posed: index axle and the hand's long axis in the hand-key frame
probe = {"gear": [gear], "interpolation": "linear", "gun": [{"t": 0.0}, {"t": 0.2, "pos": r5(GP), "rot": r6(GQ)}, {"t": 1.0, "pos": r5(GP), "rot": r6(GQ)}, {"t": 1.2}],
         "grip": [{"t": 0.0}, {"t": 0.2, "pos": r5(HP), "rot": r6(HQ), "fingers": P["fingers"]},
                  {"t": 1.0, "pos": r5(HP), "rot": r6(HQ), "fingers": P["fingers"]}, {"t": 1.2}]}
pp = out.parent / f"probe-{gear}.json"
pp.write_text(json.dumps(probe), encoding="utf-8")
_, rp, _ = im._replay(str(pp), gear, "0.6", "spinprobe")
b2 = rp[0]["bones"]
to_h = lambda p: qrot(qinv(HQ), p - HP)
i1, i2 = to_h(pos(b2["RightIndex1"])), to_h(pos(b2["RightIndex2"]))
A = unit(i2 - i1)                                      # the axle in the hand, knuckle to fingertip
C = i1 + A * P["guardAt"]
Fh = unit(to_h(pos(b2["RightHand"])) - to_h(pos(b2["RightLowerArm"])))  # the forearm in the hand frame at the hold (wrist as held)
for *ax_, dg_ in P.get("fh", []):                    # straighten the wrist the hold bends: turn the forearm line in the hand
    Fh = qrot(axis(unit(ax_), dg_), Fh)
if P.get("fhAbs"):                                    # the forearm line in the hand for a straight wrist (the same rig on every gun)
    Fh = unit(P["fhAbs"])
print("forearm in hand", np.round(Fh, 4).tolist())
ex = qrot(GhQ, [1.0, 0, 0])
ax = np.cross(ex, -A)
ang = math.degrees(math.atan2(np.linalg.norm(ax), np.dot(ex, -A)))
Q0 = qmul(axis(unit(ax), ang), GhQ) if ang > 1e-3 else GhQ  # the hold's gun squared to the axle


def frame(a, f):
    """rotation (3x3) with columns: a, f made square to a, their cross"""
    a = unit(a)
    f = unit(f - a * np.dot(f, a))
    return np.column_stack([a, f, np.cross(a, f)])


def hand_rot(t, axle_view):
    """the hand turn that keeps the wrist as at the hold (forearm in the hand = Fh) and points the axle along axle_view, as near
    as the forearm allows (the axle's part along the forearm is kept)"""
    F = at(BF, t)
    a = unit(axle_view)
    k = float(np.dot(A, Fh))                                   # the axle's share along the forearm, fixed by the hand
    a = unit(k * F + math.sqrt(max(0.0, 1 - k * k)) * unit(a - F * np.dot(a, F)))
    R = frame(a, F) @ frame(A, Fh).T
    return im.m2q(R)


seg = lambda t, a, c: smootherstep(min(1.0, max(0.0, (t - a) / (c - a))))


def ramp_angle(t, t0, Tr, w):
    s = min(max((t - t0) / Tr, 0.0), 1.0)
    return w * Tr * (s ** 3 - s ** 4 / 2) + (w * (t - t0 - Tr) if t > t0 + Tr else 0.0)


clip = {k: base[k] for k in base if k not in ("gun", "grip")}
if P.get("fovPeak") and clip.get("itemFovScale"):
    # the item view widens further on the same curve (the base peaks at 1.6): the gun reads smaller, so the whole spin fits in
    # the lower right without reaching the crosshair
    top = max(k["scale"] for k in clip["itemFovScale"])
    clip["itemFovScale"] = [{**k, "scale": round(1 + (k["scale"] - 1) * (P["fovPeak"] - 1) / (top - 1), 5)} for k in clip["itemFovScale"]]
gun, grip = [{"t": 0.0}], [{"t": 0.0}]
LY, UP = v(P["lying"]), v(P["upright"])


def emit(t, theta, e, s, axle_view, fingers, lift, hp=None, el=None, drive=0.0):
    """e: hand turn from the hold's (0) to the spin's (1); s: gun from the hold's place in the hand (0) to the axle (1);
    hp, el: the grip's place and elbow goal (default the base's); drive: share of the hand's drive (0..1): the hand circles in
    the spin plane a quarter turn ahead of the gun and the wrist tips the axle the same way, so the hand leads and the gun
    follows each turn"""
    qs = hand_rot(t, axle_view)
    if np.dot(qs, HQ) < 0:
        qs = -qs
    h0 = at(BQ, t) if P.get("window") else HQ
    if np.dot(qs, h0) < 0:
        qs = -qs
    hq = qpart(h0, qs, e)
    hp = (at(BP, t) if hp is None else v(hp)) + v(lift)
    sq = qmul(axis(A, theta), Q0)
    if drive > 0:
        av = unit(qrot(hq, A))
        m = qrot(qmul(hq, qpart(GhQ, sq, s)), P.get("driveRef", [0.0, 0.0, 1.0]))
        m = unit(m - av * np.dot(m, av))
        d = qrot(axis(av, P.get("lead", 90.0)), m)            # a quarter turn ahead of the gun, in the turn's own sense
        hp = hp + d * P.get("drive", 0.025) * drive
        hq = qmul(axis(unit(np.cross(av, d)), P.get("tilt", 8.0) * drive), hq)  # the wrist throws the axle toward d
    if el is None:
        el = at(BE, t)
    sp = C - qrot(sq, G_GUARD)
    gq_h = qpart(GhQ, sq, s)
    # the gun hangs on the finger through the guard on its way between the palm and the axle: it pivots about the guard
    guard = GhP + qrot(GhQ, G_GUARD)
    gp_h = guard + (C - guard) * s - qrot(gq_h, G_GUARD)
    gun.append({"t": round(t, 4), "pos": r5(hp + qrot(hq, gp_h)), "rot": r6(qmul(hq, gq_h))})
    k = {"t": round(t, 4), "pos": r5(hp), "rot": r6(hq), "elbow": r5(el)}
    if fingers is not None:
        fingers = dict(fingers)
        if P.get("holdThumb") and s < 1.0:
            # the thumb stays wrapped as on the grip while the gun swings between the palm and the axle (open, it would lie in
            # the gun's way), and opens only as the gun gets there
            ht, ko = P["holdThumb"], smootherstep(s)
            fingers["thumb"] = [round(a + (b - a) * ko, 4) for a, b in zip(ht["thumb"], fingers["thumb"])]
            fingers["oppose"] = round(ht["oppose"] + (fingers["oppose"] - ht["oppose"]) * ko, 4)
        k["fingers"] = fingers
    grip.append(k)


FO = P["fingers"]
if P.get("window"):
    # one-shot: the base plays as it is outside [a, b]; inside, the hand turns to the lying spin and the gun turns about the
    # index (speed rising from the flick and falling into the catch), a little past, and settles into the palm
    a, b = P["window"]
    total = 360.0 * P.get("oneShotTurns", 2)
    b_spin = b - 0.14
    gun[:] = [k for k in base["gun"] if k["t"] < a - 1e-6]
    grip[:] = [k for k in base["grip"] if k["t"] < a - 1e-6]
    for i in range(int(round((b - a) * 60)) + 1):
        t = a + i / 60
        u = min(1.0, max(0.0, (t - a) / (b_spin - a)))
        th = (total + P["over"]) * (u - math.sin(2 * math.pi * u) / (2 * math.pi))
        if t > b_spin:
            th -= P["over"] * seg(t, b_spin, b)
        e = seg(t, a, a + 0.12) * (1 - seg(t, b - 0.12, b))
        s = seg(t, a + 0.04, a + 0.16) * (1 - seg(t, b_spin - 0.06, b - 0.04))
        wf = seg(t, a, a + 0.1) * (1 - seg(t, b - 0.08, b))     # the fingers open and close over a few frames, not one
        f = {**FO, "weight": round(wf, 4)}
        # the hand drives the turns as in the infinite spin (rising after the flick, gone before the catch)
        dr = seg(t, a + 0.05, a + 0.25) * (1 - seg(t, b_spin - 0.15, b_spin)) if P.get("drive") else 0.0
        emit(t, th, e, s, LY, f, v(P["lift"]) * e, drive=dr)
    gun += [k for k in base["gun"] if k["t"] > b + 1e-6]
    grip += [k for k in base["grip"] if k["t"] > b + 1e-6]
    # a track takes one kind of finger key: the base's sampled finger poses become the look's shaped ones (pistols: the index
    # off the trigger along the frame, GUIDE.md) at the base's weight; with none given the game's grip stays
    for k in grip:
        if isinstance(k.get("fingers"), dict) and "turns" in k["fingers"]:
            wgt = max(k["fingers"].get("weights", [1.0]))
            if P.get("lookFingers") and wgt > 1e-3:
                k["fingers"] = {**P["lookFingers"], "weight": round(min(1.0, wgt), 4)}
            else:
                k.pop("fingers")
    clip["gun"], clip["grip"] = gun, grip
    clip = {k: clip[k] for k in base}
    out.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
    print("one-shot", a, b, "ok", out)
    sys.exit(0)
END = base["gun"][-1]["t"]
L0, L1 = base["loop"]
t_in = P["enter"]
T_in = L0 - t_in
turns = P["turnsLying"] + P["turnsUp"]
w = 360.0 * turns / (L1 - L0)
TR = min(P["entryRamp"], T_in)
th0 = w * (T_in - TR / 2)
mid = L0 + (L1 - L0) * P["turnsLying"] / turns
# exit: slow down from w to 0 over T_out landing at 360k + over, then settle back over 0.25 s
land = th0 + 360 * turns
T_out = 2 * ((-(land)) % 360 + P["over"]) / w
if T_out < 0.2:
    T_out += 720 / w
t_stop = L1 + T_out
t_set = t_stop + 0.25
assert t_set + 0.25 <= END - 0.05, f"the exit runs past the end: settled {t_set:.2f}"
print("w", round(w), "th0", round(th0), "stop", round(t_stop, 3), "settled", round(t_set, 3), "end", END)
SPOT = "handLying" in P   # the spin's own place: the hand where the forearm comes forward-up from a low elbow
HL = v(P.get("handLying", [0, 0, 0]))
HU = v(P.get("handUp", P.get("handLying", [0, 0, 0])))
EL = v(P.get("elbowSpin", [0, 0, 0]))
for it in range(3 if (P.get("path") or SPOT) else 1):
    gun[:], grip[:] = [{"t": 0.0}], [{"t": 0.0}]
    for i in range(int(round((END - 0.1 - t_in) * 60)) + 1):
        t = t_in + i / 60
        ub, dr, ep = 0.0, 0.0, None
        if t <= L0:
            th = ramp_angle(t, t_in, TR, w)
            e = seg(t, t_in, L0)
            sw = P.get("swingAt", 0.05)                          # the gun leaves the palm once the hand is on its way
            s = seg(t, t_in + sw, t_in + sw + 0.25)
            dr = seg(t, t_in + 0.1, L0)
            ep = seg(t, t_in, min(L0, t_in + P.get("placeIn", T_in)))  # the hand heads for the spin's place first
            wf = seg(t, t_in, t_in + 0.12)                       # the fingers open over a few frames, not one
            axv, f, lift = LY, {**FO, "weight": round(wf, 4)}, v(P["lift"]) * e
        elif t <= L1:
            th = th0 + w * (t - L0)
            e = s = dr = 1.0
            tb = P.get("turnBlend", 0.2)
            ub = seg(t, mid - tb, mid + tb) - seg(t, L1 - 2 * tb, L1)
            axv, f, lift = unit(LY + (UP - LY) * ub), FO, v(P["lift"])
        else:
            u = min(max((min(t, t_stop) - L1) / T_out, 0.0), 1.0)
            th = land + w * T_out * (u - (u ** 3 - u ** 4 / 2))       # slows to a stop past 360k by `over`
            if t > t_stop:
                th -= P["over"] * seg(t, t_stop, t_set)               # and eases back
            e = 1 - seg(t, t_stop - 0.1, t_set + 0.25)
            s = 1 - seg(t, t_stop - 0.15, t_set)
            wf = 1 - seg(t, t_set - 0.1, t_set + 0.08)            # and close as it comes home
            axv, f, lift = LY, ({**FO, "weight": round(wf, 4)} if wf > 0 else None), v(P["lift"]) * e
            dr = 1 - seg(t, L1, t_stop)
            ep = 1 - seg(t, t_set - P.get("homeLead", 0.1), END - 0.12)  # the gun is back in the palm before the hand goes home
        if SPOT:
            ep = e if ep is None else ep
            # the hand goes straight between the hold and the spin's place (the base's own drift to the middle would carry
            # the gun over the crosshair)
            hp = HP * (1 - ep) + (HL + (HU - HL) * ub) * ep
            el = at(BE, t) * (1 - ep) + EL * ep
            emit(t, th, e, s, axv, f, lift, hp=hp, el=el, drive=dr)
        else:
            emit(t, th, e, s, axv, f, lift, drive=dr if P.get("drive") else 0.0)
    gun.append({"t": END})
    grip.append({"t": END})
    clip["gun"], clip["grip"] = gun, grip
    clip = {k: clip[k] for k in base}
    out.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
    if P.get("path") or SPOT:
        # the forearm where this pose puts it (the path moved the hand): turn the hand to it again
        orows, _ = im._posed(str(out), gear)
        OT = np.array([im.row_time(r) for r in orows])
        OF = np.array([unit(pos(r["bones"]["RightHand"]) - pos(r["bones"]["RightLowerArm"])) for r in orows])
        BF = np.array([OF[int(np.argmin(abs(OT - x)))] for x in T])
print("axle in hand", np.round(A, 3), "along forearm", round(float(np.dot(A, Fh)), 3), "gun squared by", round(ang, 1), "ok", out)








