"""Compact charge: both pulls go to the end and the handle is let go to slam home.
- move tracks: the first pull takes the second pull's shape (full stroke), held to REL1, then the second release's snap at REL1;
  the first charge-home cue moves to the snap's end.
- off hand (keys in the part): from each release it stays where the handle was let go (the part's travel taken back out of its
  keys) with the fingers opened; after the first release it slides forward to the handle at home by the second pull.
- exit: the off hand's view keys after the hold go straight (smoothstep) from where the hand let go to the last exit key, the
  fingers closing from open to their own; no swing out.
- the gun jolts forward JOLT m at each slam (fast in, decaying out).
usage: python release.py <in> <out> <gear> [REL1=1.40] [JOLT=0.004]"""
import json, os, re, subprocess, sys
import numpy as np
from pathlib import Path
from scipy.spatial.transform import Rotation as R
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402
im.usage(__doc__, 3)

TR = str(im.TOOLS / "inspect_trace.py")
src, out, gear = sys.argv[1:4]
REL1 = float(sys.argv[4]) if len(sys.argv) > 4 else 1.40
JOLT = float(sys.argv[5]) if len(sys.argv) > 5 else 0.004
P0, P1, H1, S1 = 1.817, 1.9333, 2.0, 2.05  # second pull: starts, reaches the end, let go, home
d = json.load(open(src, encoding="utf-8"))
part = next(iter(d["parts"]))


ss = im.smoothstep


for name, m in d["move"].items():
    pull = [k for k in m if P0 - 1e-4 <= k["t"] <= P1 + 1e-4]
    snap = [k for k in m if H1 - 1e-4 <= k["t"] <= S1 + 1e-4]
    end = pull[-1]["pos"]
    first0 = 0.85
    keep = [k for k in m if k["t"] < first0 - 1e-4 or k["t"] > REL1 + (S1 - H1) + 1e-4]
    new = [dict(k, t=round(k["t"] - P0 + first0, 4)) for k in pull]
    new += [{"t": round(t, 4), "pos": list(end)} for t in np.arange(new[-1]["t"] + 1 / 60, REL1 - 1e-4, 1 / 60)]
    new += [dict(k, t=round(k["t"] - H1 + REL1, 4)) for k in snap]
    keep = [k for k in keep if not (new[0]["t"] - 1e-4 <= k["t"] <= new[-1]["t"] + 1e-4)]
    d["move"][name] = sorted(keep + new, key=lambda k: k["t"])
    # (moves with no key between the snap and the next pull stay home: the old return keys after the snap read 0 already)
m = d["move"][part]
mt = np.array([k["t"] for k in m])
mz = np.array([(k.get("pos") or [0, 0, 0])[2] for k in m])


def mzat(t):
    return float(np.interp(t, mt, mz))


home1 = REL1 + (S1 - H1)
for c in d["cues"]:
    if c["cue"] == "charge-home" and c["t"] < P0:
        c["t"] = round(home1, 4)

OPEN = float(os.environ.get("OPEN", 0.35))  # the fingers' curl kept when open


def opened(f, w):
    if not f or w <= 0:
        return f
    o = {}
    for n, v in f.items():
        o[n] = [round(x * (1 - (1 - OPEN) * w), 4) for x in v] if isinstance(v, list) and n != "splay" else v
    return o


hold = [k for k in d["off"] if k.get("in") == part]
last_hold = hold[-1]
LIFT = np.array([float(v) for v in os.environ.get("LIFT", "0,0,0").split(",")])  # (part frame) the open hand comes off the gun by this
for k in hold:
    t = k["t"]
    if REL1 <= t < P0:
        w = 1.0 - ss((t - 1.55) / (1.80 - 1.55))
        k["pos"][2] = round(k["pos"][2] - (mzat(t) - mzat(REL1)) * w, 5)
        o = ss((t - REL1) / 0.08) * (1 - ss((t - 1.62) / 0.18))
        k["fingers"] = opened(k.get("fingers"), o)
        k["pos"] = [round(float(v), 5) for v in np.array(k["pos"]) + LIFT * o]
    elif t >= H1:
        k["pos"][2] = round(k["pos"][2] - (mzat(t) - mzat(H1)), 5)
        o = ss((t - H1) / 0.08)
        k["fingers"] = opened(k.get("fingers"), o)
        k["pos"] = [round(float(v), 5) for v in np.array(k["pos"]) + LIFT * o]

for k in d["gun"]:
    if k.get("in", "view") != "view" or not k.get("pos") or not k.get("rot"):
        continue
    for ts in (home1, S1):
        u = k["t"] - ts + 0.03
        if 0 < u < 0.3:
            a = u / 0.03 if u < 0.03 else np.exp(-(u - 0.03) / 0.05)
            k["pos"] = [round(float(v), 5) for v in np.array(k["pos"]) + R.from_quat(k["rot"]).apply([0, 0, JOLT * a])]

tmp = out[:-5] + "-tmp.json"
json.dump(d, open(tmp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
o = subprocess.run([sys.executable, TR, "at", tmp, str(last_hold["t"]), gear], capture_output=True, text=True, encoding="utf-8").stdout
start = np.array(json.loads(re.search(r"^off\s+(\{.*\})", o, re.M).group(1))["pos"])
ex = [k for k in d["off"] if k.get("in") == "view" and k["t"] > last_hold["t"] and k.get("pos")]
e0, e1 = ex[0]["t"], ex[-1]["t"]
endp = np.array(ex[-1]["pos"])
f_open = last_hold.get("fingers")
old0 = np.array(ex[0]["pos"])
KEEP = float(os.environ.get("KEEP", 0))  # share of the old exit path's bend off its own straight line kept (it goes round the gun)
for k in ex:
    s = ss((k["t"] - last_hold["t"]) / (e1 - last_hold["t"]))
    dev = np.array(k["pos"]) - (old0 + (endp - old0) * (k["t"] - e0) / (e1 - e0))
    k["pos"] = [round(float(v), 5) for v in start + (endp - start) * s + KEEP * dev]
    if f_open and k.get("fingers"):
        k["fingers"] = {n: ([round(a + (b - a) * s, 4) for a, b in zip(f_open.get(n, v), v)] if isinstance(v, list) else v) for n, v in k["fingers"].items()}
json.dump(d, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(out, "part", part, "home1", home1, "exit", e0, e1, "start", np.round(start, 4))
