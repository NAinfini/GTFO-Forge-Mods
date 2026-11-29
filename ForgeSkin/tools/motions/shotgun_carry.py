"""shotgun_carry.py <base in> <built clip (Core)> <out> <th> <tb> <shift> [via x,y,z (m, gun axes, offset from the straight way at mid)]:
the off hand carries the shell from its own key at th to the seat: the seat key and the gun keys of the shell after it move `shift`
s later (to tb); over (th, tb) the hand's view keys go on one eased path (start speed kept) to where it sits on the seated shell at
the push key (its first key "in": shell, read in the built clip), turning and closing its fingers to that key's; the shell stays
in the hand ("in": off), its place in the hand eased from th's to the seat's. At tb the shell is on the gun and the hand on the shell.
The off frame's rest (part = rest_q * key, place = key + rest_p, in the hand goal's axes) is measured at th from the built clip.
Under the owner's layer an entry on the hand in the shell sets the whole run of hand keys on the shell, and the layer bends the
0.25 s of view keys before that run by the difference at its first key: set that run's base keys to the entry first (then there
is no bend), build, and give that build here. shotgun-shell-44: th 1.76, tb 1.9267, shift 0.1, via -0.06,-0.06,0."""
import json, sys, copy
import numpy as np
from scipy.spatial.transform import Rotation as R, Slerp
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im
fin, fbuilt, fout, th, tb, shift = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4]), float(sys.argv[5]), float(sys.argv[6])
via = np.array([float(x) for x in sys.argv[7].split(",")]) if len(sys.argv) > 7 else np.zeros(3)
c = json.load(open(fin, encoding="utf-8"))
built = json.load(open(fbuilt, encoding="utf-8"))
gear = c["gear"][0]
sk, off = c["move"]["shell"], c["off"]
seat = next(k for k in sk if k.get("in") == "gun" and abs(k["pos"][0]) < 1e-4 and abs(k["pos"][2]) < 1e-4 and k["t"] > th)
P = next(k for k in built["off"] if k.get("in") == "shell" and k["t"] >= seat["t"] - 1e-4)   # (the hand on the seated shell)
sh = next(k for k in built["move"]["shell"] if abs(k["t"] - max(x["t"] for x in built["move"]["shell"] if x["t"] <= th + 1e-4)) < 1e-4)
assert sh.get("in") == "off", f"the shell's key at {sh['t']} is not in the hand"
J = lambda x: json.loads(x) if isinstance(x, str) else x
ts = [th - 1 / 60, th, seat["t"]]
_, rows, _ = im._replay(fbuilt, gear, ",".join(f"{t:.4f}" for t in ts), "bridge2")
def pose(d):
    return R.from_quat(d["rot"]), np.array(d["at"], float)
def comp(a, b):   # a o b
    return a[0] * b[0], a[0].apply(b[1]) + a[1]
def inv(a):
    return a[0].inv(), -(a[0].inv().apply(a[1]))
# the off frame's rest, from the shell in the hand at th (measured relative to the hand goal, ctl.off)
O_th, S_th = pose(rows[1]["ctl"]["off"]), pose(J(rows[1]["parts"])[0])
rel = comp(inv(O_th), S_th)
Kq, Kp = R.from_quat(sh["rot"]), np.array(sh["pos"])
rest_q, rest_p = rel[0] * Kq.inv(), rel[1] - Kp
okey = lambda r: ([round(float(x), 5) for x in r[1] - rest_p], [round(float(x), 6) for x in (rest_q.inv() * r[0]).as_quat()])
# the hand where it sits on the seated shell, in the gun's frame (at the seat's old time), then in the view at tb from the gun there
G_s = pose(rows[2]["gun"])
S_s = pose(J(rows[2]["parts"])[0])
H_on = comp(S_s, (R.from_quat(P["rot"]), np.array(P["pos"])))   # (the hand goal on the shell, P is in the shell's frame)
H_g = comp(inv(G_s), H_on)
seat_rel = comp(inv(H_on), S_s)   # (the shell in the hand when it sits there)
# keys of the shell on the gun from the seat on move shift later; the hand's keys over (th, tb) and the shell's go
moved = [dict(k, t=round(k["t"] + shift, 4)) for k in sk if seat["t"] - 1e-4 <= k["t"] <= seat["t"] + shift + 0.01]
last = moved[-1]["t"]
sk[:] = [k for k in sk if not (th + 1e-4 < k["t"] <= last + 1e-4)] + moved
grid = [round(th + i / 60, 4) for i in range(1, 60) if th + i / 60 < tb + 0.001]   # (the hand's frames; tb is one of them)
_, gr, _ = im._replay(fbuilt, gear, ",".join(f"{t:.4f}" for t in grid), "bridge2g")   # (the gun in the view at those times)
Gt = {t: pose(r["gun"]) for t, r in zip(grid, gr)}
tb = grid[-1]
O_prev = pose(rows[0]["ctl"]["off"])
v0 = (O_th[1] - O_prev[1]) * 60
H_b = comp(Gt[tb], H_g)
mid = (O_th[1] + H_b[1]) / 2 + Gt[tb][0].apply(via)
path = im.Spline([(th, O_th[1], v0), ((th + tb) / 2, mid, None), (tb, H_b[1], np.zeros(3))])
turn = Slerp([0, 1], R.concatenate([O_th[0], H_b[0]]))
grip = Slerp([0, 1], R.concatenate([rel[0], seat_rel[0]]))
k0 = next(k for k in off if abs(k["t"] - th) < 1e-4)
assert k0.get("in") == "view", f"the hand's key at {th} is not in the view"
pf = P.get("fingers")
keys, skeys = [], []
for t in grid:
    u = (t - th) / (tb - th)
    s = u * u * (3 - 2 * u)
    k = copy.deepcopy(k0)
    k["t"], k["pos"], k["rot"] = t, [round(float(x), 6) for x in path.at(t)], [round(float(x), 6) for x in turn(s).as_quat()]
    if pf and k0.get("fingers"):
        k["fingers"] = im.blend_fingers(k0["fingers"], pf, s)
    keys.append(k)
    if t >= tb - 0.005:
        continue   # (at tb the shell is on the gun: its seat key; the hand goes onto it a frame later)
    p, q = okey((grip(s), rel[1] + (seat_rel[1] - rel[1]) * s))
    skeys.append({"t": t, "in": "off", "pos": p, "rot": q})
off[:] = sorted([k for k in off if not (th + 1e-4 < k["t"] < tb + 0.005)] + keys, key=lambda k: k["t"])
sk[:] = sorted([k for k in sk if not (th + 1e-4 < k["t"] < tb - 0.005)] + skeys, key=lambda k: k["t"])
open(fout, "w", encoding="utf-8").write(json.dumps(c, ensure_ascii=False, separators=(",", ":")))
print(f"hand {th}->{tb}: {np.round(O_th[1]*1000)} -> {np.round(H_b[1]*1000)} mm (view), turn {np.degrees((O_th[0].inv()*H_b[0]).magnitude()):.0f} deg;"
      f" shell in the hand turns {np.degrees((rel[0].inv()*seat_rel[0]).magnitude()):.0f} deg, moves {1000*np.linalg.norm(seat_rel[1]-rel[1]):.0f} mm; {len(keys)} keys")
