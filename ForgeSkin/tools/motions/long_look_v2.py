"""Two-handed long gun look, owner's 11-27 version: look at the gun's left side with the left palm under its handguard (bottom,
toward the right side); a small toss rolls the gun over that palm, which stays where it is (fingers ease open); the gun comes
down on its left side onto the palm, which is now the pivot, for the look at the right side; then back to the game's hold.

    python Mods/ForgeSkin/tools/motions/long_look_v2.py <params.json> [--out DIR]

Writes <out>/<id>.json (default artifacts/work/long-look-v2). Never writes the Core inspect folder: copy the clip in once the
pictures are right. Params (one file per gun; every key but "id", "gear", "base" has a default, see DEFAULTS):

  id, gear            the clip id and the gun it is designed on
  base                the 1.0.3 baked look (an id or a path): the first look's gun pose is read from it at "look1_from"
  handguard           mesh name of the handguard in the gun read back (its box gives the axis and the cross-section)
  support_z           where along the gun (gun z, m) the palm sits: ahead of the magazine and anything on the side rail
  support_bias        degrees the first contact sits off straight down, toward the gun's right side (+) (owner: under and right)
  roll                degrees the gun rolls over the palm (right side comes up); the contact moves this far round toward the left
  yaw2                degrees the gun swivels on the palm (about the view's up through the contact) while in the air
  lift, dip, cushion  toss height, the press into the palm before it, the give of the palm on the catch (m)
  overshoot           degrees the roll runs on past the catch before the palm settles it
  times               entry_end, look1_end, takeoff, land, look2_end, back (hand on the hold), end (s)
  drift1, drift2      degrees of slow yaw on the palm during each look (life, not a move)
  widen               item view widening during the looks (itemFovScale), eased in and out with the depth channel
  elbow               the left elbow goal in the view while the palm supports (down and out: the forearm comes up from below-left)
  grip_elbow2         offset of the right elbow goal (view axes) from the game's at the second look (raise it out: less forearm twist)
  fingers, fingers_open   the supporting hand's fingers and their eased-open shape in the air
  palm_skin           palm centre to its surface (m), along the palm's face
"""
import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np

TOOLS = Path(__file__).resolve().parents[1]
WT = TOOLS.parents[2]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402
import inspect_trace as trace  # noqa: E402

STEP = 1 / 60
DEFAULTS = {
    "handguard": None, "support_z": 0.30, "support_bias": 0.0, "roll": 115.0, "yaw2": 0.0, "tilt2": 30.0, "spin": 0.0, "entry_twist": [1, 0, 0, 0.0], "exit_twist": [1, 0, 0, 0.0], "exit_hand": 0.0, "clear": 0.05, "entry_path": "line", "exit_path": "round_back_spun",
    "lift": 0.022, "dip": 0.005, "cushion": 0.008, "overshoot": 5.0,
    "times": {"entry_end": 0.62, "look1_end": 1.40, "takeoff": 1.50, "land": 1.88, "look2_end": 2.72, "back": 3.62, "end": 3.85},
    "look1_from": 1.0, "drift1": 4.0, "drift2": -4.0, "widen": 2.1,
    "elbow": [-0.40, -0.48, 0.20], "grip_elbow2": [0.0, 0.0, 0.0], "palm_skin": 0.016,
    "fingers": {"thumb": [0.05, 0.25, 0.2], "index": [0.35, 0.5, 0.35], "middle": [0.4, 0.5, 0.35], "ring": [0.45, 0.5, 0.35],
                "little": [0.5, 0.5, 0.35], "spread": 0.25, "oppose": 0.05},
    "fingers_open": {"thumb": [0.03, 0.18, 0.12], "index": [0.22, 0.33, 0.22], "middle": [0.25, 0.33, 0.22], "ring": [0.28, 0.33, 0.22], "little": [0.32, 0.33, 0.22], "spread": 0.28, "oppose": 0.03},
}
LEAD_IN = {"x": (0, .8), "y": (0, .7), "z": (0, .7), "turn": (.15, 1)}
LEAD_OUT = {"turn": (0, .75), "x": (.1, .9), "y": (.2, 1), "z": (.3, 1)}


def params(path):
    p = json.loads(Path(path).read_text(encoding="utf-8"))
    out = {**DEFAULTS, **p}
    out["times"] = {**DEFAULTS["times"], **p.get("times", {})}
    return out


def mat(q):
    return np.column_stack([im.qrot(q, e) for e in np.eye(3)])


def rz(deg):
    return im.axis([0, 0, 1], deg)


def hermite(u, m1):
    """0 to 1 over u in 0..1, leaving with no speed and arriving with speed m1 (in units of the whole move per whole span)."""
    u = min(1.0, max(0.0, u))
    return (-2 * u ** 3 + 3 * u ** 2) + (u ** 3 - u ** 2) * m1


class Section:
    """The handguard's cross-section: axis point (gun frame) and the radius toward an angle (degrees in the gun's x-y plane,
    0 = right side, 90 = top, 270 = bottom) on the ellipse of its box."""

    def __init__(self, lo, hi, z):
        self.a = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, z])
        self.rx, self.ry = (hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2

    def radius(self, th):
        c, s = math.cos(math.radians(th)), math.sin(math.radians(th))
        return 1 / math.sqrt((c / self.rx) ** 2 + (s / self.ry) ** 2)


def support_hand(sec, th, palm_centre, skin, spin=0.0):
    """The left hand (wrist point, palm turn) in the gun's frame (from the gun origin) with its palm flat on the section at
    angle th: palm toward the axis, fingers wrapping on round toward higher angles, thumb toward the muzzle; `spin` degrees
    turns the hand about its palm's normal (+: the fingers swing toward the muzzle)."""
    c, s = math.cos(math.radians(th)), math.sin(math.radians(th))
    u, tau = np.array([c, s, 0.0]), np.array([-s, c, 0.0])
    R = mat(im.axis(u, -spin)) @ np.column_stack([-tau, u, [0, 0, 1.0]])
    C = sec.a + u * (sec.radius(th) + skin)
    return C - R @ palm_centre, im.m2q(R)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("params")
    ap.add_argument("--out", default=str(im.WORK / "long-look-v2"))
    a = ap.parse_args(argv)
    P = params(a.params)
    T = P["times"]
    out = Path(a.out)
    gear = P["gear"]
    base_path = trace.motion_file(str(P["base"]))
    base = json.loads(base_path.read_text(encoding="utf-8"))

    # The game's hold and the 1.0.3 first look, posed with bare hands.
    rows, readback = im.pose_clip(im.bare_clip(base), out / "work" / f"{P['id']}-base.json", gear)
    r0 = rows[0]
    grip_in = np.array(r0["ctl"]["rig"]["gripIn"])
    hold_q = im._q(r0["gun"]["rot"])
    hold_p = im._v(r0["gun"]["at"]) + im.qrot(hold_q, grip_in)  # the grip point in the game's hold
    # (the base clip is posed whole, so the first look comes from its own gun track)
    _, look_rows, _ = im._replay(str(base_path), gear, f"{P['look1_from']}", "look-v2")
    q1 = im._q(look_rows[0]["gun"]["rot"])
    o1 = im._v(look_rows[0]["gun"]["at"])

    # The hand's palm centre against its wrist (palm frame), from the posed hand.
    hb = r0["bones"]
    hand_turn = mat(im.qmul(im.m2q(im._bone_axes(hb["LeftHand"])), im.BONE_LEFT))
    wrist = im._bone_at(hb["LeftHand"])
    knuckles = np.mean([im._bone_at(hb["Left" + n]) for n in ("Index1", "Middle1", "Ring1", "Pinky1")], axis=0)
    palm_centre = hand_turn.T @ ((wrist + knuckles) / 2 - wrist)
    palm_centre[1] = 0.0  # on the palm's own plane; the skin offset is P["palm_skin"]

    read = json.loads(Path(readback).read_text(encoding="utf-8"))
    hg = next(m for m in read["meshes"] if P["handguard"] in (m["mesh"], m["renderer"]))
    sec = Section(np.array(hg["lo"]), np.array(hg["hi"]), P["support_z"])

    # First contact: where the view's down meets the section at the first look, biased toward the right side.
    d = mat(q1).T @ np.array([0, -1.0, 0])
    th1 = math.degrees(math.atan2(d[1], d[0])) % 360 + P["support_bias"]
    th2 = th1 - P["roll"]
    w1, h1 = support_hand(sec, th1, palm_centre, P["palm_skin"], P["spin"])
    hand_view = o1 + im.qrot(q1, w1), im.qmul(q1, h1)  # where the palm stays
    n1 = im.qrot(q1, [math.cos(math.radians(th1)), math.sin(math.radians(th1)), 0])  # contact direction (down-ish), view
    contact = o1 + im.qrot(q1, sec.a) + n1 * sec.radius(th1)
    up = np.array([0, 1.0, 0])

    def yaw(deg):
        return im.axis(up, deg)

    def bounce(t):
        """The gun's (and, while on the palm, the hand's) offset along the view's up: press, toss, catch."""
        tk, tl = T["takeoff"], T["land"]
        ta = tk - 0.12
        if ta <= t < tk:
            return -P["dip"] * math.sin(math.pi * (t - ta) / (tk - ta))
        if tk <= t < tl:
            u = (t - tk) / (tl - tk)
            return P["lift"] * 4 * u * (1 - u)
        if t >= tl:
            return im.spring(t - tl, -P["cushion"] * 1.6, freq=4.5, damping=0.55)
        return 0.0

    def roll_at(t):
        tk, tl = T["takeoff"], T["land"]
        s0 = tk - 0.04
        if t < s0:
            return 0.0
        if t <= tl:
            return P["roll"] * hermite((t - s0) / (tl - s0), 0.7)
        return P["roll"] + im.spring(t - tl, P["overshoot"] * 1.5, freq=3.5, damping=0.6)

    def yaw_at(t):
        tk, tl = T["takeoff"], T["land"]
        y = P["drift1"] * im.smootherstep((t - T["entry_end"]) / (tk - T["entry_end"]))
        y += P["yaw2"] * im.smootherstep((t - tk) / (tl - tk))
        y += P["drift2"] * im.smootherstep((t - tl) / (T["look2_end"] - tl))
        return y

    def look(t):
        """The gun (grip point, turn) in the view from the end of the entry to the start of the exit."""
        phi = roll_at(t)
        q = im.qmul(yaw(yaw_at(t)), im.qmul(q1, rz(phi)))
        th = th1 - phi
        n = im.qrot(q, [math.cos(math.radians(th)), math.sin(math.radians(th)), 0])
        c = contact + up * bounce(t)
        o = c - n * sec.radius(th) - im.qrot(q, sec.a)
        g = o + im.qrot(q, grip_in)
        # rock on the palm: about the gun's top (horizontal once rolled) through the contact, muzzle up
        tk, tl = T["takeoff"], T["land"]
        tilt = P["tilt2"] * im.smootherstep((t - tk) / (tl + 0.15 - tk))
        if tilt:
            r = im.axis(im.qrot(q, [0, 1.0, 0]), tilt)
            q, g = im.qmul(r, q), c + im.qrot(r, g - c)
        return g, q

    ch = im.Channels((0.0, T["entry_end"]), (T["look2_end"], T["back"]), LEAD_IN, LEAD_OUT)
    gun = im.entry_exit(hold_p, hold_q, lambda t: look(t)[0], lambda t: look(t)[1], ch)

    clip = {k: v for k, v in base.items() if k not in ("gun", "grip", "off", "itemFovScale", "move", "parts", "followHold")}
    clip["gun"] = [{"t": 0.0}]
    for t in im.times(STEP * 3, T["end"] - STEP * 2):
        p, q = gun(t)
        clip["gun"].append({"t": round(float(t), 5), "in": "hold", "pos": im.r6(p - hold_p), "rot": im.r6(im.qmul(q, im.qinv(hold_q)))})
    clip["gun"].append({"t": T["end"]})
    clip["itemFovScale"] = im.widen_with_depth(ch, P["widen"], im.times(STEP, T["end"] - STEP, 1 / 30), T["end"])
    clip["cues"] = [{"t": round(T["entry_end"] - 0.1, 3), "cue": "turn"}, {"t": round(T["takeoff"], 3), "cue": "turn"}]

    # Left hand. Entry: in the gun's frame from the game's hold round under the handguard to the first contact; the looks and the
    # toss: in the view, still (it gives with the gun on the press and the catch, not in the air); exit: back to the game's hold.
    off_hold = im._v(r0["ctl"]["off"]["at"]), im._q(r0["ctl"]["off"]["rot"])
    g0 = mat(hold_q), im._v(r0["gun"]["at"])
    h0p = g0[0].T @ (off_hold[0] - g0[1]) - grip_in  # gun frame keys are written from the grip point
    h0q = im.qmul(im.qinv(hold_q), off_hold[1])
    vanilla = trace.hold_fingers(gear)
    sup_p, sup_q = w1 - grip_in, h1

    def elbow_bare(t):
        r = min(rows, key=lambda r: abs(im.row_time(r) - t))
        return im._v(r["ctl"]["off"]["elbow"])

    def twisted(q, turn, s):
        """q turned about turn[:3] (palm frame) by turn[3] degrees at the middle of a hand-over (none at its ends): steers the forearm's roll
        bones round the singular aim the game's own hold sits near (up-look about 10 deg), instead of through it."""
        return im.qmul(q, im.axis(turn[:3], turn[3] * math.sin(math.pi * s))) if turn[3] else q

    def hand_over(a, b, s, qa, qb, mode):
        """The wrist (gun frame, from the grip point) and the palm's turn part way from (a, qa) to (b, qb). mode "line": straight,
        pushed out from the handguard's axis by up to `clear` m; "round": round the axis (the short way), along the gun first
        then round it; "round_back": round it first, then along the gun (the magazine hangs below the game's hold: the hand
        gets round the handguard ahead of it); "…_spun" also turns the palm with its angle round the axis."""
        va, vb = a + grip_in - sec.a, b + grip_in - sec.a
        out = P["clear"] * im.smootherstep(min(s, 1 - s) / 0.25)
        if mode == "line":
            p = va + (vb - va) * s
            radial = np.array([p[0], p[1], 0.0])
            return sec.a + p + radial / max(np.linalg.norm(radial), 1e-6) * out - grip_in, im.qpart(qa, qb, s)
        fa, fb = math.atan2(va[1], va[0]), math.atan2(vb[1], vb[0])
        fb = fa + (fb - fa + math.pi) % (2 * math.pi) - math.pi
        early, late = im.smootherstep(s / 0.65), im.smootherstep((s - 0.35) / 0.65)
        sz, sf = (late, early) if mode.startswith("round_back") else (early, late)
        f = fa + (fb - fa) * sf
        r = np.hypot(*va[:2]) + (np.hypot(*vb[:2]) - np.hypot(*va[:2])) * sf + out
        p = sec.a + np.array([r * math.cos(f), r * math.sin(f), va[2] + (vb[2] - va[2]) * sz]) - grip_in
        if mode.endswith("_spun"):
            spun = lambda d: im.axis([0, 0, 1.0], math.degrees(d))
            return p, im.qmul(spun(f - fa), im.qpart(qa, im.qmul(spun(fa - fb), qb), sf))
        return p, im.qpart(qa, qb, sf)

    off = [{"t": 0.0}]
    t_a, t_b = 0.12, T["entry_end"]
    for t in im.times(t_a, t_b):
        s = im.smootherstep((t - t_a) / (t_b - t_a))
        p, qh = hand_over(h0p, sup_p, s, h0q, sup_q, P["entry_path"])
        off.append({"t": round(float(t), 5), "in": "gun", "pos": im.r6(p), "rot": im.r6(twisted(qh, P["entry_twist"], s)),
                    "fingers": im.blend_fingers(im.blend_fingers(vanilla, P["fingers"], s), P["fingers_open"], math.sin(math.pi * s)),
                    "elbow": im.r5(elbow_bare(t) + (np.array(P["elbow"]) - elbow_bare(t)) * s)})
    tk, tl = T["takeoff"], T["land"]
    for t in im.times(t_b + STEP, T["look2_end"]):
        on_palm = not (tk <= t < tl)
        y = bounce(t) if on_palm else 0.0
        opened = im.ramp(t, tk - 0.07, tk + 0.03) - im.ramp(t, tl - 0.08, tl + 0.02)
        off.append({"t": round(float(t), 5), "in": "view", "pos": im.r6(hand_view[0] + up * y), "rot": im.r6(hand_view[1]),
                    "fingers": im.blend_fingers(P["fingers"], P["fingers_open"], opened), "elbow": im.r5(P["elbow"])})
    # exit: the hand rides the gun from the second contact back to the game's hold
    gx, qx = gun(T["look2_end"])
    ox = gx - im.qrot(qx, grip_in)
    rel_p = mat(qx).T @ (hand_view[0] - ox) - grip_in
    rel_q = im.qmul(im.qinv(qx), hand_view[1])
    t_a, t_b = T["look2_end"] + STEP, T["back"]
    t_h = t_a + (t_b - t_a) * P["exit_hand"]  # the hand rides the gun on its support grip until here, then moves to the hold
    for t in im.times(t_a, t_b):
        s = im.smootherstep((t - t_h) / (t_b - t_h))
        p, qh = hand_over(rel_p, h0p, s, rel_q, h0q, P["exit_path"])
        off.append({"t": round(float(t), 5), "in": "gun", "pos": im.r6(p), "rot": im.r6(twisted(qh, P["exit_twist"], s)),
                    "fingers": im.blend_fingers(im.blend_fingers(P["fingers"], vanilla, s), P["fingers_open"], math.sin(math.pi * s)),
                    "elbow": im.r5(np.array(P["elbow"]) + (elbow_bare(t) - np.array(P["elbow"])) * s)})
    off.append({"t": T["end"]})
    clip["off"] = off

    # Right hand: the game's grip on the grip all the way; its elbow goal raised out while the gun is rolled.
    ge = np.array(P["grip_elbow2"], float)
    if np.any(ge):
        grip = [{"t": 0.0}]
        for t in im.times(T["takeoff"] - 0.3, T["back"] - 0.1, 1 / 30):
            w = im.ramp(t, T["takeoff"] - 0.25, T["land"]) - im.ramp(t, T["look2_end"], T["back"] - 0.15)
            grip.append({"t": round(float(t), 5), "in": "hold", "pos": [0, 0, 0], "rot": [0, 0, 0, 1], "elbow": im.r5(ge * w)})
        grip.append({"t": T["end"]})
        clip["grip"] = grip
    else:
        clip["grip"] = [{"t": 0.0}, {"t": T["end"]}]

    dest = out / f"{P['id']}.json"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {dest}: contact {th1:.0f} -> {th2:.0f} deg on the section (0 right, 90 top, 270 bottom), "
          f"palm at {im.r5(hand_view[0])} in the view, {len(clip['gun'])} gun keys, {len(off)} off keys")


if __name__ == "__main__":
    main()
