"""Slap grip under a seated magazine, set from the 63@3.45 rule in the gun's axes: python mag_slapgrip.py <in.json> <gear> <out.json> [params.json]

Palm up on the magazine base (palm normal along `normal`, gun axes), fingers toward the muzzle and up (`ahead`), wrist on the stock
side; the palm's middle sits on the base centre (from the @mag box). <in.json> must hold the off hand in the gun frame around `probe`
(owner_grips.py fit slap --apply); its keys in [`from`, `to`] get the new pos/rot. The hand's axes against its key turn are read from
the posed row at `probe`."""
import json, sys
from pathlib import Path
import numpy as np
HERE = Path(__file__).resolve()
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "layer"))
import inspect_motion as im
import owner_grips as og
im.usage(__doc__, 3)

P = {"probe": 1.25, "from": 0.9, "to": 1.65, "ahead": [0.0, 0.35, 1.0], "normal": [0.0, 1.0, 0.0], "palm_off": 0.025, "palm_ahead": 0.065,
     "base_shift": [0, 0, 0]}
src, gear, out = sys.argv[1], int(sys.argv[2]), Path(sys.argv[3])
if len(sys.argv) > 4:
    P.update(json.loads(Path(sys.argv[4]).read_text(encoding="utf-8")))
clip = json.loads(Path(src).read_text(encoding="utf-8"))
lo, hi, pivot = og.part_box(gear, {"nodes": ["@mag"], "pivot": "node"})
base = pivot + np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]) + np.array(P["base_shift"])


basis = im.basis


_, rows, _ = im._replay(src, gear, f"{P['probe']:.6f}", "mkslap")
r = rows[0]
b = {n: im._bone_at(v) for n, v in r["bones"].items()}
ahead = im.unit(b["LeftMiddle1"] - b["LeftHand"])
across = b["LeftIndex1"] - b["LeftPinky1"]
thumb = im.unit(across - ahead * np.dot(across, ahead))
key = min((k for k in clip["off"] if k.get("in") == "gun"), key=lambda k: abs(k["t"] - P["probe"]))
G = np.column_stack([im.qrot(im._q(r["gun"]["rot"]), e) for e in np.eye(3)]) if "gun" in r else None
if G is None:
    sys.exit("posed row has no gun turn; keys: " + ", ".join(r))
A = basis(G.T @ ahead, G.T @ thumb)  # hand axes (ahead, thumb, ahead x thumb) in the gun frame for the key's turn
n = im.unit(np.array(P["normal"], float))
a = im.unit(np.array(P["ahead"], float) - n * np.dot(P["ahead"], n))
if not P.get("base_from"):
    sys.exit("give base_from: a posed reference whose palm lies on the magazine base")
_, rr, _ = im._replay(P["base_from"], gear, f"{P['probe']:.6f}", "mkslapref")


def palm_row(row):
    bb = {nm: im._bone_at(v) for nm, v in row["bones"].items()}
    Gr = np.column_stack([im.qrot(im._q(row["gun"]["rot"]), e) for e in np.eye(3)])
    return Gr.T @ ((bb["LeftHand"] + bb["LeftMiddle1"]) / 2 - np.array(row["gun"]["at"], float))


base = palm_row(rr[0]) + np.array(P["base_shift"])  # the base, in the row's gun frame (origin: the row's gun "at")
target = base - n * P["palm_off"]
D = basis(a, P.get("thumb_sign", -1.0) * np.cross(n, a))  # left hand palm up, fingers forward: thumb to the gun's left
rot = im.unit(im.qmul(im.m2q(D @ A.T), im.unit(np.array(key["rot"], float))))
w = np.array(key["pos"], float)
out.parent.mkdir(parents=True, exist_ok=True)
for it in range(P.get("iterations", 5)):  # move the key until the posed palm's middle is on the target (keys and rows differ in origin)
    for k in clip["off"]:
        if k.get("in") == "gun" and P["from"] - 1e-4 <= k["t"] <= P["to"] + 1e-4:
            k["pos"], k["rot"] = im.r5(w), im.r6(rot)
    out.write_text(json.dumps(clip, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    _, ro, _ = im._replay(str(out), gear, f"{P['probe']:.6f}", "mkslapit")
    miss = target - palm_row(ro[0])
    print(f"iter {it}: miss {np.linalg.norm(miss) * 1000:.1f} mm")
    if np.linalg.norm(miss) < 0.003:
        break
    w = w + miss
print("key", im.r5(w), "rot", im.r6(rot))
