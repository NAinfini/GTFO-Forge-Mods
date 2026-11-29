"""Carry a hand's built view pose from one motion to another relative to a part both guns have:
python layer_carry_hand.py <src motion> <time> <hand> <part> <dst motion> [--write]

The source's built hand (place, turn, elbow goal) at <time> is taken relative to <part> there (the adapter's frame_at), and put on
the destination's <part> at the same time as a local view entry; the fingers are the source entry's at that time, when it has one.
For a twin motion on another gun (same timing, the part where the hand rests in another place)."""
import json, sys
import numpy as np
from lay_common import L, PROJECT, finish, frame_at, motion_file, seen, im
im.usage(__doc__, 5)

args = [x for x in sys.argv[1:] if x != "--write"]
write = "--write" in sys.argv
src, T, hand, part, dst = args[0], float(args[1]), args[2], args[3], args[4]
sb, sl, _ = L.base_of(PROJECT, src, motion_file(src))
sfa = frame_at(src)
k = L.value_at(sorted(L.build(sb, sl["entries"], lambda s: None, sfa)[hand], key=lambda k: k["t"]), T)
rel = np.linalg.inv(L.rigid(sfa(part, T))) @ L.pose4(k["pos"], k["rot"])
erel = np.linalg.inv(L.rigid(sfa(part, T))) @ np.r_[k["elbow"], 1.0]
own = next((e for e in sl["entries"] if e.get("hand") == hand and abs(e["time"] - T) < 1e-4), None)
s0 = seen(dst)
base, layer, base_bytes = L.base_of(PROJECT, dst, motion_file(dst))
fa = frame_at(dst)
D = L.rigid(fa(part, T))
M = D @ rel
e = {"time": T, "hand": hand, "in": "view", "pos": [float(x) for x in M[:3, 3]], "rot": [float(x) for x in L.quat(M[:3, :3])],
     "elbow": [float(x) for x in (D @ erel)[:3]], "from": f"{src}@{T} on {part}"}
if own and own.get("fingers"):
    e["fingers"] = own["fingers"]
L.put(layer, e)
print(dst, hand, T, "carried from", src, "on", part)
finish(dst, base, base_bytes, layer, fa, s0 if write else False)
