"""Hammer motions on top of hammer_inspect.py: python hm.py <twirl|spincone|spin2|check2|tap2> <gear...> [--out DIR] [--p sec.key=json]
(writes hammer-<m>-<g>.json, by default under artifacts/work/inspect-motions/hammer; parameters hammer_inspect.json beside this file)."""
import json, math, sys
from pathlib import Path
import numpy as np

import hammer_inspect as H
from hammer_inspect import v, seg, shift, turn_about, roll_shaft, frame_pose, enter, track_gun, hand_key, fov_track, head_track, \
    depth_weight, entry_weight, elbow_path, GRIP_Q, GRIP_FINGERS, merged
from inspect_motion import unit, smootherstep, times, r5, qrot, spring, qmul, axis
import inspect_motion as im

HERE = Path(__file__).parent


def motion_twirl(gun, P):
    """The wrist circles the whole hammer (the fist never opens, the hammer does not turn in it): the shaft traces a cone about its
    rest direction, the head going round while the forearm leads it, two circles, the cone opening and closing again."""
    G, END, W = P["gunTimes"], P["end"], P["twirl"]
    hold = gun.hold
    ring = v([0, gun.grip_in[1], 0])
    show = roll_shaft(frame_pose(ring, P["show"]["at"], P["show"]["shaft"], P["show"]["face"]), P["show"].get("roll", 0.0))
    s0 = qrot(show[1], v([0, 1, 0]))
    e1 = unit(np.cross(s0, v(W["ref"])))
    e2 = np.cross(s0, e1)
    t0, t1 = W["t"]
    total = W["turns"] * 360.0
    mix = W["mix"]

    def phi(t):
        u = min(1.0, max(0.0, (t - t0) / (t1 - t0)))
        return total * (mix * smootherstep(u) + (1 - mix) * u)

    def alpha(t):
        u = min(1.0, max(0.0, (t - t0) / (t1 - t0)))
        return W["cone"] * smootherstep(u / W["open"]) * (1 - smootherstep((u - 1 + W["open"]) / W["open"]))

    def look(t):
        p = math.radians(phi(t))
        a = math.cos(p) * e1 + math.sin(p) * e2
        base = shift(show, v(W["lift"]) * (seg(t, t0 - 0.2, t0 + 0.3) - seg(t, t1 - 0.2, t1 + 0.3)))
        return turn_about(base, ring, a, alpha(t))

    sway = P["sway"]

    def pose(t):
        drift = v(sway["amp"]) * math.sin(2 * math.pi * (t - G["in"][1]) / sway["period"]) * (seg(t, G["in"][1], G["in"][1] + 0.4) - seg(t, G["out"][0] - 0.3, G["out"][0]))
        O, R = look(t)
        return enter(hold, (O + drift, R), t, G, v(P.get("pivot", [0, 0.3, 0])))

    clip = {"gear": [gun.gear], "interpolation": "linear"}
    clip["gun"] = track_gun(gun, pose, G["in"][0], G["out"][1], END)
    el = elbow_path(gun, G, P.get("gripElbow"))
    grip = [{"t": 0.0}]
    for t in times(G["in"][0], G["out"][1]):
        e = None if el is None else el(t)
        if e is not None and W.get("follow"):
            ds = qrot(look(t)[1], v([0, 1, 0])) - s0
            e = e - W["fore"] * W["follow"] * ds * entry_weight(t, G)
        k = {"t": round(float(t), 4), "in": "gun", "pos": [0, 0, 0], "rot": [round(float(x), 6) for x in GRIP_Q]}
        if e is not None:
            k["elbow"] = r5(e)
        grip.append(k)
    grip.append({"t": END})
    clip["grip"] = grip
    clip["itemFovScale"] = fov_track(lambda t: depth_weight(t, G), G["in"][0], G["out"][1], END, P["viewRatio"])
    im.put_head(clip, head_track(P["head"], END))
    clip["cues"] = [{"t": t0 + 0.1, "cue": "toss"}, {"t": (t0 + t1) / 2, "cue": "toss"}, {"t": t1, "cue": "twirl-catch"}]
    return clip


def trap(u, a):
    """Distance fraction of a spin that speeds up over the first `a` of its time, runs at speed, slows over the last `a`
    (a = 0: the smoother step the spin used before)."""
    if a <= 0:
        return smootherstep(u)
    a = min(a, 0.5)
    k = 1.0 / (1.0 - a)
    return k * u * u / (2 * a) if u < a else k * (u - a / 2) if u < 1 - a else 1 - k * (1 - u) ** 2 / (2 * a)


def motion_spin2(gun, P):
    """The hammer rolls about its shaft twice in a loosened fist, upright before the eye (head to the right): the fingers rub it
    round (the thumb and the four fingers push in turn, twice a turn), the wrist leads each push a little (the hand moves first,
    the hammer follows), and the fingers close back to the game's grip."""
    G, END = P["gunTimes"], P["end"]
    hold = gun.hold
    ring = v([0, gun.grip_in[1], 0])
    show = roll_shaft(frame_pose(ring, P["show"]["at"], P["show"]["shaft"], P["show"]["face"]), P["show"].get("roll", 0.0))
    S = P["spin"]
    s_dir = qrot(show[1], v([0, 1, 0]))
    e1 = unit(np.cross(s_dir, v([0, 0, 1.0])))
    e2 = np.cross(s_dir, e1)

    def roll_angle(t):
        a = -S["wind"] * math.sin(math.pi * min(1, max(0, (t - S["wind_t"][0]) / (S["wind_t"][1] - S["wind_t"][0])))) ** 2 \
            if S["wind_t"][0] < t < S["wind_t"][1] else 0.0
        u = (t - S["t"][0]) / (S["t"][1] - S["t"][0])
        if u > 0:
            a += S["turns"] * 360 * trap(min(u, 1.0), S.get("acc", 0.0) / (S["t"][1] - S["t"][0]))
        a += S["over"] * spring(t - S["t"][1], 1.0, S.get("freq", 4.0), 0.6)
        return a

    def env(t):
        return seg(t, S["t"][0] - S.get("prep", 0.1), S["t"][0] + 0.15) * (1 - seg(t, S["t"][1] - 0.15, S["t"][1] + 0.05))

    def circle(t, phase, amp):
        a = math.radians(roll_angle(t)) + phase
        return amp * env(t) * (math.cos(a) * e1 + math.sin(a) * e2)

    def lift(t):
        return v(S["lift"]) * (seg(t, S["wind_t"][0], S["t"][0] + 0.2) - seg(t, S["t"][1] - 0.3, S["t"][1] + 0.15))

    sway = P["sway"]

    def pose(t):
        drift = v(sway["amp"]) * math.sin(2 * math.pi * (t - G["in"][1]) / sway["period"]) * (seg(t, G["in"][1], G["in"][1] + 0.4) - seg(t, G["out"][0] - 0.3, G["out"][0]))
        rebound = v(S.get("dip", [0, 0, 0])) * (math.exp(-(t - S["t"][1]) / 0.12) * math.sin(2 * math.pi * (t - S["t"][1]) / 0.3) if t > S["t"][1] else 0.0)   # the hand gives a little as it catches the hammer
        base = shift(show, lift(t) + drift + rebound + circle(t, -S["lag"], S["hammerAmp"]))     # the hammer follows the wrist round
        p = enter(hold, base, t, G, v(P.get("pivot", [0, 0.3, 0])))
        return roll_shaft(p, roll_angle(t) * (1 if G["in"][1] <= t <= G["out"][0] else 0))

    clip = {"gear": [gun.gear], "interpolation": "linear"}
    clip["gun"] = track_gun(gun, pose, G["in"][0], G["out"][1], END)
    h0, h1 = S["wind_t"][0] - S["ease"], S["t"][1] + S["settle"]
    k_l = S["loosen"]

    def rub(t):
        w = seg(t, h0, S["wind_t"][0]) - seg(t, S["t"][1], h1)
        psi = math.radians(roll_angle(t)) * 2.0         # the thumb and the fingers push in turn, twice a turn
        sw = math.sin(psi)
        ks = {"thumb": k_l + S["rub"] * (0.5 + 0.5 * sw), "index": k_l + S["rub"] * (0.5 - 0.5 * sw), "middle": k_l + S["rub"] * (0.5 - 0.5 * sw),
              "ring": k_l + 0.5 * S["rub"] * (0.5 - 0.5 * sw), "little": k_l + 0.5 * S["rub"] * (0.5 - 0.5 * sw)}
        out = dict(GRIP_FINGERS)
        for n, kk in ks.items():
            k = 1 + (kk - 1) * w
            out[n] = [round(a * k, 3) for a in GRIP_FINGERS[n]]
        return out, w

    grip = [{"t": 0.0}]
    for t in times(G["in"][0], G["out"][1]):
        f, w = rub(t)
        if h0 < t < h1:
            O, R = pose(t)
            Ou, Ru = (O, qmul(R, axis([0, 1, 0], -roll_angle(t))))
            wp, wq = gun.grip_view(Ou, Ru)
            wp = wp + circle(t, S["lead"], S["wristAmp"]) - circle(t, -S["lag"], S["hammerAmp"])   # the wrist's own circle, ahead of the hammer's
            grip.append(hand_key(t, "view", wp, wq, f))
        else:
            grip.append(hand_key(t, "gun", [0, 0, 0], GRIP_Q, f if h0 - 0.2 < t < h1 + 0.2 else None))
    grip.append({"t": END})
    clip["grip"] = grip
    clip["itemFovScale"] = fov_track(lambda t: depth_weight(t, G), G["in"][0], G["out"][1], END, P["viewRatio"])
    im.put_head(clip, head_track(P["head"], END))
    clip["cues"] = [{"t": S["t"][0], "cue": "turn"}, {"t": S["t"][1], "cue": "twirl-catch"}]
    return clip


def motion_check2(gun, P):
    """The check as before, with the weight of the head told on the wrist: through the long still hold the head sags a little
    (slowly, the wrist giving), the hand lifts it back with a small overshoot and it settles again."""
    import copy
    P = copy.deepcopy(P)
    sg = P["sag"]
    t0, t1 = sg["t"]
    P["check"]["turns"] = P["check"]["turns"] + [[t0, t1, [0, 0, 1.0], sg["deg"]], [t1, t1 + sg["back"], [0, 0, 1.0], -sg["deg"] - sg["over"]],
                                                    [t1 + sg["back"], t1 + sg["back"] + sg["settle"], [0, 0, 1.0], sg["over"]]]
    return H.motion_check(gun, P)


MOTIONS = {"twirl": motion_twirl, "spincone": motion_twirl, "spin2": motion_spin2, "check2": motion_check2, "tap2": H.motion_tap}


def main():
    im.usage(__doc__, 2)
    argv = sys.argv[1:]
    out_dir = H.OUT
    over = {}
    if "--out" in argv:
        i = argv.index("--out"); out_dir = Path(argv[i + 1]); argv = argv[:i] + argv[i + 2:]
    while "--p" in argv:
        i = argv.index("--p"); k, x = argv[i + 1].split("="); over[k] = json.loads(x); argv = argv[:i] + argv[i + 2:]
    name = argv[0]
    params = json.loads((HERE / "hammer_inspect.json").read_text(encoding="utf-8"))
    out_dir.mkdir(parents=True, exist_ok=True)
    for g in [int(x) for x in argv[1:]]:
        P = params[{"spin2": "spin", "check2": "check", "tap2": "tap"}.get(name, name)]
        P = merged(P, P.get("per", {}).get(str(g), {}))
        for k, x in over.items():
            sec, key = k.split(".")
            P[sec][key] = x
        gun = H.Gun(g)
        clip = MOTIONS[name](gun, P)
        if P.get("offAway"):
            import offaway
            G, A = P["gunTimes"], P["offAway"]
            on = G["out"][1] - A.get("early", 0.0)
            clip, rep = offaway.apply(clip, g, (G["in"][0] - A.get("lead", 0.0), G["in"][0] + A["leave"]), (on - A["back"], on),
                                      H.OUT / "tmp" / f"{name}-{g}.json", ride=G["out"][1], **A.get("kw", {}))
        f = out_dir / f"hammer-{name}-{g}.json"
        f.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
        print("ok", f)


if __name__ == "__main__":
    main()



