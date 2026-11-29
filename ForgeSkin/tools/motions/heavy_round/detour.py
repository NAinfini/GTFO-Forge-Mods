"""detour.py <clip> <gear> [iterations] [dx dy dz] [--keep a-b,...]: where passthru.py finds the off hand passing through a mesh it does not hold
on its way between holds, the hand's way (its view keys) bows out to the gun's side (default the gun's left and a little down,
in the gun's frame) over that stretch: eased in from 0.1 s before, flat over the stretch, eased out 0.1 s after. The bow grows by
the depth found plus 2 cm per iteration. Keys written in the gun, a part or the hold are left alone (holds stay exact).
--keep: seconds where the hand holds the round (no bow there; passthru does not see the round in the hand, so finds there are
left to the motion itself). The clip is rewritten in place.
The shipped heavy-round-16 is round2.py hj2.json 16, then detour.py <it> 16 9 --keep 0.55-3.62; 38 and 39 add the way -1 0.5 -0.5."""
import json, sys
from pathlib import Path
import numpy as np
here = Path(__file__).resolve().parent
sys.path.insert(0, str(here))
import hv  # noqa: E402
from hv import im  # noqa: E402
sys.path.insert(0, str(hv.TOOLS / "checks"))
import passthru  # noqa: E402

im.usage(__doc__, 2)
KEEP_ARG = sys.argv[sys.argv.index("--keep") + 1] if "--keep" in sys.argv else ""
sys.argv = [a for i, a in enumerate(sys.argv) if a != "--keep" and (i == 0 or sys.argv[i - 1] != "--keep")]

path, gear = Path(sys.argv[1]).resolve(), int(sys.argv[2])
iters = int(sys.argv[3]) if len(sys.argv) > 3 else 3
DIR = im.unit(np.array([float(x) for x in sys.argv[4:7]])) if len(sys.argv) > 6 else im.unit(np.array([-1.0, -0.3, 0.0]))
EASE = 0.1
KEEP = [tuple(float(x) for x in w.split("-")) for w in KEEP_ARG.split(",") if w]
kept = lambda t: any(a <= t <= b for a, b in KEEP)
gap = lambda t: min([max(a - t, t - b) for a, b in KEEP] or [9.0])   # seconds to the nearest kept window


ease = im.smoothstep
bows = []   # (from, to, metres)
ORIG = json.loads(path.read_text(encoding="utf-8"))
# where a part rides the off hand (its move keys written in "off") the hand holds it: passthru.py still reports the hand inside
# that part's mesh there (a false find: a held thing may clip), and bowing the hand would drag the part through the gun
# (only the magazine has a mesh of its own here: a held round has none, so a find on the magazine while a round rides is real)
MAG = hv.gun_data(gear)["magMesh"]
RIDE = []
for part, keys in (ORIG.get("move") or {}).items():
    for a, b in zip(keys, keys[1:]):
        if part == "@mag" and a.get("in") == "off" and b.get("in") == "off":
            RIDE.append((a["t"] - 0.02, b["t"] + 0.02))
for a, b in zip(ORIG["off"], ORIG["off"][1:]):   # and where the hand is written in the magazine's frame: it holds it
    if a.get("in") == "@mag" and b.get("in") == "@mag":
        RIDE.append((a["t"] - 0.02, b["t"] + 0.02))
RIDE.sort()
merged = []
for a, b in RIDE:
    if merged and a <= merged[-1][1]:
        merged[-1][1] = max(merged[-1][1], b)
    else:
        merged.append([a, b])
RIDE = merged
riding = lambda e: e["mesh"] == MAG and any(a <= e["from"] and e["to"] <= b for a, b in RIDE)
for it in range(iters + 1):
    res = passthru.check(path, gear)
    ev = [e for e in res.get("events", []) if e["hand"] == "off" and not riding(e) and not (kept(e["from"]) or kept(e["to"]))]
    print(f"iteration {it}: {len(ev)} off-hand events" + "".join(f"\n   {e['from']:.3f}-{e['to']:.3f} {e['mesh']} {e['mm']} mm" for e in ev), flush=True)
    if not ev or it == iters:
        break
    for e in ev:
        for b in bows:
            if b[0] - 0.05 <= e["to"] and e["from"] <= b[1] + 0.05:   # the same stretch: widen and deepen its bow
                b[0], b[1] = min(b[0], e["from"]), max(b[1], e["to"])
                b[2] += e["mm"] / 1000 * 0.6 + 0.01
                break
        else:
            bows.append([e["from"], e["to"], e["mm"] / 1000 + 0.02])
    rows, _ = im._posed(str(path), gear)
    rts = np.array([im.row_time(r) for r in rows])
    clip = json.loads(json.dumps(ORIG))
    for k in clip["off"]:
        if k.get("in") != "view" or "pos" not in k:
            continue
        t = k["t"]
        if kept(t):
            continue
        w = 0.0
        amt = 0.0
        for a, b, m in bows:
            x = ease((t - (a - EASE)) / EASE) * ease(((b + EASE) - t) / EASE)
            x *= ease(gap(t) / EASE)   # the bow eases to nothing at a kept window
            if x * m > amt:
                amt, w = x * m, x
        if amt <= 0:
            continue
        r = rows[int(np.argmin(abs(rts - t)))]
        h = r["ctl"]["head"]
        d = im.qrot(im.qinv(h["rot"]), im.qrot(r["gun"]["rot"], DIR))
        k["pos"] = [round(float(p + amt * x), 6) for p, x in zip(k["pos"], d)]
    path.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
