"""Shift (and optionally turn) every off-hand key written in one part frame.
usage: python shiftpart.py <in> <out> <part> <dx,dy,dz> [<ax,ay,az> <deg>]
The turn is about the part frame axis through the hand key position (hand turns in place), applied before the shift."""
import json, sys
import numpy as np
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402
im.usage(__doc__, 4)
from inspect_motion import qmul, axis  # noqa: E402

src, out, part = sys.argv[1:4]
dv = np.array([float(v) for v in sys.argv[4].split(",")])
q = None
if len(sys.argv) > 6:
    q = axis([float(v) for v in sys.argv[5].split(",")], float(sys.argv[6]))
d = json.load(open(src, encoding="utf-8"))
n = 0
for k in d["off"]:
    if k.get("in") == part:
        k["pos"] = [round(float(a + b), 5) for a, b in zip(k["pos"], dv)]
        if q is not None:
            k["rot"] = [round(float(v), 6) for v in qmul(q, k["rot"])]
        n += 1
json.dump(d, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(out, n, "keys")
