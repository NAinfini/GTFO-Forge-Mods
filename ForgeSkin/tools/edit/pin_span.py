"""Pins a hand to the gun over a span: drops the track's keys strictly between --from and --until and puts a copy of the key at
--from (same frame, pose, elbow and fingers) at --until, so the hand stays where it was on the gun and then goes on to the
track's next key. usage: pin_span.py src dst --track off --from 0.12 --until 1.45"""
import json, argparse, copy
from pathlib import Path
ap = argparse.ArgumentParser(); ap.add_argument("src"); ap.add_argument("dst"); ap.add_argument("--track", default="off")
ap.add_argument("--from", dest="a", type=float, required=True); ap.add_argument("--until", dest="b", type=float, required=True)
ap.add_argument("--next", type=float, help="also drop keys between --until and this time, so the hand's move takes that long")
ap.add_argument("--fps", type=float, default=0, help="also write the pinned key at this rate over the span, so later edits can shape it")
x = ap.parse_args()
clip = json.loads(Path(x.src).read_text(encoding="utf-8-sig"))
K = clip[x.track]
src = min(K, key=lambda k: abs(k["t"] - x.a))
assert abs(src["t"] - x.a) < 1e-3, f"no key at {x.a}"
end = x.next if x.next else x.b
keep = [k for k in K if not (x.a < k["t"] < end)]
pin = copy.deepcopy(src); pin["t"] = round(x.b, 6)
keep.append(pin)
if x.fps:
    n = int((x.b - x.a) * x.fps)
    for i in range(1, n):
        q = copy.deepcopy(src); q["t"] = round(x.a + (x.b - x.a) * i / n, 6); keep.append(q)
keep.sort(key=lambda k: k["t"])
clip[x.track] = keep
Path(x.dst).write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8", newline="")
print("keys", len(K), "->", len(keep), "pin from", src["t"], "at", x.b, "next", min((k["t"] for k in keep if k["t"] > x.b), default=None))
