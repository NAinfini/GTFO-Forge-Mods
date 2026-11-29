"""Hammer inspect motions (gear 9, 26, 27, 28, 57), designed in the view and sampled at 60 fps.

    python Mods/ForgeSkin/tools/motions/hammer/hammer_inspect.py <motion|all> [gear ...] [--out DIR]
Parameters: hammer_inspect.json beside this file (per motion, with per-gear overrides under "per").

Gun space (every hammer): the shaft runs along +y (head up at y 0.31..0.48, pommel down to -0.44..-0.52), the striking faces
along +-z, the right wrist's grip point at grip_in (0.044, -0.10, -0.10). A gun pose here is (O, R): the gun's origin in the view
and its turn; the key the file writes is the grip point O + R grip_in and R.
"""
import json, math, sys
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import inspect_motion as im
from inspect_motion import qmul, qinv, qrot, axis, qpart, qexp, qlog, m2q, unit, r5, r6, smootherstep, times, spring

HERE = Path(__file__).parent
TOOLS = im.TOOLS
OUT = im.WORK / "inspect-motions" / "hammer"  # scratch output


def guns():
    import inspect_trace
    return inspect_trace.source_root() / "forge-skin/inspect-rigs/guns"


STEP = 1 / 60
v = im.vec
seg = im.ramp

# the game's grips in the gun frame (inspect_trace.py hold 9): same on every hammer
GRIP_Q = v([-0.6644, 0.5417, 0.3844, 0.3427])          # right palm, the wrist at the grip point
OFF_P, OFF_Q = v([-0.0721, -0.2467, -0.0168]), v([-0.6089, 0.6266, 0.2222, 0.4327])   # left, from the grip point
GRIP_FINGERS = {"thumb": [0, 0.52, 0.63], "index": [0.36, 0.69, 0.43], "middle": [0.64, 0.78, 0.46], "ring": [0.8, 0.59, 0.47],
                "little": [0.68, 0.69, 0.29], "spread": 0, "oppose": 0.24, "splay": [-0.3, -0.3, -0.37, -0.23]}
OFF_FINGERS = {"thumb": [0.05, 0.38, 0.48], "index": [0.2, 0.41, 0.63], "middle": [0.24, 0.62, 1], "ring": [0.5, 0.46, 0.61],
               "little": [0.38, 0.27, 0.78], "spread": 0, "oppose": 0.21, "splay": [0.09, -0.23, -0.37, -0.01]}


class Gun:
    """One hammer: its read back hold and part boxes."""

    def __init__(self, gear):
        f = next(guns().glob(f"gun-{gear}-*.json"))
        d = json.loads(f.read_text(encoding="utf-8"))
        r = d["rig"]
        self.gear = gear
        self.hold = (v(r["gunAt"]), v(r["gun"]))
        self.grip_in = qrot(qinv(self.hold[1]), v(r["gripArm"]["wrist"]) - self.hold[0])
        self.off_shoulder, self.grip_shoulder = v(r["offArm"]["shoulder"]), v(r["gripArm"]["shoulder"])
        self.off_elbow, self.grip_elbow = v(r["offArm"]["elbow"]), v(r["gripArm"]["elbow"])
        box = {(m["mesh"] or m["renderer"]).split("_")[0].lower(): (v(m["lo"]), v(m["hi"])) for m in d["meshes"]}
        self.box = box
        head = next(b for n, b in box.items() if n.startswith("head") or n.startswith("version"))
        self.head_min, self.head_max = head
        self.head_c = (self.head_min + self.head_max) / 2
        self.head_half = (self.head_max - self.head_min) / 2
        self.pommel_end = float(box["pommel"][0][1])

    def key(self, O, R):
        return O + qrot(R, self.grip_in), R

    def grip_view(self, O, R):
        """The right wrist and palm where the game holds it, for the gun pose (O, R)."""
        return O + qrot(R, self.grip_in), qmul(R, GRIP_Q)

    def off_on_shaft(self, y, roll=0.0):
        """The left hand's grip (pos from the grip point, rot) in the gun frame at shaft height y (gun space), turned `roll` degrees
        about the shaft from the game's: the game's own off grip slid along the shaft."""
        w0 = self.grip_in + OFF_P                      # the game's left wrist in gun space
        q = axis([0, 1, 0], roll)
        w = qrot(q, np.array([w0[0], 0.0, w0[2]])) + np.array([0, w0[1] + (y - w0[1]), 0])
        return w - self.grip_in, qmul(q, OFF_Q)


def frame_pose(pt_gun, pt_view, shaft, face):
    """The gun pose that puts gun point pt_gun at view point pt_view, the shaft (+y) along `shaft`, the faces (+z) near `face`."""
    y = unit(shaft)
    z = unit(np.asarray(face, float) - y * np.dot(face, y))
    x = np.cross(y, z)
    R = m2q(np.column_stack([x, y, z]))
    return np.asarray(pt_view, float) - qrot(R, pt_gun), R


def blend(a, b, s, pivot, sr=None):
    """Part way from gun pose a to b: the gun point `pivot` on a straight line, the turn the short way (by sr when given)."""
    (Oa, Ra), (Ob, Rb) = a, b
    pa, pb = Oa + qrot(Ra, pivot), Ob + qrot(Rb, pivot)
    R = qpart(Ra, Rb, s if sr is None else sr)
    return pa + (pb - pa) * s - qrot(R, pivot), R


def turn_about(pose, pt_gun, ax_view, deg):
    """Gun pose turned `deg` about the view axis ax_view through the gun point pt_gun."""
    O, R = pose
    c = O + qrot(R, pt_gun)
    q = axis(ax_view, deg)
    R2 = qmul(q, R)
    return c - qrot(R2, pt_gun), R2


def roll_shaft(pose, deg):
    """Gun pose turned about its own shaft (the gun's y through x = z = 0)."""
    O, R = pose
    return O, qmul(R, axis([0, 1, 0], deg))


def shift(pose, d):
    return pose[0] + np.asarray(d, float), pose[1]


def fingers_w(shape, w):
    s = dict(shape)
    s["weight"] = round(float(min(1.0, max(0.0, w))), 3)
    return s


def scale_fingers(shape, k, thumb=None):
    out = {}
    for n, x in shape.items():
        if n in ("thumb", "index", "middle", "ring", "little"):
            out[n] = [round(a * k, 3) for a in x]
        else:
            out[n] = x
    if thumb is not None:
        out["thumb"] = thumb
    return out


def hold_key(t, gun, frame_pose_fn):
    return {"t": round(float(t), 4), "in": "view", "pos": r5(gun.key(*frame_pose_fn(t))[0]), "rot": r6(frame_pose_fn(t)[1])}


def track_gun(gun, pose, t0, t1, end):
    keys = [{"t": 0.0}]
    for t in times(t0, t1):
        p, q = gun.key(*pose(t))
        keys.append({"t": round(float(t), 4), "in": "view", "pos": r5(p), "rot": r6(q)})
    return keys + [{"t": end}]


def hand_key(t, frame, pos, rot, fingers=None, elbow=None):
    k = {"t": round(float(t), 4), "in": frame, "pos": r5(pos), "rot": r6(rot)}
    if fingers is not None:
        k["fingers"] = fingers
    if elbow is not None:
        k["elbow"] = r5(elbow)
    return k


def fov_track(w, t0, t1, end, ratio):
    return [{"t": 0.0, "scale": 1.0}] + [{"t": round(float(t), 4), "scale": round(1 + (ratio - 1) * w(t), 5)} for t in times(t0, t1)] + [{"t": end, "scale": 1.0}]


def head_track(points, end):
    """points [(t, [pitch, yaw, roll] degrees)] -> head keys on a smootherstep between them (Unity Euler as the file reads it)."""
    keys = [{"t": 0.0}]
    for (ta, a), (tb, b) in zip(points, points[1:]):
        for t in times(ta, tb, 1 / 30)[:-1]:
            if t <= 0:
                continue
            s = seg(t, ta, tb)
            keys.append({"t": round(float(t), 4), "rot": [round(x + (y - x) * s, 3) for x, y in zip(a, b)]})
    keys.append({"t": round(points[-1][0], 4), "rot": points[-1][1]}) if points[-1][0] < end else None
    keys.append({"t": end})
    out = []
    for k in keys:   # strictly rising
        if out and k["t"] <= out[-1]["t"]:
            continue
        out.append(k)
    return out


def entry_weight(t, G):
    return seg(t, *G["in"]) - seg(t, *G["out"])


CHAN_IN = {"z": [0.0, 0.65], "xy": [0.15, 1.0], "turn": [0.1, 0.95]}
CHAN_OUT = {"xy": [0.0, 0.8], "turn": [0.05, 0.9], "z": [0.35, 1.0]}


def channels(t, G):
    """How far each channel (depth z, across xy, turn) is from the hold toward the look: depth goes out first and comes back
    last, so the head of the hammer backs away from the eye before it swings across."""
    (a, b), (c, d) = G["in"], G["out"]
    if t <= a or t >= d:
        return 0.0, 0.0, 0.0
    if b <= t <= c:
        return 1.0, 1.0, 1.0
    if t < b:
        u = (t - a) / (b - a)
        r = lambda k: im.ramp(u, *CHAN_IN[k])
        return r("z"), r("xy"), r("turn")
    u = (t - c) / (d - c)
    r = lambda k: 1 - im.ramp(u, *CHAN_OUT[k])
    return r("z"), r("xy"), r("turn")


def enter(hold, target, t, G, pivot):
    """The gun from the hold to `target` (a pose) by channel through the entry and back through the exit."""
    wz, wxy, wr = channels(t, G)
    if wz >= 1 and wxy >= 1 and wr >= 1:
        return target
    (Oa, Ra), (Ob, Rb) = hold, target
    pa, pb = Oa + qrot(Ra, pivot), Ob + qrot(Rb, pivot)
    R = qpart(Ra, Rb, wr)
    p = pa + (pb - pa) * np.array([wxy, wxy, wz])
    return p - qrot(R, pivot), R


def depth_weight(t, G):
    return channels(t, G)[0]


# ---------------------------------------------------------------- motions

def motion_spin(gun, P):
    """Rolls the hammer about its shaft twice in the loosened right hand, upright before the eye, then closes on it."""
    G, END = P["gunTimes"], P["end"]
    hold = gun.hold
    ring = v([0, gun.grip_in[1], 0])                   # the shaft point inside the right fist
    show = roll_shaft(frame_pose(ring, P["show"]["at"], P["show"]["shaft"], P["show"]["face"]), P["show"].get("roll", 0.0))
    S = P["spin"]

    def roll_angle(t):
        a = -S["wind"] * math.sin(math.pi * min(1, max(0, (t - S["wind_t"][0]) / (S["wind_t"][1] - S["wind_t"][0])))) ** 2 \
            if S["wind_t"][0] < t < S["wind_t"][1] else 0.0
        # the turns: speeds up from the wind-up, slows to the regrip, a little past it and back (the hand checks it)
        u = (t - S["t"][0]) / (S["t"][1] - S["t"][0])
        if u > 0:
            a += S["turns"] * 360 * smootherstep(u) if u < 1 else S["turns"] * 360
        a += S["over"] * spring(t - S["t"][1], 1.0, S.get("freq", 4.0), 0.6)
        return a

    def lift(t):
        return v(S["lift"]) * (seg(t, S["wind_t"][0], S["t"][0] + 0.2) - seg(t, S["t"][1] - 0.3, S["t"][1] + 0.15))

    sway = P["sway"]

    def pose(t):
        w = entry_weight(t, G)
        wr = seg(t, G["in"][0], G["in"][1] - P["turnLead"]) - seg(t, G["out"][0] + P["turnLead"], G["out"][1])
        drift = v(sway["amp"]) * math.sin(2 * math.pi * (t - G["in"][1]) / sway["period"]) * (seg(t, G["in"][1], G["in"][1] + 0.4) - seg(t, G["out"][0] - 0.3, G["out"][0]))
        base = shift(show, lift(t) + drift)
        p = enter(hold, base, t, G, v(P.get("pivot", [0, 0.3, 0])))
        return roll_shaft(p, roll_angle(t) * (1 if G["in"][1] <= t <= G["out"][0] else 0))

    clip = {"gear": [gun.gear], "interpolation": "linear"}
    clip["gun"] = track_gun(gun, pose, G["in"][0], G["out"][1], END)
    # the right hand: on the gun until the wind-up, then in the view (the shaft rolls in it), on the gun again after the check
    loose = scale_fingers(GRIP_FINGERS, S["loosen"], thumb=S["thumb"])
    h0, h1 = S["wind_t"][0] - S["ease"], S["t"][1] + S["settle"]
    grip = [{"t": 0.0}]
    for t in times(G["in"][0], G["out"][1]):
        f = fingers_w(loose, seg(t, h0, S["wind_t"][0]) - seg(t, S["t"][1], h1))
        if S["wind_t"][0] - 1e-6 <= t <= S["t"][1] + 0.05 and False:
            pass
        if h0 < t < h1:
            O, R = pose(t)
            # the fist stays where it was on the unrolled hammer: the shaft turns inside it
            Ou, Ru = unrolled_pose = (O, qmul(R, axis([0, 1, 0], -roll_angle(t))))
            wp, wq = gun.grip_view(Ou, Ru)
            grip.append(hand_key(t, "view", wp, wq, f))
        else:
            grip.append(hand_key(t, "gun", [0, 0, 0], GRIP_Q, f if h0 - 0.2 < t < h1 + 0.2 else None))
    grip.append({"t": END})
    clip["grip"] = grip
    clip["itemFovScale"] = fov_track(lambda t: depth_weight(t, G), G["in"][0], G["out"][1], END, P["viewRatio"])
    im.put_head(clip, head_track(P["head"], END))
    clip["cues"] = [{"t": S["t"][0], "cue": "turn"}, {"t": S["t"][1], "cue": "twirl-catch"}]
    return clip


def free_hand(f0, t0, f1, t1, mid_shift, fingers, step=STEP):
    """View keys of a hand on its own path from where f0 has it at t0 to where f1 has it at t1 (f: t -> (wrist, palm)), leaving and
    arriving with their speeds, through the middle point moved by mid_shift; the turn the short way; fingers(t) per key."""
    (p0, q0), (p1, q1) = f0(t0), f1(t1)
    vel = lambda f, t: (f(t + 1e-3)[0] - f(t - 1e-3)[0]) / 2e-3
    tm = (t0 + t1) / 2
    pos = im.Spline([(t0, p0, vel(f0, t0)), (tm, (p0 + p1) / 2 + v(mid_shift), None), (t1, p1, vel(f1, t1))])
    turn = im.TurnSpline([(t0, q0), (t1, q1)])
    return [hand_key(t, "view", pos.at(t), turn.at(t), fingers(t)) for t in times(t0, t1, step)[1:-1]]


OPEN = {"thumb": [0.0, 0.08, 0.1], "index": [0.08, 0.1, 0.08], "middle": [0.1, 0.12, 0.1], "ring": [0.12, 0.14, 0.1],
        "little": [0.14, 0.16, 0.12], "spread": 0.55, "oppose": 0.1, "splay": [0.2, 0.0, -0.15, -0.3]}


def motion_toss(gun, P):
    """Pops the hammer straight up out of the right hand, the fingers rubbing the shaft so it spins about its own shaft as it
    rises and falls; the hand, already back under it, meets the shaft as it comes down and gives with the weight; the fingers
    close and stop the spin (a little past, back)."""
    G, END, T = P["gunTimes"], P["end"], P["toss"]
    hold = gun.hold
    com = v([0, P["com"], 0])
    ready = roll_shaft(frame_pose(com, P["ready"]["at"], P["ready"]["shaft"], P["ready"]["face"]), P["ready"].get("roll", 0.0))
    c_ready = v(P["ready"]["at"])
    td0, td1, ta, tr, tc, tb, tback = T["t"]
    total = T["turns"] * 360.0
    w_spin = total / ((tr - ta) / 2 + (tc - tr) + (tb - tc) / 2)

    def theta(t):
        """The spin about the shaft: speeds up while the fingers rub it (ta..tr), even in the air, slowed by the closing
        fingers (tc..tb), a little past and back."""
        if t <= ta:
            return 0.0
        if t <= tr:
            return w_spin * (t - ta) ** 2 / (2 * (tr - ta))
        a = w_spin * (tr - ta) / 2
        if t <= tc:
            return a + w_spin * (t - tr)
        a += w_spin * (tc - tr)
        if t <= tb:
            u = t - tc
            return a + w_spin * u - w_spin * u * u / (2 * (tb - tc))
        return total + math.copysign(T["over"], total) * spring(t - tb, 1.0, 5.0, 0.6)

    g = v([0, -9.81, 0])
    c_rel, c_catch = c_ready + v(T["release"]), c_ready + v(T["catch"])
    ft = tc - tr
    v_rel = (c_catch - c_rel - 0.5 * g * ft * ft) / ft
    v_catch = v_rel + g * ft
    up = im.Spline([(td0, c_ready, "stop"), (td1, c_ready + v(T["dip"]), "stop"), (tr, c_rel, v_rel)])
    down = im.Spline([(tc, c_catch, v_catch), (tc + T["sink_t"], c_catch + v(T["sink"]), "stop"), (tback, c_ready, "stop")])

    def centre(t):
        if t <= tr:
            return up.at(t)
        if t <= tc:
            return c_rel + v_rel * (t - tr) + 0.5 * g * (t - tr) ** 2
        return down.at(t)

    def core(t, th=None):
        R = qmul(ready[1], axis([0, 1, 0], theta(t) if th is None else th))   # about its own shaft
        return centre(t) - qrot(R, com), R

    def pose(t, th=None):
        if entry_weight(t, G) >= 1:
            return core(t, th)
        return enter(hold, core(t, th), t, G, v(P.get("pivot", [0, 0.3, 0])))

    rub = T["rub"]

    def hand_roll(t):
        """How far the hand turns with the shaft: the rub (ta..tr), then back to none by the catch."""
        return rub * seg(t, ta, tr) if t <= tr else 0.0

    on = lambda t: gun.grip_view(*pose(t, hand_roll(t)))
    opening = lambda t: seg(t, tr - 0.03, tr + 0.08) - seg(t, tc - 0.08, tc + 0.02)
    loose = scale_fingers(GRIP_FINGERS, 0.7)

    def fing(t):
        if ta - 0.05 < t <= tr - 0.03:
            return fingers_w(loose, seg(t, ta - 0.05, ta + 0.05))
        if tc + 0.02 <= t < tb + 0.1:
            return fingers_w(loose, 1 - seg(t, tb - 0.02, tb + 0.1))
        return fingers_w(OPEN, opening(t))

    clip = {"gear": [gun.gear], "interpolation": "linear"}
    clip["gun"] = track_gun(gun, pose, G["in"][0], G["out"][1], END)
    grip = [{"t": 0.0}]
    for t in times(G["in"][0], ta - 0.05):
        grip.append(hand_key(t, "gun", [0, 0, 0], GRIP_Q, fing(t) if t > ta - 0.3 else None))
    for t in times(ta - 0.05 + STEP, tr):
        grip.append(hand_key(t, "view", *on(t), fing(t)))
    flight = free_hand(on, tr, on, tc, T["handMid"], fing)
    for k in flight:   # the empty hand waits with the wrist straighter (a turn about the palm's normal, none at either end)
        k["rot"] = r6(qmul(v(k["rot"]), axis([0, 1, 0], T.get("flightDev", 0.0) * math.sin(math.pi * (k["t"] - tr) / (tc - tr)))))
    grip += flight
    for t in times(tc, tb):
        grip.append(hand_key(t, "view", *on(t), fing(t)))
    for t in times(tb + 0.1, G["out"][1]):
        grip.append(hand_key(t, "gun", [0, 0, 0], GRIP_Q, fing(t) if t < tb + 0.35 else None))
    grip.append({"t": END})
    clip["grip"] = grip
    clip["itemFovScale"] = fov_track(lambda t: depth_weight(t, G), G["in"][0], G["out"][1], END, P["viewRatio"])
    im.put_head(clip, head_track(P["head"], END))
    clip["cues"] = [{"t": tr, "cue": "toss"}, {"t": tc, "cue": "catch"}]
    return clip


def slide_off(gun, ys, t, loosen_k=0.7):
    """The left hand bound on the shaft at height ys(t) (gun space), loosened while it slides (fingers by speed)."""
    p, q = gun.off_on_shaft(ys(t))
    speed = abs(ys(t + 0.02) - ys(t - 0.02)) / 0.04
    return p, q, speed


def bound_grip(G, END, elbow=None):
    """The right hand kept on the gun where the game holds it (an unkeyed melee hand would stay with the shoulder); the elbow
    goal (view) eased in with the entry."""
    return [{"t": 0.0}] + [hand_key(t, "gun", [0, 0, 0], GRIP_Q, None, None if elbow is None else elbow(t))
                           for t in times(G["in"][0], G["out"][1], 1 / 20)] + [{"t": END}]


def regrip_right(gun, pose, G, END, new, t_in, t_out, elbow=None, open_k=0.55, lift=0.012):
    """The right hand moves its grip on the shaft from the game's to `new` (pos from the grip point, rot; gun frame) while the
    left hand holds the hammer: over t_in it loosens, slides and rolls round the shaft (the wrist on a helix about the shaft
    line, eased off it by `lift` at mid way) and closes again; over t_out it goes back. The two moves are view keys so the hold
    between them is a grip segment of its own. elbow(t): view elbow goal or None."""
    A = (v([0, 0, 0]), GRIP_Q)
    B = (v(new[0]), v(new[1]))
    if len(new) > 2 and new[2]:   # rolled about the shaft line by new[2] degrees (gun y through x = z = 0)
        Ry = axis([0, 1, 0], new[2])
        B = (qrot(Ry, gun.grip_in + B[0]) - gun.grip_in, qmul(Ry, B[1]))
    if len(new) > 3 and new[3]:   # turned by new[3] degrees about the palm's normal through where the shaft lies in the palm
        c = v([-0.10, 0.03, -0.01])
        q2 = qmul(B[1], axis([0, 1, 0], new[3]))
        B = (B[0] + qrot(B[1], c) - qrot(q2, c), q2)

    def cyl(p):
        w = gun.grip_in + p
        return math.hypot(w[0], w[2]), math.atan2(w[2], w[0]), w[1]

    ca, cb = cyl(A[0]), cyl(B[0])
    da = (cb[1] - ca[1] + math.pi) % (2 * math.pi) - math.pi

    def mid(s):
        r = ca[0] + (cb[0] - ca[0]) * s + lift * math.sin(math.pi * s)
        a = ca[1] + da * s
        w = v([r * math.cos(a), ca[2] + (cb[2] - ca[2]) * s, r * math.sin(a)])
        return w - gun.grip_in, qpart(A[1], B[1], s)

    loose = scale_fingers(GRIP_FINGERS, open_k)

    def key(t, frame, g, f):
        e = None if elbow is None else elbow(t)
        if frame == "view":
            O, R = pose(t)
            w = O + qrot(R, gun.grip_in) + qrot(R, g[0])
            return hand_key(t, "view", w, qmul(R, g[1]), f, e)
        return hand_key(t, "gun", g[0], g[1], f, e)

    def bump(t, a, b):
        return fingers_w(loose, math.sin(math.pi * min(1.0, max(0.0, (t - a) / (b - a)))))

    keys = [{"t": 0.0}]
    for t in times(G["in"][0], G["out"][1]):
        if t < t_in[0]:
            keys.append(key(t, "gun", A, None))
        elif t <= t_in[1]:
            keys.append(key(t, "view", mid(seg(t, *t_in)), bump(t, *t_in)))
        elif t < t_out[0]:
            keys.append(key(t, "gun", B, None))
        elif t <= t_out[1]:
            keys.append(key(t, "view", mid(1 - seg(t, *t_out)), bump(t, *t_out)))
        else:
            keys.append(key(t, "gun", A, None))
    return keys + [{"t": END}]


def elbow_path(gun, G, goal, side="grip"):
    """An elbow goal moving from the game's (read back) to `goal` with the entry and back with the exit."""
    if goal is None:
        return None
    e0 = gun.grip_elbow if side == "grip" else gun.off_elbow
    return lambda t: e0 + (v(goal) - e0) * entry_weight(t, G)


def regrip_off(gun, pose, G, END, grip, on, off, mid, elbow=None):
    """The left hand leaves the game's grip near the pommel at on[0], travels on its own (fingers open) and takes `grip` (pos, rot
    in the gun frame) at on[1]; leaves it at off[0] and is back on the game's grip at off[1]."""
    at = lambda g: (lambda t: (lambda O, R: (O + qrot(R, gun.grip_in) + qrot(R, g[0]), qmul(R, g[1])))(*pose(t)))
    home = (OFF_P, OFF_Q)
    f_home, f_grip = at(home), at(grip)
    opening = lambda t: seg(t, on[0] - 0.02, on[0] + 0.1) - seg(t, on[1] - 0.1, on[1] + 0.02) + seg(t, off[0] - 0.02, off[0] + 0.1) - seg(t, off[1] - 0.1, off[1] + 0.02)
    fing = lambda t: fingers_w(OPEN, opening(t))
    el = (lambda t: None) if elbow is None else (lambda t: v(elbow))
    keys = [{"t": 0.0}]
    for t in times(G["in"][0], on[0], 1 / 30):
        keys.append(hand_key(t, "gun", *home, fing(t) if t > on[0] - 0.15 else None))
    keys[-1] = hand_key(on[0], "gun", *home, fing(on[0]))
    keys += [dict(k, elbow=r5(elbow)) if elbow is not None else k for k in free_hand(f_home, on[0], f_grip, on[1], mid, fing)]
    for t in times(on[1], off[0]):
        keys.append(hand_key(t, "gun", *grip, fing(t) if (t < on[1] + 0.15 or t > off[0] - 0.15) else None, el(t)))
    keys += [dict(k, elbow=r5(elbow)) if elbow is not None else k for k in free_hand(f_grip, off[0], f_home, off[1], mid, fing)]
    for t in times(off[1], G["out"][1], 1 / 30):
        keys.append(hand_key(t, "gun", *home, fing(t) if t < off[1] + 0.15 else None))
    keys.append({"t": END})
    out = []
    for k in keys:
        if out and k["t"] <= out[-1]["t"] + 1e-6:
            continue
        out.append(k)
    return out


def motion_check(gun, P):
    """Brings the hammer up across the view in both hands, the left hand sliding up the shaft under the head: the hammer in profile,
    head up on the left; rolls it toward the eye to show the top face and the striking face, then the other way, and back."""
    G, END, C = P["gunTimes"], P["end"], P["check"]
    hold = gun.hold
    ring = v([0, gun.grip_in[1], 0])
    show = roll_shaft(frame_pose(ring, P["show"]["at"], P["show"]["shaft"], P["show"]["face"]), P["show"].get("roll", 0.0))
    sway = P["sway"]

    def look(t):
        # rolls about the shaft and small turns about the view, each a smootherstep between its keys
        roll = 0.0
        p = show
        for a, b, deg in C["rolls"]:
            roll += deg * seg(t, a, b)
        p = roll_shaft(p, roll)
        for a, b, ax, deg in C["turns"]:
            p = turn_about(p, ring, ax, deg * seg(t, a, b))
        for a, b, d in C["moves"]:
            p = shift(p, v(d) * seg(t, a, b))
        drift = v(sway["amp"]) * math.sin(2 * math.pi * (t - G["in"][1]) / sway["period"]) * (seg(t, G["in"][1], G["in"][1] + 0.4) - seg(t, G["out"][0] - 0.3, G["out"][0]))
        return shift(p, drift)

    def pose(t):
        w = entry_weight(t, G)
        wr = seg(t, G["in"][0], G["in"][1] - P["turnLead"]) - seg(t, G["out"][0] + P["turnLead"], G["out"][1])
        return enter(hold, look(t), t, G, v(P.get("pivot", [0, 0.1, 0])))

    clip = {"gear": [gun.gear], "interpolation": "linear"}
    clip["gun"] = track_gun(gun, pose, G["in"][0], G["out"][1], END)
    if C.get("offOn"):
        clip["off"] = regrip_off(gun, pose, G, END, gun.off_on_shaft(C["offY"], C["offRoll"]), C["offOn"], C["offOff"], C["offMid"], C.get("offElbow"))
    else:   # the left hand stays on the game's grip, turned a little about the shaft as the hammer comes up
        el = elbow_path(gun, G, C.get("offElbow"), "off")
        loose = scale_fingers(OFF_FINGERS, 0.5)

        def turning(t):   # the hand eases its hold while it turns round the shaft: lifted off it a little, fingers looser
            w = entry_weight(t, G)
            b = 4 * w * (1 - w)
            p, q = gun.off_on_shaft(C["offY"], C["offRoll"] * w)
            r = gun.grip_in + p
            p = p + v([r[0], 0, r[2]]) / math.hypot(r[0], r[2]) * C.get("offLift", 0.0) * b
            return p, q, (fingers_w(loose, b) if b > 0.02 else None)
        clip["off"] = [{"t": 0.0}] + [hand_key(t, "gun", *turning(t), None if el is None else el(t))
                                      for t in times(G["in"][0], G["out"][1], 1 / 30)] + [{"t": END}]
    if C.get("gripNew"):
        ew = lambda t: seg(t, *C["gripIn"]) - seg(t, *C["gripOut"])   # the elbow goes over with the regrip, not with the gun
        el = lambda t: gun.grip_elbow + (v(P["gripElbow"]) - gun.grip_elbow) * ew(t)
        clip["grip"] = regrip_right(gun, pose, G, END, C["gripNew"], C["gripIn"], C["gripOut"], el, lift=C.get("gripLift", 0.012))
    else:
        clip["grip"] = bound_grip(G, END, elbow_path(gun, G, P.get("gripElbow")))
    clip["itemFovScale"] = fov_track(lambda t: depth_weight(t, G), G["in"][0], G["out"][1], END, P["viewRatio"])
    im.put_head(clip, head_track(P["head"], END))
    clip["cues"] = [{"t": C["rolls"][0][0], "cue": "turn"}, {"t": C["rolls"][1][0], "cue": "turn"}, {"t": C["rolls"][-1][1], "cue": "settle"}]
    return clip


GRASP = {"thumb": [0.15, 0.25, 0.25], "index": [0.35, 0.4, 0.3], "middle": [0.4, 0.45, 0.3], "ring": [0.42, 0.47, 0.32],
         "little": [0.45, 0.5, 0.35], "spread": 0.35, "oppose": 0.3, "splay": [0.05, 0.0, -0.05, -0.1]}
CUP = {"thumb": [0.05, 0.12, 0.15], "index": [0.18, 0.2, 0.12], "middle": [0.2, 0.22, 0.12], "ring": [0.22, 0.24, 0.14],
       "little": [0.25, 0.26, 0.15], "spread": 0.45, "oppose": 0.15, "splay": [0.05, 0.0, -0.05, -0.1]}
PALM_IN_HAND = v([-0.07, -0.022, 0.0])   # the middle of the left palm's skin from the wrist, in its palm frame


def palm_turn(normal_up, ahead):
    """A left palm frame whose palm faces along `normal_up` and whose fingers point near `ahead` (view)."""
    n = unit(normal_up)
    a = unit(np.asarray(ahead, float) - n * np.dot(ahead, n))
    x, y = -a, -n
    return m2q(np.column_stack([x, y, np.cross(x, y)]))


def motion_tap(gun, P):
    """Slaps the top of the handle down into the open left palm, twice: lifted by the right wrist and let fall, the palm giving
    under the weight each time; rests it there a moment and takes the hand away."""
    G, END, T = P["gunTimes"], P["end"], P["tap"]
    hold = gun.hold
    ring = v([0, gun.grip_in[1], 0])
    hb = gun.box["handle"]
    if T.get("contact") == "head":   # the head's striking face (+z, toward the palm) lands flat in the palm
        face = v([0, gun.head_c[1], gun.head_max[2] + T.get("gap", 0.0)])
    else:
        face = v([0, T["contactY"], (hb[1][2] - hb[0][2]) / 2])  # the shaft's underside where it lands in the palm
    palm0 = v(T["palm"])
    if T.get("contact") == "head":   # the palm lies flat on the face: its normal is the face's (-z of the hammer at rest)
        rest = frame_pose(face, palm0, T["shaft"], -unit(T["palmUp"]))
        n_up = -qrot(rest[1], v([0, 0, 1]))
    else:
        rest = roll_shaft(frame_pose(face, palm0, T["shaft"], -unit(T["palmUp"])), T.get("roll", 0.0))   # rolling about the shaft keeps it on the palm
        n_up = unit(T["palmUp"])
    PQ = palm_turn(n_up, T["fingers"])
    lift_axis = np.cross(unit(T["shaft"]), n_up)   # turning about it lifts the head off the palm

    def phi(t):
        a = 0.0
        for t0, t1, deg, kind in T["phi"]:
            u = min(1.0, max(0.0, (t - t0) / (t1 - t0)))
            s = u * u if kind == "fall" else smootherstep(u)   # a fall speeds up to the impact
            a += deg * s
        return a

    if T.get("contact") != "head":
        n_up = v([0, 1, 0])   # (the old shaft landing gives straight down)

    def sink(t):
        """The palm under the hammer: it comes up a little to meet each landing (meet), gives under the weight and comes back."""
        d = 0.0
        for ti, amp in T["impacts"]:
            d += amp * spring(t - ti, 1.0, T.get("freq", 5.0), T.get("damp", 0.5)) if t > ti else 0.0
            d -= T.get("meet", 0.0) * (seg(t, ti - 0.3, ti - 0.02) - seg(t, ti + 0.15, ti + 0.55))
        return -n_up * d

    def look(t):
        p = turn_about(rest, ring, lift_axis, phi(t))
        return shift(p, sink(t))

    def pose(t):
        return enter(hold, look(t), t, G, v(P.get("pivot", [0, 0.2, 0])))

    clip = {"gear": [gun.gear], "interpolation": "linear"}
    clip["gun"] = track_gun(gun, pose, G["in"][0], G["out"][1], END)
    if T.get("gripNew"):
        ew = lambda t: seg(t, *T["gripIn"]) - seg(t, *T["gripOut"])   # the elbow goes over with the regrip
        el = lambda t: gun.grip_elbow + (v(P["gripElbow"]) - gun.grip_elbow) * ew(t)
        clip["grip"] = regrip_right(gun, pose, G, END, T["gripNew"], T["gripIn"], T["gripOut"], el)
    else:
        clip["grip"] = bound_grip(G, END, elbow_path(gun, G, P.get("gripElbow")))
    # the left hand: off the pommel, up under the head, palm up; it gives with each landing
    on, off = T["offOn"], T["offOff"]
    at_home = lambda t: (lambda O, R: (O + qrot(R, gun.grip_in) + qrot(R, OFF_P), qmul(R, OFF_Q)))(*pose(t))
    wrist0 = palm0 - qrot(PQ, v(T.get("palmIn", PALM_IN_HAND)))   # (nearer the finger roots keeps the thumb's root off the shaft)
    at_palm = lambda t: (wrist0 + sink(t), PQ)
    cupping = lambda t: seg(t, on[0], on[0] + 0.15) - seg(t, off[1] - 0.15, off[1])
    def fing(t):   # cupped while it waits, closing round the head as it lands and easing again
        g = sum(seg(t, ti - 0.06, ti + 0.04) - seg(t, ti + 0.25, ti + 0.5) for ti, _ in T["impacts"][:-1])
        g += seg(t, T["impacts"][-1][0] - 0.06, T["impacts"][-1][0] + 0.04) - seg(t, off[0] - 0.1, off[0] + 0.1)
        cup = {**CUP, **T.get("cup", {})}   # (the waiting palm's shape: the thumb laid aside lets the shaft land in the palm)
        return fingers_w(im.blend_fingers(cup, GRASP, min(1.0, g) * T.get("grasp", 0.0)), cupping(t))
    el = T.get("offElbow")
    keys = [{"t": 0.0}]
    for t in times(G["in"][0], on[0], 1 / 30):
        keys.append(hand_key(t, "gun", OFF_P, OFF_Q))
    keys[-1] = hand_key(on[0], "gun", OFF_P, OFF_Q, fing(on[0]))
    # (the elbow goal goes over with the hand: from the game's to the palm's and back)
    ease_el = lambda ks, a, b, e0, e1: [dict(k, elbow=r5(v(e0) + (v(e1) - v(e0)) * seg(k["t"], a, b))) for k in ks] if el is not None else ks
    if T.get("avoid"):   # round the shaft and pommel on the way up (im.carry pushes the path out of the boxes)
        gunfile = next(guns().glob(f"gun-{gun.gear}-*.json"))
        avoid = im.gun_boxes(gunfile, lambda t: gun.key(*pose(t)), gun.grip_in)
        def clear(t):   # off the shaft first: out from the shaft line through the hand on the pommel grip
            O, R = pose(t)
            ax_ = qrot(R, v([0, 1, 0]))
            p = at_home(t)[0]
            o = p - (O + ax_ * float((p - O) @ ax_))
            return o / np.linalg.norm(o) * T.get("offClear", 0.0)

        way = im.carry(at_home, on[0], at_palm, on[1], v(T["offMid"]) + clear(on[0]), gun.off_elbow, el, fing(on[0]), fing(on[1]), avoid=avoid)
        for k in way:   # the wrist straighter on the way (bends about the palm's thumb axis and normal, none at either end)
            b = math.sin(math.pi * (k["t"] - on[0]) / (on[1] - on[0]))
            k["rot"] = r6(qmul(qmul(v(k["rot"]), axis([0, 0, 1], T.get("offFlex", 0.0) * b)), axis([0, 1, 0], T.get("offDev", 0.0) * b)))
        keys += way
    else:
        keys += ease_el(free_hand(at_home, on[0], at_palm, on[1], T["offMid"], fing), on[0], on[1], gun.off_elbow, el)
    for t in times(on[1], off[0]):
        keys.append(hand_key(t, "view", *at_palm(t), fing(t), el))
    if T.get("avoid"):
        way = im.carry(at_palm, off[0], at_home, off[1], v(T.get("offMidBack", T["offMid"])) + clear(off[1]), el, gun.off_elbow, fing(off[0]), fing(off[1]), avoid=avoid)
        for k in way:
            b = math.sin(math.pi * (k["t"] - off[0]) / (off[1] - off[0]))
            k["rot"] = r6(qmul(qmul(v(k["rot"]), axis([0, 0, 1], T.get("offFlex", 0.0) * b)), axis([0, 1, 0], T.get("offDev", 0.0) * b)))
        keys += way
    else:
        keys += ease_el(free_hand(at_palm, off[0], at_home, off[1], T.get("offMidBack", T["offMid"]), fing), off[0], off[1], el, gun.off_elbow)
    for t in times(off[1], G["out"][1], 1 / 30):
        keys.append(hand_key(t, "gun", OFF_P, OFF_Q, fing(t) if t < off[1] + 0.1 else None))
    keys.append({"t": END})
    clip["off"] = [k for i, k in enumerate(keys) if i == 0 or k["t"] > keys[i - 1]["t"] + 1e-6]
    clip["itemFovScale"] = fov_track(lambda t: depth_weight(t, G), G["in"][0], G["out"][1], END, P["viewRatio"])
    im.put_head(clip, head_track(P["head"], END))
    clip["cues"] = [{"t": ti, "cue": "mag-slap"} for ti, _ in T["impacts"]]
    return clip


def motion_twirl(gun, P):
    """Twirls the hammer twice round the right fist like a propeller, the forearm rolling with it and the shaft running through the
    loosened fingers for the rest of each turn; the head speeds up through the fall and slows over the top, and the fist checks it
    upright at the end."""
    G, END, W = P["gunTimes"], P["end"], P["twirl"]
    hold = gun.hold
    ring = v([0, gun.grip_in[1], 0])
    show = roll_shaft(frame_pose(ring, P["show"]["at"], P["show"]["shaft"], P["show"]["face"]), P["show"].get("roll", 0.0))
    ax = unit(W["axis"])
    t0, t1 = W["t"]
    total = W["turns"] * 360.0

    def theta(t):
        a = -math.copysign(W["wind"], total) * math.sin(math.pi * min(1, max(0, (t - W["wind_t"][0]) / (W["wind_t"][1] - W["wind_t"][0])))) ** 2 \
            if W["wind_t"][0] < t < W["wind_t"][1] else 0.0
        u = min(1.0, max(0.0, (t - t0) / (t1 - t0)))
        base = total * smootherstep(u)
        # gravity: faster while the head falls, slower over the top (a small wave on the turn, none at the ends)
        wave = W["gravity"] * math.sin(math.radians(base) + math.radians(W["phase"])) * math.sin(math.pi * u) ** 2
        return a + base + wave + math.copysign(W["over"], total) * spring(t - t1, 1.0, 5.0, 0.6)

    def wrist_roll(t):
        """The forearm rolls with the hammer up to a point; past it the shaft turns in the fingers."""
        return W["roll"] * math.sin(math.radians(theta(t))) * (seg(t, W["wind_t"][0], t0 + 0.15) - seg(t, t1 - 0.1, t1 + 0.2))

    sway = P["sway"]

    def look(t):
        drift = v(sway["amp"]) * math.sin(2 * math.pi * (t - G["in"][1]) / sway["period"]) * (seg(t, G["in"][1], G["in"][1] + 0.4) - seg(t, G["out"][0] - 0.3, G["out"][0]))
        return shift(turn_about(show, ring, ax, theta(t)), drift + v(W["lift"]) * (seg(t, W["wind_t"][0], t0 + 0.3) - seg(t, t1 - 0.2, t1 + 0.3)))

    def pose(t):
        return enter(hold, look(t), t, G, v(P.get("pivot", [0, 0.3, 0])))

    clip = {"gear": [gun.gear], "interpolation": "linear"}
    clip["gun"] = track_gun(gun, pose, G["in"][0], G["out"][1], END)
    loose = scale_fingers(GRIP_FINGERS, W["loosen"], thumb=W["thumb"])
    h0, h1 = W["wind_t"][0] - W["ease"], t1 + W["settle"]
    el = elbow_path(gun, G, P.get("gripElbow"))
    grip = [{"t": 0.0}]
    for t in times(G["in"][0], G["out"][1]):
        f = fingers_w(loose, seg(t, h0, W["wind_t"][0]) - seg(t, t1, h1))
        e = None if el is None else el(t)
        if h0 < t < h1:
            O, R = pose(t)
            # the fist: where it is on the unturned hammer, rolled with the forearm by wrist_roll
            Ou, Ru = turn_about((O, R), ring, ax, wrist_roll(t) - theta(t))
            wp, wq = gun.grip_view(Ou, Ru)
            grip.append(hand_key(t, "view", wp, wq, f, e))
        else:
            grip.append(hand_key(t, "gun", [0, 0, 0], GRIP_Q, f if h0 - 0.2 < t < h1 + 0.2 else None, e))
    grip.append({"t": END})
    clip["grip"] = grip
    clip["itemFovScale"] = fov_track(lambda t: depth_weight(t, G), G["in"][0], G["out"][1], END, P["viewRatio"])
    im.put_head(clip, head_track(P["head"], END))
    clip["cues"] = [{"t": t0 + 0.1, "cue": "toss"}, {"t": (t0 + t1) / 2, "cue": "toss"}, {"t": t1, "cue": "twirl-catch"}]
    return clip


MOTIONS = {"spin": motion_spin, "toss": motion_toss, "check": motion_check, "tap": motion_tap, "twirl": motion_twirl}


def add_elbows(clip, gun, P):
    """Every posed right-hand key that names no elbow bends toward P["gripElbow"] (eased in with the entry) when given."""
    el = elbow_path(gun, P["gunTimes"], P.get("gripElbow"))
    if el is None:
        return
    for k in clip.get("grip", []):
        if "pos" in k and "elbow" not in k:
            k["elbow"] = r5(el(k["t"]))


def merged(base, over):
    out = dict(base)
    for k, x in over.items():
        out[k] = merged(out[k], x) if isinstance(x, dict) and isinstance(out.get(k), dict) else x
    return out


def main():
    im.usage(__doc__, 1)
    argv = sys.argv[1:]
    out_dir = OUT
    if "--out" in argv:
        i = argv.index("--out")
        out_dir = Path(argv[i + 1])
        argv = argv[:i] + argv[i + 2:]
    args = argv
    params = json.loads((HERE / "hammer_inspect.json").read_text(encoding="utf-8"))
    names = list(MOTIONS) if args[0] == "all" else [args[0]]
    gears = [int(g) for g in args[1:]] or [9, 26, 27, 28, 57]
    out_dir.mkdir(parents=True, exist_ok=True)
    for n in names:
        for g in gears:
            P = params[n]
            P = merged(P, P.get("per", {}).get(str(g), {}))
            gun = Gun(g)
            clip = MOTIONS[n](gun, P)
            add_elbows(clip, gun, P)
            if P.get("offAway"):   # one-handed: the left hand goes out of the picture and is back on the shaft as the hammer lands
                import offaway
                G, A = P["gunTimes"], P["offAway"]
                on = G["out"][1] - A.get("early", 0.0)   # back on the shaft this early, then it rides the hammer into the hold
                clip, rep = offaway.apply(clip, g, (G["in"][0] - A.get("lead", 0.0), G["in"][0] + A["leave"]), (on - A["back"], on),
                                          OUT / "tmp" / f"{n}-{g}.json", ride=G["out"][1], **A.get("kw", {}))
                print("  off away", rep)
            f = out_dir / f"hammer-{n}-{g}.json"
            f.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
            print("ok", f)


if __name__ == "__main__":
    main()
