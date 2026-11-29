"""Rifle magazine slap to the 63@3.45 rule: python mag_slap.py <in.json> <out.json> [params.json]

<in.json> already carries the slap grip in the gun frame (owner_grips.py fit slap --apply, then shifted so the palm is under the base).
The hand comes in `ready` m below the contact (gun -y) still moving and drives up into the base accelerating (ready_end -> hit,
`drive` the share of its entry speed; a ready_end after gun_from parks the hand there, which reads as waiting under the magazine),
stays on it to `stay`, drops `drop` m by `gun_end` and the clip's own return follows. The approach in the view is squeezed into
[`approach_from`, its own end] so the hand leaves the hold late and travels fast; its keys after `approach_end` (and the return's
before `return_start`) are dropped so the hand turns into the slap grip over a 0.2 s cross-frame blend (the squeezed approach ends
nowhere near the ready pose: with its keys kept the hand jumps 54 deg / 11 cm in the 0.02 s to the first gun key). The gun takes the hit: it is pushed up and tips
its muzzle up (`bump`, im.offer keys on the gun's view keys) and settles back."""
import json, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im
im.usage(__doc__, 2)

P = {"gun_from": 0.95, "gun_end": 1.6, "ready_end": 0.95, "drive": 0.5, "contact": [0, 0.028, 0.025], "hit": 1.25, "stay": 1.32, "ready": 0.08, "drop": 0.05,
     "approach_from": 0.6, "approach_end": 0.75, "return_start": 1.8, "bump": [{"at": [1.245, 1.275, 1.29, 1.55], "turn": [[[1, 0, 0], -3]], "shift": [0, 0.015, 0.005]}]}
src, out = sys.argv[1], Path(sys.argv[2])
if len(sys.argv) > 3:
    P.update(json.loads(Path(sys.argv[3]).read_text(encoding="utf-8")))
clip = json.loads(Path(src).read_text(encoding="utf-8"))
off = clip["off"]
seg = [k for k in off if k.get("in") == "gun" and P["gun_from"] - 1e-4 <= k["t"] <= P["gun_end"] + 1e-4]
hit = min(seg, key=lambda k: abs(k["t"] - P["hit"]))
# contact: the fitted slap grip leaves only the fingertips on the base (seen in game, 11-27); `contact` (gun frame, m) moves the
# hand so the finger roots and palm edge meet the base (measured on gear 5 in game)
pos, rot = np.array(hit["pos"], float) + np.array(P["contact"], float), hit["rot"]
down = np.array([0, -1.0, 0])


def at(t):
    if t <= P["ready_end"]:
        return pos + down * P["ready"]
    if t <= P["hit"]:
        u = (t - P["ready_end"]) / (P["hit"] - P["ready_end"])
        s = P["drive"] * u + (1 - P["drive"]) * u * u  # already moving when it comes in (drive), accelerating into the base
        return pos + down * P["ready"] * (1 - s)
    if t <= P["stay"]:
        return pos
    u = im.smootherstep((t - P["stay"]) / (P["gun_end"] - P["stay"]))
    return pos + down * P["drop"] * u


for k in seg:
    k["pos"], k["rot"] = im.r5(at(k["t"])), rot
# squeeze the approach (view keys before gun_from) into [approach_from, its end]
app = [k for k in off if k.get("in") == "view" and k["t"] < P["gun_from"]]
if app and P.get("approach_from"):
    a0, a1 = app[0]["t"], app[-1]["t"]
    for k in app:
        k["t"] = round(P["approach_from"] + (k["t"] - a0) * (a1 - P["approach_from"]) / (a1 - a0), 4)
    early = [k for k in off if "pos" not in k and 0 < k["t"] < P["approach_from"]]
    for k in early:
        off.remove(k)
if P.get("approach_end"):  # drop the approach's last view keys: the hand turns into the slap grip over a longer cross-frame blend
    off = [k for k in off if not (k.get("in") == "view" and P["approach_end"] < k["t"] < P["gun_from"])]
if P.get("return_start"):  # same at the exit: the return's first view keys go, the blend out of the grip is longer
    off = [k for k in off if not (k.get("in") == "view" and P["gun_end"] < k["t"] < P["return_start"])]
clip["off"] = sorted(off, key=lambda k: k["t"])
for k in clip["gun"]:
    if k.get("in", "view") == "view" and "pos" in k and P.get("bump"):
        shift, q = im.offer(k["t"], im.unit(np.array(k["rot"], float)), P["bump"])
        k["pos"], k["rot"] = im.r5(np.array(k["pos"]) + shift), im.r6(q)
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(clip, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("wrote", out)
