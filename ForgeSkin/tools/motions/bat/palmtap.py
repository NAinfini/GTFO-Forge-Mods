"""bat-palmtap: the left hand comes up palm up under the middle of the picture while the right forearm rolls the bat over to the
left; the head is laid into the open left palm, lifted and slapped down twice (the roll drives it, the palm gives a little at
each slap and the bat bounces back off it), rests there a moment, then the bat rolls back up to the hold and the left hand goes
back down. The palm is placed under the bat's own head (its radius measured per gun), so the head lands on the skin.

    python palmtap.py <params.json> <gear> <out.json>"""
import sys
from batlib import *
im.usage(__doc__, 3)

gear = int(sys.argv[2])
P = params(sys.argv[1], gear)
END = P["end"]
HW, HG = hold(gear)
A = P["arm"]
TAPS = P["taps"]


def tap_tau(t):
    """Each tap: the head is lifted (smooth) and dropped speeding up onto the palm, then bounces a little off it."""
    out = 0.0
    for t_up, t_hit in TAPS["times"]:
        if t_up <= t <= t_hit:
            u = (t - t_up) / (t_hit - t_up)
            lift = smootherstep(min(1.0, u / 0.55)) if u < 0.55 else 1 - ((u - 0.55) / 0.45) ** 2
            out -= TAPS["lift"] * lift
        out -= TAPS["bounce"] * im.spring(t - t_hit, 1.0, 7.0, 0.5) if t > t_hit else 0.0
    return out


arm = arm_path(gear, [(a[0], a[1]) + tuple(a[2:]) for a in A], add=lambda t: {"tau": tap_tau(t)})
base = arm_path(gear, [(a[0], a[1]) + tuple(a[2:]) for a in A])


def grip(t):
    W, H, pole = arm(t)
    return W, H, pole, None


def gun(t):
    W, H, _, _ = grip(t)
    return gun_of(W, H)


# ---- the left palm under the head, where the head lies at the first slap
G = gun_of(*base(TAPS["times"][0][1])[:2])
origin = im.gun_origin(G[0], G[1], GRIP_IN)
bat = qrot(G[1], [0, 1, 0])
down = unit(v([0, -1, 0]) - bat * np.dot([0, -1, 0], bat))
contact = origin + bat * P["contactAlong"] + down * P["batRadius"]
fdir = unit(np.cross(-down, bat))
fdir = fdir if fdir[2] > 0 else -fdir
fdir = unit(fdir + v(P["fingersLean"]))
PALM_W, PALM_Q = left_hand_on(contact + down * P["skin"], -down, fdir)
PALM_E = v(P["offElbow"])
L = P["off"]
FLAT = P["offFingers"]


def off(t):
    """Up from the hold to the palm pose (a little below it, rising into it), giving at each slap, back down at the end."""
    w = seg(t, *L["up"]) - seg(t, *L["down"])
    give = sum(-P["give"] * im.spring(t - hit, 1.0, 6.0, 0.6) for _, hit in TAPS["times"])
    rise = v([0, -0.035, -0.01]) * (1 - seg(t, L["up"][0], L["up"][1]) if t < L["down"][0] else seg(t, *L["down"]))
    p = OFF["pos"] + (PALM_W - OFF["pos"]) * w + (rise + v([0, give, 0])) * w
    q = qpart(OFF["rot"], PALM_Q, seg(t, L["up"][0], L["up"][1] - 0.08) - seg(t, L["down"][0] + 0.08, L["down"][1]))
    e = OFF["elbow"] + (PALM_E - OFF["elbow"]) * w
    return p, q, e, fingers_mix(FLAT, w)


def fov(t):
    return 1 + (P["widen"] - 1) * (seg(t, *P["fovIn"]) - seg(t, *P["fovOut"]))


def head(t):
    w = seg(t, *P["fovIn"]) - seg(t, *P["fovOut"])
    nod = sum(P["nod"] * im.spring(t - hit, 1.0, 5.0, 0.6) for _, hit in TAPS["times"])
    return v([0, 0, 0]), v(P["look"]) * w + v([nod, 0, 0])


clip = assemble(END, gun, grip, off, fov, head, [(c[0], c[1]) for c in P["cues"]], gear)
write(clip, sys.argv[3])

