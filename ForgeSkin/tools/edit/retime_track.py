"""Retime one track of a clip inside [A, B] so it starts at M0 times and ends at M1 times its old speed (cubic Hermite
time warp; the path, the keys' times and everything outside the window stay). Optionally first turn the bare key at A
(or B) into a key in the hold frame with no offset and the given fingers, so a bare-to-hold step can be eased too.

usage: retime_track.py <in> <out> --track off --from A --to B [--m0 0] [--m1 1] [--zero A|B --fingers '{...}']
"""
import argparse, json, math

ap = argparse.ArgumentParser()
ap.add_argument("src"); ap.add_argument("dst")
ap.add_argument("--track", required=True)
ap.add_argument("--from", dest="a", type=float, required=True)
ap.add_argument("--to", dest="b", type=float, required=True)
ap.add_argument("--m0", type=float, default=1.0)
ap.add_argument("--m1", type=float, default=1.0)
ap.add_argument("--zero", type=float, action="append", default=[])
ap.add_argument("--fingers"); ap.add_argument("--fps", type=float, default=60.0)
ap.add_argument("--insert-zero", dest="ins", type=float, action="append", default=[], help="add a hold key with no offset at this time")
o = ap.parse_args()

d = json.load(open(o.src, encoding="utf-8-sig"))
tr = d[o.track]
for z in o.ins:
    k = {"t": z, "in": "hold", "pos": [0, 0, 0], "rot": [0, 0, 0, 1]}
    if o.fingers: k["fingers"] = json.loads(o.fingers)
    tr.append(k); tr.sort(key=lambda k: k["t"])
    print(f"inserted a hold key with no offset at {z}")
for z in o.zero:
    k = min(tr, key=lambda k: abs(k["t"] - z))
    assert abs(k["t"] - z) < 1e-3 and set(k) == {"t"}, f"no bare key at {z}"
    k.update({"in": "hold", "pos": [0, 0, 0], "rot": [0, 0, 0, 1]})
    if o.fingers: k["fingers"] = json.loads(o.fingers)
    print(f"bare key at {k['t']} -> hold, no offset")

win = [k for k in tr if o.a - 1e-6 <= k["t"] <= o.b + 1e-6]
assert all(k.get("in") == "hold" and "pos" in k for k in win), "every key in the window must be a hold key"

def lerp(x, y, u):
    if isinstance(x, list): return [lerp(a, b, u) for a, b in zip(x, y)]
    if isinstance(x, dict): return {k: lerp(x[k], y[k], u) if k in y else x[k] for k in x}
    return x + (y - x) * u

def sample(t):
    for k0, k1 in zip(win, win[1:]):
        if k0["t"] <= t <= k1["t"]:
            u = (t - k0["t"]) / ((k1["t"] - k0["t"]) or 1)
            out = {}
            for f in k0:
                if f in ("t", "in") or f not in k1: continue
                if f == "rot":
                    q1 = k1["rot"] if sum(a * b for a, b in zip(k0["rot"], k1["rot"])) >= 0 else [-x for x in k1["rot"]]
                    q = lerp(k0["rot"], q1, u); n = math.sqrt(sum(x * x for x in q)); out[f] = [x / n for x in q]
                else:
                    out[f] = lerp(k0[f], k1[f], u)
            return out
    raise ValueError(t)

rnd = lambda v: [rnd(x) for x in v] if isinstance(v, list) else ({k: rnd(x) for k, x in v.items()} if isinstance(v, dict) else round(v, 6))
n = max(2, round((o.b - o.a) * o.fps))
new = []
for i in range(1, n):
    t = o.a + (o.b - o.a) * i / n
    u = i / n
    f = (u**3 - 2 * u**2 + u) * o.m0 + (-2 * u**3 + 3 * u**2) + (u**3 - u**2) * o.m1
    new.append({"t": round(t, 6), "in": "hold", **{f2: rnd(v) for f2, v in sample(o.a + f * (o.b - o.a)).items()}})
i0 = tr.index(win[0]); i1 = tr.index(win[-1])
inner = [k for k in win if o.a < k["t"] < o.b]
d[o.track] = tr[:i0 + 1] + new + tr[i1:] if win[0]["t"] <= o.a + 1e-6 and win[-1]["t"] >= o.b - 1e-6 else None
assert d[o.track] is not None, "the window must start and end on keys"
open(o.dst, "w", encoding="utf-8", newline="").write(json.dumps(d, separators=(",", ":")))
print(f"{o.track}: {len(inner)} keys resampled as {len(new)} in {o.a}-{o.b} s (m0 {o.m0}, m1 {o.m1})")
