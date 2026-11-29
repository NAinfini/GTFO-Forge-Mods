"""Heavy round flip (heavy-round-<gear>), a fancy one.

The gun cants its left side to the eye; the off hand leaves the foregrip and pinches a round out of the ejection port between the
thumb and the index finger, brings it up in front, dips and flicks it up: it tumbles end over end twice in the air and drops back
between the same two fingers, is turned once to the light and pushed back into the port; the hand returns to the foregrip.
The round is held between two fingers at every moment but its flight (the owner's rule), the game's own round model.

The hand is designed in the view (a palm pose per phase); the round rides the pinch (written in the off hand's frame) and is
written in the view only while it flies.

    python round2.py <params.json> <gear> [<out name>] [--out DIR] [-a]

hj2.json is the params the shipped heavy-round-16, -38, -39 and -43 were built from. The clip goes to DIR (default
artifacts/work/inspect-motions/heavy_round), never to Core. -a prints the hand's turn from the pinch to the push and on to the
foregrip, and stops.
"""
import json, math, sys
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import hv  # noqa: E402
from hv import im, v, seg
from inspect_motion import qmul, qinv, qrot, qpart, r5, r6, times, m2q, view_turn, unit

im.usage(__doc__, 2)
OUT = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else None
POS = [a for i, a in enumerate(sys.argv[1:], 1) if not a.startswith("-") and sys.argv[i - 1] != "--out"]
P0 = json.loads(Path(POS[0]).read_text(encoding="utf-8"))
gear = int(POS[1])
name = POS[2] if len(POS) > 2 else f"heavy-round-{gear}"
G0 = P0["guns"][str(gear)]
P = {**P0["common"], **G0}
for k in G0:
    if isinstance(P0["common"].get(k), dict) and isinstance(G0[k], dict):
        P[k] = {**P0["common"][k], **G0[k]}
D = hv.gun_data(gear)
END = P["end"]
gun = hv.cant_gun(P, D)
T = P["times"]
GRIP_IN = v(D["gripIn"])
SE = v(D["se"])                                        # the round's pivot at rest: the shell-eject point

# the owner's two-finger pinch of a round, as rifle-round-catch-5 writes it at 1.6-1.7 s (its "@round" key in the off hand, with
# his pinch fingers): the round between the index tip and the thumb tip, both in sight
PINCH_P, PINCH_Q = v(P["own"]["pos"]), v(P["own"]["rot"])


# the thumb-push (shotgun-shell-13 at 2.467 s: four fingers in a fist, the thumb out): the thumb's tip and way in the palm frame
TIP = v([-0.1415, -0.1053, 0.0568])
TDIR = unit(v([-0.0365, -0.0254, 0.0074]))


def palm_for_round(rp, rq):
    q = qmul(rq, qinv(PINCH_Q))
    return rp - qrot(q, PINCH_P), q


def round_rest(t, out=(0.0, 0.0, 0.0)):
    gp, gq = gun(t)
    o = gp - qrot(gq, GRIP_IN)
    return o + qrot(gq, SE + v(out)), gq


def at_port(t):
    """The round leaving the port: drawn out along the gun's left (and a little up and back), already in the show's pinch (the
    hand's turn in the view), so the fingers never change their hold on the way up."""
    if t <= T["pinch"]:
        u = 0.0
    else:
        u = seg(t, T["pinch"], T["out"])
    p, _ = round_rest(t, v(P.get("drawOutPick", P["drawOut"])) * u)   # (the way out may lift clear of the receiver; back in is drawOut)
    return p, show_base(T["lift"])[1]


IN_Q = m2q(np.column_stack(P["inAxes"])) if "inAxes" in P else v([0.0, 0.0, 0.0, 1.0])   # and as it goes back in (its axes in the gun's): lying along the bore (the owner's rule), not stood up
S = P["show"]
# the show is held as the owner holds a round to look at it: the hand's turn in the view (rifle-round-catch-5 at 1.65 s) with the
# owner's pinch; "pos" is the round's middle, "turn" turns the round (and the hand with it) about its middle in the view
SHOW_Q = view_turn(qmul(v(S["hand"]), PINCH_Q), S.get("turn", []))


def show_base(t):
    p, q = v(S["pos"]), SHOW_Q
    for a, b, turns, shift in S["moves"]:
        s = seg(t, a, b)
        q = qpart(q, view_turn(q, turns), s)
        p = p + v(shift) * s
    return p, q


# the flick and the flight
FT = P["flip"]
t0, t1, tA = FT["t0"], FT["t1"], FT["t0"] - FT["wind"]
FL = t1 - t0
y0, HGT = FT["flick"], FT["height"]
vy0 = (0.0 - y0 + 4 * HGT) / FL
flick = im.Spline([(tA, [0.0]), (tA + 0.55 * FT["wind"], [-FT["dip"]], "stop"), (t0, [y0], [vy0])])
SPIN_AX = unit(FT["axis"])


def lift(t):
    if t <= tA:
        return 0.0
    if t <= t0:
        return float(flick.at(t)[0])
    if t <= t1:
        s = (t - t0) / FL
        return y0 * (1 - s) + 4 * HGT * s * (1 - s)
    u = (t - t1) / FT["absorb"]
    return -FT["catchDip"] * math.sin(math.pi * u) if u < 1 else 0.0


def hand_lift(t):
    if t0 < t < t1:
        s = (t - t0) / FL
        return y0 * (1 - s) - FT["handDrop"] * math.sin(math.pi * s)
    return lift(t)


def round_show(t, hand=False):
    p, q = show_base(t)
    p = p + np.array([0, hand_lift(t) if hand else lift(t), 0])
    if not hand and t0 < t < t1:
        q = qmul(im.axis(SPIN_AX, FT["turns"] * (t - t0) / FL), q)   # tumbles about its own middle (the pivot is its middle)
    return p, q


def round_path(t, hand=False):
    """Where the round is (or, with hand, where the pinch is) at t: at the port, lifted to the show spot and back, flying."""
    if t <= T["lift"]:
        return at_port(t)
    if t <= T["up"]:
        return im.blend_path(at_port, lambda x: round_show(x, hand), t, T["lift"], T["up"], P.get("dipUp", P["dip"]), *P["turnUp"])
    if t <= T["back"]:
        return round_show(t, hand)
    if t <= T["down"]:
        return im.blend_path(lambda x: round_show(x, hand), back_in, t, T["back"], T["down"], P.get("dipBack", P["dip"]), *P["turnBack"])
    return back_in(t)


def back_in(t):
    """Back at the port: the pinch slides it `setIn` of the way in (down..set), then the thumb pushes the rest, speeding up to the stop."""
    f = P.get("setIn", 0.0)
    if t <= T["push"]:
        u = f * seg(t, T["down"], T.get("set", T["down"])) if f else 0.0
    else:
        u = f + (1 - f) * min(1.0, ((t - T["push"]) / (T["in"] - T["push"])) ** 2)
    p, q = round_rest(t, v(P["drawOut"]) * (1 - u))
    return p, qmul(q, IN_Q)


def push_rel():
    """The thumb-push hand in the round's frame: the pinch hand at the push turned the least way that lays the thumb along the push,
    its tip on the round's side."""
    rp, rq = back_in(T["push"])
    hq = qmul(rq, qinv(PINCH_Q)) if P.get("pushFrom") != "fore" else on_fore(T["push"])[1]   # turned the least way from the pinch (or the foregrip hold)
    gp, gq = gun(T["push"])
    pd = unit(qrot(gq, -v(P["drawOut"])))                           # the push: back the way the round came out
    d = qrot(hq, TDIR)
    ax = np.cross(d, pd)
    ang = math.degrees(math.atan2(np.linalg.norm(ax), float(np.dot(d, pd))))
    hq2 = qmul(im.axis(unit(ax), ang), hq) if np.linalg.norm(ax) > 1e-9 else hq
    hq2 = qmul(im.axis(pd, P.get("thumbRoll", 0.0)), hq2)
    tip = rp + qrot(rq, v([0, 0, P.get("roundMid", 0.0)])) - pd * P.get("tipBack", 0.008)   # the round's pivot is its middle (InspectParts), its length z (nose +z): the thumb presses roundMid along it (the half toward the eye reads as pressed)
    hp2 = tip - qrot(hq2, TIP)
    return qrot(qinv(rq), hp2 - rp), qmul(qinv(rq), hq2)


def hand(t):
    rp, rq = round_path(t, hand=True)
    pp, pq = palm_for_round(rp, rq)
    a, b = T["regrip"], T["push"]
    if t <= a:
        return pp, pq
    w = seg(t, a, b)
    xp, xq = rp + qrot(rq, PUSH_P), qmul(rq, PUSH_Q)
    lift = qrot(gun(t)[1], v(P.get("regripLift", [0, 0, 0]))) * math.sin(math.pi * w)   # the hand backs off the round while it turns
    hq = qpart(pq, xq, w)
    if P.get("anchor"):
        # the round stays at the fingertips while the hand turns: the pinch point slides to the thumb tip, and the round's contact
        # from its pivot to where the thumb presses it (never through the palm)
        a = PINCH_P + (TIP - PINCH_P) * w
        c = (PUSH_P + qrot(PUSH_Q, TIP)) * w
        return rp + qrot(rq, c) - qrot(hq, a) + lift, hq
    return pp + (xp - pp) * w + lift, hq


# hand() is the frame an "off" part rides (the solved hand); the key the plugin is given sits `ridesAt` (palm axes) from it, so the
# keys are written there and the round lands where hand() says (measured offline: sframe.py)
RIDES = v(P.get("ridesAt", [0.0, 0.0, 0.0]))


def hand_key(t):
    hp, hq = hand(t)
    return hp - qrot(hq, RIDES), hq


FOREP, FOREQ = v(D["offOnGun"]["pos"]), v(D["offOnGun"]["rot"])


def on_fore(t):
    gp, gq = gun(t)
    return gp + qrot(gq, FOREP), qmul(gq, FOREQ)


MT = P.get("meet", [])
gun0 = gun


def gun(t):
    """The gun brings its port to the off hand at the pick and at the push (the hands meet)."""
    p, q = gun0(t)
    for a0, a1, b0, b1, turns, shift in MT:
        w = seg(t, a0, a1) - seg(t, b0, b1)
        q = hv.turns_in_view(q, [[ax, deg * w] for ax, deg in turns])
        p = p + v(shift) * w
    return p, q


PUSH_P, PUSH_Q = push_rel()
if "-a" in sys.argv:
    from inspect_motion import qpart as _qp
    def ang(a, b):
        d = abs(float(np.dot(a, b)))
        return math.degrees(2 * math.acos(min(1.0, d)))
    rp, rq = back_in(T["push"])
    print("pinch->push", round(ang(qmul(rq, qinv(PINCH_Q)), qmul(rq, PUSH_Q))), "push->fore", round(ang(qmul(rq, PUSH_Q), on_fore(T["in"])[1])))
    sys.exit()
F = P["fingers"]
E = P["elbows"]
offF = D["offFingers"]
going = im.carry(on_fore, T["leave"], hand_key, T["pinch"] - 0.06, P["handDip"], E["fore"], E["port"], offF, F["pinch"], settle=(0.1, 0.0))
coming = im.carry(hand_key, T["in"] + 0.06, on_fore, T["home"], P["handDip"], E.get("push", E["port"]), E["fore"], F["push"], offF, settle=(0.0, 0.1))


def elbow_at(t):
    if t <= T["lift"] or t >= T["down"]:
        return v(E["port"])
    if t <= T["up"]:
        return v(E["port"]) + (v(E["show"]) - v(E["port"])) * seg(t, T["lift"], T["up"])
    if t <= T["back"]:
        return v(E["show"])
    s = seg(t, T["back"], T["down"])   # the elbow swings out on the way back to the port (bow), so the wrist stays straight
    return v(E["show"]) + (v(E.get("push", E["port"])) - v(E["show"])) * s + v(E.get("backBow", [0, 0, 0])) * math.sin(math.pi * s)


def fingers_at(t):
    if t > T["regrip"]:
        return im.blend_fingers(F["pinch"], F["push"], seg(t, T["regrip"], T["push"]))
    if t0 < t < t1:
        u = (t - t0) / FL
        w = min(1.0, u / 0.2) if u < 0.5 else min(1.0, (1 - u) / 0.2)
        return im.blend_fingers(F["pinch"], F["open"], w)
    if T["pinch"] - 0.06 <= t <= T["pinch"]:
        return F["pinch"]
    return F["pinch"]


held = []
for t in times(T["pinch"] - 0.06, T["in"] + 0.06, 1 / 60):
    hp, hq = hand_key(t)
    held.append({"t": round(float(t), 4), "in": "view", "pos": r5(hp), "rot": r6(hq), "fingers": fingers_at(t), "elbow": r5(elbow_at(t))})

clip = {"gear": [gear], "interpolation": "linear", "parts": {"@round": {"nodes": ["@round"]}}}
g0, g1 = P["gunTimes"]["in"][0], P["gunTimes"]["out"][1]
clip["gun"] = [{"t": 0.0}] + im.view_keys(gun, g0, g1) + [{"t": END}]
clip["off"] = [{"t": 0.0}, {"t": T["leave"]}] + going + held + coming + [{"t": T["home"]}, {"t": END}]

pin = {"in": "off", "pos": r5(PINCH_P), "rot": r6(PINCH_Q)}
rk = [{"t": 0.0}, {"t": round(T["pinch"] - 0.1, 4), **pin, "show": False}, {"t": T["pinch"], **pin, "show": True}, {"t": t0, **pin, "show": True}]
for t in times(t0 + 1 / 60, t1 - 1 / 60, 1 / 60):
    rp, rq = round_show(t)
    rk.append({"t": round(float(t), 4), "in": "air", "pos": r5(rp), "rot": r6(rq), "show": True})
rk += [{"t": t1, **pin, "show": True}, {"t": T["regrip"], **pin, "show": True}]
def in_hand(t):
    """The round from the regrip on, written in the off hand (where the hand holds it as it carries it back, regrips and pushes
    it in along the port: round_path seen from hand), so it stays on the fingers whatever the arm does."""
    rp, rq = round_path(t)
    hp, hq = hand(t)
    return qrot(qinv(hq), rp - hp), qmul(qinv(hq), rq)


for t in times(T["regrip"] + 1 / 60, T["in"], 1 / 60):     # from the regrip the round rides its own way into the port; the thumb follows it
    mp, mq = in_hand(t)
    rk.append({"t": round(float(t), 4), "in": "off", "pos": r5(mp), "rot": r6(mq), "show": True})
rk += [{"t": round(T["in"] + 0.02, 4), "in": "gun", "pos": [0.0, 0.0, 0.0], "rot": r6(IN_Q), "show": False}, {"t": END}]
clip["move"] = {"@round": rk}
VR = P["viewRatio"]
GT = P["gunTimes"]
clip["itemFovScale"] = hv.fov_track(lambda t: 1 + (VR - 1) * (seg(t, *GT["in"]) - seg(t, *GT["out"])), g0, g1, END)
im.put_head(clip, hv.head_track(P["head"], END))
clip["cues"] = [{"t": T["out"], "cue": "slide-back"}, {"t": t0, "cue": "toss"}, {"t": t1, "cue": "catch"}, {"t": T["in"], "cue": "slide-home"}]
print("ok", hv.write_clip(clip, name, OUT))
