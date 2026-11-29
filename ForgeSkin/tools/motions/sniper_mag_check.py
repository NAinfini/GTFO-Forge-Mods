"""Sniper (gear 14) magazine check v6, written from scratch in the view.

The gun stays near the hold and cants; the off hand drops from the foregrip to the magazine, pulls it straight down out of the
well, brings it up from below to the middle-left of the picture, turns it to show the rounds, takes it back under the well and
drives it home; the gun answers the draw and the seat with a small kick. Every pose is designed in the view and sampled at 60 fps;
the magazine is written in the gun's frame, the hand on the magazine (bound to it) while it holds it.

    python Mods/ForgeSkin/tools/motions/sniper_mag_check.py <params.json> <out clip.json>
Parameters: sniper_mag_check.json beside this file (copy it, change it). A draft the owner has not passed yet: the worked example of
how a motion is written, not a finished motion."""
import json, math, sys
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im
from inspect_motion import qmul, qrot, axis, qpart, r5, r6, smootherstep, times, view_turn, kicks, part_rest, part_move_key, bound_key, blend_path

im.usage(__doc__, 0)
here = Path(__file__).parent
params = Path(sys.argv[1]) if len(sys.argv) > 1 else here / "sniper_mag_check.json"
P = json.loads(params.read_text(encoding="utf-8"))
clip = dict(P["clip"])                    # gear, interpolation, parts
END = P["end"]
v = im.vec
seg = im.ramp


# ---- gun (grip point and turn in the view)
HP, HQ = v(P["hold"]["pos"]), v(P["hold"]["rot"])
CP, CQ = HP + v(P["cant"]["shift"]), view_turn(HQ, P["cant"]["turn"])
G = P["gunTimes"]


def gun(t):
    w = seg(t, *G["in"]) - seg(t, *G["out"])
    # the turn leads the travel a little on the way in and trails it on the way out (the wrist rolls before the arm moves)
    wr = seg(t, G["in"][0], G["in"][1] - P["turnLead"]) - seg(t, G["out"][0] + P["turnLead"], G["out"][1])
    sway = P["sway"]
    drift = v(sway["amp"]) * math.sin(2 * math.pi * (t - G["in"][1]) / sway["period"]) * (seg(t, G["in"][1], G["in"][1] + 0.4) - seg(t, G["out"][0] - 0.3, G["out"][0]))
    up, pitch = kicks(t, P["kicks"])   # the gun answers the draw and the seat
    p = HP + (CP - HP) * w + drift + np.array([0, up, 0])
    q = view_turn(qpart(HQ, CQ, wr), [[[1, 0, 0], pitch]])
    return p, q


GRIP_IN = v(P["gripIn"])
PIVOT = v(P["magPivot"])


def mag_rest(t, drop=0.0):
    return part_rest(*gun(t), GRIP_IN, PIVOT, (0.0, -drop, 0.0))


# ---- magazine in the view
S = P["show"]
showP = v(S["pos"])
showQ0 = view_turn(np.array([0, 0, 0, 1.0]), S["turn"])


def show_pose(t):
    """At the show spot: a slow turn about the view's up so the side and the rounds catch the light; it leaves and returns to rest."""
    p, q = showP.copy(), showQ0
    for a, b, turns, shift in S["moves"]:
        s = seg(t, a, b)
        q = qpart(q, view_turn(q, turns), s)
        p = p + v(shift) * s
    return p, q


M = P["magTimes"]
OUT = P["drawOut"]


def drop(t):
    """How far the magazine is below its seat: out with a smooth start and finish, in speeding up to a hard stop."""
    if t <= M["release"] or t >= M["seat"]:
        return 0.0
    if t <= M["out"]:
        return OUT * seg(t, M["release"], M["out"])
    if t <= M["push"]:
        return OUT
    u = (t - M["push"]) / (M["seat"] - M["push"])
    return OUT * (1 - u ** 2)


def mag_view(t):
    # the lift starts before the draw ends and the push before the return ends, so the magazine never stops between them
    under = lambda x: mag_rest(x, drop(x))
    if t <= M["lift"]:
        return under(t)
    if t <= M["up"]:                       # from under the well up to the show spot, dipping first (it comes up from below)
        return blend_path(under, show_pose, t, M["lift"], M["up"], P["dip"], *P["turnUp"])
    if t <= M["back"]:
        return show_pose(t)
    if t <= M["under"]:                    # back under the well, lined up with it while it already starts in
        return blend_path(show_pose, under, t, M["back"], M["under"], P["dip"], *P["turnBack"])
    return under(t)


def mag_key(t):
    return part_move_key(t, *mag_view(t), *gun(t), GRIP_IN, PIVOT)


# ---- off hand
GR = P["grip"]
FOREP, FOREQ = v(P["offOnGun"]["pos"]), v(P["offOnGun"]["rot"])


def on_fore(t):
    gp, gq = gun(t)
    return gp + qrot(gq, FOREP), qmul(gq, FOREQ)


def on_mag(t):
    p, q = mag_view(t)
    return p + qrot(q, v(GR["pos"])), qmul(q, v(GR["rot"]))


H = P["hand"]
fingers_hold, fingers_in = GR["fingers"], {**GR["fingers"], **GR["inGun"]}


def held(t, elbow, shape):
    return bound_key(t, "@mag", (GR["pos"], GR["rot"]), shape, elbow)


E = P["elbows"]
going = im.carry(on_fore, H["leave"], on_mag, H["on"], P["handDip"], E["fore"], E["onGun"], P["offFingers"], fingers_in, settle=(0.1, 0.0))
coming = im.carry(on_mag, H["off"], on_fore, H["home"], P["handDip"], E["onGun"], E["fore"], fingers_in, P["offFingers"], settle=(0.0, 0.1))
holding = [held(t, e, fingers_in if shape == "in" else fingers_hold) for t, e, shape in E["along"]]
clip["off"] = [{"t": 0.0}, {"t": H["leave"]}] + going + holding + coming + [{"t": H["home"]}, {"t": END}]
clip["grip"] = [{"t": 0.0}, {"t": END}]

g0, g1 = G["in"][0], G["out"][1]
clip["gun"] = [{"t": 0.0}] + im.view_keys(gun, g0, g1) + [{"t": END}]
clip["move"] = {"@mag": [{"t": 0.0}] + [mag_key(t) for t in times(M["release"] - 0.1, M["seat"] + 0.1)] + [{"t": END}]}
# the item view widens exactly as the gun goes into the look and narrows as it comes back (the plugin's own edge is 0.15 s)
VR = P["viewRatio"]
clip["itemFovScale"] = [{"t": 0.0, "scale": 1.0}] + [
    {"t": round(float(t), 4), "scale": round(1 + (VR - 1) * (seg(t, *G["in"]) - seg(t, *G["out"])), 5)} for t in times(g0, g1)] + [{"t": END, "scale": 1.0}]
clip["cues"] =[{"t": M["release"] + 0.02, "cue": "mag-out"}, {"t": M["up"], "cue": "mag-look"}, {"t": M["seat"], "cue": "mag-seat"}]
out = Path(sys.argv[2]) if len(sys.argv) > 2 else im.WORK / "sniper-mag-check" / "sniper-mag-v6-local.json"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
print("ok", out)
