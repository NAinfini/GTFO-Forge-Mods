"""Move a hand's elbow goal at one view key, through a local view entry in the layer:
python layer_elbow_at.py <motion> <hand> <time> <toward time | x,y,z> <w> [--write]

The entry keeps the built key's place and turn and puts its elbow goal w of the way to the elbow goal at <toward time>, so part
of an elbow swing that is due later happens earlier (the layer eases it in and out over LOCAL). Builds like the other layer
scripts; --write writes Core and saves the layer."""
import sys
from lay_common import L, PROJECT, frame_at, finish, motion_file, seen, im
im.usage(__doc__, 5)

args = [x for x in sys.argv[1:] if x != "--write"]
write = "--write" in sys.argv
m, hand, T, w = args[0], args[1], float(args[2]), float(args[4])
goal = [float(x) for x in args[3].split(",")] if "," in args[3] else None  # a point in the view (the swing's way round) or a later key's elbow
s0 = seen(m)
base, layer, base_bytes = L.base_of(PROJECT, m, motion_file(m))
fa = frame_at(m)
layer["entries"] = [e for e in layer["entries"] if not (e.get("hand") == hand and e.get("in") == "view" and abs(e["time"] - T) < 1e-4)]
track = sorted(L.build(base, layer["entries"], lambda s: None, fa)[hand], key=lambda k: k["t"])
k = L.value_at(track, T)
goal = goal or L.value_at(track, float(args[3])).get("elbow")
if not k or k.get("in") != "view" or "elbow" not in k or goal is None:
    sys.exit(f"{hand} has no view key with an elbow at {T}")
L.put(layer, {"time": round(T, 4), "hand": hand, "in": "view", "pos": [float(x) for x in k["pos"]], "rot": [float(x) for x in k["rot"]],
              "elbow": [float(x) for x in L.lerp(k["elbow"], goal, w)], "by": "mag lane: elbow swing begun earlier"})
finish(m, base, base_bytes, layer, fa, s0 if write else False)
