"""Move the elbow goal of a hand's existing layer entry: python layer_set_elbow.py <motion> <hand> <time> <dx,dy,dz> [--write]
The entry keeps its hand key and grip; only its elbow goal (view space) moves by the offset, e.g. the elbow sunk under a hold that
reads ulnar."""
import sys
from lay_common import L, PROJECT, finish, frame_at, motion_file, seen, im
im.usage(__doc__, 4)

args = [x for x in sys.argv[1:] if x != "--write"]
write = "--write" in sys.argv
m, hand, T = args[0], args[1], float(args[2])
d = [float(x) for x in args[3].split(",")]
s0 = seen(m)
base, layer, base_bytes = L.base_of(PROJECT, m, motion_file(m))
e = next(e for e in layer["entries"] if e.get("hand") == hand and abs(e["time"] - T) < 1e-4)
e["elbow"] = [float(x + y) for x, y in zip(e["elbow"], d)]
print(m, hand, T, "elbow ->", [round(x, 4) for x in e["elbow"]])
finish(m, base, base_bytes, layer, frame_at(m), s0 if write else False)
