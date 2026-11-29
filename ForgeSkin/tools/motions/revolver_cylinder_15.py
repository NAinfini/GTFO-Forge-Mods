"""revolver-cylinder-15 redone to GUIDE.md (所有者 11-27): one-handed flick open and flick shut, the gun shown before the face.
python revolver_cylinder_15.py [--write]

A new base from the old one: the gun leaves the hold for the show pose (the old base's own pose at 2.5 s) and stays before the
face; the right wrist winds up and flicks left (the crane swings out by inertia as the gun stops), the show, the left hand comes in
and pushes the drum once (the owner's 2.983 s hand, carried onto the new crane), the drum turns a few chambers and slows to a stop,
the hand leaves, the wrist winds up and flicks right (the crane swings shut as the gun stops), back to the hold. The left hand leaves
the gun at the start and is back on its hold before the end, parked out of the picture between (the old base's own park pose).
The layer keeps only the owner's 2.983 entry; its grip is carried onto the new crane and the action table's fitting re-runs."""
import copy, json, os, sys
import numpy as np
from scipy.interpolate import PchipInterpolator
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "layer"))
from lay_common import L, LAY, PROJECT, WT, align, finish, frame_at, gtfo, im, motion_file, seen  # noqa: E402
im.usage(__doc__, 0)

M = "revolver-cylinder-15"
write = "--write" in sys.argv
s0 = seen(M)
old, layer, _ = L.base_of(PROJECT, M, motion_file(M))
fa_old = frame_at(M)
built_old = json.loads(motion_file(M).read_bytes())
gear = old["gear"][0]
PUSH = 2.983
OWNER = [e for e in layer["entries"] if abs(e["time"] - PUSH) < 1e-3 and e.get("hand") == "off" and "mag lane" not in e.get("by", "")]
assert len(OWNER) == 1, OWNER
dropped = [e for e in layer["entries"] if e is not OWNER[0]]


def key(tr, t):
    return min((k for k in tr if "pos" in k), key=lambda k: abs(k["t"] - t))


def qm(a, b):
    return np.array(L.qmul(list(a), list(b)))


def slerp(a, b, w):
    return np.array(L.qslerp(list(a), list(b), float(w)))


def zrot(deg):
    h = np.radians(deg) / 2
    return np.array([0.0, 0.0, np.sin(h), np.cos(h)])


ss = im.smoothstep


def ramp(t, a, b):
    return ss((t - a) / (b - a))


def curve(pts):
    t, v = zip(*pts)
    f = PchipInterpolator(t, v)
    return lambda x: float(f(min(max(x, t[0]), t[-1])))


def fingers_mix(fa, fb, w):
    return {"turns": [list(slerp(a, b, w)) for a, b in zip(fa["turns"], fb["turns"])],
            "weights": [float((1 - w) * x + w * y) for x, y in zip(fa["weights"], fb["weights"])]}


times = [k["t"] for k in old["gun"] if "pos" in k]
T0, T1 = times[0], times[-1]
H0, H1, D = key(old["gun"], T0), key(old["gun"], T1), key(old["gun"], 2.5)
gH0, gH1, gD = key(old["grip"], T0), key(old["grip"], T1), key(old["grip"], 2.5)

# the wrist: roll about the bore (deg, + rolls the top left) and a small sideways throw (m, view x)
roll = curve([(T0, 0), (0.55, 0), (0.68, -12), (0.80, 22), (0.86, 19), (1.25, 0), (2.95, 0), (3.0, -1.5), (3.15, 0), (3.62, 0),
              (3.76, 12), (3.86, -18), (3.92, -15), (4.15, -4), (4.35, 0), (T1, 0)])
side = curve([(T0, 0), (0.55, 0), (0.68, 0.008), (0.80, -0.015), (1.25, 0), (3.62, 0), (3.76, -0.01), (3.86, 0.012), (4.05, 0), (T1, 0)])
crane = curve([(T0, 0), (0.80, 0), (0.90, 88), (1.0, 77), (1.1, 81), (1.2, 80), (3.84, 80), (3.92, 0), (T1, 0)])
SPIN, SPIN_T = 240.0, 0.8  # the push turns the drum four chambers, slowing to a stop


def drum(t):
    u = min(1.0, max(0.0, (t - PUSH) / SPIN_T))
    return -SPIN * (1 - (1 - u) ** 3)


def gun_at(t):
    a, b = ramp(t, T0, 0.6), ramp(t, 3.95, 4.35)
    pos = (1 - a) * np.array(H0["pos"]) + a * np.array(D["pos"])
    pos = (1 - b) * pos + b * np.array(H1["pos"])
    rot = slerp(slerp(H0["rot"], D["rot"], a), H1["rot"], b)
    rot = qm(rot, zrot(roll(t)))
    return pos + np.array([side(t), 0, 0]), rot / np.linalg.norm(rot), a, b


def rel(g, h):
    return qm(np.array([-g["rot"][0], -g["rot"][1], -g["rot"][2], g["rot"][3]]), h["rot"])


rH0, rH1, rD = rel(H0, gH0), rel(H1, gH1), rel(D, gD)
GRIP_STRAIGHT = float(os.environ.get("GRIP_STRAIGHT", "0"))
new = copy.deepcopy(old)
new["gun"], new["grip"], new["itemFovScale"] = [{"t": 0.0}], [{"t": 0.0}], []
new["move"] = {"a_RevolverFold": [{"t": 0.0}], "a_Drum": [{"t": 0.0}]}
for t in times:
    pos, rot, a, b = gun_at(t)
    new["gun"].append({"t": t, "pos": [round(float(x), 6) for x in pos], "rot": [round(float(x), 8) for x in rot]})
    hr = qm(rot, slerp(slerp(rH0, rD, a), rH1, b))
    el = (1 - a) * np.array(gH0["elbow"]) + a * np.array(gD["elbow"])
    el = (1 - b) * el + b * np.array(gH1["elbow"]) + np.array([side(t), 0, 0])
    # the right elbow is ours too: while shown, partly toward the forearm running on along the hand (a straighter wrist)
    straight = pos - 0.27 * np.array(im.qrot(list(hr / np.linalg.norm(hr)), (-1.0, 0.0, 0.0)))
    el = el + GRIP_STRAIGHT * a * (1 - b) * (straight - el)
    fg = fingers_mix(fingers_mix(gH0["fingers"], gD["fingers"], a), gH1["fingers"], b)
    new["grip"].append({"t": t, "pos": [round(float(x), 6) for x in pos], "rot": [round(float(x), 8) for x in hr / np.linalg.norm(hr)],
                        "elbow": [round(float(x), 6) for x in el], "fingers": fg})
    new["move"]["a_RevolverFold"].append({"t": t, "pos": [0.0, 0.0, 0.0], "rot": [round(float(x), 8) for x in zrot(crane(t))]})
    new["move"]["a_Drum"].append({"t": t, "pos": [0.0, 0.0, 0.0], "rot": [round(float(x), 8) for x in zrot(drum(t))]})
    new["itemFovScale"].append({"t": t, "scale": 1.0})
end = old["gun"][-1]["t"]
for tr in (new["gun"], new["grip"], new["move"]["a_RevolverFold"], new["move"]["a_Drum"]):
    tr.append({"t": end})
new["itemFovScale"] = [{"t": 0.0, "scale": 1}] + new["itemFovScale"] + [{"t": end, "scale": 1}]
new["cues"] = [{"t": 0.8, "cue": "crane-open"}, {"t": PUSH, "cue": "cylinder-spin"}, {"t": 3.92, "cue": "crane-close"}]

# the crane frames, old and new, from the parts' own poses (no hands needed)
work = LAY / M
work.mkdir(parents=True, exist_ok=True)
probe = work / "gunonly.json"
probe.write_text(json.dumps(new, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
fa_new = gtfo.frames_of(WT, gear, probe, PROJECT.resolve() / "缓存" / str(gear))
# the left hand's flick (所有者 11-27): in from the lower left, the index and middle fingers sweep the drum's left side the way it
# turns, never from behind the gun toward the right wrist. The hand's place and turn are ours; the owner's fingers (ring and
# little curled) stay. The fingertip's place in the hand was read once off a trace with those fingers.
Dn = L.rigid(fa_new("a_Drum", PUSH))
c, z = Dn[:3, 3], Dn[:3, 2]
left = np.array([-1.0, 0.0, 0.0]) + z * z[0]
left /= np.linalg.norm(left)
tan = -np.cross(z, left)  # the drum turns the negative way about its z: its left side moves this way
FL = [float(x) for x in os.environ.get("FLICK", "0.8,0.45,0.0,0.032").split(",")]  # fingers: right, up, along the bore; tip radius
fdir = im.unit(-left * FL[0] + np.array([0.0, 1.0, 0.0]) * FL[1] + z * FL[2])
n = tan - fdir * (tan @ fdir)
n /= np.linalg.norm(n)  # the pads face the way they push
R = np.column_stack([-fdir, -n, np.cross(-fdir, -n)])
TIP = np.array([-0.24839589007244883, -0.02713394099816907, 0.02682877120078099])  # LeftIndex4 in the left hand's frame
wrist = c + left * FL[3] - R @ TIP
push = {"pos": wrist, "rot": np.array(L.quat(R)), "elbow": wrist - 0.27 * fdir, "fingers": OWNER[0]["fingers"]}
park = key(old["off"], 0.5)
park = {"pos": np.array(park["pos"]), "rot": np.array(park["rot"]), "elbow": np.array(park["elbow"]), "fingers": park["fingers"]}
oh = key(old["off"], T1)
hold_rel = np.linalg.inv(L.pose4(H1["pos"], H1["rot"])) @ L.pose4(oh["pos"], oh["rot"])
hold_erel = np.linalg.inv(L.pose4(H1["pos"], H1["rot"])) @ np.r_[oh["elbow"], 1.0]
stroke = curve([(2.9, -0.012), (2.94, -0.012), (3.03, 0.025), (3.1, 0.025)])


qinv = im.qinv


LONG = [x == "1" for x in os.environ.get("TWIST_LONG", "0,0").split(",")]


def twist_path(a, b, u, long=False):
    w = ss(u)
    fu = np.array(a["pos"]) - np.array(a["elbow"])
    fu /= np.linalg.norm(fu)
    qa, qb = np.array(a["rot"]), np.array(b["rot"])
    r = qm(qb, qinv(qa))
    tw = np.r_[(r[:3] @ fu) * fu, r[3]]
    tw /= np.linalg.norm(tw)
    sw = qm(r, qinv(tw))
    ang = 2 * np.arctan2(np.linalg.norm(tw[:3]), tw[3])
    ax = tw[:3] / (np.linalg.norm(tw[:3]) or 1)
    if long:
        ang -= 2 * np.pi if ang > 0 else -2 * np.pi
    s1, s2 = ss(u / 0.6), ss((u - 0.4) / 0.6)
    twq = np.r_[ax * np.sin(ang * s1 / 2), np.cos(ang * s1 / 2)]
    rot = qm(slerp([0, 0, 0, 1], sw, s2), qm(twq, qa))
    return {"pos": (1 - w) * np.array(a["pos"]) + w * np.array(b["pos"]), "rot": rot,
            "elbow": (1 - w) * np.array(a["elbow"]) + w * np.array(b["elbow"]), "fingers": fingers_mix(a["fingers"], b["fingers"], ramp(u, 0.5, 1.0))}


def mix(a, b, w):
    return {"pos": (1 - w) * a["pos"] + w * b["pos"], "rot": slerp(a["rot"], b["rot"], w), "elbow": (1 - w) * a["elbow"] + w * b["elbow"],
            "fingers": fingers_mix(a["fingers"], b["fingers"], w)}


OLD_OFF = sorted((k for k in old["off"] if "pos" in k), key=lambda k: k["t"])
new_off = [k for k in old["off"] if k["t"] <= 0.5 + 1e-6]
for t in times:
    if t <= 0.5 + 1e-6:
        continue
    G = L.pose4(*gun_at(t)[:2])
    hp = G @ hold_rel
    hold = {"pos": hp[:3, 3], "rot": np.array(L.quat(hp[:3, :3])), "elbow": (G @ hold_erel)[:3], "fingers": oh["fingers"]}
    if 2.4 <= t < 3.6:
        # park to the drum and back: the turn split into a turn about the forearm first and the swing after (no pass through the
        # forearm's dead twist); TWIST_LONG=in,out takes the other way round
        into = t < 3.0
        u = (t - 2.45) / 0.48 if into else 1 - (t - 3.05) / 0.5
        u = min(1.0, max(0.0, u))
        p = dict(push)
        p["pos"] = push["pos"] + tan * stroke(t)
        s = mix(park, p, ss(u)) if os.environ.get("PLAIN", "1") else twist_path(park, p, u, LONG[0 if into else 1])
        lead = float(os.environ.get("ROT_LEAD", "0.6"))
        if lead < 1:  # turn early, while the hand is still low, then close in
            s["rot"] = mix(park, p, ss(u / lead))["rot"] if os.environ.get("PLAIN", "1") else twist_path(park, p, min(1.0, u / lead), LONG[0 if into else 1])["rot"]
        if os.environ.get("ELBOW_VIA", "0,0,0.1"):  # the elbow swings through a via offset on the way (0 at both ends)
            s["elbow"] = s["elbow"] + 4 * u * (1 - u) * np.array([float(x) for x in os.environ.get("ELBOW_VIA", "0,0,0.1").split(",")])
    elif t < 2.4:
        s = park
    elif t < 3.95:
        s = park
    else:
        # back on the hold the way the old base left it (0.15 to 0.5 s), run backwards, put onto the hold the gun has by then
        u = min(1.0, (t - 3.95) / 0.4)
        k = L.value_at(OLD_OFF, 0.5 - 0.35 * u)
        s = {"pos": np.array(k["pos"]) + ss(u) * (hold["pos"] - np.array(OLD_OFF[0]["pos"])),
             "rot": np.array(k["rot"]),
             "elbow": np.array(k["elbow"]) + ss(u) * (hold["elbow"] - np.array(OLD_OFF[0]["elbow"])), "fingers": k["fingers"]}
        if os.environ.get("RET_LEAD", "0.5"):  # straight from the park to the hold instead, the turn done early, the elbow through a via
            s = mix(park, hold, ss(u))
            s["rot"] = mix(park, hold, ss(min(1.0, u / float(os.environ.get("RET_LEAD", "0.5")))))["rot"]
            if os.environ.get("RET_VIA", "0,0,0.1"):
                s["elbow"] = s["elbow"] + 4 * u * (1 - u) * np.array([float(x) for x in os.environ.get("RET_VIA", "0,0,0.1").split(",")])
    new_off.append({"t": t, "pos": [round(float(x), 6) for x in s["pos"]], "rot": [round(float(x), 8) for x in s["rot"] / np.linalg.norm(s["rot"])],
                    "elbow": [round(float(x), 6) for x in s["elbow"]], "fingers": s["fingers"]})
new_off.append({"t": end})
new["off"] = new_off
probe.unlink()

base_bytes = json.dumps(new, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
own = OWNER[0]
# the owner's entry, moved to the new flick (his words, 11-27): place, turn and elbow ours, his fingers kept; its grip is where the
# palm then is (read back below), so the action table shows the entry where it now sits
own["pos"] = [round(float(x), 6) for x in push["pos"] + tan * stroke(PUSH)]
own["rot"] = [round(float(x), 7) for x in push["rot"]]
own["elbow"] = [round(float(x), 6) for x in push["elbow"] + tan * stroke(PUSH)]
print("push wrist bend (flex, radial)", np.round(im.bend(np.array(push["pos"]) - push["elbow"], list(push["rot"])), 1))
layer["entries"] = [own]
layer["derived"] = []
print("dropped", len(dropped), "entries; kept the owner's", PUSH)
built = L.build(new, layer["entries"], lambda s: None, fa_new)
tmp = work / "palm.json"
tmp.write_text(json.dumps(built, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
trace = gtfo.trace_module(WT)
root = trace.source_root()
gunf, rig = trace.gun_files(root, int(gear))
outj = work / "palm.jsonl"
trace.backend("--trace-inspect", tmp, gunf, rig, root / "forge-skin/inspect-rigs/arms-pose.json", outj, "--times", f"{PUSH:g}", "--base")
row = json.loads(outj.read_text(encoding="utf-8").splitlines()[0])
Ga = L.rigid(np.array(row["bones"]["LeftHand"]).reshape(4, 4)) @ np.array(own["palmInHand"])
own["grip"] = {"pos": [round(float(x), 6) for x in Ga[:3, 3]], "rot": [round(float(x), 7) for x in L.quat(Ga[:3, :3])]}
tmp.unlink()
outj.unlink()
align(M, new, layer, fa_new, [own], fit=False)
finish(M, new, base_bytes, layer, fa_new, s0 if write else False)
