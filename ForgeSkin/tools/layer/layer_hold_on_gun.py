"""Carry one view-space hand pose with the gun over a span, through local view entries in the layer:
python layer_hold_on_gun.py <motion> <hand> <source time> <a> <b> [<from> [<to>]] [--write]

The hand's built pose (place, turn, elbow goal) at <source time> is taken relative to the gun there and replayed relative to the
gun at every view key of that hand in [a, b], so the hand stays where it was put on the gun while the gun turns. The entry at the
source time itself is left as it is; the layer eases the span's ends in and out over LOCAL. --write writes Core and saves the layer."""
import os, sys
import numpy as np
from lay_common import L, PROJECT, finish, frame_at, motion_file, seen, im
im.usage(__doc__, 5)

args = [x for x in sys.argv[1:] if x != "--write"]
write = "--write" in sys.argv
m, hand, T0, a, b = args[0], args[1], float(args[2]), float(args[3]), float(args[4])
# optional: start coming to the hold at A0 and finish leaving it at B1 (defaults: no own approach, the layer's LOCAL ease)
A0 = float(args[5]) if len(args) > 5 else a
B1 = float(args[6]) if len(args) > 6 else b
# env ROT_LEAD (share of the approach the turn takes, default 1) and ELBOW_VIA (x,y,z view offset the elbow swings through)
ROT_LEAD = float(os.environ.get("ROT_LEAD", "1"))
ROT_LONG = bool(os.environ.get("ROT_LONG"))
ROT_TWIST = bool(os.environ.get("ROT_TWIST"))  # approach turns about the forearm first, then swings (twist-swing split)
ELBOW_VIA = [float(x) for x in os.environ["ELBOW_VIA"].split(",")] if os.environ.get("ELBOW_VIA") else None
s0 = seen(m)
base, layer, base_bytes = L.base_of(PROJECT, m, motion_file(m))
fa = frame_at(m)
layer["entries"] = [e for e in layer["entries"] if not (e.get("hand") == hand and e.get("in") == "view" and A0 - 1e-4 <= e["time"] <= B1 + 1e-4
                                                        and abs(e["time"] - T0) > 1e-4 and e.get("by", "").startswith("mag lane"))]
built = L.build(base, layer["entries"], lambda s: None, fa)
track = sorted(built[hand], key=lambda k: k["t"])
guns = sorted((k for k in built["gun"] if "pos" in k and k.get("in", "view") == "view"), key=lambda k: k["t"])


def gun_at(t):
    g = L.value_at(guns, t)
    return L.pose4(g["pos"], g["rot"])


k0 = L.value_at(track, T0)
own0 = next((e for e in layer["entries"] if e.get("hand") == hand and abs(e["time"] - T0) < 1e-4), None)
G0inv = np.linalg.inv(gun_at(T0))
rel = G0inv @ L.pose4(k0["pos"], k0["rot"])
erel = G0inv @ np.r_[k0["elbow"], 1.0] if "elbow" in k0 else None
n = 0
for k in track:
    t = k["t"]
    if not (A0 - 1e-4 <= t <= B1 + 1e-4) or abs(t - T0) < 1e-4 or k.get("in", "view") != "view" or "pos" not in k:
        continue
    G = gun_at(t)
    M = G @ rel
    w = L.ease((t - A0) / (a - A0)) if t < a and a > A0 else L.ease((B1 - t) / (B1 - b)) if t > b and B1 > b else 1.0
    wr = w  # the turn's own weight: ROT_LEAD < 1 turns the hand (and so the forearm) in that share of the approach, before it closes in
    if t < a and a > A0 and ROT_LEAD < 1.0:
        wr = L.ease((t - A0) / ((a - A0) * ROT_LEAD))
    if w < 1.0:  # coming to the hold or leaving it: from the hand's own key to the held pose, eased
        K = L.pose4(k["pos"], k["rot"])
        qa, qb = L.quat(K[:3, :3]), L.quat(M[:3, :3])
        qs = L.qslerp(qa, qb, wr)
        if ROT_LONG and t < a:  # turn the long way round (the other way past the forearm)
            qa_, qb_ = np.array(qa), np.array(qb)
            if qa_ @ qb_ > 0:
                qb_ = -qb_
            th = np.arccos(np.clip(qa_ @ qb_, -1, 1))
            qs = list((np.sin((1 - wr) * th) * qa_ + np.sin(wr * th) * qb_) / np.sin(th))
        if ROT_TWIST and t < a and "elbow" in k:  # first turn about the forearm (elbow to wrist), then swing the rest
            u = np.array(k["pos"]) - np.array(k["elbow"])
            u /= np.linalg.norm(u)
            rel_q = L.qmul(qb, [-qa[0], -qa[1], -qa[2], qa[3]])
            v = np.array(rel_q[:3])
            tw = L.qnorm(list((v @ u) * u) + [rel_q[3]])
            sw = L.qmul(rel_q, [-tw[0], -tw[1], -tw[2], tw[3]])
            x = (t - A0) / (a - A0)
            s1, s2 = L.ease(x / 0.6), L.ease((x - 0.4) / 0.6)
            I = [0.0, 0.0, 0.0, 1.0]
            ang = 2 * np.arctan2(np.linalg.norm(tw[:3]), tw[3])  # twist angle about +axis (sign by the axis' direction)
            ax = np.array(tw[:3]) / (np.linalg.norm(tw[:3]) or 1)
            if ROT_LONG:
                ang -= 2 * np.pi if ang > 0 else -2 * np.pi
            h = ang * s1 / 2
            twq = list(ax * np.sin(h)) + [float(np.cos(h))]
            qs = L.qmul(L.qslerp(I, sw, s2), L.qmul(twq, qa))
        M = L.pose4(L.lerp(K[:3, 3].tolist(), M[:3, 3].tolist(), w), qs)
    q = np.array(L.quat(M[:3, :3]))
    e = {"time": round(t, 4), "hand": hand, "in": "view", "pos": [float(x) for x in M[:3, 3]],
         "rot": [float(x) for x in (q if q @ np.array(k0["rot"]) >= 0 else -q)], "by": f"mag lane: held on the gun as at {T0}"}
    if erel is not None:
        held = (G @ erel)[:3].tolist()
        el = L.lerp(k["elbow"], held, wr) if "elbow" in k else held
        if t < a and ELBOW_VIA:  # the elbow swings out through a via offset on the way in (0 at both ends)
            el = [x + 4 * w * (1 - w) * v for x, v in zip(el, ELBOW_VIA)]
        e["elbow"] = [float(x) for x in el]
    if own0 and own0.get("fingers"):  # the entry's own finger values (the built key's are in the motion's form, not the layer's)
        e["fingers"] = own0["fingers"]
    L.put(layer, e)
    n += 1
print(m, f"{n} keys held on the gun over {a}-{b} as at {T0}")
finish(m, base, base_bytes, layer, fa, s0 if write else False)
