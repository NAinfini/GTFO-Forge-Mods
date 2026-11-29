"""Knife (gear 53 Mastaba, 68 Wox) inspect motions, designed in the view and sampled at 60 fps.

    python km.py <params.json> <out dir> [motion ...]

The knife is the "gun" track: its grip point (the knife's origin, where the game's grip hand sits) and turn in the view. While the
grip hand holds it, the hand's pose is the knife's pose times the game's grip (in gun: pos 0, rot gripIn); while it is free (in
the air, spinning) the hand has its own path. Every pose is written in the view at 60 fps."""
import json, math, sys
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import inspect_motion as im
from inspect_motion import qmul, qinv, qrot, axis, qpart, r5, r6, smootherstep, times, spring, unit, m2q, Spline

TOOLS = im.TOOLS
im.usage(__doc__, 2)
P = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
OUT = Path(sys.argv[2])
ONLY = sys.argv[3:]
v = im.vec
STEP = 1 / 60
DRY = []


seg = im.ramp


def turn_of(blade, flat):
    """Knife turn whose blade (gun +y) runs along `blade` and whose flat normal (gun +x) is as near `flat` as that allows."""
    y = unit(v(blade))
    x = unit(v(flat) - y * np.dot(flat, y))
    return m2q(np.column_stack([x, y, np.cross(x, y)]))


def about(q, centre_gun, origin, ax, deg):
    """The knife (origin, turn) turned `deg` about the view axis `ax` through its own point `centre_gun`."""
    c = origin + qrot(q, centre_gun)
    r = axis(ax, deg)
    q2 = qmul(r, q)
    return c - qrot(q2, centre_gun), q2


def mix_f(a, b, s):
    return im.blend_fingers(a, b, s)


class Gear:
    def __init__(self, gid):
        g = P["gears"][gid]
        self.id = gid
        self.HP, self.HQ = v(g["hold"]["pos"]), v(g["hold"]["rot"])
        self.G = v(P["gripIn"])
        self.Gi = qinv(self.G)
        self.pivot = v(g["pivot"])      # the knife's balance (gun frame): it turns about this when free
        self.tip = v(g["tip"])
        self.mid = v(g["handleMid"])
        self.off = v(g.get("meshOffset", [0, 0, 0]))   # the rendered mesh sits this far from the key frame (measured from the render: gun frame)
        self.W = qmul(self.HQ, self.G)  # the grip hand's native turn in the view

    def hand_of(self, kp, kq):
        return kp, qmul(kq, self.G)

    def knife_of(self, hp, hq):
        return hp, qmul(hq, self.Gi)


FG = P["fingers"]["grip"]          # the game's grip
FOPEN = P["fingers"]["open"]        # hand opened, the knife free
FOFF = P["fingers"]["off"]
FP = P["fingers"]["pinch"]
E_NAT = v(P["elbowNative"])
OFF = P["offHand"]
SHOULDER_R = v(P["shoulderRight"])
ARM = P["arm"]                      # upper arm, forearm (m), read from the posed bones


def elbow_for(hp, hq, bias):
    """Elbow goal for a grip hand: back along the hand's knuckle line (the forearm runs on into the hand), plus a bias."""
    knuckle = qrot(hq, [-1.0, 0, 0])
    return hp - knuckle * 0.27 + v(bias)


def knife_pose(gr, spec):
    """A designed knife pose: {"wrist": view point of the grip hand, "blade": dir, "flat": dir}."""
    if "along" in spec:     # designed from the forearm: hand turn from the forearm line and where the palm faces
        w, along = v(spec["wrist"]), v(spec["along"])
        if spec.get("fitArm"):
            # the forearm the arm can actually give at this wrist (upper 0.33 m, forearm 0.29 m from the right shoulder),
            # bent toward the designed line; the wrist bend is then set against that forearm
            e = im.elbow_at(SHOULDER_R, w, ARM[0], ARM[1], w - unit(along) * ARM[1])
            if e is None:
                print(f"knife pose {spec}: wrist out of reach, designed forearm kept")
            else:
                along = w - e
        h = im.palm_for(along, v(spec["face"]), spec.get("flex", 0.0), spec.get("dev", 0.0), "Right")
        return gr.knife_of(w, h)
    q = turn_of(spec["blade"], spec["flat"])
    return v(spec["wrist"]), q


def blend_pose(a, b, s):
    return a[0] + (b[0] - a[0]) * s, qpart(a[1], b[1], s)


# ---- writing

def hand_key(t, p, q, fingers, elbow):
    return {"t": round(float(t), 4), "in": "view", "pos": r5(p), "rot": r6(q), "fingers": fingers, "elbow": r5(elbow)}


def off_track(t_leave, t_away, t_back, t_home, end):
    """The off hand drops out of the view at the start and comes back at the end (the knife is one-handed)."""
    nat = (v(OFF["pos"]), v(OFF["rot"]))
    away = (v(OFF["away"]["pos"]), v(OFF["away"]["rot"]))
    en, ea = v(OFF["elbow"]), v(OFF["away"]["elbow"])
    going = im.carry(lambda t: nat, t_leave, lambda t: away, t_away, [0, 0, 0], en, ea, FOFF, FOFF, settle=(0.1, 0.0))
    hold = [hand_key(t, *away, FOFF, ea) for t in (t_away + 0.1, t_back - 0.1)]
    coming = im.carry(lambda t: away, t_back, lambda t: nat, t_home, [0, 0, 0], ea, en, FOFF, FOFF, settle=(0.0, 0.1))
    a = hand_key(t_away, *away, FOFF, ea)
    b = hand_key(t_back, *away, FOFF, ea)
    return [{"t": 0.0}] + going + [a] + hold + [b] + coming + [{"t": end}]


HEAD = P["head"]


def head_track(gr, knife, fov, ts, end):
    """The head leans a little toward the knife's balance while the knife is up (the item view's widening is the envelope),
    lagging it (a first-order follow): pitch up after it, never a turn to the side (GUIDE §5.2). Starts and ends on the game's
    own view."""
    peak = max(float(fov(t)) for t in ts)
    keys, pitch = [{"t": 0.0, "rot": [0.0, 0.0, 0.0, 1.0]}], 0.0
    for t in ts:
        kp, kq = knife(t)
        c = kp + qrot(kq, gr.pivot)
        env = (float(fov(t)) - 1) / (peak - 1) if peak > 1 else 0.0
        tp = HEAD["gain"] * math.degrees(math.atan2(c[1] - HEAD["level"], c[2])) * env
        a = 1 - math.exp(-STEP / HEAD["lag"])
        pitch = pitch + (tp - pitch) * a
        q = axis([1.0, 0, 0], -pitch)
        if t > 0.05 and t < end - 0.05:
            keys.append({"t": round(float(t), 4), "rot": r6(q)})
    keys = [k for k in keys if k["t"] < ts[-1] - 0.05 or k["t"] == 0.0]
    return keys + [{"t": end, "rot": [0.0, 0.0, 0.0, 1.0]}]


def write(name, gr, end, t0, t1, knife, grip, off, fov, cues, extra=None):
    clip = {"gear": [int(gr.id)], "interpolation": "linear"}
    ts = times(t0, t1, STEP)
    clip["gun"] = [{"t": 0.0}] + [{"t": round(float(t), 4), "in": "view", "pos": r5(knife(t)[0]), "rot": r6(knife(t)[1])} for t in ts] + [{"t": end}]
    clip["grip"] = [{"t": 0.0}] + [hand_key(t, *grip(t)) for t in ts] + [{"t": end}]
    clip["off"] = off
    clip["itemFovScale"] = [{"t": 0.0, "scale": 1.0}] + [{"t": round(float(t), 4), "scale": round(float(fov(t)), 5)} for t in ts] + [{"t": end, "scale": 1.0}]
    clip["cues"] = cues
    im.put_head(clip, head_track(gr, knife, fov, ts, end))
    if extra:
        clip.update(extra)
    path = OUT / f"knife-{name}-{gr.id}.json"
    path.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
    print("ok", path)


# ---- motions

def toss(gr, M):
    """End over end: the hand dips, flicks up and lets go; the knife climbs, turns once about its balance in the plane of its
    flat, falls back into the opening hand, which closes and gives with the catch; a small turn to catch the light, back."""
    e0, e1 = M["entry"]
    x0, x1 = M["exit"]
    end = M["end"]
    rest = knife_pose(gr, M["rest"])
    restH = gr.hand_of(*rest)
    n = unit(qrot(rest[1], [1.0, 0, 0]))
    sign = M["spinSign"]
    dip, td, tf, tr = M["dip"], M["tDip"], M["tFlick"], M["tRelease"]
    h = M["height"]
    g = 9.81
    flight = 2 * math.sqrt(2 * h / g)
    v0 = g * flight / 2
    tc = tr + flight                               # catch
    flickDeg = M["flickDeg"]
    spinDeg = 360.0 - flickDeg
    w = spinDeg / flight                           # deg/s in the air
    lift = M["flickLift"]
    nat = (gr.HP, gr.HQ)

    # hand path (the wrist) relative to rest while it holds the knife before the release
    def pre(t):
        """Before release: settle at rest, dip, flick (speeding up to v0 and w at the release)."""
        p, q = rest
        if t <= td:
            return p, q
        if t <= tf:   # dip down (anticipation), knife tips back a little
            s = seg(t, td, tf)
            return p + np.array([0, -dip * s, 0]), qmul(axis(n, -sign * M["dipDeg"] * s), q)
        # flick: position from -dip to +lift with speed rising to v0 (quadratic in time), the turn speeding up to w
        u = (t - tf) / (tr - tf)
        y = -dip + (lift + dip) * u * u
        ang = -M["dipDeg"] + (flickDeg + M["dipDeg"]) * u * u
        return p + np.array([0, y, 0]), qmul(axis(n, sign * ang), q)

    pr, qr = pre(tr)
    c_rel = qrot(qr, gr.pivot)                     # pivot offset at release
    c0 = pr + c_rel
    vh = (pre(tr)[0] - pre(tr - 1e-3)[0]) / 1e-3   # the hand's speed at the release
    vk = np.array([0, v0, 0]) + np.array([vh[0], 0, vh[2]]) + v(M["throw"])

    def flying(t):
        s = t - tr
        c = c0 + vk * s + np.array([0, -0.5 * g * s * s, 0])
        q = qmul(axis(n, sign * w * s), qr)
        return c - qrot(q, gr.pivot), q

    # catch: the knife's grip point after the turn; the hand meets it a touch high and gives
    kc = flying(tc)
    give, giveDeg = M["give"], M["giveDeg"]

    def after(t):
        s = t - tc
        p, q = kc[0].copy(), kc[1]
        down = spring(s, give, 4.0, 0.6) if s > 0 else 0.0
        turn = spring(s, giveDeg, 4.0, 0.6) if s > 0 else 0.0
        # drift back onto the rest pose after the catch
        b = seg(t, tc, tc + M["backAfter"])
        bp, bq = blend_pose((p, q), rest, b)
        return bp + np.array([0, -down, 0]), qmul(axis(n, sign * turn), bq)

    admire = M["admire"]

    def admired(t):
        p, q = after(t)
        s = seg(t, admire[0], admire[1]) - seg(t, admire[2], admire[3])
        return p, qmul(axis(v(M["admireAxis"]), M["admireDeg"] * s), q) if s else q

    def knife(t):
        if t <= e0:
            return nat
        if t <= e1:
            return blend_pose(nat, rest, seg(t, e0, e1))
        if t <= tr:
            return pre(t)
        if t < tc:
            return flying(t)
        if t <= x0:
            return admired(t)
        return blend_pose(admired(x0), nat, seg(t, x0, x1))

    # free hand during flight: from the release pose it carries on up a little, settles, rises to meet the catch
    hr = gr.hand_of(*pre(tr))
    hc = gr.hand_of(*kc)

    def free_hand(t):
        s = (t - tr) / flight
        p = hr[0] + (hc[0] - hr[0]) * smootherstep(s) + (np.array([0, M["follow"], 0]) + n * M.get("dodge", 0.0)) * math.sin(math.pi * s)  # (drops and steps out of the knife's turning plane, back under it for the catch)
        return p, qpart(hr[1], hc[1], smootherstep(s))

    def grip(t):
        if t < tr or t >= tc:
            hp, hq = gr.hand_of(*knife(t))
            # fingers: the game's grip; open just before the release and close just after the catch
            o = seg(t, tr - 0.03, tr + 0.02) if t < tr else 1 - seg(t, tc - 0.02, tc + 0.06)
            f = mix_f(FG, FOPEN, o) if o > 0 else FG
        else:
            hp, hq = free_hand(t)
            o = min(seg(t, tr - 0.03, tr + 0.02), 1 - seg(t, tc - 0.02, tc + 0.06))
            o *= M.get("relax", 1.0) + (1.0 - M.get("relax", 1.0)) * seg((t - tr) / flight, 0.5, 0.9)   # eases half shut in flight, opens to meet the catch
            f = mix_f(FG, FOPEN, o)
        el = elbow_for(hp, hq, M["elbowBias"])
        # entry/exit: the elbow eases from and to the game's
        a = seg(t, e0, e1) - seg(t, x0, x1)
        return hp, hq, f, E_NAT + (el - E_NAT) * a

    fov = lambda t: 1 + (M["widen"] - 1) * (seg(t, e0, e1) - seg(t, x0, x1))
    cues = [{"t": round(e0 + 0.15, 3), "cue": "turn"}, {"t": round(tr, 3), "cue": "toss"}, {"t": round(tc, 3), "cue": "catch"}]
    off = off_track(0.1, 0.45, x0 + 0.1, x1, end)
    print(f"toss {gr.id}: flight {flight:.3f}s v0 {v0:.2f} m/s spin {w:.0f} deg/s catch {tc:.3f}")
    write("toss", gr, end, 0.1, x1, knife, grip, off, fov, cues)


def twirl(gr, M):
    """Fan twirl, pistol-spin style: the knife turns whole circles about its balance, held at the index finger (the pivot) while
    the thumb flicks it round and the other three fingers ring the handle loosely; the turning plane is tilted off the forearm so
    the blade sweeps past the sleeve; the hand leads (wrist and forearm circle a little, ahead of the knife's turn)."""
    e0, e1 = M["entry"]
    x0, x1 = M["exit"]
    end = M["end"]
    nat = (gr.HP, gr.HQ)
    rest = knife_pose(gr, M["rest"])
    n0 = unit(qrot(rest[1], [1.0, 0, 0]))
    fore = unit(qrot(gr.hand_of(*rest)[1], [-1.0, 0, 0]))
    fz = unit(fore - n0 * np.dot(fore, n0))
    th = math.radians(M["axTilt"])
    n = unit(n0 * math.cos(th) + fz * math.sin(th))      # the turning axis, leaned off the forearm's plane
    if "lat" in M:                                           # finger-spin: the knife flips about the hand's lateral axis, palm side to back side and back
        n = unit(qrot(gr.hand_of(*rest)[1], v(M["lat"])))
    s0, s1 = M["spin"]
    total = 360.0 * M["turns"]
    ru = M["rampUp"]
    us = np.linspace(0, 1, 2001)
    rd = M.get("rampDown", 0.0)
    speed = np.array([min(smootherstep(u / ru), smootherstep((1 - u) / rd) if rd else 1.0) for u in us])   # speeds up, runs, slows to the catch
    ang = np.concatenate([[0], np.cumsum((speed[1:] + speed[:-1]) / 2)])
    ang = ang / ang[-1] * total

    flip = Spline([(ta, [M["flipAmp"] * f], "stop") for ta, f in M["flip"]]) if "flip" in M else None

    def angle(t, lead=0.0):
        t = t + lead
        if flip is not None:
            return float(flip.at(min(max(t, M["flip"][0][0]), M["flip"][-1][0]))[0])
        if t <= s0:
            return 0.0
        if t >= s1:
            # the catch gives a little: the knife rocks a few degrees past and settles
            r = M.get("rebound", 0.0)
            return total + r * math.exp(-(t - s1) / 0.1) * math.sin(2 * math.pi * (t - s1) / 0.3) if r else total
        return float(np.interp((t - s0) / (s1 - s0), us, ang))

    hrest = gr.hand_of(*rest)
    stir = M["stir"]
    right = unit(np.cross(n, [0, 1.0, 0]))
    upv = np.cross(right, n)

    def hand(t):
        p, q = hrest
        pr = M.get("prep", 0.1)
        if s0 - pr < t < s1 + 0.1:
            a = math.radians(angle(t, M["handLead"]))
            env = seg(t, s0 - pr, s0 + 0.15) * (1 - seg(t, s1 - 0.15, s1 + 0.1))
            p = p + stir * env * (math.cos(a) * right + math.sin(a) * upv)
        if t > s1 and M.get("dip"):                      # the hand gives a little as it catches
            p = p + v(M["dip"]) * math.exp(-(t - s1) / 0.12) * math.sin(2 * math.pi * (t - s1) / 0.3)
        return p, q

    def knife(t):
        if t <= e0:
            return nat
        if t <= e1:
            return blend_pose(nat, rest, seg(t, e0, e1))
        if t >= x0:
            return blend_pose(rest, nat, seg(t, x0, x1))
        hp, hq = hand(t)
        kp, kq = gr.knife_of(hp, hq)
        kp = kp + qrot(hq, [M.get("fwd", 0.0), 0, 0])         # the knife held further back in the hand: its butt clears the forearm
        return about(kq, gr.pivot + v([0, M.get("pivShift", 0.0), 0]), kp, n, M["spinSign"] * angle(t))

    def fingers(t):
        env = seg(t, s0 - M["open"], s0 + 0.05) * (1 - seg(t, s1 - 0.05, s1 + M["close"]))
        f = mix_f(FG, FOPEN, M["loose"] * env)             # the three fingers loosen but keep ringing the handle
        if env > 0:
            ph = (M["spinSign"] * angle(t)) % 360.0         # the thumb flicks once a turn, as the handle comes round
            fl = max(0.0, math.sin(math.radians(ph))) ** 2 * env
            th_f = mix_f(FG, FOPEN, M["flick"] * fl)
            f = dict(f); f["thumb"] = th_f["thumb"]
            for k, name in enumerate(("index", "middle", "ring", "little")):       # the fingers let go and take it up again in turn, round the handle
                fk = max(0.0, math.sin(math.radians(ph + 90.0 * (k + 1)))) ** 2 * env
                f[name] = mix_f(FG, FOPEN, min(1.0, M["loose"] * env + M.get("alt", 0.0) * fk))[name]
        return f

    def grip(t):
        if e1 < t < x0:
            hp, hq = hand(t)
        else:
            hp, hq = gr.hand_of(*knife(t))
        el = elbow_for(hp, hq, M["elbowBias"])
        a = seg(t, e0, e1) - seg(t, x0, x1)
        return hp, hq, fingers(t), E_NAT + (el - E_NAT) * a

    fov = lambda t: 1 + (M["widen"] - 1) * (seg(t, e0, e1) - seg(t, x0, x1))
    cues = [{"t": round(e0 + 0.15, 3), "cue": "turn"}, {"t": round(s0 + 0.05, 3), "cue": "toss"}, {"t": round(s1, 3), "cue": "twirl-catch"}]
    off = off_track(0.1, 0.45, x0 + 0.1, x1, end)
    # clearance of the blade from the forearm, for the record
    best = 9.0
    for t in times(s0, s1, STEP * 3):
        hp, hq = hand(t)
        kp, kq = knife(t)
        fa = unit(qrot(hq, [-1.0, 0, 0]))
        for yy in np.linspace(-0.2, 0.31, 20):  # (handle butt included)
            pt = kp + qrot(kq, [0, yy, 0])
            r = pt - hp
            d = np.linalg.norm(r - fa * np.clip(np.dot(r, fa), 0.07, 0.29))
            best = min(best, d)
    print(f"twirl {gr.id}: closest the blade comes to the forearm {best * 100:.1f} cm")
    write("twirl", gr, end, 0.1, x1, knife, grip, off, fov, cues)


def twirl4(gr, M):
    """Knife flip, forward grip to reverse grip and back (two throws). Each throw: the hand sinks and cocks the wrist, the
    fingers open, the hand kicks up and the knife leaves it (it goes with the hand's speed and a little more), the hand follows
    through, turns to where the knife will come down and goes to meet it, the fingers close on the handle as it arrives and the
    hand dips to take its weight. In the air the knife only falls (gravity on its balance) and turns as it was set turning at the
    throw: half a turn about the palm's normal, which swaps the grip (the blade goes from out of the thumb side to out of the
    little-finger side with the thumb on the butt, and back). The throw's turn is the knife's whole turn between release and
    catch; the push at the handle that gives it is reported as spin and lever."""
    MID, PIV, TIP = gr.mid + gr.off, gr.pivot + gr.off, gr.tip + gr.off      # the mesh points in the key frame
    e0, e1 = M["entry"]
    x0, x1 = M["exit"]
    end = M["end"]
    nat = (gr.HP, gr.HQ)
    rest = knife_pose(gr, M["rest"])
    hrest = gr.hand_of(*rest)
    Fv = -unit(qrot(hrest[1], [1.0, 0, 0]))
    Sv = unit(qrot(hrest[1], [0, 0, 1.0]))
    qhold = qmul(qinv(hrest[1]), rest[1])                      # the knife's turn in the hand's frame, forward grip
    dl = unit(qrot(qinv(hrest[1]), qrot(rest[1], [0, 1.0, 0])))   # the handle's line in the hand's frame
    qrev = qmul(axis(dl, M.get("twist", 0.0)), qmul(axis(M["flipAxis"] if "flipAxis" in M else qrot(qinv(hrest[1]), qrot(rest[1], [1.0, 0, 0])), M.get("flipDeg", 180)), qhold))
    rv = v(M.get("revRot", [0, 0, 0]))
    if float(np.linalg.norm(rv)) > 1e-6:
        qrev = qmul(axis(rv, float(np.linalg.norm(rv))), qrev)
    qgrip = [qhold, qhold if M.get("noFlip") else qrev]
    g0 = qrot(qinv(hrest[1]), rest[0] + qrot(rest[1], MID) - hrest[0])   # the handle's middle in the hand's frame
    dl = unit(qrot(qinv(hrest[1]), qrot(rest[1], [0, 1.0, 0])))   # the handle's line in the hand's frame
    sg = float(np.dot(v([M["palmAt"][0], 0, M["palmAt"][1]]) - g0, dl))   # where on the handle the fist closes: nearest the palm's middle
    gpL = g0 + dl * sg                                          # that spot in the hand's frame (the same in either grip)
    PG = MID + v([0, sg, 0])                                 # and on the knife (gun frame)
    zs = M.get("axisZ", MID[2]) - MID[2]                      # the handle's axis lies this far from the stored middle (gun z)
    PGS = [PG, MID + v([0, M.get("revAt", 0.0), zs])]                  # the spot the fist closes on, forward grip and reverse grip
    arm_ = PG - PIV
    G = 9.81
    TH = M["throws"]
    GL = [gpL, g0 + dl * M.get("revAt", 0.0) + qrot(qhold, [0, 0, zs]) + v(M["revShift"])]                          # the handle's spot in the hand, forward grip and reverse grip
    LP = [g_ + v([0, M["liftUp"], 0]) for g_ in GL]             # and lying on the open palm

    # hand keys from the throws
    offk, thk, fk, grips = [[e1, [0, 0, 0]]], [[e1, M["theta0"]]], [[0.0, 0.0]], []
    base = v([0, 0, 0])
    st = 0
    for i, T_ in enumerate(TH):
        tw, tr, T = T_["tw"], T_["tr"], T_["T"]
        tc = tr + T
        cpos = base + v(T_["catch"])
        offk += [[tw, list(base)], [tr - 0.05, list(base + v([0, -T_["sink"], 0]))], [tr, list(base + v([0, T_["up1"], 0]))],
                 [tr + T_["fl"], list(base + v([0, T_["up2"], 0]))], [tc - 0.08, list(cpos + v([0, T_["above"], 0]))], [tc, list(cpos)],
                 [tc + T_["cu"], list(cpos + v([0, -T_["dip"], 0]))], [tc + T_["cu"] + T_["settle"], list(cpos)]]
        th0 = M["theta0"]
        thk += [[tw, th0], [tr - 0.05, th0 + T_["cock"]], [tr, th0 - T_["flick"]], [tc, th0], [tc + T_["cu"], th0 + T_["absorb"]], [tc + T_["cu"] + T_["settle"], th0]]
        fk += [[tw - 0.01, 0.0], [tr - 0.1, 0.0], [tr - 0.03, 1.0], [tc - 0.07, 1.0], [tc + 0.04, 0.0]]
        grips.append((tr, tc, st, 1 - st))
        st = 1 - st
        base = cpos
    last = TH[-1]["tr"] + TH[-1]["T"] + TH[-1]["cu"] + TH[-1]["settle"]
    offk += [[x0, list(base)]]
    thk += [[x0, M["theta0"]]]
    psik = [[e1, 0.0], [M["psi"][0], M["psi"][1]], [last, M["psi"][1]], [x0, 0.0]]
    # first pass: positions at the key times (to get the knife's flight), then the hand's own speed at release and catch
    def make(vels):
        so = Spline([(k_[0], v(k_[1]), vels.get(round(k_[0], 4), "stop")) for k_ in offk])
        sp = Spline([(k_[0], np.array([k_[1]]), "stop") for k_ in psik])
        sh = Spline([(k_[0], np.array([k_[1]]), "stop") for k_ in thk])
        t0_, t1_ = offk[0][0], offk[-1][0]

        def hpose(t):
            tt = min(max(t, t0_), t1_)
            a_, b_ = float(sp.at(tt)[0]), float(sh.at(tt)[0])
            return hrest[0] + so.at(tt), qmul(axis(Fv, a_), qmul(axis(Sv, b_), hrest[1]))
        return hpose

    hpose = make({})
    flights = []
    vels = {}
    for tr, tc, s0, s1 in grips:
        T = tc - tr
        hp0, hq0 = hpose(tr)
        hp1, hq1 = hpose(tc)
        Q0, Q1 = qmul(hq0, qgrip[s0]), qmul(hq1, qgrip[s1])
        c0 = hp0 + qrot(hq0, LP[s0]) + qrot(Q0, PIV - PGS[s0])
        c1 = hp1 + qrot(hq1, LP[s1]) + qrot(Q1, PIV - PGS[s1])
        v0 = (c1 - c0 - 0.5 * np.array([0, -G, 0]) * T * T) / T
        v1 = v0 + np.array([0, -G, 0]) * T
        R = qmul(Q1, qinv(Q0))
        if R[3] < 0:
            R = -R
        ang = 2 * math.degrees(math.atan2(float(np.linalg.norm(R[:3])), R[3]))
        ax_ = R[:3] / max(float(np.linalg.norm(R[:3])), 1e-9)
        if M["long"]:
            ang, ax_ = ang - 360.0, ax_            # the long way round: the same end the other way
        flights.append((tr, tc, Q0, c0, v0, ax_, ang))
        vels[round(tr, 4)] = v0 * M["handAtRelease"]
        vels[round(tc, 4)] = v1 * M["handAtCatch"]
        print("  throw: flight %.2f s, turn %.0f deg, spin %.0f deg/s about %s, release speed %.2f m/s, catch speed %.2f m/s; handle lever %.0f mm -> speed change %.2f m/s at rg %.3f"
              % (T, ang, ang / T, np.round(ax_, 2), float(np.linalg.norm(v0)), float(np.linalg.norm(v1)),
                 1000 * float(np.linalg.norm(np.cross(qrot(Q0, arm_), ax_))), math.radians(abs(ang)) / T * M["rg"] ** 2 / max(float(np.linalg.norm(np.cross(qrot(Q0, arm_), ax_))), 1e-6), M["rg"]))
    hpose = make(vels)

    def knife(t):
        if t <= e0:
            return nat
        if t <= e1:
            return blend_pose(nat, rest, seg(t, e0, e1))
        if t >= x0:
            return blend_pose(rest, nat, seg(t, x0, x1))
        hp_, hq_ = hpose(t)
        s = 0
        for tr, tc, s0, s1 in grips:
            if t >= tc:
                s = s1
            elif t > tr:
                f = [f_ for f_ in flights if f_[0] == tr][0]
                u = t - tr
                c = f[3] + f[4] * u + 0.5 * np.array([0, -G, 0]) * u * u
                Q = qmul(axis(f[5], f[6] * u / (tc - tr)), f[2])
                return c - qrot(Q, PIV), Q
        qk = qmul(hq_, qgrip[s])
        l = GL[s]
        for tr, tc, s0, s1 in grips:
            if tr - M["lift"] <= t <= tr:
                l = GL[s0] + (LP[s0] - GL[s0]) * smootherstep(seg(t, tr - M["lift"], tr))          # the fingers open and the knife lies on the palm
            elif tc <= t <= tc + M["sink"]:
                l = LP[s1] + (GL[s1] - LP[s1]) * smootherstep(seg(t, tc, tc + M["sink"]))          # the fingers close and take it into the grip
        return hp_ + qrot(hq_, l) - qrot(qk, PGS[s]), qk

    fing = Spline([(k_[0], np.array([k_[1]]), "stop") for k_ in sorted(fk, key=lambda e: e[0])])

    def fingers(t):
        o = float(fing.at(min(max(t, fk[0][0]), max(e_[0] for e_ in fk)))[0])
        return mix_f(FG, FOPEN, min(max(o, 0.0), 1.0))

    def grip(t):
        hp_, hq_ = hpose(t) if e1 < t < x0 else gr.hand_of(*knife(t))
        el = elbow_for(hp_, hq_, M["elbowBias"])
        a = seg(t, e0, e1) - seg(t, x0, x1)
        return hp_, hq_, fingers(t), E_NAT + (el - E_NAT) * a

    # the knife against the open hand (palm box, finger plate) from just before release to just after the catch, and against the
    # forearm all through; mm of the knife's axis inside, with its half thickness
    boxes = [(v([-0.085, -0.014, -0.04]), v([0.02, 0.014, 0.045])), (v([-0.17, -0.009, -0.04]), v([-0.085, 0.009, 0.03]))]
    ys = np.linspace(MID[1] - 0.05, TIP[1], 24)
    worst, arm_in = {}, {}
    for t in np.arange(e1 + 0.05, x0 - 0.05, 0.01):
        kp, kq = knife(t)
        hp_, hq_ = hpose(t)
        free = any(tr - 0.02 <= t <= tc + 0.0 for tr, tc, _, _ in grips)
        for y in ys:
            hw = 0.012 if y < MID[1] + 0.04 else 0.004
            l = qrot(qinv(hq_), kp + qrot(kq, v([0, y, MID[2]])) - hp_)
            if free:
                for lo, hi in boxes:
                    if np.all(l > lo) and np.all(l < hi):
                        dd = float(np.min(np.concatenate([l - lo, hi - l]))) + hw
                        worst[round(float(t), 2)] = max(worst.get(round(float(t), 2), 0.0), dd)
            # forearm: a capsule from the hand toward the elbow, 30 mm at the wrist to armR; the blade only (the handle is in the hand)
            if y > MID[1] + 0.03 and l[0] > 0.03:
                s_ = min(max(l[0], 0.0), 0.27)
                dist = float(np.linalg.norm(l - v([s_, 0, 0])))
                rad = 0.03 + (M["armR"] - 0.03) * min(max(l[0] / 0.2, 0.0), 1.0) + hw * 0.5
                if dist < rad:
                    arm_in[round(float(t), 2)] = max(arm_in.get(round(float(t), 2), 0.0), rad - dist)
    if not M.get("dry"):
        print("  knife axis inside the open hand (mm):", {tt: round(1000 * d, 1) for tt, d in worst.items() if d > 0.005} or "none")
        print("  knife inside the forearm (mm):", {tt: round(1000 * d, 1) for tt, d in arm_in.items() if d > 0.005} or "none")
    else:
        DRY.append((worst, arm_in))
        return
    fov = lambda t: 1 + (M["widen"] - 1) * (seg(t, e0, e1) - seg(t, x0, x1))
    cues = [{"t": round(e0 + 0.15, 3), "cue": "turn"}] + [{"t": round(f_[0], 3), "cue": "toss"} for f_ in flights] + [{"t": round(f_[1], 3), "cue": "catch"} for f_ in flights]
    cues.sort(key=lambda c_: c_["t"])
    off_ = off_track(0.1, 0.45, x0 + 0.1, x1, end)
    write("twirl4", gr, end, 0.1, x1, knife, grip, off_, fov, cues)


def pass_(gr, M):
    """Hand to hand, no spin: the off hand comes up open beside the knife; the grip hand swings it across and lets go, the knife
    flies a short low arc keeping its turn (only easing into the catching hand's grip) and the off hand, already rising to meet
    it, closes on it and gives with the catch; it turns the knife to show its other face while the grip hand waits open; the
    off hand tosses it back the same way into the grip hand, which reaches out to meet it; back to the hold. The off hand's
    grip on the knife is the owner's (dongzuotai, knife-pass-53 at 1.517 s): the knife's turn in the palm `leftGrip.rot`, its
    point `leftGrip.pos` (palm frame), moved for the other knife by the difference in handle middles."""
    e0, e1 = M["entry"]
    x0, x1 = M["exit"]
    end = M["end"]
    nat = (gr.HP, gr.HQ)
    LG = M["leftGrip"]
    Kq = v(LG["rot"])
    Kp = v(LG["pos"]) - qrot(Kq, gr.mid - v(LG["mid"]))     # keep the palm on the handle middle of this knife
    knife_in = lambda hp, hq: (hp + qrot(hq, Kp), qmul(hq, Kq))

    def hand_in(kp, kq):
        hq = qmul(kq, qinv(Kq))
        return kp - qrot(hq, Kp), hq

    R = gr.hand_of(*knife_pose(gr, M["rest"]))                   # grip hand holding the knife
    L = M["left"]
    Lq = im.palm_for(v(L["along"]), v(L["face"]), L.get("flex", 10), L.get("dev", 0), "Left")
    Lq = qmul(axis(qrot(Lq, [-1.0, 0, 0]), L.get("roll", 0.0)), Lq)   # turned about the forearm to keep its twist low
    Lh = (v(L["wrist"]), Lq)
    (r1, c1), (r2, c2) = M["throw1"], M["throw2"]
    hb = M["arc"]
    show = M["showTurn"]
    give = M["give"]
    settle = M["settle"]
    hd = M.get("handoff", 0.0)                       # both hands hold the knife this long at each hand-over, then the first lets go
    wind = 0.0 if hd else M["windup"]
    R1, R2 = (c1 + hd, c2 + hd) if hd else (r1, r2)
    up = np.array([0, 1.0, 0])

    def left_hold(t):
        s = seg(t, show[0], show[1]) - seg(t, show[2], show[3])
        return Lh[0], qmul(axis(qrot(Lh[1], [-1.0, 0, 0]), M["showDeg"] * s), Lh[1])

    kR = gr.knife_of(*R)                                         # knife in the grip hand at rest
    kL = lambda t: knife_in(*left_hold(t))                       # knife in the off hand
    bal = lambda k: k[0] + qrot(k[1], gr.pivot)

    def toss(A, B, ta, tb):
        """Short arc of the knife's balance from knife pose A (at ta) to B (at tb); the turn eases A -> B at an even rate (no
        spin). Returns knife(t) and the balance's velocity at the release and at the catch."""
        ca, cb, T = bal(A), bal(B), tb - ta
        hb = 0.0 if hd else 9.81 * T * T / 8                       # a ballistic arc: the rise follows from the flight time (g = 9.81)

        def at(t):
            u = (t - ta) / T
            if hd:
                u = smootherstep(u)                 # hand-over: the hand carries the knife across, no flight
            q = qpart(A[1], B[1], u)
            return ca + (cb - ca) * u + up * hb * 4 * u * (1 - u) - qrot(q, gr.pivot), q
        return at, (cb - ca) / T + up * 4 * hb / T, (cb - ca) / T - up * 4 * hb / T

    # the catching hand closes on the knife `give` before its hold point along the knife's way in, then gives onto the hold
    k1h = kL(c1 + hd + settle)
    meet1 = blend_pose(kR, k1h, M.get("meetMix", 0.5)) if hd else (k1h[0] - unit(toss(kR, k1h, r1, c1)[2]) * give, k1h[1])
    fly1, v_rel1, v_cat1 = toss(kR, meet1, r1, c1)
    kL2 = kL(r2)
    meet2 = blend_pose(kL2, kR, M.get("meetMix", 0.5)) if hd else (kR[0] - unit(toss(kL2, kR, r2, c2)[2]) * give, kR[1])
    fly2, v_rel2, v_cat2 = toss(kL2, meet2, r2, c2)

    def throw_path(k_hold, t_rel, v_rel):
        """The throwing swing: from the hold a small draw back, then out through the hold point with the flight's speed."""
        ch = bal(k_hold)
        sp = Spline([(t_rel - wind, ch), (t_rel - wind * 0.45, ch - unit(v_rel) * M["backswing"], "stop"), (t_rel, ch, v_rel)])
        return lambda t: (sp.at(t) - qrot(k_hold[1], gr.pivot), k_hold[1])

    def catch_path(k_meet, k_hold, t_c, v_c):
        sp = Spline([(t_c, bal(k_meet), v_c * (0.0 if hd else 0.45)), (t_c + settle, bal(k_hold))])

        def at(t):
            q = qpart(k_meet[1], k_hold[1], seg(t, t_c, t_c + settle))
            return sp.at(t) - qrot(q, gr.pivot), q
        return at

    th1, cp1 = throw_path(kR, r1, v_rel1), catch_path(meet1, k1h, c1 + hd, v_cat1)
    th2, cp2 = throw_path(kL2, r2, v_rel2), catch_path(meet2, kR, c2 + hd, v_cat2)

    def knife(t):
        if t <= e0:
            return nat
        if t <= e1:
            return blend_pose(nat, kR, seg(t, e0, e1))
        if t <= r1 - wind:
            return kR
        if t <= r1:
            return th1(t) if wind else kR
        if t < c1:
            return fly1(t)
        if t <= c1 + hd:
            return meet1
        if t <= c1 + hd + settle:
            return cp1(t)
        if t <= r2 - wind:
            return kL(t)
        if t <= r2:
            return (th2(t)[0], kL(t)[1]) if wind else kL(t)
        if t < c2:
            return fly2(t)
        if t <= c2 + hd:
            return meet2
        if t <= c2 + hd + settle:
            return cp2(t)
        if t <= x0:
            return kR
        return blend_pose(kR, nat, seg(t, x0, x1))

    # ---- grip hand: holds until r1, follows through toward the off hand and opens, waits, reaches to meet the knife
    hr1, hm2 = gr.hand_of(*knife(R1)), gr.hand_of(*meet2)
    rf, rw = R[0] + v(M["rightFollow"]), R[0] + v(M["rightWait"])
    rsp = Spline([(R1, hr1[0], v_rel1 * M.get("letGo", 1.0)), (R1 + 0.3, rf, "stop"), (r2 - 0.2, rw), (c2, hm2[0], v_cat2 * 0.45)])

    def grip(t):
        if t <= R1 or t >= c2:
            hp, hq = gr.hand_of(*knife(t))
        else:
            hp, hq = rsp.at(t), qpart(hr1[1], hm2[1], seg(t, R1 + 0.05, c2))
            b = seg(t, R1, R1 + 0.35) - seg(t, r2 - 0.25, c2)       # the open, waiting hand rolls toward the forearm's rest
            hq = qmul(axis(qrot(hq, [-1.0, 0, 0]), M["rightRoll"] * b), hq)
        o = seg(t, R1 - 0.03, R1 + 0.03) * (1 - seg(t, c2 - 0.02, c2 + 0.07))
        f = mix_f(FG, FOPEN, o) if o > 0 else FG
        el = elbow_for(hp, hq, M["elbowBias"])
        a = seg(t, e0, e1) - seg(t, x0, x1)
        return hp, hq, f, E_NAT + (el - E_NAT) * a

    # ---- off hand: native -> up beside the catch point, open; rises to meet the knife while it is thrown, closes, gives;
    # holds and shows; throws it back, follows through and goes home
    nat_off = (v(OFF["pos"]), v(OFF["rot"]))
    en = v(OFF["elbow"])
    l0, l1 = M["leftIn"]
    k1 = M["leftHome"]
    hm1 = hand_in(*meet1)
    LW = (hm1[0] + v(M["leftWait"]), hm1[1])
    lsp = Spline([(l1, LW[0]), (r1 - wind, LW[0], "stop"), (c1, hm1[0], v_cat1 * 0.45)])
    hr2 = hand_in(*knife(R2))
    lout = Spline([(R2, hr2[0], v_rel2 * M.get("letGo", 1.0)), (R2 + 0.3, hr2[0] + v(M["leftFollow"]), "stop")])

    def off_key(t):
        if t < l1:
            w = seg(t, l0, l1)
            p, q = blend_pose(nat_off, LW, w)
            f = mix_f(FOFF, FOPEN, w)
        elif t < c1:
            p, q = lsp.at(t), LW[1]
            f = FOPEN if t < c1 - 0.02 else mix_f(FG, FOPEN, 1 - seg(t, c1 - 0.02, c1 + 0.06))
        elif t <= R2:
            p, q = hand_in(*knife(t))
            o = max(1 - seg(t, c1 - 0.02, c1 + 0.06), seg(t, R2 - 0.03, R2 + 0.03))
            f = mix_f(FG, FOPEN, o) if o > 0 else FG
        else:
            w = seg(t, R2 + 0.3, k1)
            p, q = blend_pose((lout.at(t), hr2[1]), nat_off, w)
            f = mix_f(FOPEN, FOFF, w) if t > R2 + 0.03 else mix_f(FG, FOPEN, seg(t, R2 - 0.03, R2 + 0.03))
        el = p - qrot(q, [-1.0, 0, 0]) * 0.27 + v(M["leftElbowBias"])
        a = seg(t, l0, l1) - seg(t, R2 + 0.3, k1)
        return hand_key(t, p, q, f, en + (el - en) * a)

    ang = lambda a, b: math.degrees(2 * math.acos(min(1.0, abs(float(np.dot(a, b))))))
    print(f"pass {gr.id}: knife turns {ang(kR[1], meet1[1]):.0f} deg in flight 1, {ang(kL2[1], meet2[1]):.0f} deg in flight 2; "
          f"release {np.linalg.norm(v_rel1):.2f} / {np.linalg.norm(v_rel2):.2f} m/s")
    off = [{"t": 0.0}] + [off_key(t) for t in times(l0, end - 0.1)] + [{"t": end}]
    fov = lambda t: 1 + (M["widen"] - 1) * (seg(t, e0, e1) - seg(t, x0, x1))
    cues = [{"t": round(e0 + 0.15, 3), "cue": "turn"}, {"t": round(r1, 3), "cue": "toss"}, {"t": round(c1, 3), "cue": "catch"},
            {"t": round(r2, 3), "cue": "toss"}, {"t": round(c2, 3), "cue": "catch"}]
    write("pass", gr, end, 0.1, x1, knife, grip, off, fov, cues)


def sight(gr, M):
    """A calm look down the edge: the knife comes up upright before the right eye, edge to the eye, and tips a little toward it
    to sight along the edge line; then it turns slowly about its blade to lay the flat to the light, the tip leaning off; back.
    The head leans toward the knife while it is up."""
    e0, e1 = M["entry"]
    x0, x1 = M["exit"]
    end = M["end"]
    nat = (gr.HP, gr.HQ)
    poses = [knife_pose(gr, s) for s in M["poses"]]
    moves = M["moves"]                       # [(t0, t1)] between consecutive poses

    def path(t):
        p = poses[0]
        for (t0, t1), b in zip(moves, poses[1:]):
            if t <= t0:
                break
            p = blend_pose(p, b, seg(t, t0, t1))
        return p

    def knife(t):
        if t <= e0:
            return nat
        if t <= e1:
            return blend_pose(nat, path(t), seg(t, e0, e1))
        if t >= x0:
            return blend_pose(path(x0), nat, seg(t, x0, x1))
        return path(t)

    def grip(t):
        hp, hq = gr.hand_of(*knife(t))
        el = elbow_for(hp, hq, M["elbowBias"])
        a = seg(t, e0, e1) - seg(t, x0, x1)
        return hp, hq, FG, E_NAT + (el - E_NAT) * a

    fov = lambda t: 1 + (M["widen"] - 1) * (seg(t, e0, e1) - seg(t, x0, x1))
    cues = [{"t": round(e0 + 0.15, 3), "cue": "turn"}] + [{"t": round(t0 + 0.05, 3), "cue": "turn"} for t0, _ in moves]
    off = off_track(0.1, 0.45, x0 + 0.1, x1, end)
    write("sight", gr, end, 0.1, x1, knife, grip, off, fov, cues)


def flourish(gr, M):
    """A figure eight: the knife held up before the chest, the forearm rolls the blade side to side while the wrist bends it
    forward and back at twice the rate, so the tip draws an eight; the swing grows in, runs twice round and dies out."""
    e0, e1 = M["entry"]
    x0, x1 = M["exit"]
    end = M["end"]
    nat = (gr.HP, gr.HQ)
    H0 = gr.hand_of(*knife_pose(gr, M["rest"]))
    f0, f1 = M["eight"]
    ramp_t = M["ramp"]
    w = 2 * math.pi * M["rounds"] / (f1 - f0)

    def hand(t):
        p, q = H0
        if f0 < t < f1:
            env = seg(t, f0, f0 + ramp_t) * (1 - seg(t, f1 - ramp_t, f1))
            ph = w * (t - f0)
            roll = M["roll"] * env * math.sin(ph)
            bend = M["bend"] * env * math.sin(2 * ph)
            q = qmul(q, qmul(axis([-1.0, 0, 0], roll), axis([0, 0, 1.0], bend)))
            p = p + v(M["sway"]) * env * math.sin(ph)
        return p, q

    def knife(t):
        if t <= e0:
            return nat
        if t <= e1:
            return blend_pose(nat, gr.knife_of(*H0), seg(t, e0, e1))
        if t >= x0:
            return blend_pose(gr.knife_of(*H0), nat, seg(t, x0, x1))
        return gr.knife_of(*hand(t))

    def grip(t):
        hp, hq = gr.hand_of(*knife(t))
        el = elbow_for(hp, hq, M["elbowBias"])
        a = seg(t, e0, e1) - seg(t, x0, x1)
        return hp, hq, FG, E_NAT + (el - E_NAT) * a

    fov = lambda t: 1 + (M["widen"] - 1) * (seg(t, e0, e1) - seg(t, x0, x1))
    cues = [{"t": round(e0 + 0.15, 3), "cue": "turn"}, {"t": round(f0 + 0.3, 3), "cue": "toss"}, {"t": round(f1 - 0.2, 3), "cue": "settle"}]
    off = off_track(0.1, 0.45, x0 + 0.1, x1, end)
    write("flourish", gr, end, 0.1, x1, knife, grip, off, fov, cues)


def look(gr, M):
    """The 1.0.3 look (baked, kept as it is) is one-handed: only the off hand is added, dropping out of the picture at the start
    and coming back before the end, the same way as the other knife motions."""
    path = TOOLS.parent / "Core/inspect" / f"knife-look-{gr.id}.json"
    clip = json.loads(path.read_text(encoding="utf-8"))
    end = clip["gun"][-1]["t"]
    # followHold: the off keys are written against the live left-hand target (its palm frame; the elbow as an offset in view
    # axes). The target moves through the look, so each key is the share w of the way from that target to the away pose
    # (w read off the view-frame track: how far its key has gone from the game's off pose toward the away pose).
    import subprocess
    np_, ne = v(OFF["pos"]), v(OFF["elbow"])
    ap, aq, ae = v(OFF["away"]["pos"]), v(OFF["away"]["rot"]), v(OFF["away"]["elbow"])
    bare = OUT / f"look-bare-{gr.id}.json"
    bare.write_text(json.dumps({k: c for k, c in clip.items() if k != "off"}, separators=(",", ":")), encoding="utf-8")

    def live(t):
        out = subprocess.run([sys.executable, str(TOOLS / "inspect_trace.py"), "at", str(bare), str(t)],
                             capture_output=True, text=True, encoding="utf-8").stdout
        d = json.loads(next(l for l in out.splitlines() if l.startswith("off"))[3:])
        return v(d["pos"]), v(d["rot"])

    keys, track = [], off_track(M["leave"][0], M["leave"][1], M["back"][0], M["back"][1], end)
    a0, a1 = M["leave"][1] + 0.1, M["back"][0] - 0.1     # the away hold: keyed every 0.1 s so it follows the moving target
    track = [k for k in track if not (a0 <= k["t"] <= a1)] + \
        [hand_key(t, ap, aq, FOFF, ae) for t in np.arange(a0, a1 + 1e-6, 0.1)]
    track.sort(key=lambda k: k["t"])
    for k in track:
        if "pos" in k:
            w = float(np.dot(v(k["pos"]) - np_, ap - np_) / np.dot(ap - np_, ap - np_))
            lp, lq = live(k["t"])
            rp, rq = qrot(qinv(lq), ap - lp), qmul(qinv(lq), aq)
            k = dict(k, **{"in": "hold", "pos": r5(rp * w), "rot": r6(qpart(v([0, 0, 0, 1.0]), rq, max(w, 0) ** float(M.get("turnPow", 1)))), "elbow": r5((ae - ne) * w)})
        keys.append(k)
    bare.unlink()
    clip["off"] = keys
    out = OUT / path.name
    out.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
    print("ok", out)


MOTIONS = {"toss": toss, "twirl": twirl, "twirl4": twirl4, "pass": pass_, "sight": sight, "flourish": flourish, "look": look}

for gid in P["gears"]:
    gr = Gear(gid)
    for name, fn in MOTIONS.items():
        if ONLY and name not in ONLY:
            continue
        M = dict(P["motions"][name])
        M.update(P["motions"][name].get("per", {}).get(gid, {}))
        fn(gr, M)


