"""The magazine check's show phase redone to the rules (GUIDE.md 查弹匣): python mag_display.py <in.json> <gear> <out.json> <params.json>

Keeps the pull and the insert of <in.json> (the owner's grips), replaces the show between them:
- the magazine keeps sliding out along its well after the pull (gun frame, eased to `pull_end`), then is carried in the view to
  the show pose (mouth up, tilted toward the camera by `tilt` and to the right by `lean`, bullets away from the camera: its back
  faces the camera), turns slowly there (`sway`), and is carried back under the well to slide in at the template's speed;
- the off hand regrips while the magazine travels: palm flat on the magazine's left side, thumb on its back (toward the camera)
  running up toward the mouth, four fingers round its front edge; the wrist is placed so the palm's middle sits on that face.
params: see DEFAULTS. Hand axes come from a posed row of <in.json> at `probe` (a time the pull grip holds the magazine)."""
import json, math, sys, copy
from pathlib import Path
import numpy as np
TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im
im.usage(__doc__, 3)

DEFAULTS = {
    "probe": 0.7, "pull_from": 0.7167, "pull_end": 0.8, "pull_s": 0.165, "show_in": 1.05, "show_out": 2.5, "back": 2.68,
    "insert_from": 2.7833, "tilt": 30, "lean": 18, "sway": [[-10, 6], [8, -4]], "at": [-0.075, -0.03, 0.43],
    "grip_y": -0.115, "palm_off": 0.025, "palm_ahead": 0.065, "finger_down": 10,
    "fingers": {"thumb": [0.15, 0.1, 0.1], "index": [0.45, 0.5, 0.35], "middle": [0.55, 0.5, 0.35], "ring": [0.6, 0.5, 0.35],
                "little": [0.65, 0.5, 0.35], "spread": 0.3, "oppose": 0.6},
    "elbow": [-0.25, -0.5, 0.25], "slant": 0.2984,
}
src, gear, out = sys.argv[1], int(sys.argv[2]), Path(sys.argv[3])
P = dict(DEFAULTS, **(json.loads(Path(sys.argv[4]).read_text(encoding="utf-8")) if len(sys.argv) > 4 else {}))
clip = json.loads(Path(src).read_text(encoding="utf-8"))

# --- the hand's axes against its key turn, read from the pull grip
_, rows, _ = im._replay(src, gear, f"{P['probe']:.6f}", "mkdisp")
r = rows[0]
b = {n: im._bone_at(v) for n, v in r["bones"].items()}
ahead = im.unit(b["LeftMiddle1"] - b["LeftHand"])
across = b["LeftIndex1"] - b["LeftPinky1"]
thumb = im.unit(across - ahead * np.dot(across, ahead))
M = np.column_stack([im.qrot(im._q(r["parts"][0]["rot"]), e) for e in np.eye(3)])
key = next(k for k in clip["off"] if k.get("in") == "@mag" and abs(k["t"] - P["probe"]) < 0.02)


basis = im.basis


A = basis(M.T @ ahead, M.T @ thumb)  # template hand (ahead, thumb, ahead x thumb) in mag coords
# palm side: the template's palm faces the magazine; its centre lies toward the magazine from the wrist
wrist_m = np.array(key["pos"], float)
mag_centre = np.array([0.0, -0.06, -0.03])
side = 1.0 if np.dot(A[:, 2], mag_centre - wrist_m) > 0 else -1.0
print("palm normal is", "+" if side > 0 else "-", "ahead x thumb")

# --- the new grip in mag coords: palm on the left face (palm normal +x), thumb up the mag toward the mouth, fingers round the front
up = im.unit(np.array([0.0, 1.0, P["slant"]]))           # the magazine's long axis, toward the mouth (it slants back going down)
front = im.unit(np.cross([1.0, 0, 0], up))                # perpendicular, toward the muzzle side
fd = math.radians(P["finger_down"])
a_new = im.unit(front * math.cos(fd) - up * math.sin(fd))
palm_in = np.array([1.0, 0, 0])
th_new = im.unit(np.cross(palm_in, a_new) * side)          # ahead x thumb = side * palm_in
D = basis(a_new, th_new)
if np.dot(D[:, 2], palm_in) * side < 0:
    th_new = -th_new
    D = basis(a_new, th_new)
Rq = im.m2q(D @ A.T)
rot_new = im.unit(im.qmul(Rq, im.unit(np.array(key["rot"], float))))
centre = np.array([-0.0139, P["grip_y"], 0.0]) + 0 * up
centre[2] = 0.006 + P["slant"] * P["grip_y"] - 0.025   # middle of the face's depth at that height
wrist_new = centre - palm_in * P["palm_off"] - a_new * P["palm_ahead"]
print("new grip in @mag pos", im.r5(wrist_new), "rot", im.r6(rot_new))

# --- the show pose of the magazine in the view
def show_turn(t):
    u = (t - P["show_in"]) / (P["show_out"] - P["show_in"])
    s = im.smootherstep(u)
    (y0, p0), (y1, p1) = P["sway"]
    yaw, pitch = y0 + (y1 - y0) * s, p0 + (p1 - p0) * s
    # mag axes in view: mouth up, tilted toward the camera (-z) and leaned right; its own +z (bullets) away
    q = im.view_turn(np.array([0, 0, 0, 1.0]), [["z", -P["lean"]], ["x", -P["tilt"]], ["y", yaw], ["x", pitch]])
    return q


def show_pos(t, q):
    c_view = np.array(P["at"], float)
    return c_view - im.qrot(q, centre)


keys = clip["move"]["@mag"]
first_t, last_t = keys[0]["t"], keys[-1]["t"]
pull = [k for k in keys if k.get("in") == "gun" and k["t"] <= P["pull_from"] + 1e-4]
ins = [k for k in keys if k.get("in") == "gun" and k["t"] >= P["insert_from"] - 1e-4]
k0 = next(k for k in keys if abs(k["t"] - P["pull_from"]) < 1e-3)
kprev = keys[keys.index(k0) - 1]
v0 = (k0["pos"][1] - kprev["pos"][1]) / (k0["t"] - kprev["t"])


def hermite(t, t0, t1, s0, s1, v0, v1):
    h = t1 - t0
    u = (t - t0) / h
    return (2 * u ** 3 - 3 * u ** 2 + 1) * s0 + (u ** 3 - 2 * u ** 2 + u) * h * v0 + (-2 * u ** 3 + 3 * u ** 2) * s1 + (u ** 3 - u ** 2) * h * v1


new = [k for k in pull]
for t in im.times(P["pull_from"] + 1 / 60, P["pull_end"]):
    y = hermite(t, P["pull_from"], P["pull_end"], k0["pos"][1], -P["pull_s"], v0, -0.25)
    new.append({"t": round(t, 4), "in": "gun", "pos": im.r5([0, y, P["slant"] * y]), "rot": [0.0, 0.0, 0.0, 1.0]})
for t in im.times(P["show_in"], P["show_out"]):
    q = show_turn(t)
    new.append({"t": round(t, 4), "in": "view", "pos": im.r5(show_pos(t, q)), "rot": im.r6(q)})
ki = ins[0]
ki2 = ins[1]
vi = (ki2["pos"][1] - ki["pos"][1]) / (ki2["t"] - ki["t"])
for t in im.times(P["back"], P["insert_from"] - 1 / 60):
    y = hermite(t, P["back"], P["insert_from"], -P["pull_s"] - 0.02, ki["pos"][1], 0.1, vi)
    new.append({"t": round(t, 4), "in": "gun", "pos": im.r5([0, y, P["slant"] * y]), "rot": [0.0, 0.0, 0.0, 1.0]})
new += ins
new = [{"t": first_t}] + [k for k in new if "pos" in k] + [{"t": last_t}]
new.sort(key=lambda k: k["t"])
clip["move"]["@mag"] = new

# --- the off hand: the pull grip until pull_end, the new grip through the show, the pull grip again from `back`
off = clip["off"]
fingers_new = P["fingers"]
keep = [k for k in off if not (k.get("in") == "@mag" and P["pull_end"] + 1e-4 < k["t"] < P["back"] - 1e-4)]
for t in im.times(P["show_in"], P["show_out"], 0.1):
    keep.append({"t": round(t, 4), "in": "@mag", "pos": im.r5(wrist_new), "rot": im.r6(rot_new), "fingers": fingers_new, "elbow": P["elbow"]})
keep.sort(key=lambda k: k["t"])
clip["off"] = keep
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(clip, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("wrote", out)
