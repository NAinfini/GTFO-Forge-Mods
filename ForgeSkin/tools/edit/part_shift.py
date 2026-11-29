"""Moves a hand along a part it holds by an offset in the part's own axes over a window (smootherstep in and out): keys written in
that part get it as it is, "gun" keys and "view" keys get it turned by the part's posed rotation at that time (read from a posed
trace of the source), so the hand's way onto and off the part follows the new spot. For a part of the same kind but another
length (a longer magazine: the hand holds it further down). Several --shift may be given.
usage: part_shift.py src dst --gear N --part @mag [--track off] --shift x,y,z:a,b,c,d [--shift ...]"""
import sys, json, argparse
from pathlib import Path
import numpy as np
TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402
ap = argparse.ArgumentParser(); ap.add_argument("src"); ap.add_argument("dst"); ap.add_argument("--gear", type=int, required=True)
ap.add_argument("--part", required=True); ap.add_argument("--track", default="off"); ap.add_argument("--shift", action="append", required=True)
a = ap.parse_args()
S = [(np.array([float(v) for v in s.split(":")[0].split(",")]), [float(v) for v in s.split(":")[1].split(",")]) for s in a.shift]
clip = json.loads(Path(a.src).read_text(encoding="utf-8-sig"))
names = list(clip["parts"])
rows, _ = im._posed(str(a.src), a.gear)
T = np.array([im.row_time(r) for r in rows])


def part_R(t):
    r = rows[int(np.argmin(np.abs(T - t)))]
    q = im._q(r["parts"][names.index(a.part)]["rot"])
    return np.column_stack([im.qrot(q, e) for e in np.eye(3)])


def gun_R(t):
    return im.gun_frame(rows[int(np.argmin(np.abs(T - t)))])[0]


n = 0
for k in clip[a.track]:
    off = sum((v * im.window(k["t"], *W) for v, W in S), np.zeros(3))
    fr = k.get("in", "view")
    if not np.any(off) or "pos" not in k or fr not in (a.part, "gun", "view"):
        continue
    d = off if fr == a.part else part_R(k["t"]) @ off
    if fr == "gun":
        d = gun_R(k["t"]).T @ d
    k["pos"] = im.r6(np.array(k["pos"]) + d); n += 1
Path(a.dst).write_text(json.dumps(clip, ensure_ascii=False, separators=(",", ":")), encoding="utf-8", newline="")
print("keys moved", n)
