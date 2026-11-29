"""Smooth a velocity step in a clip's gun track (keys stay at their times; only pos/rot inside the window change).

usage: smooth_gun.py <in.json> <out.json> --from A --to B [--sigma 0.07]
Gaussian smoothing of the linearly interpolated track (sampled at 240 Hz) inside [A, B], faded in and out over
the first and last 25% of the window so the ends stay exactly where they were. All keys in the window must be
written in the same frame ("in").
"""
import json, math, argparse

ap = argparse.ArgumentParser()
ap.add_argument("src"); ap.add_argument("dst")
ap.add_argument("--from", dest="a", type=float, required=True)
ap.add_argument("--to", dest="b", type=float, required=True)
ap.add_argument("--sigma", type=float, default=0.07)
ap.add_argument("--ease-out", dest="m1", type=float, default=1.0, help="with --ease-in: speed at B as a multiple of the original")
ap.add_argument("--ease-in", dest="m0", type=float, default=None,
                help="instead of smoothing, retime [A,B] so the speed at A is M0 times the original and joins it at B")
ap.add_argument("--track", default="gun")
o = ap.parse_args()

d = json.load(open(o.src, encoding="utf-8-sig"))
g = [k for k in d[o.track] if "pos" in k and "rot" in k]
frames = {k.get("in") for k in g if o.a - 3 * o.sigma <= k["t"] <= o.b + 3 * o.sigma}
assert len(frames) == 1, f"window spans frames {frames}"

def sample(t):
    for i in range(1, len(g)):
        if g[i]["t"] >= t:
            k0, k1 = g[i - 1], g[i]
            u = (t - k0["t"]) / ((k1["t"] - k0["t"]) or 1)
            u = min(1, max(0, u))
            q0, q1 = k0["rot"], k1["rot"]
            if sum(x * y for x, y in zip(q0, q1)) < 0: q1 = [-x for x in q1]
            q = [x + (y - x) * u for x, y in zip(q0, q1)]
            n = math.sqrt(sum(x * x for x in q))
            return [x + (y - x) * u for x, y in zip(k0["pos"], k1["pos"])], [x / n for x in q]
    return g[-1]["pos"], g[-1]["rot"]

def smooth(t):
    step = 1 / 240
    n = int(3 * o.sigma / step)
    ps, qs, ws = [0, 0, 0], [0, 0, 0, 0], 0
    ref = sample(t)[1]
    for j in range(-n, n + 1):
        tt = t + j * step
        w = math.exp(-0.5 * (j * step / o.sigma) ** 2)
        p, q = sample(tt)
        if sum(x * y for x, y in zip(q, ref)) < 0: q = [-x for x in q]
        ps = [a + w * b for a, b in zip(ps, p)]; qs = [a + w * b for a, b in zip(qs, q)]; ws += w
    qn = math.sqrt(sum(x * x for x in qs))
    return [x / ws for x in ps], [x / qn for x in qs]

def fade(t):
    L = (o.b - o.a) * 0.25
    if t <= o.a or t >= o.b: return 0
    u = min((t - o.a) / L, (o.b - t) / L, 1)
    return u * u * u * (u * (u * 6 - 15) + 10)

new = {}
if o.m0 is not None:
    for k in g:
        if not (o.a < k["t"] < o.b): continue
        u = (k["t"] - o.a) / (o.b - o.a)
        f = (u**3 - 2 * u**2 + u) * o.m0 + (-2 * u**3 + 3 * u**2) + (u**3 - u**2) * o.m1
        p, q = sample(o.a + f * (o.b - o.a))
        new[id(k)] = ([round(x, 9) for x in p], [round(x, 9) for x in q])
    fade = lambda t: 0
for k in g:
    w = fade(k["t"])
    if w <= 0: continue
    p0, q0 = k["pos"], k["rot"]
    p1, q1 = smooth(k["t"])
    if sum(x * y for x, y in zip(q0, q1)) < 0: q1 = [-x for x in q1]
    q = [x + (y - x) * w for x, y in zip(q0, q1)]
    n = math.sqrt(sum(x * x for x in q))
    new[id(k)] = ([round(x + (y - x) * w, 9) for x, y in zip(p0, p1)], [round(x / n, 9) for x in q])
for k in g:
    if id(k) in new: k["pos"], k["rot"] = new[id(k)]
open(o.dst, "w", encoding="utf-8", newline="").write(json.dumps(d, separators=(",", ":")))
print(f"smoothed {len(new)} {o.track} keys in {o.a}-{o.b} s, sigma {o.sigma}")
