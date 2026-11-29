"""The left hand of a one-handed hammer motion (spin, toss, twirl, look): it lets go of the game's hold as the motion starts,
lowers out of the picture (rest below the left shoulder, as look_hands.drop rests it), waits still and comes back onto the hold
before the hammer is back in it. Paths by im.carry (the hold moves with the gun on the way back, so the hand meets the shaft).

A module: apply(clip, gear, leave, back, tmp) -> clip with the new off track and a report."""
import json, math, sys
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "edit"))
import inspect_motion as im  # noqa: E402
import look_hands as lh  # noqa: E402

# the game's left hammer grip (close to it: the fingers ease from it) and the hand at rest, loosely curled
HOLD_F = {"thumb": [0.05, 0.38, 0.48], "index": [0.2, 0.41, 0.63], "middle": [0.24, 0.62, 1], "ring": [0.5, 0.46, 0.61],
          "little": [0.38, 0.27, 0.78], "spread": 0, "oppose": 0.21, "splay": [0.09, -0.23, -0.37, -0.01]}
REST_F = {"thumb": [0.1, 0.15, 0.15], "index": [0.25, 0.3, 0.2], "middle": [0.3, 0.35, 0.25], "ring": [0.35, 0.4, 0.25],
          "little": [0.4, 0.4, 0.3], "spread": 0.1, "oppose": 0.1, "splay": [0.05, 0.0, -0.05, -0.1]}


def apply(clip, gear, leave, back, tmp, rest=(-0.06, -0.45, 0.18), elbow=(-0.12, -0.20, 0.02), dip=(0.0, 0.03, 0.0), side=(0.10, 0.04), bend=34.0, ride=None, flex=15.0):
    END = clip["gun"][-1]["t"]
    rows, readback = im.pose_clip(im.bare_clip(clip, ("off",)), tmp, gear)
    t = np.array([im.row_time(r) for r in rows])
    r0 = rows[0]
    hold = im.in_gun(r0, im._v(r0["ctl"]["off"]["at"]))
    C = im.gun_frame(r0)[0].T @ lh._hold_axes(r0)   # the hold's axes in the gun's

    def at_row(x):
        i = int(np.clip(np.searchsorted(t, x), 1, len(t) - 1))
        w = float(np.clip((x - t[i - 1]) / max(t[i] - t[i - 1], 1e-9), 0, 1))
        return rows[i - 1], rows[i], w

    def home(x):
        a, b, w = at_row(x)
        pa, pb = [im.gun_frame(r)[1] + im.gun_frame(r)[0] @ hold for r in (a, b)]
        r = a if w < 0.5 else b
        return pa + (pb - pa) * w, im.m2q(im.gun_frame(r)[0] @ C)

    def home_elbow(x):
        a, b, w = at_row(x)
        ea, eb = im._v(a["ctl"]["off"]["elbow"]), im._v(b["ctl"]["off"]["elbow"])
        return ea + (eb - ea) * w

    shoulder = np.mean([im._bone_at(r["bones"]["LeftUpperArm"]) for r in rows if leave[1] <= im.row_time(r) <= back[0]], axis=0)
    rest_p = shoulder + np.array(rest)
    O, qh = home(leave[0])
    u, v = (O - shoulder) / np.linalg.norm(O - shoulder), (rest_p - shoulder) / np.linalg.norm(rest_p - shoulder)
    ax = np.cross(u, v)
    s = float(np.linalg.norm(ax))
    half = math.atan2(s, float(u @ v)) / 2
    swing = np.append(ax / s * math.sin(half), math.cos(half))
    away = (rest_p, im.qmul(im.qmul(swing, qh), im.axis([0, 0, 1], bend)))   # bend: the wrist toward straight at rest
    e_away = shoulder + np.array(elbow)
    def gun_at(x):
        a, b, w = at_row(x)
        r = a if w < 0.5 else b
        return im._v(r["gun"]["at"]), im._q(r["gun"]["rot"])

    avoid = im.gun_boxes(readback, gun_at, [0, 0, 0])
    def clear(x, side):   # off the shaft first: from the shaft line out through the hand (the pommel is below the hold)
        R, a = im.gun_frame(at_row(x)[0])
        p = home(x)[0]
        o = p - (a + R[:, 1] * float((p - a) @ R[:, 1]))
        return np.array(dip) + o / np.linalg.norm(o) * side

    going = im.carry(home, leave[0], lambda x: away, leave[1], clear(leave[0], side[0]), home_elbow(leave[0]), e_away, HOLD_F, REST_F, settle=(0.1, 0.0), avoid=avoid)
    coming = im.carry(lambda x: away, back[0], home, back[1], clear(back[1], side[1]), e_away, home_elbow(back[1]), REST_F, HOLD_F, settle=(0.0, 0.1), avoid=avoid)
    for keys, (a, b) in ((going, leave), (coming, back)):   # the wrist bends forward on the way (the forearm swings ahead of the turn)
        for k in keys:
            k["rot"] = im.r6(im.qmul(im._q(k["rot"]), im.axis([0, 0, 1], flex * math.sin(math.pi * (k["t"] - a) / (b - a)))))
    key = lambda x: {"t": round(float(x), 4), "in": "view", "pos": im.r5(away[0]), "rot": im.r6(away[1]), "fingers": REST_F, "elbow": im.r5(e_away)}
    still = [key(x) for x in im.times(leave[1], back[0])] if clip.get("followHold") else [key(leave[1]), key(back[0])]
    mid = going + still + coming
    if clip.get("followHold"):   # such a clip takes hand keys relative to the live hold only: the same poses written on it
        for k in mid:
            O, q = home(k["t"])
            Ax = np.column_stack([im.qrot(q, e) for e in np.eye(3)])
            Q = np.column_stack([im.qrot(im._q(k["rot"]), e) for e in np.eye(3)])
            k.update({"in": "hold", "pos": im.r6(Ax.T @ (np.array(k["pos"]) - O)), "rot": [round(float(c), 9) for c in im.m2q(Ax.T @ Q)],
                      "elbow": im.r6(np.array(k["elbow"]) - home_elbow(k["t"]))})
    # back on the hold: it rides the gun (the game's hold) from back[1] until `ride` (the hammer settles into the hold)
    ride = back[1] if ride is None else ride
    held = [{"t": round(float(x), 4), "in": "hold", "pos": [0.0, 0.0, 0.0], "rot": [0.0, 0.0, 0.0, 1.0]} for x in sorted({back[1], ride})]
    off = [{"t": 0.0}] + mid + held
    if ride < END - 1e-6:
        off.append({"t": END})
    out = json.loads(json.dumps(clip))
    out["off"] = off
    rows2, _ = im.pose_clip(out, tmp, gear)
    plateau = [r for r in rows2 if leave[1] <= im.row_time(r) <= back[0]]
    seen = min((lh._on_screen(r, ("LeftHand", "LeftIndex3", "LeftMiddle3", "LeftPinky3", "LeftThumb3", "LeftLowerArm")) or 9) for r in plateau)
    L = im.arm_length(rows2[0], "Left")
    st = max(float(np.linalg.norm(im._v(r["ctl"]["off"]["at"]) - im._bone_at(r["bones"]["LeftUpperArm"]))) / L for r in rows2)
    return out, dict(nearest_on_screen=round(seen, 2), stretch=round(st, 3))


def gun_span(clip):
    """When the gun leaves the hold and is back (its keys differ from the hold's)."""
    ks = [k for k in clip["gun"] if "pos" in k]
    return ks[0]["t"], ks[-1]["t"]

