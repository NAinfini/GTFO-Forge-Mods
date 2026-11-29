"""revolver_far.py <clip.json> <out.json> '<params>': moves a revolver's look and spin out from the face (owner 11-27: R66 and 3RB
"too close to the face" in look+two spins and the infinite spin). Over the window the gun and both hands go out together by `push`
(view metres, eased in and out with smootherstep) and the item view widens by `fov` (the same ease, multiplied onto the clip's own
itemFovScale), so the whole picture reads farther away without the hand leaving the grip. A looping clip keeps the full push
through its loop so the loop's ends still meet.

params: {"push": [x, y, z], "fov": k, "in": [a, b], "out": [c, d]}; keys written in another frame than the view are left as they are
(they ride the gun)."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402

im.usage(__doc__, 2)
src, out = Path(sys.argv[1]), Path(sys.argv[2])
P = json.loads(sys.argv[3]) if len(sys.argv) > 3 else {}
clip = json.loads(src.read_text(encoding="utf-8"))
a, b = P["in"]
c, d = P["out"]
if clip.get("loop"):
    l0, l1 = clip["loop"]
    assert b <= l0 and c >= l1, "the push must be full through the loop"


def w(t):
    up = im.smootherstep(min(1.0, max(0.0, (t - a) / (b - a))))
    down = im.smootherstep(min(1.0, max(0.0, (t - c) / (d - c))))
    return up - down


push = P["push"]
skipped = 0
for track in ("gun", "grip", "off"):
    for k in clip.get(track, []):
        if "pos" not in k:
            continue
        if k.get("in", "view") != "view":
            skipped += 1
            continue
        s = w(k["t"])
        k["pos"] = [round(p + q * s, 5) for p, q in zip(k["pos"], push)]
if skipped:
    print(f"{skipped} keys in other frames than the view left as they are (they ride the gun)")
fov = P.get("fov", 1.0)
for k in clip.get("itemFovScale", []):
    k["scale"] = round(k["scale"] * (1 + (fov - 1) * w(k["t"])), 5)
out.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
print("ok", out)
