"""spear-look redesign: the spear lies across the view, head up to the left, held at the butt (right hand, lower right) and the front
(left hand, 40 cm on). It canted to show one face, then both hands roll their forearms (within +-45 degrees) and the shaft turns
a half turn through the loosened fists to show the other face; back, and handed home. python look2.py <gear> [out]"""
import json, math, os, sys
from pathlib import Path
import numpy as np
import spear as S
from spear import v, seg, qmul, qrot, qinv, qpart, axis, unit
S.im.usage(__doc__, 1)

P = dict(end=5.6, tin=(0.1, 0.85), tout=(4.7, 5.5), widen=2.0,
         pr=[0.20, -0.22, 0.50], d=[-0.88, 0.38, 0.28], yr=-0.30, yo=0.10,
         rg=[(0.1, 0), (0.9, -45), (1.7, -45), (3.0, 135), (3.9, 135), (4.4, 0)],     # the spear's roll about its length
         rh=[(0.1, 0), (1.5, 0), (3.0, 42), (3.9, 15), (4.0, 0), (4.5, 0)],        # the hands' (forearms') roll
         lose=[(1.45, 0), (1.8, 1), (2.9, 1), (3.2, 0), (3.8, 0), (4.1, 1), (4.8, 1), (5.1, 0)],
         loosen=0.55, bias={"grip": [0.2, -0.10, 0], "off": [0, -0.10, 0]}, rhb={"grip": 0, "off": 0}, arc=[0, 0.0, 0.08])
P.update(json.loads(os.environ.get("LK", "{}")))


def curve(keys, t):
    """Smooth (smootherstep) path through (time, value) keys, held outside."""
    if t <= keys[0][0]:
        return keys[0][1]
    for (t0, a), (t1, b) in zip(keys, keys[1:]):
        if t <= t1:
            return a + (b - a) * S.smootherstep((t - t0) / (t1 - t0)) if hasattr(S, "smootherstep") else a + (b - a) * ((t - t0) / (t1 - t0))
    return keys[-1][1]


def build(g):
    sp = S.Spear(g)
    T = {"in": P["tin"], "out": P["tout"]}
    d0 = unit(v(P["d"]))
    PR = v(P["pr"])
    nat = {h: sp.native[h][0][1] for h in ("grip", "off")}
    slide = {"grip": P["yr"] - nat["grip"], "off": P["yo"] - nat["off"]}
    rg = lambda t: curve(P["rg"], t)
    rh = lambda t: curve(P["rh"], t)
    lw = lambda t: curve(P["lose"], t)
    sway = lambda t: v([0.004, 0.003, 0.0]) * math.sin(2 * math.pi * t / 2.6) * S.weight(T, t)

    def look(t):
        q = S.aim(sp, d0, rg(t))
        return sp.place(P["yr"], PR + sway(t), q), q
    gun = S.entered(sp, T, look, 0.12, P["arc"])

    loose = {h: sp.loose_fingers(h, P["loosen"]) for h in ("grip", "off")}

    def hand(h):
        def f(t):
            w = S.weight(T, t)
            pos, rot = sp.on_shaft(h, slide[h] * w, rh(t) + P["rhb"][h] * w - rg(t), 0.008 * lw(t))
            return {"frame": "gun", "pos": pos, "rot": rot, "elbow": {"bias": P["bias"][h]},
                    "fingers": S.blend_f(sp.fingers[h], loose[h], lw(t))}
        return f

    g0, g1, END = T["in"][0], T["out"][1], P["end"]
    clip = {"gear": [g], "interpolation": "linear"}
    clip["gun"] = S.gun_track(gun, g0, g1, END)
    clip["grip"] = S.hand_track(hand("grip"), g0 + 0.1, g1 - 0.1, END, sp, gun, "grip")
    clip["off"] = S.hand_track(hand("off"), g0 + 0.1, g1 - 0.1, END, sp, gun, "off")
    clip["itemFovScale"] = S.fov_track(lambda t: 1 + (P["widen"] - 1) * S.weight(T, t), g0, g1, END)
    clip["cues"] = [{"t": 1.7, "cue": "turn"}, {"t": 3.0, "cue": "turn"}]
    out = Path(sys.argv[2] if len(sys.argv) > 2 else S.OUT / f"spear-look2-{g}.json")
    out.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
    print("ok", out)


build(int(sys.argv[1]))
