"""Worst wrist readings of both hands over a time span: python ergo_span.py <clip> <gear> <from> <to>"""
import re, subprocess, sys
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402
im.usage(__doc__, 4)
clip, gear, a, b = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
out = subprocess.run([sys.executable, str(TOOLS / "inspect_motion.py"), "ergo", clip, "--gear", gear],
                     capture_output=True, text=True, encoding="utf-8").stdout
worst = {}
for line in out.splitlines():
    m = re.match(r"t=\s*([\d.]+)\s+grip(.*?)\s+off(.*)", line)
    if not m or not a <= float(m.group(1)) <= b:
        continue
    t = float(m.group(1))
    for hand, part in (("grip", m.group(2)), ("off", m.group(3))):
        f = re.search(r"flex\s+([-+]?[\d.]+)\s+radial\s+([-+]?[\d.]+).*?roll\s+(\d+)", part)
        if not f:
            continue
        fl, ra, ro = float(f.group(1)), float(f.group(2)), int(f.group(3))
        for name, v in (("flex", fl), ("ext", -fl), ("radial", ra), ("ulnar", -ra), ("roll", ro)):
            if v > worst.get((hand, name), (-1e9, 0))[0]:
                worst[(hand, name)] = (v, t)
print(" ".join(f"{h}.{n} {v:.0f}@{t:.2f}" for (h, n), (v, t) in sorted(worst.items())))
