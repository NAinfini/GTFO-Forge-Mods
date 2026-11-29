"""shotgun_push.py <clip> <gear> <t0> <t1> <tP> [--part shell] [--out F]: a bottom-port shotgun's shell pushed up palm-up by the thumb.
From t0 the shell is keyed on the gun along the path it already took in the hand (nothing moves), and the off hand is keyed on the
shell: its hand goal turns from where it was (the same goal, now read on the shell) to the push key at tP (a key "in": <part>, the
thumb under the shell base) by t1, smoothstep, fingers blended the same; from t1 to tP the push key as it is, so the thumb rides
the shell's base up into the port. Elbow goals are left (elbowfix after)."""
import json, sys
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation as R, Slerp
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "layer"))
import lay_common as C  # noqa: E402
im = C.im
a = sys.argv[1:]
opt = lambda n, d: a[a.index(n) + 1] if n in a else d
f, gear, t0, t1, tP = Path(a[0]), int(a[1]), float(a[2]), float(a[3]), float(a[4])
part = opt("--part", "shell")
out = Path(opt("--out", str(f)))
c = json.loads(f.read_text(encoding="utf-8"))
pi = list(c["parts"]).index(part)
pc = json.loads(Path(opt("--p-clip", str(f))).read_text(encoding="utf-8"))   # (--p-clip F [--p-time T]: the push key taken from another clip)
tq = float(opt("--p-time", str(tP)))
P = next(k for k in pc["off"] if abs(k["t"] - tq) < 1e-4)
assert P.get("in") == part, f"the key at {tq} is not on {part}"
sk = [k for k in c["move"][part] if "in" in k]
stop = ("view",) if "--through-gun" in a else ("view", "gun")   # (--through-gun: the seated hold on the gun after it too)
t_end = min([k["t"] for k in c["off"] if k["t"] > tP and k.get("in") in stop] + [99.0])   # (the push runs to where the hand leaves the shell)
ok = [k for k in c["off"] if t0 - 1e-4 <= k["t"] < t_end - 1e-4 and "pos" in k]
ref = next(k for k in sk if k.get("in") == "gun" and k["t"] >= t1 - 1e-4)   # (a key on the gun: its rest from the replay)
ss = [k for k in sk if t0 - 0.04 <= k["t"] < ref["t"] - 1e-4 and k.get("in") == "off"]   # (from a shell key before the first hand key on it)
ts = sorted({round(k["t"], 4) for k in ok + ss} | {round(ref["t"], 4)})
_, rows, _ = im._replay(str(f), gear, ",".join(f"{t:.4f}" for t in ts), "sgpush")
at = {t: r for t, r in zip(ts, rows)}
J = lambda x: json.loads(x) if isinstance(x, str) else x
def frames(t):
    r = at[round(t, 4)]
    p, g = J(r["parts"])[pi], r["gun"]
    return (R.from_quat(p["rot"]), np.array(p["at"])), (R.from_quat(g["rot"]), np.array(g["at"]))
(sr, sa), (gr, ga) = frames(ref["t"])
rest_p = gr.inv().apply(sa - ga) - np.array(ref["pos"])                      # (the part's rest on the gun, gun axes)
rest_q = (gr.inv() * sr) * R.from_quat(ref["rot"]).inv()
for k in ss:   # the shell on the gun where it rode the hand
    (sr, sa), (gr, ga) = frames(k["t"])
    k["in"] = "gun"
    k["pos"] = [round(float(x), 5) for x in gr.inv().apply(sa - ga) - rest_p]
    k["rot"] = [round(float(x), 6) for x in (rest_q.inv() * gr.inv() * sr).as_quat()]
Pq, Pp = R.from_quat(P["rot"]), np.array(P["pos"])
if "--match" in a:   # (--match T --match-clip F: the push key moved so the hand sits on the shell as it does at T in F, the owner's
    tm, mf = float(opt("--match", "0")), opt("--match-clip", str(f))    # seated key, so the push runs into it with no jump)
    _, mr, _ = im._replay(mf, gear, f"{tP:.4f},{tm:.4f}", "sgmatch")
    def on_part(r):
        p, o = J(r["parts"])[pi], r["ctl"]["off"]
        q = R.from_quat(p["rot"])
        return q.inv() * R.from_quat(o["rot"]), q.inv().apply(np.array(o["at"]) - p["at"])
    (mq_p, mp_p), (mq_t, mp_t) = on_part(mr[0]), on_part(mr[1])
    # K' = M_T o M_p^-1 o K_p (the key's own offset to the measured hand kept)
    dq = mq_t * mq_p.inv()
    Pq, Pp = dq * Pq, dq.apply(Pp - mp_p) + mp_t
    print("push key moved cm %.1f" % (100 * np.linalg.norm(Pp - np.array(P["pos"]))))
for k in ok:
    t = k["t"]
    (sr, sa), _ = frames(t)
    if k.get("in") == "view":
        q0, p0 = sr.inv() * R.from_quat(k["rot"]), sr.inv().apply(np.array(k["pos"]) - sa)
    elif k.get("in") == "gun":   # (a hand key "in": "gun" is on the gun's control frame, the replay's ctl.gun)
        cg = at[round(t, 4)]["ctl"]["gun"]
        cq = R.from_quat(cg["rot"])
        kq, kp = cq * R.from_quat(k["rot"]), cq.apply(k["pos"]) + np.array(cg["at"])
        q0, p0 = sr.inv() * kq, sr.inv().apply(kp - sa)
    elif k.get("in") == part:
        q0, p0 = R.from_quat(k["rot"]), np.array(k["pos"])
    else:
        print("left", t, k.get("in")); continue
    u = 1.0 if t >= t1 else max(0.0, (t - t0) / (t1 - t0))
    u = u * u * (3 - 2 * u)
    q = Slerp([0, 1], R.concatenate([q0, Pq]))(u)
    pp = p0 + (Pp - p0) * u
    if "--seat-below" in a:   # (--seat-below Y: once the shell is higher than Y on the gun (0 at rest) the hand stops rising with it,
        sv = C.L.value_at(c["move"][part], t)   # so the fist stays under the gun while the thumb finishes the push)
        ys = sv["pos"][1] if sv and sv.get("in") == "gun" and "pos" in sv else (0.0 if t > ref["t"] else None)   # (seated: at rest)
        if ys is not None:
            pp = pp - rest_q.inv().apply([0.0, max(0.0, ys - float(opt("--seat-below", "0"))), 0.0])
    k["in"], k["pos"], k["rot"] = part, [round(float(x), 5) for x in pp], [round(float(x), 6) for x in q.as_quat()]
    if k.get("fingers") and P.get("fingers"):
        k["fingers"] = im.blend_fingers(k["fingers"], P["fingers"], u)
out.write_text(json.dumps(c, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("shell keys on the gun", len(ss), "hand keys on the shell", len(ok), "rest", np.round(rest_p, 4))
