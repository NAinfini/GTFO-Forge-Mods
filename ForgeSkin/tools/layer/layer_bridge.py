"""Bridge a one-frame jump inside a hand's view segment, on the base of a motion under the owner's layer:
python layer_bridge.py <motion> <hand> <a> <b> [part] [--write]

The base's view keys of <hand> strictly inside (a, b) become an eased blend (smoothstep) of its keys at a and b: place and elbow
goal lerp, turn slerp, fingers lerp. With <part> (held in that hand over [a, b]), the part's keys in [a, b] are replaced by keys at
every hand key time whose local pose blends the same way, so what is in the hand moves with it. a and b are base keys of one
frame; b - a is the transition (at least 0.08 s). The owner's entries are left as they are; --write writes Core and saves the layer
with the new base."""
import json, sys
import numpy as np
from scipy.spatial.transform import Rotation as R, Slerp
from lay_common import L, PROJECT, finish, frame_at, motion_file, seen, im
im.usage(__doc__, 4)

args = [x for x in sys.argv[1:] if x != "--write"]
write = "--write" in sys.argv
m, hand, ta, tb = args[0], args[1], float(args[2]), float(args[3])
part = args[4] if len(args) > 4 else None
E = 1e-4
ease = lambda u: u * u * (3 - 2 * u)


def blend(a, b, u, like):
    k = dict(like)
    k["pos"] = [round(float(x), 6) for x in np.array(a["pos"]) * (1 - u) + np.array(b["pos"]) * u]
    k["rot"] = [round(float(x), 7) for x in Slerp([0, 1], R.from_quat([a["rot"], b["rot"]]))([u])[0].as_quat()]
    if "elbow" in a and "elbow" in b:
        k["elbow"] = [round(float(x), 6) for x in np.array(a["elbow"]) * (1 - u) + np.array(b["elbow"]) * u]
    if "fingers" in a and "fingers" in b:
        fa, fb = a["fingers"], b["fingers"]
        k["fingers"] = {n: [round(x * (1 - u) + y * u, 4) for x, y in zip(fa[n], fb[n])] if isinstance(fa[n], list)
                        else round(fa[n] * (1 - u) + fb[n] * u, 4) for n in fa}
    return k


def sample(keys, t):
    """The track's pose at t (linear between keys, as the clip's interpolation is)."""
    keys = [k for k in keys if "pos" in k]
    i = max(j for j, k in enumerate(keys) if k["t"] <= t + E)
    a, b = keys[i], keys[min(i + 1, len(keys) - 1)]
    return blend(a, b, 0.0 if b["t"] == a["t"] else (t - a["t"]) / (b["t"] - a["t"]), a)


s0 = seen(m)
base, layer, _ = L.base_of(PROJECT, m, motion_file(m))
H = base[hand]
A = next(k for k in H if abs(k["t"] - ta) < E)
B = next(k for k in H if abs(k["t"] - tb) < E)
if A.get("in") != "view" or B.get("in") != "view" or tb - ta < 0.08 - E:
    sys.exit(f"{hand} at {ta} and {tb} must both be view keys at least 0.08 s apart")
times = [k["t"] for k in H if ta - E <= k["t"] <= tb + E]
for i, k in enumerate(H):
    if ta + E < k["t"] < tb - E:
        H[i] = blend(A, B, ease((k["t"] - ta) / (tb - ta)), k)
said = f"{hand} bridged {ta}-{tb} over {len(times) - 2} keys"
if part:
    P = base["move"][part]
    pa, pb = sample(P, ta), sample(P, tb)
    if pa.get("in") != hand or pb.get("in") != hand:
        sys.exit(f"{part} is not in the {hand} hand at {ta} and {tb}")
    new = [dict(blend(pa, pb, ease((t - ta) / (tb - ta)), pa), t=t) for t in times]
    base["move"][part] = sorted([k for k in P if not ta - E <= k["t"] <= tb + E] + new, key=lambda k: k["t"])
    said += f", {part} carried with it"
print(m, "|", said, flush=True)
finish(m, base, json.dumps(base, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), layer, frame_at(m), s0 if write else False)
