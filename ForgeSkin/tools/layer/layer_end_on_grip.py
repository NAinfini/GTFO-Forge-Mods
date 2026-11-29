"""Put a hand's view key on the grip it meets next (or left last), through a local view entry in the layer:
python layer_end_on_grip.py <motion> <hand> <view time> <grip time> [--ride] [--write]

The built key at <grip time> (held in a part) is carried into the view with the adapter's frame_at, and the view key at
<view time> is set to that place and turn (elbow goal too), so the approach arrives on the grip instead of jumping onto it in one
frame (the base's approach may end elsewhere: the layer bends it by the base's own jump). --write writes Core and saves the layer."""
import sys
import numpy as np
from lay_common import L, PROJECT, frame_at, finish, motion_file, seen, im
im.usage(__doc__, 4)

args = [x for x in sys.argv[1:] if x not in ("--write", "--ride")]
ride = "--ride" in sys.argv  # the hand already rides on the part: its grip pose carried by the part as it is at <view time>
write = "--write" in sys.argv
m, hand, Tv, Tg = args[0], args[1], float(args[2]), float(args[3])
s0 = seen(m)
base, layer, base_bytes = L.base_of(PROJECT, m, motion_file(m))
fa = frame_at(m)
layer["entries"] = [e for e in layer["entries"] if not (e.get("hand") == hand and e.get("in") == "view" and abs(e["time"] - Tv) < 1e-4)]
track = sorted(L.build(base, layer["entries"], lambda s: None, fa)[hand], key=lambda k: k["t"])
kv = next(k for k in track if abs(k["t"] - Tv) < 1e-4)
kg = next(k for k in track if abs(k["t"] - Tg) < 1e-4)
F = fa(kg["in"], Tv if ride else Tg)
if kv.get("in") != "view" or F is None:
    sys.exit(f"{hand} at {Tv} is not in the view, or {kg.get('in')} has no frame at {Tg}")
M = L.rigid(F) @ L.pose4(kg["pos"], kg["rot"])
q = L.quat(M[:3, :3])
e = {"time": round(Tv, 4), "hand": hand, "in": "view", "pos": [float(x) for x in M[:3, 3]], "rot": [float(x) for x in q],
     "by": "mag lane: approach ends on the grip"}
if "elbow" in kg and "elbow" in kv:
    e["elbow"] = [float(x) for x in kg["elbow"]]
L.put(layer, e)
finish(m, base, base_bytes, layer, fa, s0 if write else False)
