"""Shared bits of the heavy (gear 16, 38, 39, 43) inspect scripts: each gun's measured hold, grip point, off hand on the gun,
part pivots and boxes, read from the gun's read back (Inspect.DevGun) and `inspect_trace.py hold`. Candidate for
inspect_motion.py: `gun_data(gear)` (a gun's hold and parts as numbers a motion script starts from), `write_clip`, `fov_track`.
The readings are cached in artifacts/work/inspect-motions/heavy_round/guns.json (delete it after a new read back).
"""
import glob
import json
import math
import re
import subprocess
import sys
from pathlib import Path

import numpy as np

TOOLS = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402
import inspect_trace  # noqa: E402
from inspect_motion import qmul, qinv, qrot, axis, qpart, r5, r6, smootherstep, times, view_turn  # noqa: E402,F401

WT = im.CHECKOUT
OUTDIR = im.WORK / "inspect-motions" / "heavy_round"   # never Core: a written clip is copied there by hand or through the layer
CACHE = OUTDIR / "guns.json"
v = im.vec
seg = im.ramp


def _hold(gear):
    out = subprocess.run([sys.executable, str(TOOLS / "inspect_trace.py"), "hold", str(gear)], capture_output=True, text=True,
                         encoding="utf-8", cwd=WT).stdout
    d = {}
    for line in out.splitlines():
        m = re.match(r"(gun|grip|off)\s+(\{.*?\})(?:\s+in gun: (\{.*\}))?\s*$", line)
        if m:
            d[m.group(1)] = json.loads(m.group(2))
            if m.group(3):
                d[m.group(1) + "InGun"] = json.loads(m.group(3))
        m = re.match(r"fingers\s+(grip|off)\s+\"fingers\": (\{.*?\})\s+\(", line)
        if m:
            d[m.group(1) + "Fingers"] = json.loads(m.group(2))
    return d


def gun_data(gear):
    cache = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    if str(gear) in cache:
        return cache[str(gear)]
    f = glob.glob(str(inspect_trace.source_root() / "forge-skin/inspect-rigs/guns" / f"gun-{gear}-*.json"))[0]
    rb = json.loads(Path(f).read_text(encoding="utf-8"))
    r = rb["rig"]
    gq, ga, gp = v(r["gun"]), v(r["gunAt"]), v(r["gripArm"]["target"])
    h = _hold(gear)
    nodes = {n["name"]: n for n in rb["nodes"]}
    mag = rb["nodes"][rb["special"]["@mag"]]
    meshes = {m["mesh"]: m for m in rb["meshes"] if m.get("mesh")}
    magmesh = next(m for k, m in meshes.items() if k.startswith("Mag_"))
    d = {
        "gear": gear,
        "holdPos": h["gun"]["pos"], "holdRot": h["gun"]["rot"],
        "gripIn": r5(qrot(qinv(gq), gp - ga)),
        "offOnGun": h["offInGun"], "offFingers": h["offFingers"], "gripFingers": h["gripFingers"],
        "offElbow": r["offArm"]["elbow"], "offShoulder": r["offArm"]["shoulder"], "gripShoulder": r["gripArm"]["shoulder"],
        "magPivot": mag["at"], "magTurn": mag["turn"], "magLo": magmesh["lo"], "magHi": magmesh["hi"], "magMesh": magmesh["mesh"],
        "se": nodes["Front_SE"]["at"],
        "sight": nodes["Sight_Align"]["at"] if "Sight_Align" in nodes else None,
        "muzzle": max(m["hi"][2] for m in rb["meshes"]),
        "meshes": {k: [m["lo"], m["hi"]] for k, m in meshes.items()},
    }
    ch = nodes.get("Front_MachineGun_ChargingHandle_2")
    if ch:
        d["handle"] = {"node": "Front_MachineGun_ChargingHandle_2", "at": ch["at"], "lo": meshes[ch["name"]]["lo"], "hi": meshes[ch["name"]]["hi"]}
    elif "Front_MachineGun_1_Bolt_1" in nodes:   # (a gun with neither has no machine-gun handle: no "handle")
        b = meshes.get("Front_MachineGun_1_Bolt_1")
        d["handle"] = {"node": "Front_MachineGun_1_Bolt_1", "at": nodes["Front_MachineGun_1_Bolt_1"]["at"], "lo": b["lo"], "hi": b["hi"]}
    cache[str(gear)] = d
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps(cache, indent=1), encoding="utf-8")
    return d


def fov_track(f, t0, t1, end, step=1 / 60):
    """itemFovScale keys from a scale function f(t) (1 outside t0..t1), first and last key 1."""
    return [{"t": 0.0, "scale": 1.0}] + [{"t": round(float(t), 4), "scale": round(float(f(t)), 5)} for t in times(t0, t1, step) if 0 < t < end] + [{"t": end, "scale": 1.0}]


def write_clip(clip, name, outdir=None):
    out = Path(outdir or OUTDIR) / f"{name}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
    return out


def turns_in_view(q, turns):
    """view_turn with "barrel"/"top"/"side" as an axis: the gun's own z / y / x as it lies in the view under q."""
    named = {"barrel": [0, 0, 1.0], "top": [0, 1.0, 0], "side": [1.0, 0, 0]}
    out = q
    for ax, deg in turns:
        a = qrot(q, named[ax]) if isinstance(ax, str) else ax
        out = qmul(axis(a, deg), out)
    return out


def cant_gun(P, D):
    """The gun from the hold to a cant pose and back (P: cant {shift, turn}, gunTimes {in, out}, turnLead, sway, kicks), the turn
    leading the travel on the way in and trailing it on the way out; jolts from kicks ring on top. Returns gun(t)."""
    HP, HQ = v(D["holdPos"]), v(D["holdRot"])
    C = P["cant"]
    if "barrel" in C:   # a gun key: the gun's point C["centreIn"] at view C["centre"], the bore along C["barrel"], the top toward C["up"]
        if C.get("centreIn") == "grip":   # the grip point moved by C["gripShift"] from the hold
            CP, CQ = im.gun_key(HP + v(C["gripShift"]), v(D["gripIn"]), C["barrel"], C["up"], v(D["gripIn"]))
        else:
            CP, CQ = im.gun_key(C["centre"], C["centreIn"], C["barrel"], C["up"], v(D["gripIn"]))
    else:
        CP, CQ = HP + v(C["shift"]), turns_in_view(HQ, C["turn"])
    G, lead = P["gunTimes"], P.get("turnLead", 0.08)
    sway, kk = P.get("sway"), P.get("kicks", [])

    def gun(t):
        w = seg(t, *G["in"]) - seg(t, *G["out"])
        wr = seg(t, G["in"][0], G["in"][1] - lead) - seg(t, G["out"][0] + lead, G["out"][1])
        drift = np.zeros(3)
        if sway:
            drift = v(sway["amp"]) * math.sin(2 * math.pi * (t - G["in"][1]) / sway["period"]) * (seg(t, G["in"][1], G["in"][1] + 0.4) - seg(t, G["out"][0] - 0.3, G["out"][0]))
        up, pitch = im.kicks(t, kk)
        p = HP + (CP - HP) * w + drift + np.array([0, up, 0])
        q = view_turn(qpart(HQ, CQ, wr), [[[1, 0, 0], pitch]])
        return p, q
    return gun


def head_track(HD, end, step=1 / 30):
    """A head track that turns by HD["rot"] (and moves HD.get("pos")) in over HD["in"] and back over HD["out"]."""
    keys = [{"t": 0.0}]
    for t in times(HD["in"][0], HD["out"][1], step)[1:-1]:
        w = seg(t, *HD["in"]) - seg(t, *HD["out"])
        k = {"t": round(float(t), 4), "rot": r5(v(HD["rot"]) * w)}
        if "pos" in HD:
            k["pos"] = r5(v(HD["pos"]) * w)
        keys.append(k)
    return keys + [{"t": end}]


def part_pivot(D, names):
    """The middle of the union box of the read back meshes named (the plugin's default "centre" pivot of a part)."""
    lo = np.min([D["meshes"][n][0] for n in names], axis=0)
    hi = np.max([D["meshes"][n][1] for n in names], axis=0)
    return (lo + hi) / 2


def carry_via(f0, t0, f1, t1, vias, elbow0, elbow1, fingers0, fingers1, step=1 / 60, settle=(0.0, 0.0), turn_window=(0.0, 1.0)):
    """im.carry with waypoints: vias = [(fraction of the way, fn(t) -> view point)], e.g. a point beside the foregrip in the gun's
    frame so the hand comes in from outside the magazine. The turn runs over turn_window of the way."""
    (p0, q0), (p1, q1) = f0(t0), f1(t1)
    pts = [(t0, p0, im.velocity(f0, t0))]
    for u, fn in vias:
        t = t0 + u * (t1 - t0)
        pts.append((t, fn(t), None))
    pts.append((t1, p1, im.velocity(f1, t1)))
    pos = im.Spline(pts)
    turn = im.TurnSpline([(t0, q0), (t1, q1)])
    out = []
    a, b = turn_window
    for t in times(t0, t1, step)[1:-1]:
        if t < t0 + settle[0] or t > t1 - settle[1]:
            continue
        s = smootherstep((t - t0) / (t1 - t0))
        w = smootherstep(min(1.0, max(0.0, ((t - t0) / (t1 - t0) - a) / (b - a))))
        out.append({"t": round(float(t), 4), "in": "view", "pos": r5(pos.at(t)), "rot": r6(turn.at(t0 + w * (t1 - t0))),
                    "fingers": fingers0(s) if callable(fingers0) else im.blend_fingers(fingers0, fingers1, s), "elbow": r5(np.array(elbow0) + (np.array(elbow1) - np.array(elbow0)) * s)})
    return out
