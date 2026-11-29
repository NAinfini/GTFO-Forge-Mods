"""Move a hand at one moment by an offset in the part it is held in, as a local part entry in the layer:
python layer_part_nudge.py <motion> <hand> <part> <time> <dx,dy,dz> [<t1,t2,...>] [--write]

The built key of that hand at <time> (written in <part>) moved by the offset (the part's axes, m) goes into the layer as a local
entry; the layer eases it in and out. Entries at t1, t2, ... hold the built key there as it is, so the move stays between them
(a slap: in at the stroke, out after it). Entries this script put earlier for this hand are replaced."""
import sys
from lay_common import L, PROJECT, finish, frame_at, motion_file, seen, im
im.usage(__doc__, 5)

args = [x for x in sys.argv[1:] if x != "--write"]
write = "--write" in sys.argv
m, hand, part, T = args[0], args[1], args[2], float(args[3])
d = [float(x) for x in args[4].split(",")]
keep = [float(x) for x in args[5].split(",")] if len(args) > 5 else []
s0 = seen(m)
base, layer, base_bytes = L.base_of(PROJECT, m, motion_file(m))
fa = frame_at(m)
tag = "mag lane: nudged in the part"
layer["entries"] = [e for e in layer["entries"] if not (e.get("hand") == hand and e.get("by") == tag)]
built = L.build(base, layer["entries"], lambda s: None, fa)
track = [k for k in built[hand] if k.get("in") == part]
# written as local view entries (a part entry would be a grip for the whole segment): the key put into the view by the part's frame
for t, off in [(T, d)] + [(t, [0.0, 0.0, 0.0]) for t in keep]:
    k = L.value_at(track, t)
    F = fa(part, t)
    if k is None or F is None:
        print(m, f"no {hand} key in {part} at {t}: skipped")
        continue
    M = F @ L.pose4([a + b for a, b in zip(k["pos"], off)], k["rot"])
    q = L.quat(M[:3, :3])
    e = {"time": round(t, 4), "hand": hand, "in": "view", "pos": [float(x) for x in M[:3, 3]], "rot": [float(x) for x in q], "by": tag}
    if "elbow" in k:
        e["elbow"] = [float(x) for x in k["elbow"]]
    L.put(layer, e)
print(m, hand, part, T, "moved by", d, "held at", keep)
finish(m, base, base_bytes, layer, fa, s0 if write else False)
