"""spear-twirl, held baton twirl (python sst.py <gear...>; params sst.json; env SST='{"k":v}' overrides common).

The right hand holds the shaft at its balance point and never lets go: the wrist and forearm drive the spear round in an upright
plane parallel to the screen (the shaft turns about the view axis through the hand), the forearm rolling a little with each turn,
the fingers loosening to a ring so the shaft turns in the hand and closing again as it comes upright. The left hand leaves."""
import json, math, os, sys
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "hammer"))  # offaway
import spear as S
from spear import v, seg, qmul, qrot, qinv, qpart, axis, unit  # noqa: E402
S.im.usage(__doc__, 0)

HERE = Path(__file__).parent
P0 = json.loads((HERE / "sst.json").read_text(encoding="utf-8"))


def build(g):
    sp = S.Spear(g)
    p = {**P0["common"], **P0.get(str(g), {}), **json.loads(os.environ.get("SST", "{}"))}
    END, T = p["end"], p["times"]
    ypiv = p["ypiv"]
    slide = ypiv - sp.grip_in[1]
    d0 = unit(v(p["dir"]))
    q0 = S.aim(sp, d0, p["roll0"])
    PV = v(p["pivot"])
    A = (sp.place(ypiv, PV, q0), q0)
    AX = unit(v(p["axis"]))
    t0, t1 = p["twirl"]
    total = 360.0 * p["turns"]

    # the swing path: legs between stops, each extreme overshooting a little and settling back; speed peaks near 1.5 x the leg's mean
    pts = []
    for (ta, deg, over, settle) in p["legs"]:
        pts.append((ta, [deg + math.copysign(over, deg)], "stop"))
        if settle:
            pts.append((ta + settle, [deg], "stop"))
    swing = S.im.Spline(pts)

    def theta(t):
        return float(swing.at(min(max(t, pts[0][0]), pts[-1][0]))[0])

    def rho(t):
        """The shaft rolled about its own length by the fingers' rub, up and back."""
        u = min(1.0, max(0.0, (t - t0) / (t1 - t0)))
        return p["rub"] * math.sin(math.pi * u)
    def look(t):
        pose = S.spin_about(A, PV, d0, rho(t))
        return S.spin_about(pose, PV, AX, theta(t))

    hand_A = sp.to_view(A[0], A[1], sp.on_shaft("grip", slide, 0.0, p.get("hLoose", 0.0)))   # the hand on the shaft at the balance point (theta 0)
    if p.get("forearmAxis"):
        AX = unit(qrot(hand_A[1], sp.fore["grip"]) * p["forearmAxis"])    # the forearm's own axis: the swing is the forearm rolling, the wrist as the game's hold has it
    share = p.get("handShare", 1.0)
    Wp0 = hand_A[0]

    def wrist(t):
        """The right wrist: from the game's hold to the hand's place on the shaft at the pivot with the entry, round the pivot with the spear."""
        we = S.weight(T, t)
        W = sp.HP + (Wp0 - sp.HP) * we
        return PV + qrot(axis(AX, share * theta(t)), W - PV)

    def slide_at(t):
        return slide * (1 - seg(t, *p["exitB2"])) if t >= T["out"][0] else slide * S.weight(T, t)

    def gun(t):
        we = S.weight(T, t)
        if we >= 0.99999:
            return look(t)
        if t >= T["out"][0]:
            # out: the spear goes home with the hand still at the balance point, then the hand slides down the shaft to the hold
            b1, b2 = seg(t, *p["exitB1"]), seg(t, *p["exitB2"])
            q = qpart(A[1], sp.HQ, b1)
            full, _ = sp.on_shaft("grip", slide, 0.0)
            Wh = sp.HP + qrot(sp.HQ, full)                # the balance point once the spear is home at the hold
            Wm = Wp0 + (Wh - Wp0) * seg(t, *p.get("exitW", p["exitB1"])) * p.get("wmove", 0.0)  # the wrist drifts toward it while the spear turns
            g1 = Wm - qrot(sp.HQ, full)                   # the grip point once the spear is home with the hand still at the balance point
            return (Wm - qrot(q, full) if b2 <= 0 else g1 + (sp.HP - g1) * b2), q
        wr = seg(t, T["in"][0] + p.get("oStart", 0.0), T["in"][1] - p["turnLead"])
        if "midDir" in p:
            Qm = S.aim(sp, unit(v(p["midDir"])), p["midRoll"])
            wa = seg(t, T["in"][0], p["midT"][1])
            wb = seg(t, p["midT"][0], T["in"][1] - p["turnLead"])
            q = qpart(qpart(sp.HQ, Qm, wa), look(t)[1], wb)
        else:
            q = qpart(sp.HQ, look(t)[1], wr)
        pos, _ = sp.on_shaft("grip", slide * we, 0.0)
        return wrist(t) - qrot(q, pos), q
    A_ = p["rollMax"]
    RW = p["regrip"]

    def psi(t):
        """The hand's turn about the view axis: it rides the spear round for most of each half turn (the forearm rolling with it),
        then comes back over the regrip while the spear carries on through the loosened fingers (two regrips a turn)."""
        th = theta(t)
        x = (abs(th) + (180 - RW) / 2) % 180
        if x < 180 - RW:
            vv = -1 + 2 * x / (180 - RW)
        else:
            vv = 1 - 2 * S.smootherstep((x - (180 - RW)) / RW)
        return math.copysign(1, th) * A_ * vv if abs(th) > 1e-9 else 0.0
    h0, h1 = p["hand"]
    loose = sp.loose_fingers("grip", p["loosen"])
    lw = lambda t: seg(t, t0 - p["ease"], t0 + 0.1) - seg(t, t1 - 0.1, t1 + p["ease"])

    E = v(p["elbow"])
    ew = lambda t: seg(t, t0 - 0.5, t0) - seg(t, t1 + p.get("ewHold", 0.0), t1 + p.get("ewHold", 0.0) + p.get("ewOut", 0.5))

    def alt_f(t):
        """The fingers loosen to a ring, and the four let go of the shaft and take it up again in turn as it rubs round."""
        base = S.blend_f(sp.fingers["grip"], loose, lw(t))
        if p.get("alt", 0) and lw(t) > 0:
            ph = math.radians(rho(t)) * 2.0
            for k, name in enumerate(("index", "middle", "ring", "little")):
                s = min(1.0, lw(t) * (1 - p["alt"] + p["alt"] * 2 * max(0.0, math.sin(ph + k * math.pi / 2)) ** 2) * 1.0)
                base[name] = S.blend_f(sp.fingers["grip"], loose, s)[name]
        return base

    def grip(t):
        if h0 < t < h1:
            pos, rot = S.spin_about(hand_A, PV, AX, share * theta(t))
            k = {"frame": "view", "pos": pos, "rot": rot, "fingers": alt_f(t)}
        else:
            pos, rot = sp.on_shaft("grip", slide_at(t), 0.0)
            k = {"frame": "gun", "pos": pos, "rot": rot}
            gp, gq = gun(t)
            pos, rot = sp.to_view(gp, gq, (pos, rot))
        auto = sp.elbow_goal("grip", pos, rot)
        k["elbow"] = auto + (E - auto) * ew(t) * p.get("ewk", 0)
        if "eBias" in p and p["eB"][0] <= t <= p["eB"][1]:
            k["elbow"] = k["elbow"] + v(p["eBias"]) * math.sin(math.pi * (t - p["eB"][0]) / (p["eB"][1] - p["eB"][0]))
        if "xBias" in p and p["xB"][0] <= t <= p["xB"][1]:
            k["elbow"] = k["elbow"] + v(p["xBias"]) * math.sin(math.pi * (t - p["xB"][0]) / (p["xB"][1] - p["xB"][0]))
        return k
    off = S.bound_hand(sp, "off", T, "auto", S.NATIVE_ELBOW["off"])
    widen = lambda t: 1 + (p["widen"] - 1) * (seg(t, T["in"][0] + p.get("wLag", 0.0), T["in"][1] + p.get("wEnd", 0.0)) if t < T["in"][1] else S.weight(T, t))

    def head(t):
        base = seg(t, T["in"][0] + 0.1, T["in"][1] + 0.1) - seg(t, T["out"][0] - 0.1, T["out"][1] - 0.1)
        return v([0, 0, 0]), v(p["headRot"]) * base

    cues = [{"t": T["in"][0] + 0.05, "cue": "turn"}, {"t": round(t0, 3), "cue": "toss"}, {"t": round(t1, 3), "cue": "twirl-catch"}, {"t": T["out"][1] - 0.2, "cue": "settle"}]
    g0, g1 = T["in"][0], T["out"][1]
    clip = {"gear": [g], "interpolation": "linear"}
    clip["gun"] = S.gun_track(gun, g0, g1, END)
    clip["grip"] = S.hand_track(grip, g0 + 0.1, g1 - 0.1, END, sp, gun, "grip")
    clip["off"] = S.hand_track(off, g0 + 0.1, g1 - 0.1, END, sp, gun, "off")
    clip["itemFovScale"] = S.fov_track(widen, g0, g1, END)
    S.im.put_head(clip, S.head_track(head, g0, g1, END))
    clip["cues"] = cues
    if p.get("offAway"):
        import offaway
        A_ = p["offAway"]
        on = T["out"][1] - A_.get("early", 0.0)
        clip, rep = offaway.apply(clip, g, (g0, g0 + A_["leave"]), (on - A_["back"], on), S.OUT / "tmp" / f"spear-twirl-{g}.json",
                                  ride=T["out"][1], **A_.get("kw", {}))
        print("  off away", rep)
    (S.OUT / "tmp").mkdir(parents=True, exist_ok=True)
    f = S.OUT / f"spear-twirl-{g}.json"
    f.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
    print("ok", f)


for g in (sys.argv[1:] or ["54", "70"]):
    build(int(g))




















