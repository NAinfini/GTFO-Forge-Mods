"""Give a motion another motion's view path for one hand over [a, b], through local view entries in the layer:
python layer_copy_approach.py <src motion> <dst motion> <hand> <a> <b> [--write]

The source's built keys (place, turn, elbow goal) over [a, b] are carried onto the destination's view keys; the difference between
the two at a and at b is blended across the span (linear in place and elbow, slerp in turn), so the path starts and ends on the
destination's own keys. For two motions that share a grip and a start, where the source's approach already reads well. Earlier
view entries of this hand in [a, b] are replaced; --write writes Core and saves the layer."""
import sys
from lay_common import L, PROJECT, frame_at, finish, motion_file, seen, im
im.usage(__doc__, 5)

args = [x for x in sys.argv[1:] if x != "--write"]
write = "--write" in sys.argv
src, m, hand, a, b = args[0], args[1], args[2], float(args[3]), float(args[4])
sb, sl, _ = L.base_of(PROJECT, src, motion_file(src))
st = sorted(L.build(sb, sl["entries"], lambda s: None, frame_at(src))[hand], key=lambda k: k["t"])
s0 = seen(m)
base, layer, base_bytes = L.base_of(PROJECT, m, motion_file(m))
fa = frame_at(m)
layer["entries"] = [e for e in layer["entries"] if not (e.get("hand") == hand and e.get("in") == "view" and a - 1e-4 <= e["time"] <= b + 1e-4)]
track = sorted(L.build(base, layer["entries"], lambda s: None, fa)[hand], key=lambda k: k["t"])
ends = []
for t in (a, b):
    k, s = L.value_at(track, t), L.value_at(st, t)
    if not k or not s or k.get("in") != "view" or s.get("in") != "view":
        sys.exit(f"{hand} is not in the view at {t} in both motions")
    ends.append(([x - y for x, y in zip(k["pos"], s["pos"])], L.qmul(L.qnorm(k["rot"]), L._qinv(s["rot"])),
                 [x - y for x, y in zip(k["elbow"], s["elbow"])] if "elbow" in k and "elbow" in s else None))
(dpa, dqa, dea), (dpb, dqb, deb) = ends
for k in track:
    t = k["t"]
    if not a + 1e-4 < t < b - 1e-4:
        continue
    s = L.value_at(st, t)
    u = (t - a) / (b - a)
    dp = L.lerp(dpa, dpb, u)
    e = {"time": round(t, 4), "hand": hand, "in": "view", "pos": [float(x + y) for x, y in zip(s["pos"], dp)],
         "rot": [float(x) for x in L.qnorm(L.qmul(L.qslerp(dqa, dqb, u), L.qnorm(s["rot"])))], "by": f"mag lane: approach of {src}"}
    if dea is not None and "elbow" in s:
        e["elbow"] = [float(x + y) for x, y in zip(s["elbow"], L.lerp(dea, deb, u))]
    L.put(layer, e)
finish(m, base, base_bytes, layer, fa, s0 if write else False)
