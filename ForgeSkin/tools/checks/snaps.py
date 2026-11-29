"""Frames where a hand jumps: python snaps.py <clip> <gear> [side] [deg] [mm]
Replays every frame and prints the frame-to-frame hand turn and move past the limits (default 15 deg, 40 mm per 1/60 s)."""
import sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im
im.usage(__doc__, 2)

clip, gear = sys.argv[1], int(sys.argv[2])
side = sys.argv[3] if len(sys.argv) > 3 else "Left"
deg = float(sys.argv[4]) if len(sys.argv) > 4 else 15.0
mm = float(sys.argv[5]) if len(sys.argv) > 5 else 40.0
import json
dur = max(k["t"] for k in json.load(open(clip, encoding="utf-8"))["gun"])
_, rows, _ = im._replay(clip, gear, ",".join(f"{i / 60:.6f}" for i in range(int(dur * 60) + 1)), "snaps")
prev = None
for r in rows:
    b = r["bones"]
    A, p = im._bone_axes(b[side + "Hand"]), im._bone_at(b[side + "Hand"])
    if prev is not None:
        d = np.degrees(np.arccos(np.clip((np.trace(prev[0].T @ A) - 1) / 2, -1, 1)))
        m = np.linalg.norm(p - prev[1]) * 1000
        if d > deg or m > mm:
            print(f"t={im.row_time(r):.3f} turn {d:.1f} deg move {m:.0f} mm")
    prev = (A, p)
print("checked", len(rows), "frames")
