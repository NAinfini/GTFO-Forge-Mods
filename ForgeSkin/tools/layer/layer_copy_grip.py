"""Copy one owner hand entry from a motion's layer into other motions' layers and build them:
python layer_copy_grip.py <src motion> <time> <hand> <dst motion[@time]>... [--write]

The entry (hand key in its part, fingers, elbow, grip, palmInHand) goes into each destination layer at the same time, or at the
time after @ (layer.put; a motion may be named twice for two segments); a grip the action table derived for that segment (layer
"derived", from the grip library, no elbow) gives way to it,
the layer is built onto that motion's base (layer.base_of) with the adapter's frame_at into
artifacts/work/inspect-layer/<motion>/<motion>.json. --write also writes Core and saves the layer (Core's hash = builtHash)."""
import copy, json, sys
from lay_common import L, PROJECT, WT, align, frame_at, finish, motion_file, seen, im
im.usage(__doc__, 4)

args = [x for x in sys.argv[1:] if x not in ("--write", "--rebox")]
write = "--write" in sys.argv
rebox = "--rebox" in sys.argv  # the parts differ in shape: carry the grip by the part's box (owner_grips' rule) before fitting
import owner_grips as og  # noqa: E402


def gear_of(m):
    return json.loads(motion_file(m).read_text(encoding="utf-8"))["gear"][0]

src, T, hand, dsts = args[0], float(args[1]), args[2], args[3:]
own = json.loads(L.layer_files(PROJECT, src)[0].read_text(encoding="utf-8"))
e = next(e for e in own["entries"] if e.get("hand") == hand and abs(e["time"] - T) < 1e-4)
entry = {k: copy.deepcopy(v) for k, v in e.items() if k not in ("ergo", "off", "derived", "keep", "source", "span")}
entry["from"] = f"{src}@{T}"
by_motion = {}
for d in dsts:
    m, _, at = d.partition("@")
    by_motion.setdefault(m, []).append(float(at) if at else T)
for m, times in by_motion.items():
    s = seen(m)
    base, layer, base_bytes = L.base_of(PROJECT, m, motion_file(m))
    fa = frame_at(m)
    put = []
    for t in times:
        put.append({**copy.deepcopy(entry), "time": t})
        L.put(layer, put[-1])
        gone = [e for e in layer.get("derived", []) if e.get("hand") == hand and e["span"][0] - 1e-4 <= t <= e["span"][1] + 1e-4]
        for e in gone:
            print(m, "derived grip", e["source"], "over", e["span"], "gives way to", entry["from"])
        layer["derived"] = [e for e in layer.get("derived", []) if e not in gone]
    if rebox and m != src:  # the grip keeps its distance to the part's faces it touches: x to the low side, y to the bottom, z to the middle
        lo0, hi0, _ = og.part_box(gear_of(src), {"nodes": [entry["in"]], "pivot": "node"})
        lo1, hi1, _ = og.part_box(gear_of(m), {"nodes": [entry["in"]], "pivot": "node"})
        for e in put:
            g = e["grip"]["pos"]
            e["grip"]["pos"] = [float(lo1[0] + g[0] - lo0[0]), float(lo1[1] + g[1] - lo0[1]),
                                float((lo1[2] + hi1[2]) / 2 + g[2] - (lo0[2] + hi0[2]) / 2)]
            print(m, "grip moved by the part's box:", [round(x, 4) for x in g], "->", [round(x, 4) for x in e["grip"]["pos"]])
    if m != src and all("grip" in e for e in put):  # another gun: its part differs, so the hand key is fitted to the grip here
        align(m, base, layer, fa, put)
    finish(m, base, base_bytes, layer, fa, s if write else False)
