"""bat-twirl, wrist circles: the fist never opens and the bat does not turn in it. The wrist circles the bat (the stick traces a cone
about where it points, the head going round twice, the cone opening and closing) and the forearm leads it (the wrist travels the
way the head goes).     python btwirl.py <params.json> <gear> <out.json>"""
import sys
from batlib import *
im.usage(__doc__, 3)

gear = int(sys.argv[2])
P = params(sys.argv[1], gear)
END = P["end"]
T = P["times"]
arm = arm_path(gear, [(a[0], a[1]) + tuple(a[2:]) for a in P["arm"]])
C = P["cone"]
t0, t1 = T["start"], T["settled"]


def phi(t):
    u = min(1.0, max(0.0, (t - t0) / (t1 - t0)))
    return C["turns"] * 360.0 * (C["mix"] * smootherstep(u) + (1 - C["mix"]) * u)


def alpha(t):
    u = min(1.0, max(0.0, (t - t0) / (t1 - t0)))
    return C["deg"] * smootherstep(u / C["open"]) * (1 - smootherstep((u - 1 + C["open"]) / C["open"]))


def hand(t):
    W0, H0, pole = arm(t)
    a = alpha(t)
    if a <= 0:
        return W0, H0, pole
    G0 = gun_of(W0, H0)
    b0 = qrot(G0[1], [0, 1, 0])
    e1 = unit(np.cross(b0, v(C["ref"])))
    e2 = np.cross(b0, e1)
    p = math.radians(phi(t))
    ax = math.cos(p) * e1 + math.sin(p) * e2
    q = axis(ax, a)
    W = W0 + C["fore"] * C["follow"] * (qrot(q, b0) - b0)
    return W, qmul(q, H0), pole


def gun(t):
    W, H, _ = hand(t)
    return gun_of(W, H)


def grip(t):
    W, H, pole = hand(t)
    return W, H, pole, None


def fov(t):
    return 1 + (P["widen"] - 1) * (seg(t, *P["fovIn"]) - seg(t, *P["fovOut"]))


def head(t):
    w = seg(t, *P["fovIn"]) - seg(t, *P["fovOut"])
    return v([0, 0, 0]), v(P["look"]) * w


off = lambda t: stow_off(t, P["offOut"], P["offBack"], END)
clip = assemble(END, gun, grip, off, fov, head, [(c[0], c[1]) for c in P["cues"]], gear)
write(clip, sys.argv[3])
