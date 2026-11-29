"""Measure, and with --fit refit, the hand entries a motion's layer copied from another motion ("from"):
python layer_fit_copies.py <motion> [--fit] [--write]
Without --fit it only prints how far the posed palm is from each copied entry's grip (the action table's fitting loop, one pass).
--fit runs the loop (lay_common.align) on them and builds; --write also writes Core and saves the layer."""
import sys
from lay_common import L, PROJECT, align, finish, frame_at, motion_file, seen, im
im.usage(__doc__, 1)

m, fit, write = sys.argv[1], "--fit" in sys.argv, "--write" in sys.argv
s0 = seen(m)
base, layer, base_bytes = L.base_of(PROJECT, m, motion_file(m))
fa = frame_at(m)
copies = [e for e in layer["entries"] if e.get("from") and "grip" in e and "palmInHand" in e]
print(m, "copied entries:", [(e["hand"], e["time"], e["from"]) for e in copies])
align(m, base, layer, fa, copies, fit=fit)
if fit:
    finish(m, base, base_bytes, layer, fa, s0 if write else False)
