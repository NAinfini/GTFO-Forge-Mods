"""Pistol drum check (gear 45) to GUIDE.md 弹鼓: python mag_drum.py <in.json> <gear> <out.json> [params.json]

One grip from the pull to the seat: the off hand holds the drum by its left rim, palm on the rim edge, thumb on the drum's back face
(toward the camera), four fingers round onto its front face; the web of the thumb faces the drum, never the camera. The drum slides
out down its well in the gun frame, is carried in the view to the show pose (as in the gun: feed mouth up, back face to the camera,
tilted toward the camera by `tilt` so the feed lips show, leaned by `lean`, turning slowly by `sway`), carried back under the well
and driven home at the clip's own insert keys. The hand reaches the rim from its approach and leaves it for the hold by the
cross-frame blend (the keys between are dropped).
Geometry (magazine frame = gun axes from the @mag pivot): drum centre `centre`, rim radius `radius`, the magazine's long axis
`axis` toward the mouth (it slants forward going up); the hand's palm middle sits `palm_off` outside the rim and `palm_ahead` ahead
of the wrist."""
import json, math, sys
from pathlib import Path
import numpy as np
TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im
im.usage(__doc__, 3)

DEFAULTS = {
    "probe": 1.0, "grip_from": 0.8, "grip_to": 3.25, "approach_cut": [0.5, 0.8], "leave_cut": [3.25, 3.55],
    "pull_from": 1.0033, "pull_end": 1.12, "pull_s": 0.14, "show_in": 1.4, "show_out": 2.5, "back": 2.8, "insert_from": 2.9533,
    "tilt": 25, "lean": 10, "sway": [[-12, 4], [10, -3]], "at": [-0.12, -0.02, 0.45],
    "centre": [0.0, -0.196, -0.06], "radius": 0.08, "axis_deg": 25, "rim_deg": 205, "palm_off": 0.028, "palm_ahead": 0.06,
    "fingers": {"thumb": [0.25, 0.2, 0.15], "index": [0.35, 0.55, 0.45], "middle": [0.4, 0.55, 0.45], "ring": [0.45, 0.55, 0.45],
                "little": [0.5, 0.55, 0.45], "spread": 0.35, "oppose": 0.55},
    "elbow": [-0.3, -0.5, 0.2],
}
src, gear, out = sys.argv[1], int(sys.argv[2]), Path(sys.argv[3])
P = dict(DEFAULTS, **(json.loads(Path(sys.argv[4]).read_text(encoding="utf-8")) if len(sys.argv) > 4 else {}))
clip = json.loads(Path(src).read_text(encoding="utf-8"))


basis = im.basis


# the hand's axes against its key turn, read from the clip's own grip at `probe`
_, rows, _ = im._replay(src, gear, f"{P['probe']:.6f}", "mkdrum")
r = rows[0]
b = {n: im._bone_at(v) for n, v in r["bones"].items()}
ahead = im.unit(b["LeftMiddle1"] - b["LeftHand"])
across = b["LeftIndex1"] - b["LeftPinky1"]
thumb = im.unit(across - ahead * np.dot(across, ahead))
M = np.column_stack([im.qrot(im._q(r["parts"][0]["rot"]), e) for e in np.eye(3)])
key = next(k for k in clip["off"] if k.get("in") == "@mag" and abs(k["t"] - P["probe"]) < 0.06)
A = basis(M.T @ ahead, M.T @ thumb)
# which way the palm faces (ahead x thumb or its opposite): the clip's grip has its palm on the magazine's body
side = 1.0 if np.dot(A[:, 2], np.array([0, -0.1, -0.03]) - np.array(key["pos"], float)) > 0 else -1.0

al = math.radians(P["axis_deg"])
up = np.array([0.0, math.cos(al), math.sin(al)])
front = np.cross([1.0, 0, 0], up)
th = math.radians(P["rim_deg"])
e = math.cos(th) * np.array([1.0, 0, 0]) + math.sin(th) * up       # from the drum centre out to the rim where the hand is
centre = np.array(P["centre"], float)
contact = centre + e * P["radius"]
palm_in = -e
wr = math.radians(P.get("wrap_deg", 0))
a_new = im.unit(front * math.cos(wr) + palm_in * math.sin(wr))  # fingers lean in over the front face
t_new = im.unit(np.cross(palm_in, a_new)) * side
D = basis(a_new, t_new)
if np.dot(D[:, 2], palm_in) * side < 0:
    D = basis(a_new, -t_new)
rot_new = im.unit(im.qmul(im.m2q(D @ A.T), im.unit(np.array(key["rot"], float))))
wrist_new = contact - palm_in * P["palm_off"] - a_new * P["palm_ahead"]
side = P.get("side", side)
print("palm side", side, "grip in @mag pos", im.r5(wrist_new), "rot", im.r6(rot_new))


def show_turn(t):
    s = im.smootherstep((t - P["show_in"]) / (P["show_out"] - P["show_in"]))
    (y0, p0), (y1, p1) = P["sway"]
    tl, ln = math.radians(P["tilt"]), math.radians(P["lean"])
    mv = np.array([math.sin(ln), math.cos(ln) * math.cos(tl), -math.cos(ln) * math.sin(tl)])
    nv = im.unit(np.array([0, 0, 1.0]) - mv * mv[2])
    V = np.column_stack([np.cross(mv, nv), mv, nv])
    L = np.column_stack([[1.0, 0, 0], up, front])
    q = im.m2q(V @ L.T)
    return im.view_turn(q, [[[0, 1, 0], y0 + (y1 - y0) * s], [[1, 0, 0], p0 + (p1 - p0) * s]])


def hermite(t, t0, t1, s0, s1, v0, v1):
    h, u = t1 - t0, (t - t0) / (t1 - t0)
    return (2 * u ** 3 - 3 * u ** 2 + 1) * s0 + (u ** 3 - 2 * u ** 2 + u) * h * v0 + (-2 * u ** 3 + 3 * u ** 2) * s1 + (u ** 3 - u ** 2) * h * v1


keys = clip["move"]["@mag"]
first_t, last_t = keys[0]["t"], keys[-1]["t"]
slant = keys[[k["t"] for k in keys].index(next(k["t"] for k in keys if abs(k["t"] - P["pull_from"]) < 1e-3))]["pos"]
ratio = slant[2] / slant[1]
pull = [k for k in keys if "pos" in k and k["t"] <= P["pull_from"] + 1e-4]
ins = [k for k in keys if "pos" in k and k["t"] >= P["insert_from"] - 1e-4]
k0, kp = pull[-1], pull[-2]
v0 = (k0["pos"][1] - kp["pos"][1]) / (k0["t"] - kp["t"])
new = list(pull)
for t in im.times(P["pull_from"] + 1 / 60, P["pull_end"]):
    y = hermite(t, P["pull_from"], P["pull_end"], k0["pos"][1], -P["pull_s"], v0, -0.3)
    new.append({"t": round(t, 4), "in": "gun", "pos": im.r5([0, y, ratio * y]), "rot": [0.0, 0.0, 0.0, 1.0]})
centre_view = np.array(P["at"], float)
for t in im.times(P["show_in"], P["show_out"]):
    q = show_turn(t)
    new.append({"t": round(t, 4), "in": "view", "pos": im.r5(centre_view - im.qrot(q, centre)), "rot": im.r6(q)})
ki, k2 = ins[0], ins[1]
vi = (k2["pos"][1] - ki["pos"][1]) / (k2["t"] - ki["t"])
for t in im.times(P["back"], P["insert_from"] - 1 / 60):
    y = hermite(t, P["back"], P["insert_from"], -P["pull_s"] - 0.01, ki["pos"][1], 0.15, vi)
    new.append({"t": round(t, 4), "in": "gun", "pos": im.r5([0, y, ratio * y]), "rot": [0.0, 0.0, 0.0, 1.0]})
new += ins
new = [{"t": first_t}] + sorted(new, key=lambda k: k["t"]) + [{"t": last_t}]
clip["move"]["@mag"] = new

off = []
for k in clip["off"]:
    t = k["t"]
    if k.get("in") == "@mag":
        continue
    if P["approach_cut"][0] < t < P["approach_cut"][1] or P["leave_cut"][0] < t < P["leave_cut"][1]:
        continue
    off.append(k)
for t in im.times(P["grip_from"], P["grip_to"], 0.05):
    off.append({"t": round(t, 4), "in": "@mag", "pos": im.r5(wrist_new), "rot": im.r6(rot_new), "fingers": P["fingers"], "elbow": P["elbow"]})
clip["off"] = sorted(off, key=lambda k: k["t"])
# the holding hand offers the drum to the other: the gun comes forward and tips its muzzle up while the drum leaves and re-enters
for k in clip["gun"]:
    if k.get("in", "view") == "view" and "pos" in k and P.get("offer"):
        shift, q = im.offer(k["t"], im.unit(np.array(k["rot"], float)), P["offer"])
        k["pos"], k["rot"] = im.r5(np.array(k["pos"]) + shift), im.r6(q)
# the gun hand's elbow follows the offer (its forearm tips with the gun instead of the wrist bending): [[a, b, c, d, [dx, dy, dz]]]
if P.get("grip_elbow"):
    if any("pos" in k for k in clip["grip"]):
        sys.exit("grip_elbow expects a grip track of bare keys only")
    end = clip["grip"][-1]["t"]
    span = (min(a for a, *_ in P["grip_elbow"]), max(d for *_, d, _ in P["grip_elbow"]))
    keys = [{"t": 0.0}]
    for t in im.times(span[0], span[1], 0.05):
        e = sum((im.ramp(t, a, b2) - im.ramp(t, c, d)) * np.array(delta) for a, b2, c, d, delta in P["grip_elbow"])
        keys.append({"t": round(t, 4), "in": "hold", "pos": [0, 0, 0], "rot": [0, 0, 0, 1], "elbow": im.r5(e)})
    clip["grip"] = keys + [{"t": end}]
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(clip, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("wrote", out)



