"""A template clip carried onto another gun of the same kind of magazine: python mag_copy_clip.py <template id> <template gear> <gear> <out.json> [params.json]

Everything of the template is kept (the gun's look path, the magazine's path in the gun, the hands bound to the gun and the magazine,
the item view, head and cues); only the ends are carried to the target gun's own hold: the gun's view keys and the off hand's view
keys get the difference between the two guns' holds added in full at the hold end, eased out (smootherstep) over the entry and
eased in over the exit, so the motion leaves and meets the target's own hold without a jump.
params.json (optional): {"gun_in": [t0, t1], "gun_out": [t0, t1], "off_in": [t0, t1], "off_out": [t0, t1], "elbow": [[t0, t1, [dx, dy, dz]], ...]}
`elbow` adds an offset to the off hand's elbow targets between t0 and t1 (eased in and out over 0.15 s at each end)."""
import json, subprocess, sys, re
from pathlib import Path
import numpy as np
TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im
import inspect_trace as trace
im.usage(__doc__, 4)

tpl, tgear, gear, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), Path(sys.argv[4])
P = {"gun_in": [0.05, 0.45], "gun_out": [3.5, 4.2], "off_in": [0.1167, 0.45], "off_out": [3.6, 4.1267], "elbow": []}
if len(sys.argv) > 5:
    P.update(json.loads(Path(sys.argv[5]).read_text(encoding="utf-8")))
clip = json.loads(trace.motion_file(tpl).read_text(encoding="utf-8"))


def hold(g):
    text = subprocess.run([sys.executable, str(TOOLS / "inspect_trace.py"), "hold", str(g), tpl], capture_output=True, text=True, encoding="utf-8").stdout
    got = {}
    for name in ("gun", "off"):
        m = re.search(rf"^{name}\s+(\{{.*?\}})", text, re.M)
        got[name] = json.loads(m.group(1))
    return got


a, b = hold(tgear), hold(gear)


def delta(name):
    pa, pb = np.array(a[name]["pos"]), np.array(b[name]["pos"])
    qa, qb = im.unit(np.array(a[name]["rot"])), im.unit(np.array(b[name]["rot"]))
    if np.dot(qa, qb) < 0:
        qb = -qb
    return pb - pa, im.qmul(qb, im.qinv(qa))


def weight(t, win_in, win_out):
    if t <= win_in[1]:
        return 1 - im.smootherstep(min(1, max(0, (t - win_in[0]) / (win_in[1] - win_in[0]))))
    if t >= win_out[0]:
        return im.smootherstep(min(1, max(0, (t - win_out[0]) / (win_out[1] - win_out[0]))))
    return 0.0


ident = np.array([0, 0, 0, 1.0])
for track, win_in, win_out in (("gun", P["gun_in"], P["gun_out"]), ("off", P["off_in"], P["off_out"])):
    dp, dq = delta(track)
    for k in clip[track]:
        if k.get("in", "view") != "view" or "pos" not in k:
            continue
        w = weight(k["t"], win_in, win_out)
        if w <= 0:
            continue
        k["pos"] = im.r5(np.array(k["pos"]) + dp * w)
        k["rot"] = im.r6(im.qmul(im.qpart(ident, dq, w), im.unit(np.array(k["rot"]))))
for t0, t1, d in P["elbow"]:
    for k in clip["off"]:
        if "elbow" in k and k.get("in") != "hold":
            w = im.ramp(k["t"], t0, t0 + 0.15) - im.ramp(k["t"], t1 - 0.15, t1)
            if w > 0:
                k["elbow"] = im.r5(np.array(k["elbow"]) + np.array(d) * w)
slap = P.get("slap")  # {"shift": m, "in": [a, b], "out": [c, d], "keys": [t0, t1]}: the base of a longer magazine lies `shift` lower
if slap:
    gun_keys = [k for k in clip["gun"] if k.get("in", "view") == "view" and "rot" in k]
    for k in clip["off"]:
        t = k["t"]
        if k.get("in") == "@mag" and slap["keys"][0] - 1e-4 <= t <= slap["keys"][1] + 1e-4:
            k["pos"] = im.r5(np.array(k["pos"]) - np.array([0, slap["shift"], 0]))
        elif k.get("in", "view") == "view" and "pos" in k:
            w = im.ramp(t, *slap["in"]) - im.ramp(t, *slap["out"])
            if w > 0:
                g = min(gun_keys, key=lambda x: abs(x["t"] - t))
                k["pos"] = im.r5(np.array(k["pos"]) + im.qrot(im.unit(np.array(g["rot"])), [0, -slap["shift"] * w, 0]))
clip["gear"] = [gear]
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(clip, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("wrote", out, "gun delta", [round(float(x), 4) for x in delta("gun")[0]], "off delta", [round(float(x), 4) for x in delta("off")[0]])

