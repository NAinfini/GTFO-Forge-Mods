"""Spread a hand's turn evenly over a view segment, through local view entries in the layer:
python layer_smooth_turn.py <motion> <hand> <a> <b> <t1,t2,... | all> [via x,y,z | arc:sx,sy,sz] [--linear] [--write]

Builds the layer (with the adapter's frame_at, as the action table does) and on the built track takes the hand's view keys at a
and b; at each t it puts a local entry ("in": "view") whose turn is the even (smootherstep) slerp from a's turn to b's and whose
place is the built key's own (the path stays, only the wrist's turn is spread). Earlier view entries of this hand in [a, b] are
replaced. arc: the elbow goal goes round the shoulder (s, view space)-to-hand line at an even angle the short way, its
distance from the line eased between the ends, so the arm's plane turns at one rate. Builds into artifacts/work/inspect-layer/<motion>/<motion>.json; --write writes Core and saves the layer."""
import sys
import numpy as np
from lay_common import L, PROJECT, frame_at, finish, motion_file, seen, im
im.usage(__doc__, 5)

args = [x for x in sys.argv[1:] if x not in ("--write", "--linear")]
linear = "--linear" in sys.argv  # the elbow goal moves at an even pace (a smootherstep crowds its swing into the middle frames)
write = "--write" in sys.argv
m, hand, a, b = args[0], args[1], float(args[2]), float(args[3])
arc = np.array([float(x) for x in args[5][4:].split(",")]) if len(args) > 5 and args[5].startswith("arc:") else None
via = [float(x) for x in args[5].split(",")] if len(args) > 5 and arc is None else None  # the elbow goal passes this point (a pole swung across the arm flips it)
s0 = seen(m)
base, layer, base_bytes = L.base_of(PROJECT, m, motion_file(m))
fa = frame_at(m)
layer["entries"] = [e for e in layer["entries"] if not (e.get("hand") == hand and e.get("in") == "view" and a - 1e-4 <= e["time"] <= b + 1e-4)]
track = sorted(L.build(base, layer["entries"], lambda s: None, fa)[hand], key=lambda k: k["t"])
ka, kb = L.value_at(track, a), L.value_at(track, b)
ts = [k["t"] for k in track if a + 1e-4 < k["t"] < b - 1e-4] if args[4] == "all" else [float(x) for x in args[4].split(",")]
if not ka or not kb or ka.get("in") != "view" or kb.get("in") != "view":
    sys.exit(f"{hand} is not in the view at {a} and {b}")


def arc_elbow(p0, p2, hand_at, w):
    ax = (hand_at - arc) / np.linalg.norm(hand_at - arc)
    def split(p):
        v = p - arc
        h = v @ ax
        r = v - ax * h
        return h, np.linalg.norm(r), r / np.linalg.norm(r)
    h0, r0, d0 = split(p0)
    h2, r2, d2 = split(p2)
    ang = np.arccos(np.clip(d0 @ d2, -1, 1)) * w
    n = np.cross(d0, d2)
    n = n / np.linalg.norm(n)
    d = d0 * np.cos(ang) + np.cross(n, d0) * np.sin(ang) + n * (n @ d0) * (1 - np.cos(ang))
    return arc + ax * (h0 + (h2 - h0) * w) + d * (r0 + (r2 - r0) * w)


for t in ts:
    k = L.value_at(track, t)
    u = (t - a) / (b - a)
    sm = u * u * u * (u * (u * 6 - 15) + 10)
    se = u if linear else sm
    e = {"time": round(t, 4), "hand": hand, "in": "view", "pos": [float(x) for x in k["pos"]],
         "rot": [float(x) for x in L.qslerp(ka["rot"], kb["rot"], sm)], "by": "mag lane: turn spread over the approach"}
    if "elbow" in ka and "elbow" in kb:  # the elbow's goal moves as evenly, or the forearm swings round in a few frames
        p0, p2 = ka["elbow"], kb["elbow"]
        if arc is not None:
            e["elbow"] = [float(x) for x in arc_elbow(np.array(p0), np.array(p2), np.array(k["pos"], float), se)]
        else:
            p1 = via or L.lerp(p0, p2, 0.5)
            e["elbow"] = [float((1 - se) ** 2 * x + 2 * (1 - se) * se * y + se * se * z) for x, y, z in zip(p0, p1, p2)]
    L.put(layer, e)
finish(m, base, base_bytes, layer, fa, s0 if write else False)

