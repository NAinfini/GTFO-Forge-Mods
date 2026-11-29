"""Render a clip with inspect_trace at the given times (front view, plain) and tile the frames into one labelled grid.
usage: grid.py <clip> <gear> <out dir> <times a,b,c | from:to:step> [--width 480] [--cols 6] [--view V]"""
import sys, subprocess, argparse, glob, os
from pathlib import Path
from PIL import Image, ImageDraw
TOOLS = Path(__file__).resolve().parents[1]
WT = TOOLS.parents[2]
ap = argparse.ArgumentParser(); ap.add_argument("clip"); ap.add_argument("gear"); ap.add_argument("out"); ap.add_argument("times")
ap.add_argument("--width", default="480"); ap.add_argument("--cols", type=int, default=6); ap.add_argument("--view")
a = ap.parse_args()
if ":" in a.times:
    f, t, s = map(float, a.times.split(":")); ts = []
    while f <= t + 1e-9: ts.append(round(f, 4)); f += s
else:
    ts = [float(x) for x in a.times.split(",")]
cmd = [sys.executable, str(TOOLS / "inspect_trace.py"), a.clip, "--gear", a.gear, "--times", ",".join(map(str, ts)),
       "--plain", "--width", a.width, "--out", a.out]
if a.view: cmd.append(f"--view={a.view}")
subprocess.run(cmd, check=True, capture_output=True, cwd=WT)
fs = sorted(glob.glob(os.path.join(a.out, "frames", "*.png")), key=lambda p: float(Path(p).stem[1:]))
fs = [p for p in fs if round(float(Path(p).stem[1:]), 3) in [round(x, 3) for x in ts]]
W, H = Image.open(fs[0]).size
rows = (len(fs) + a.cols - 1) // a.cols
g = Image.new("RGB", (W * a.cols, H * rows), (30, 30, 30))
for i, p in enumerate(fs):
    im = Image.open(p); ImageDraw.Draw(im).text((6, 6), Path(a.clip).stem + " " + Path(p).stem, fill=(255, 255, 0))
    g.paste(im, ((i % a.cols) * W, (i // a.cols) * H))
dest = os.path.join(a.out, "grid.png"); g.save(dest); print(dest, len(fs))
