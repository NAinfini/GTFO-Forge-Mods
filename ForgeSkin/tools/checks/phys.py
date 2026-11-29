"""Per-frame speed readout of a traced motion (motion-<gear>.jsonl from passthru/inspect_trace).

Prints, per channel (gun pos, gun rot, grip, off), the speed curve summary and every frame where the speed
jumps (a step in velocity between consecutive 60 fps frames larger than `--jump` of the channel's peak), plus
start/end speeds. Also the off hand's screen position (|x|,|y| > 1 = out of picture) at each jump.
"""
import json, math, sys, argparse

ap = argparse.ArgumentParser()
ap.add_argument("jsonl")
ap.add_argument("--jump", type=float, default=0.35)
ap.add_argument("--curve", action="store_true")
a = ap.parse_args()

rows = [json.loads(l) for l in open(a.jsonl, encoding="utf-8") if l.strip()]

def qang(q1, q2):
    d = abs(sum(x * y for x, y in zip(q1, q2)))
    return math.degrees(2 * math.acos(min(1.0, d)))

def scr(p, th):
    z = max(p[2], 1e-3)
    return (p[0] / z / th / (16 / 9), p[1] / z / th)

ch = {"gun": [], "gunrot": [], "grip": [], "off": []}
ts = [r["time"] for r in rows]
for i in range(1, len(rows)):
    dt = ts[i] - ts[i - 1] or 1 / 60
    c0, c1 = rows[i - 1]["ctl"], rows[i]["ctl"]
    ch["gun"].append(math.dist(c0["gun"]["at"], c1["gun"]["at"]) / dt)
    ch["gunrot"].append(qang(c0["gun"]["rot"], c1["gun"]["rot"]) / dt)
    ch["grip"].append(math.dist(c0["grip"]["at"], c1["grip"]["at"]) / dt)
    ch["off"].append(math.dist(c0["off"]["at"], c1["off"]["at"]) / dt)

for k, v in ch.items():
    pk = max(v) or 1
    unit = "deg/s" if k == "gunrot" else "m/s"
    print(f"{k:7s} peak {pk:7.2f} {unit} at {ts[v.index(pk)+1]:.3f}  start {v[0]:.2f} end {v[-1]:.2f}")
    for i in range(1, len(v)):
        if abs(v[i] - v[i - 1]) > a.jump * pk and pk > (30 if k == "gunrot" else 0.05):
            o = rows[i + 1]["ctl"]["off"]["at"]
            sx, sy = scr(o, rows[i + 1]["viewTanHalf"])
            print(f"   jump {k} at {ts[i+1]:.3f}: {v[i-1]:.2f} -> {v[i]:.2f}   off screen ({sx:+.2f},{sy:+.2f})")
    if a.curve:
        print("   " + " ".join(f"{x:.1f}" for x in v[::3]))
