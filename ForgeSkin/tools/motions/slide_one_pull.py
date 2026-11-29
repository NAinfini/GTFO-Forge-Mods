"""拉套筒、拉柄改成一次长拉（所有者 11-27），通用于 slide-rack-hook-*：
接近段、握法、手型原样；套筒（和跟着动的 bolt）一次拉到 travel；左手在套筒帧里跟着走、握到放开；拉时右手把枪往前迎、
放开时套筒撞回把枪顶一下、回稳；离开段用原动作最后那段离开路径整体提前 shift 秒，开头 exit_blend 秒从放开时的手位接过去
（放开时的手位 release.json 由 inspect_trace.py at 读出，第二遍才用）。
    python slide_one_pull.py <原动作.json> <params.json> <输出.json> [release.json]"""
import json, math, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402
im.usage(__doc__, 3)

src = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig"))
P = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8-sig"))
out = Path(sys.argv[3])
REL = json.loads(Path(sys.argv[4]).read_text(encoding="utf-8-sig")) if len(sys.argv) > 4 else None

T, t0, tb, tr, th = P["travel"], P["pull0"], P["back"], P["release"], P["home"]
shift = P["exit_shift"]
END = round(src["gun"][-1]["t"] - shift, 4)
c = json.loads(json.dumps(src))


def r(v, n=6):
    return [round(float(x), n) for x in v]


def qmul(a, b):
    return im.qmul(a, b).tolist()


def axisq(ax, deg):
    h = math.radians(deg) / 2
    v = np.array(ax, float) * math.sin(h)
    return [v[0], v[1], v[2], math.cos(h)]


g = [k for k in src["gun"] if k["t"] <= P["gun_keep"]]
base = g[-1]
bp, bq = np.array(base["pos"]), base["rot"]
for t, dp, turn in P["gun_kicks"]:
    g.append({"t": t, "pos": r(bp + np.array(dp)), "rot": r(qmul(axisq([1, 0, 0], turn), bq))})
g += [dict(k, t=round(k["t"] - shift, 4)) for k in src["gun"] if k["t"] >= P["gun_tail"]]
c["gun"] = g

pull = [{"t": 0, "pos": [0, 0, 0]}, {"t": t0, "pos": [0, 0, 0]}, {"t": tb, "pos": [0, 0, -T]}, {"t": tr, "pos": [0, 0, -T]},
        {"t": th, "pos": [0, 0, 0]}, {"t": END, "pos": [0, 0, 0]}]
for name in ("slide", "bolt"):
    if name in c["move"]:
        c["move"][name] = json.loads(json.dumps(pull))
if "round" in c["move"]:
    rd = src["move"]["round"]
    c["move"]["round"] = [rd[0], rd[1], dict(rd[2], t=round(tb - 0.03, 4)), dict(rd[3], t=round(th + 0.03, 4)), {"t": END}]
names = [q["cue"] for q in src.get("cues", [])][:2]
if names:
    c["cues"] = [{"t": round(tb - 0.01, 3), "cue": names[0]}, {"t": round(th, 3), "cue": names[1]}]

if "head" in src:
    im.put_head(c, [k for k in src["head"] if k["t"] <= 1.2] + [dict(k, t=round(k["t"] - shift, 4)) for k in src["head"] if k["t"] >= P["tail"]])
c["grip"] = [k for k in src["grip"] if k["t"] <= 1.4167] + [dict(k, t=round(k["t"] - shift, 4)) for k in src["grip"] if k["t"] >= P["tail"]]

off = [k for k in src["off"] if k["t"] <= P["hold_keep"]]
# The approach's last view keys go: the hand turns onto the slide over an enter_blend s cross-frame blend (kept, a view key one frame
# before the first slide key that does not match it makes the hand jump onto the slide: slide-rack-hook-45 jumped 15 cm in 1/60 s).
grab = next(k["t"] for k in off if k.get("in") == "slide")
off = [k for k in off if not (k.get("in") == "view" and grab - P.get("enter_blend", 0.15) < k["t"] < grab)]
hold = dict(off[-1])
assert hold.get("in") == "slide", hold
hold["t"] = tr
off.append(hold)
ex = [dict(k, t=round(k["t"] - shift, 4)) for k in src["off"] if k["t"] >= P["exit_from"] and k.get("in") == "view"]
if REL:
    d0 = np.array(REL["pos"]) - np.array(ex[0]["pos"])
    for k in ex:
        w = max(0.0, 1 - (k["t"] - ex[0]["t"]) / P["exit_blend"])
        w = w * w * (3 - 2 * w)
        k["pos"] = r(np.array(k["pos"]) + d0 * w, 5)
off += ex
off += [dict(k, t=round(k["t"] - shift, 4)) for k in src["off"] if k["t"] > ex[-1]["t"] + shift and k.get("in") != "view"]
c["off"] = off
for name in [n for n in ("gun", "off", "grip", "head") if n in c]:
    ts = [k["t"] for k in c[name]]
    assert all(b > a for a, b in zip(ts, ts[1:])), (name, ts)
    assert ts[-1] <= END + 1e-6, (name, ts[-1], END)
out.write_text(json.dumps(c, ensure_ascii=False, indent=1), encoding="utf-8")
print("wrote", out, "length", END)
