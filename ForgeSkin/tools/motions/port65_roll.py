"""The slug shotgun's port look (65): while the gun rolls to show its port, the off hand rolls round the pump instead of turning
with it, so the wrist is not bent back. python port65_roll.py <in.json> <out.json> <deg> [a b ramp]

Every gun-frame off key with a - ramp < t < b + ramp is turned `deg` (smoothstep in over [a - ramp, a], out over [b, b + ramp])
about the bore's axis (the gun's z through the pump's box centre, from the gun's read back, moved into the keys' gun frame by
-RightHand as the hand keys are); the palm stays on the pump. Elbow goals on the turned keys are dropped (inspect_arm sets the arm)."""
import json, sys
from pathlib import Path
import numpy as np
TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im, inspect_trace as it  # noqa: E402
im.usage(__doc__, 3)

src, out, deg = sys.argv[1], Path(sys.argv[2]), float(sys.argv[3])
a, b, ramp = (float(v) for v in sys.argv[4:7]) if len(sys.argv) > 6 else (1.15, 2.25, 0.3)
GUN = json.load(open(next((it.source_root() / "forge-skin" / "inspect-rigs" / "guns").glob("gun-65-*.json")), encoding="utf-8"))
OFFSET = -np.array(next(n["at"] for n in GUN["nodes"] if n["name"] == "RightHand"))
BORE = next((np.array(m["lo"]) + np.array(m["hi"])) / 2 for m in GUN["meshes"] if m["mesh"] == "Front_Shotgun_Pump_2") + OFFSET
d = json.loads(Path(src).read_text(encoding="utf-8"))
n = 0
for k in d["off"]:
    t = k["t"]
    if k.get("in") != "gun" or not a - ramp < t < b + ramp:
        continue
    w = 1.0 if a <= t <= b else (t - (a - ramp)) / ramp if t < a else (b + ramp - t) / ramp
    w = w * w * (3 - 2 * w)
    turn = im.axis([0.0, 0.0, 1.0], deg * w)
    p = np.array(k["pos"], float)
    k["pos"] = im.r5(BORE + im.qrot(turn, p - BORE))
    k["rot"] = im.r6(im.qmul(turn, im.unit(k["rot"])))
    k.pop("elbow", None)
    n += 1
with open(out, "w", encoding="utf-8", newline="\n") as f:
    json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
print(out, n, "keys turned", deg, "deg about", im.r5(BORE))
