"""Authoring helpers for weapon inspect motions: build tracks in Python, check them offline (tools/README.md, tools/GUIDE.md).

As a library (`sys.path.insert(0, "Mods/ForgeSkin/tools"); import inspect_motion as im`): quaternions, splines that carry speed
through their waypoints (or stop there), gun view keys, per-channel entry and exit with the item view widened by the depth channel,
an off hand's own carry path with elbow goals, part-relative hand grips, wrist comfort, and readers of DevRecord takes and posed rows.

As a command:
    python inspect_motion.py check <clip> [--gear N]            reads the clip as the plugin does; prints its key times (the game's Keys)
    python inspect_motion.py ergo <clip | frames.jsonl | posed.jsonl> [--gear N]   each wrist against the comfort limits, per row
    python inspect_motion.py screen <clip | posed.jsonl> [--gear N] [--native-tan T] [--muzzle Z]   on-screen place, apparent depth
    python inspect_motion.py palm <frames.jsonl> <seconds> [gun | <part index>]   both hands at that row as keys of that frame
    python inspect_motion.py hand <frames.jsonl>                 the left hand's joints in its palm frame and its bone lengths
    python inspect_motion.py box <gun readback.json | part.glb> [<mesh name>]   mesh boxes (gun space, or a glb mesh's own space)
    python inspect_motion.py timing <clip>                       how the gun track enters and leaves: grip-point speed, turn rate
    python inspect_motion.py upaim <clip | posed.jsonl> --side Left [--gear N] [--roll 2] [--from S --to S]   the forearm roll bone's aim inputs per row
    python inspect_motion.py spin <clip | posed.jsonl> <bone>... [--gear N] [--from S --to S]   each bone's turn over the last 0.1 s
A clip given to `ergo` or `screen` is played at 60 frames a second by ForgeSkin.Backend (as inspect_trace.py poses it) first.

Spaces are the plugin's (DEVELOPERS.md "Weapon inspect motions"): the view in metres, x right, y up, z ahead; quaternions
[x, y, z, w]; a palm frame has -x from the wrist to the middle knuckle, +z toward the thumb, the palm facing -y (left) or +y (right).
"""
import argparse
import contextlib
import io
import json
import math
import re
import sys
from pathlib import Path

import numpy as np

TOOLS = Path(__file__).resolve().parent
if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))
CHECKOUT = TOOLS.parents[2]  # the checkout these tools are in
CORE_INSPECT = TOOLS.parent / "Core" / "inspect"  # the shipped motions
WORK = CHECKOUT / "artifacts" / "work"  # scratch output (never versioned)


def usage(doc, need=1):
    """--help for a script that reads sys.argv itself: prints the script's docstring and exits when -h/--help is given or fewer
    than `need` arguments are."""
    asked = any(a in ("-h", "--help") for a in sys.argv[1:])
    if asked or len(sys.argv) - 1 < need:
        print(doc)
        sys.exit(0 if asked else 2)


def motion_table():
    """The action table (动作台) the owner sets grips in: its GTFO adapter's `layer` and `gtfo` modules and the inspect project.
    Local only: FORGE_MOTION_TABLE names the adapter folder (it holds layer.py and gtfo.py), FORGE_MOTION_TABLE_PROJECT the
    project folder."""
    import os
    adapter, project = os.environ.get("FORGE_MOTION_TABLE"), os.environ.get("FORGE_MOTION_TABLE_PROJECT")
    if not adapter or not project or not (Path(adapter) / "layer.py").is_file():
        sys.exit("needs local resources, not run: set FORGE_MOTION_TABLE (the action table's GTFO adapter folder, with layer.py)"
                 " and FORGE_MOTION_TABLE_PROJECT (its inspect project folder)")
    if adapter not in sys.path:
        sys.path.insert(0, adapter)
    import gtfo
    import layer
    return layer, gtfo, Path(project)

# Wrist comfort limits, degrees: flexion toward the palm, extension toward the back of the hand, radial toward the thumb, ulnar
# toward the little finger (the owner's rule for every hand pose a motion writes).
LIMITS = {"flex": 60.0, "ext": 50.0, "radial": 15.0, "ulnar": 30.0}
NATIVE_FOV = 34.0  # the game's item camera, vertical degrees; a gun read back records its own ("rig"."tanHalf")


# ---- quaternions [x, y, z, w], column-vector convention (v' = q v q*), as System.Numerics and Unity compose them

def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return np.array([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz])


def qinv(q):
    return np.array([-q[0], -q[1], -q[2], q[3]])


def qrot(q, v):
    return qmul(qmul(q, np.array([*v, 0.0])), qinv(q))[:3]


def axis(ax, deg):
    """The turn of `deg` degrees about the direction `ax`."""
    h = math.radians(deg) / 2
    a = np.array(ax, float)
    a /= np.linalg.norm(a)
    return np.array([*(a * math.sin(h)), math.cos(h)])


def qlog(q):
    q = np.array(q, float)
    if q[3] < 0:
        q = -q
    s = np.linalg.norm(q[:3])
    return np.zeros(3) if s < 1e-9 else q[:3] / s * 2 * math.atan2(s, q[3])


def qexp(v):
    th = np.linalg.norm(v)
    return np.array([0, 0, 0, 1.0]) if th < 1e-9 else np.array([*(v / th * math.sin(th / 2)), math.cos(th / 2)])


def qpart(a, b, s):
    """The turn `s` of the way from a to b (the short way)."""
    return qmul(a, qexp(qlog(qmul(qinv(a), b)) * s))


def m2q(m):
    """A rotation matrix whose columns are the turned x, y, z axes, as a quaternion."""
    t = np.trace(m)
    if t > 0:
        s = np.sqrt(t + 1) * 2
        return np.array([(m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, s / 4])
    i = int(np.argmax(np.diag(m)))
    j, k = (i + 1) % 3, (i + 2) % 3
    s = np.sqrt(1 + m[i, i] - m[j, j] - m[k, k]) * 2
    out = np.zeros(4)
    out[i] = s / 4
    out[j] = (m[j, i] + m[i, j]) / s
    out[k] = (m[k, i] + m[i, k]) / s
    out[3] = (m[k, j] - m[j, k]) / s
    return out


def unit(x):
    x = np.array(x, float)
    return x / np.linalg.norm(x)


def r5(a):
    return [round(float(x), 5) for x in a]


def r6(a):
    return [round(float(x), 6) for x in a]


# The palm frame against the hand bone (InspectHand.BuildBone; a capture's LeftHand/RightHand turn times this is the palm frame keys use).
_index, _middle, _little = np.array([-0.11, -0.01, 0.047]), np.array([-0.124, 0, 0.017]), np.array([-0.11, 0, -0.033])
_along = _middle / np.linalg.norm(_middle)
_across = _index - _little
_across = unit(_across - _along * _across.dot(_along))
BONE_LEFT = m2q(np.array([-_along, np.cross(_along, _across), _across]).T)
BONE_RIGHT = np.array([-BONE_LEFT[0], BONE_LEFT[1], -BONE_LEFT[2], BONE_LEFT[3]])


# ---- splines

class Spline:
    """Waypoints [(t, value)], [(t, value, "stop")] or [(t, value, speed)] of vectors; `at(t)` holds the ends.
    Between waypoints a cubic Hermite curve; at an inner waypoint the speed is the slope through its neighbours (Catmull-Rom on
    uneven times), so nothing stops at a waypoint unless told to: "stop" is zero speed (a pause, a hand closing on something), a
    given speed is used as is (leaving or arriving with another path's speed). The ends have zero speed unless given one."""

    def __init__(self, points):
        self.t = np.array([p[0] for p in points], float)
        self.v = [np.array(p[1], float) for p in points]
        n = len(points)
        self.m = []
        for i, p in enumerate(points):
            extra = p[2] if len(p) > 2 else None
            if extra is not None and not isinstance(extra, str):
                self.m.append(np.array(extra, float))
            elif extra == "stop" or i in (0, n - 1):
                self.m.append(np.zeros_like(self.v[i]))
            else:
                self.m.append((self.v[i + 1] - self.v[i - 1]) / (self.t[i + 1] - self.t[i - 1]))

    def at(self, t):
        if t <= self.t[0]:
            return self.v[0]
        if t >= self.t[-1]:
            return self.v[-1]
        i = int(np.searchsorted(self.t, t) - 1)
        h = self.t[i + 1] - self.t[i]
        s = (t - self.t[i]) / h
        h00, h10, h01, h11 = 2 * s ** 3 - 3 * s ** 2 + 1, s ** 3 - 2 * s ** 2 + s, -2 * s ** 3 + 3 * s ** 2, s ** 3 - s ** 2
        return h00 * self.v[i] + h10 * h * self.m[i] + h01 * self.v[i + 1] + h11 * h * self.m[i + 1]


class TurnSpline:
    """Waypoints [(t, quaternion)] or [(t, quaternion, "stop")]. Each span is splined as a rotation vector about its own start
    turn (never the long way round); the speed at an inner waypoint is the turn from the one before to the one after over their time."""

    def __init__(self, points):
        self.t = np.array([p[0] for p in points], float)
        self.q = [np.array(p[1], float) for p in points]
        stop = [len(p) > 2 and p[2] == "stop" for p in points]
        n = len(points)
        self.rel = lambda a, b: qlog(qmul(qinv(self.q[a]), self.q[b]))
        self.m = [np.zeros(3) if stop[i] or i in (0, n - 1) else
                  (self.rel(i, i + 1) - self.rel(i, i - 1)) / (self.t[i + 1] - self.t[i - 1]) for i in range(n)]

    def at(self, t):
        if t <= self.t[0]:
            return self.q[0]
        if t >= self.t[-1]:
            return self.q[-1]
        i = int(np.searchsorted(self.t, t) - 1)
        h = self.t[i + 1] - self.t[i]
        s = (t - self.t[i]) / h
        m1 = qrot(qmul(qinv(self.q[i]), self.q[i + 1]), self.m[i + 1])  # the far end's speed in this span's start frame
        h10, h01, h11 = s ** 3 - 2 * s ** 2 + s, -2 * s ** 3 + 3 * s ** 2, s ** 3 - s ** 2
        return qmul(self.q[i], qexp(h10 * h * self.m[i] + h01 * self.rel(i, i + 1) + h11 * h * m1))


def times(t0, t1, step=1 / 60):
    """Sample times from t0 to t1 inclusive (keys every 60th of a second play as written: interpolation "linear")."""
    return np.arange(t0, t1 + 1e-9, step)


def smootherstep(u):
    """0 to 1 with no speed and no push at either end (no overshoot, no jolt)."""
    c = min(1.0, max(0.0, u))
    return c * c * c * (c * (6 * c - 15) + 10)


def smoothstep(u):
    """0 to 1 with no speed at either end (the cubic; smootherstep also has no push)."""
    c = min(1.0, max(0.0, u))
    return c * c * (3 - 2 * c)


def hermite(t, t0, t1, s0, s1, v0, v1):
    """The cubic from value s0 with speed v0 at t0 to s1 with speed v1 at t1 (speeds per second)."""
    h = t1 - t0
    u = (t - t0) / h
    return (2 * u ** 3 - 3 * u ** 2 + 1) * s0 + (u ** 3 - 2 * u ** 2 + u) * h * v0 + (-2 * u ** 3 + 3 * u ** 2) * s1 + (u ** 3 - u ** 2) * h * v1


def vec(a):
    return np.array(a, float)


def basis(x, y):
    """The turn matrix whose columns are x, y made square to x, and x cross y."""
    x = unit(np.asarray(x, float))
    y = unit(np.asarray(y, float) - x * np.dot(x, y))
    return np.column_stack([x, y, np.cross(x, y)])


def ramp(u, a, b):
    """smootherstep over the part [a, b] of a 0..1 phase."""
    return smootherstep((u - a) / (b - a))


def window(t, a, b, c, d):
    """A weight over time: 0 before a and after d, 1 on [b, c], eased in over a..b and out over c..d (smootherstep)."""
    if t <= a or t >= d:
        return 0.0
    if t < b:
        return smootherstep((t - a) / (b - a))
    return 1.0 if t <= c else 1 - smootherstep((t - c) / (d - c))


def spring(t, kick, freq=6.0, damping=0.55):
    """A unit kick at t=0 answered by a damped spring: 0 at the start, swings and settles back to 0 (a gun's answer to a jolt)."""
    if t <= 0:
        return 0.0
    w = 2 * math.pi * freq
    return kick * math.exp(-damping * w * t) * math.sin(w * math.sqrt(1 - damping ** 2) * t)


def gun_key(center, center_in_gun, barrel, up, grip_in):
    """A gun view key (the grip point and the gun's turn) that puts the gun's point `center_in_gun` at view point `center`, its
    barrel (gun +z) along `barrel` and its top (gun +y) as near `up` as that allows. `grip_in` is the grip point in the gun's
    frame (inspect_trace.py hold prints it)."""
    z = unit(barrel)
    y = unit(np.array(up, float) - z * np.dot(up, z))
    turn = m2q(np.column_stack([np.cross(y, z), y, z]))
    origin = np.array(center, float) - qrot(turn, center_in_gun)
    return origin + qrot(turn, grip_in), turn


def view_turn(q, turns):
    """`q` turned about the view's own axes, in order: turns = [[axis, degrees], ...] (axis in the view: x right, y up, z ahead)."""
    for ax, deg in turns:
        q = qmul(axis(ax, deg), q)
    return q


def kicks(t, events):
    """The summed answer of the gun to jolts (a part pulled out, a part driven home, a bolt hitting its stop): each event
    {"t", "up" (m along the view's up), "pitch" (degrees about the view's x), "freq", "damping"} rings as a damped spring from
    its time. Returns (up, pitch) at t; add them to a gun path."""
    up = pitch = 0.0
    for k in events:
        s = spring(t - k["t"], 1.0, k.get("freq", 6.0), k.get("damping", 0.55))
        up += k.get("up", 0.0) * s
        pitch += k.get("pitch", 0.0) * s
    return up, pitch


# ---- a part on the gun and in the hand

def gun_origin(grip_point, gun_turn, grip_in):
    """The gun's origin in the view from a gun key (its grip point and turn) and the grip point in the gun's frame."""
    return np.asarray(grip_point, float) - qrot(gun_turn, grip_in)


def part_rest(grip_point, gun_turn, grip_in, pivot, slide=(0.0, 0.0, 0.0)):
    """A part's pivot and turn in the view while it sits on the gun (its rest), moved `slide` along the gun's own axes (a
    magazine drawn down its well: slide (0, -d, 0))."""
    o = gun_origin(grip_point, gun_turn, grip_in)
    return o + qrot(gun_turn, np.asarray(pivot, float) + np.asarray(slide, float)), np.asarray(gun_turn, float)


def part_move_key(t, part_pos, part_turn, grip_point, gun_turn, grip_in, pivot):
    """A `move.<part>` key in the gun's frame that puts the part's pivot at view point `part_pos` turned `part_turn`: what a part
    designed in the view writes (its offset from rest and its turn about its pivot)."""
    o = gun_origin(grip_point, gun_turn, grip_in)
    return {"t": round(float(t), 4), "in": "gun", "pos": r5(qrot(qinv(gun_turn), np.asarray(part_pos, float) - o) - np.asarray(pivot, float)),
            "rot": r6(qmul(qinv(gun_turn), part_turn))}


def bound_key(t, frame, grip, fingers=None, elbow=None):
    """A hand key bound to `frame` (the gun or a part: the hand rides it) with the grip (pos, rot) in that frame."""
    key = {"t": round(float(t), 4), "in": frame, "pos": r5(grip[0]), "rot": r6(grip[1])}
    if fingers is not None:
        key["fingers"] = fingers
    if elbow is not None:
        key["elbow"] = r5(elbow)
    return key


# ---- a part carried by one hand on one grip (a magazine pulled, shown and put back; a round picked out and pushed home)
# The part never has its own path while a hand holds it: over the hold its key is the same pose in that hand's palm frame, and the
# path is the hand's, told as where the part it carries goes. So the part cannot slide, float or turn apart from the hand, and
# nothing interpolates the two separately.

def round_ends(mesh):
    """A round's base and nose in its mesh's own space (a gun read back's `meshes` entry): the ends of its long axis, the base the
    wider one (the bullet tip and a shell's crimp are narrower). A mesh read back without vertices takes the low end as the base."""
    lo, hi = np.array(mesh["lo"], float), np.array(mesh["hi"], float)
    ax = int(np.argmax(hi - lo))
    mid = (lo + hi) / 2
    base, nose = mid.copy(), mid.copy()
    base[ax], nose[ax] = lo[ax], hi[ax]
    if not mesh.get("vertices"):
        return base, nose
    v = np.array(mesh["vertices"], float).reshape(-1, 3)
    span = hi[ax] - lo[ax]
    off = [i for i in range(3) if i != ax]

    def radius(end):
        near = v[np.abs(v[:, ax] - end) < 0.15 * span]
        return np.max(np.linalg.norm(near[:, off] - mid[off], axis=1)) if len(near) else 0
    return (base, nose) if radius(lo[ax]) >= radius(hi[ax]) else (nose, base)


def held_in_palm(grip):
    """A part's pivot and turn in the palm frame of a hand whose key on that part is `grip` (pos, rot: a hand key written in the
    part's frame): the grip's inverse. As the part's move key "in": "off" or "grip" it stays where that hand holds it."""
    q = qinv(unit(grip[1]))
    return qrot(q, -np.asarray(grip[0], float)), q


def hand_on_part(move, turn, pivot, grip_in, grip):
    """The hand key in "gun" (from the grip point, in the gun's axes) that holds a part at its gun-frame pose `move`, `turn` (the
    pivot's move from rest and the turn about the pivot, as a gun-frame move key writes them) with `grip`. `pivot`: the part's pivot
    in the gun (owner_grips.part_box); `grip_in`: the grip point in the gun (a posed row's ctl.rig.gripIn)."""
    at = np.asarray(pivot, float) + np.asarray(move, float) + qrot(turn, grip[0]) - np.asarray(grip_in, float)
    return at, qmul(turn, grip[1])


def hold_part(clip, part, hand, t0, t1, path, grip, pivot, grip_in, fingers=None, elbow=None, step=1 / 60, in_gun=None, on_part=False):
    """`hand` ("off" or "grip") carries `part` on one grip from t0 (it has closed on it) to t1 (it lets go). path(t) -> (move, turn):
    the part's gun-frame pose (rest is (0, 0, 0), (0, 0, 0, 1)), i.e. the hand's trajectory told through what it holds. Every `step`
    over [t0, t1] the hand is keyed in "gun" (hand_on_part) with `fingers` and elbow(t) (a view goal, or None for none); the part is
    keyed in "gun" at path(t) while it still sits where it was at t0 or already sits where it ends at t1 (seated: a later turn of the
    palm, such as inspect_arm's W, cannot lift it off its seat, and letting go cannot move it), and in between in the hand's palm
    frame at held_in_palm(grip), the same every key (where the two frames meet both stand on one view pose). Keys of both tracks
    inside [t0, t1] are replaced; the clip's other keys stay. on_part: the other way round, the part keyed in "gun" at path(t)
    and the hand keyed on the part with `grip` every key: one grip segment on the part, as the action table's layer reads a grip
    (an owner's grip entry on the part governs the whole hold), and a palm turn cannot change the grip. A regrip while it holds (a
    round turned in the fingers from a pinch to a push): `grip` and `fingers` may each be a function of t instead, and the part's
    key follows grip(t). Returns the clip."""
    grip_at = grip if callable(grip) else (lambda t: grip)
    fingers_at = fingers if callable(fingers) else (lambda t: fingers)
    ts = [round(float(t), 4) for t in times(t0, t1, step)]
    if ts[-1] < t1 - 1e-4:
        ts.append(round(float(t1), 4))
    keys = []
    for t in ts:
        mv, tn = path(t)
        on = (part, grip_at(t)) if on_part else ("gun", hand_on_part(mv, tn, pivot, grip_in, grip_at(t)))
        keys.append(bound_key(t, *on, fingers_at(t), elbow(t) if elbow else None))
    clip[hand] = sorted([k for k in clip.get(hand, []) if not t0 - 1e-4 <= k["t"] <= t1 + 1e-4] + keys, key=lambda k: k["t"])
    moves = []
    ends = [path(ts[0]), path(ts[-1])]
    seated = lambda p: any(np.allclose(p[0], e[0], atol=1e-6) and np.allclose(p[1], e[1], atol=1e-6) for e in ends)
    for t in ts:
        mv, tn = path(t)
        if on_part or seated((mv, tn)) or (in_gun and in_gun(t)):
            moves.append({"t": t, "in": "gun", "pos": r5(mv), "rot": r6(tn)})
        else:
            hp, hq = held_in_palm(grip_at(t))
            moves.append({"t": t, "in": hand, "pos": r5(hp), "rot": r6(hq)})
    track = clip.setdefault("move", {}).get(part, [])
    clip["move"][part] = sorted([k for k in track if not t0 - 1e-4 <= k["t"] <= t1 + 1e-4] + moves, key=lambda k: k["t"])
    return clip


def blend_path(a, b, t, t0, t1, dip=(0.0, 0.0, 0.0), turn_lead=1.0, turn_lag=0.0):
    """Part way from pose function a(t) to b(t) between t0 and t1 (each -> (point, turn)): smootherstep in place, `dip` added as
    a half sine (an arc: a magazine comes up from below), the turn running from `turn_lag` to `turn_lead` of the way (lead <1: it
    turns first; lag >0: it travels first, as a part turned only once the hand has brought it near)."""
    u = (t - t0) / (t1 - t0)
    s = smootherstep(u)
    (pa, qa), (pb, qb) = a(t), b(t)
    w = smootherstep(min(1.0, max(0.0, (u - turn_lag) / (turn_lead - turn_lag))))
    return pa + (pb - pa) * s + np.asarray(dip, float) * math.sin(math.pi * s), qpart(qa, qb, w)


# ---- entry and exit by channel, the item view tied to depth

class Channels:
    """How far each part of a move has got from the hold (0) toward the look (1): x, y, z of the grip point and the turn, each
    on its own smootherstep window of the entry and exit phases. `entry` and `exit` are (start, end) seconds; `lead_in` and
    `lead_out` give each channel's window as fractions of its phase, e.g. lift first and push out last on the way in:
    {"x": (0, .7), "y": (0, .6), "z": (.35, 1), "turn": (.1, .9)}; on the way out pull in first: {"z": (0, .6), "y": (.3, 1), ...}.
    Between entry end and exit start every channel is 1."""

    def __init__(self, entry, exit, lead_in, lead_out):
        self.entry, self.exit, self.lead_in, self.lead_out = entry, exit, lead_in, lead_out

    def at(self, t):
        (e0, e1), (x0, x1) = self.entry, self.exit
        if e1 <= t <= x0:
            return np.ones(3), 1.0
        if t < e1:
            u, c, back = (t - e0) / (e1 - e0), self.lead_in, False
        else:
            u, c, back = (t - x0) / (x1 - x0), self.lead_out, True
        w = np.array([ramp(u, *c["x"]), ramp(u, *c["y"]), ramp(u, *c["z"])]), ramp(u, *c["turn"])
        return (1 - w[0], 1 - w[1]) if back else w


def entry_exit(hold_p, hold_q, look_p, look_q, channels):
    """The gun as a function of time: the hold pose, carried to the look by channel through the entry, the look path (functions
    of t) between, back by channel through the exit."""
    def gun(t):
        (e0, e1), (x0, x1) = channels.entry, channels.exit
        if e1 < t < x0:
            return look_p(t), look_q(t)
        w, r = channels.at(t)
        edge = e1 if t <= e1 else x0
        lp, lq = look_p(edge), look_q(edge)
        return hold_p + (lp - hold_p) * w, qpart(hold_q, lq, r)
    return gun


def widen_with_depth(channels, widen, sample_times, end):
    """itemFovScale keys that widen the item view by `widen` exactly as far as the depth channel has gone. A wider view reads on
    screen as the gun pushed away (a point at depth z draws where the game's view draws depth z*k), so the widening must follow
    the push, never lead it, or the hand looks like it reaches out."""
    keys = [{"t": 0.0, "scale": 1.0}]
    keys += [{"t": round(float(t), 4), "scale": round(1 + (widen - 1) * float(channels.at(t)[0][2]), 5)} for t in sample_times if 0 < t < end]
    return keys + [{"t": end, "scale": 1.0}]


def view_keys(gun, t0, t1, step=1 / 60):
    """Gun track keys in the view, sampled from `gun(t) -> (grip point, turn)` between t0 and t1."""
    return [{"t": round(float(t), 4), "in": "view", "pos": r5(gun(t)[0]), "rot": r6(gun(t)[1])} for t in times(t0, t1, step)]


def put_head(clip, track):
    """Set the motion's head track keeping only its pitch (looking down and up) and its up/down and forward/back moves: an
    inspect's head never turns left or right, tips sideways or shifts sideways (GUIDE §5.2). A turn is [x, y, z] degrees or a
    quaternion (Unity's Euler: x is the pitch); the inner keys of a run left at the game's own view are dropped, and a track with
    nothing left is left out of the clip."""
    keys = []
    for k in track:
        key = {"t": k["t"]}
        if "rot" in k:
            r = k["rot"]
            if len(r) == 3:
                pitch = float(r[0])
            else:
                x, y, z, w = unit(r)
                pitch = math.degrees(math.asin(max(-1.0, min(1.0, 2 * (w * x - y * z)))))
            if abs(pitch) > 0.005:
                key["rot"] = [round(pitch, 5), 0.0, 0.0]
        if "pos" in k and (abs(k["pos"][1]) > 1e-5 or abs(k["pos"][2]) > 1e-5):
            key["pos"] = [0.0, k["pos"][1], k["pos"][2]]
        keys.append(key)
    bare = [len(k) == 1 for k in keys]
    keys = [k for i, k in enumerate(keys) if not (0 < i < len(keys) - 1 and bare[i - 1] and bare[i] and bare[i + 1])]
    if all(len(k) == 1 for k in keys):
        clip.pop("head", None)
    else:
        clip["head"] = keys


# ---- hands

def blend_fingers(a, b, s):
    """A finger shape (by joint: thumb, index, ..., spread, oppose, splay) part way from a to b; what one shape does not say is 0
    there. Not for sampled `turns` (a track uses one representation)."""
    zero = {"spread": 0.0, "oppose": 0.0, "splay": [0.0] * 4}
    out = {}
    for k in sorted(set(a) | set(b)):
        x, y = a.get(k, zero.get(k)), b.get(k, zero.get(k))
        out[k] = round(x + (y - x) * s, 3) if not isinstance(x, list) else [round(p + (q - p) * s, 3) for p, q in zip(x, y)]
    return out


def velocity(f, t, d=1e-3):
    return (f(t + d)[0] - f(t - d)[0]) / (2 * d)


def carry(f0, t0, f1, t1, dip, elbow0, elbow1, fingers0, fingers1, step=1 / 60, settle=(0.0, 0.0), avoid=None, approach=None):
    # approach (dt, offset): the hand passes the grip point moved by offset dt s before it, so it closes in from that side (round
    # a part beside the grip instead of straight through it)
    """View keys of a hand on its own path from where f0 has it at t0 to where f1 has it at t1 (f: t -> (wrist, palm) in the view),
    leaving and arriving with their speeds, through a middle point moved by `dip` (toward the body: the hand does not ride a
    gun that is pushed out); the elbow goal and the fingers go across with it. `settle` leaves (start, end) seconds without keys
    next to a key of the game's own hold, so the elbow and fingers ease from or into the game's grip instead of switching in one
    frame (about 0.1 s; a shorter gap between a bare key and a view key snaps).
    `avoid(t)` -> [(view -> box matrix 4x4, lo, hi), ...]: the boxes of the gun and parts the hand must not pass through on the way
    (gun_boxes builds it); the path is pushed out by smooth bumps (_Detour) until the left hand's outline (HAND_OUTLINE) is CLEAR outside them,
    round the side that is below or outside (screen left)."""
    (p0, q0), (p1, q1) = f0(t0), f1(t1)
    tm = (t0 + t1) / 2
    way = [(t0, p0, velocity(f0, t0)), (tm, (p0 + p1) / 2 + np.array(dip), None), (t1, p1, velocity(f1, t1))]
    if approach:
        # (it must come at least a frame after the middle point: at or before it the waypoints are out of order or ms apart, a
        # one-frame jump of several cm)
        assert t1 - approach[0] > tm + step, f"approach {approach[0]} s before the grip is not after the path's middle ({t1 - tm:.3f} s before it)"
        way.insert(2, (t1 - approach[0], p1 + np.array(approach[1], float), None))
    turn = TurnSpline([(t0, q0), (t1, q1)])
    pos = Spline(way)
    if avoid:
        pos = _Detour(pos, t0, t1)
    for _ in range(12 if avoid else 0):
        worst = None
        for t in times(t0, t1, step)[1:-1]:
            if t < t0 + 0.06 or t > t1 - 0.06:
                continue  # letting go of and taking hold of the gun: the hand is meant to be on it there
            hit = _inside(pos.at(t), turn.at(t), avoid(t))
            if hit and (worst is None or hit[0] > worst[0]):
                worst = (hit[0], t, hit[1])
        if worst is None:
            break
        depth, tw, out_dir = worst
        pos.bumps.append((tw, out_dir * (depth + CLEAR) / max(pos.bell(tw, tw), 0.3)))
    out = []
    for t in times(t0, t1, step)[1:-1]:
        if t < t0 + settle[0] or t > t1 - settle[1]:
            continue
        s = (t - t0) / (t1 - t0)
        s = s * s * (3 - 2 * s)
        out.append({"t": round(float(t), 4), "in": "view", "pos": r5(pos.at(t)), "rot": r6(turn.at(t)),
                    "fingers": blend_fingers(fingers0, fingers1, s), "elbow": r5(np.array(elbow0) + (np.array(elbow1) - np.array(elbow0)) * s)})
    return out


# The left hand's outline in its palm frame (wrist, knuckles, finger and thumb tips of a loosely curled hand), for carry's `avoid`.
HAND_OUTLINE = np.array([[0, 0, 0], [-0.09, -0.05, 0], [-0.17, -0.03, 0.02], [-0.12, -0.1, 0.02], [-0.09, -0.1, -0.01],
                         [-0.1, -0.05, 0.06], [-0.17, -0.05, 0.05], [-0.15, -0.07, -0.04]])
CLEAR = 0.015  # m between the hand's outline and a box it goes round


def _inside(wrist, palm, boxes):
    """(depth, view direction out) of the hand outline's deepest point in any of the boxes, or None."""
    best = None
    for m, lo, hi in boxes:
        for o in HAND_OUTLINE:
            q = (m @ np.r_[wrist + qrot(palm, o), 1.0])[:3]
            d = min((q - lo).min(), (hi - q).min()) + CLEAR
            if d <= 0 or best is not None and d <= best[0]:
                continue
            back = np.linalg.inv(m[:3, :3])
            cands = []
            for ax in range(3):
                for sign, need in ((-1, q[ax] - lo[ax]), (1, hi[ax] - q[ax])):
                    out = unit(back @ (np.eye(3)[ax] * sign))
                    below_or_outside = max(-out[1], -out[0])
                    cands.append((need + CLEAR - (0.05 if below_or_outside > 0.3 else 0.0), need, out))
            _, need, out = min(cands, key=lambda c: c[0])
            best = (need, out)
    return best


class _Detour:
    """carry's path pushed round boxes: the spline plus smooth bumps (a cosine bell DETOUR s wide on each side of its time, faded
    to nothing at the path's ends so the hand still leaves and arrives with the gun's speed)."""

    def __init__(self, base, t0, t1):
        self.base, self.t0, self.t1, self.bumps = base, t0, t1, []

    def bell(self, t, tw):
        u = abs(t - tw) / DETOUR
        edge = min(1.0, (t - self.t0) / DETOUR_EDGE, (self.t1 - t) / DETOUR_EDGE)
        return 0.0 if u >= 1 or edge <= 0 else 0.5 * (1 + math.cos(math.pi * u)) * smootherstep(max(0.0, edge))

    def at(self, t):
        return self.base.at(t) + sum((v * self.bell(t, tw) for tw, v in self.bumps), np.zeros(3))


DETOUR, DETOUR_EDGE = 0.25, 0.1  # s: half the width of a carry detour bell; how long it fades in from and out to the path ends


def gun_boxes(readback, gun, grip_in, skip=()):
    """carry's `avoid` for a gun read back (Inspect.DevGun: each mesh's lo/hi in its own space and its matrix into the gun) on the
    path gun(t) -> (grip point, turn) in the view; meshes named in `skip` (a part the hand holds) and flat ones are left out."""
    rb = json.loads(Path(readback).read_text(encoding="utf-8"))
    meshes = [(np.vstack([np.array(m["toGun"], float).reshape(3, 4), [0, 0, 0, 1]]), np.array(m["lo"]), np.array(m["hi"]))
              for m in rb["meshes"] if not any(k in (m.get("mesh") or "") + (m.get("under") or "") for k in skip)
              and np.all(np.array(m["hi"]) - np.array(m["lo"]) > 0.004)]
    gi = np.array(grip_in, float)

    def avoid(t):
        gp, gq = gun(t)
        R = np.column_stack([qrot(gq, e) for e in np.eye(3)])
        view_from_gun = np.vstack([np.column_stack([R, gp - R @ gi]), [0, 0, 0, 1]])
        return [(np.linalg.inv(view_from_gun @ to_gun), lo, hi) for to_gun, lo, hi in meshes]
    return avoid


def upright_box_grip(half, away, left_end, knuckle_x=-0.075, palm_skin=0.012, thumb_side_z=0.03, finger_thick=0.018, left_hand=True):
    """A hand holding a box upright on its palm (the owner's magazine grip): the box's -y face flat across the palm, the three
    fingers' pads flat up the side away from the eye (`away`: +1 if that is the box's +x side, else -1), the thumb and the
    thenar on one end (`left_end`: +1 if the box's +z end is on the screen's left), the little finger on the end edge. `half` is
    the box's half size in its own frame (measure it: `inspect_motion.py box`). Returns (pos, rot) of the palm frame in the box's
    frame, a key in that part's frame once the box's frame is the part's (its pivot at the box's centre)."""
    s, e = float(away), float(left_end)
    # palm -x (to the knuckles) toward the far side; the palm's face (-y left, +y right) up into the base
    px, py, pz = -s * np.array([1.0, 0, 0]), np.array([0, -1.0 if left_hand else 1.0, 0]), e * np.array([0, 0, 1.0])
    if np.dot(np.cross(px, py), pz) < 0:
        pz = -pz  # a turn keeps its handedness: the thumb goes to the end this hand can reach
    turn = m2q(np.column_stack([px, py, pz]))
    ext = np.array(half, float)
    # the palm point under the knuckles meets the far side past a finger's thickness; the palm's skin meets the base; the thumb's
    # side sits at its end
    pos = np.array([s * (ext[0] + finger_thick) + s * knuckle_x, -ext[1] - palm_skin, pz[2] * ext[2] - pz[2] * thumb_side_z])
    return r5(pos), r6(turn)


# ---- wrists

def palm_for(along, face_hint, flex=15.0, dev=-8.0, side="Left"):
    """The palm turn whose hand runs on from the forearm direction `along`, bent `flex` degrees toward the palm and `dev` toward
    the thumb, the palm turned as near `face_hint` as the forearm's own twist allows: a wrist-friendly key."""
    a = unit(along)
    f0 = unit(np.array(face_hint, float) - a * np.dot(face_hint, a))
    th0 = np.cross(a, f0) if side == "Left" else np.cross(f0, a)
    fr, dr = math.radians(flex), math.radians(dev)
    ahead = math.cos(fr) * a + math.sin(fr) * f0
    face = math.cos(fr) * f0 - math.sin(fr) * a
    ahead2 = math.cos(dr) * ahead + math.sin(dr) * th0
    thumb = math.cos(dr) * th0 - math.sin(dr) * ahead
    return m2q(np.column_stack([-ahead2, -face if side == "Left" else face, thumb]))


def bend(along, palm_q, side="Left"):
    """(flex, radial) of a palm turn against a forearm direction, degrees (flex + toward the palm, radial + toward the thumb)."""
    a = unit(along)
    face = qrot(palm_q, [0, -1, 0] if side == "Left" else [0, 1, 0])
    thumb = qrot(palm_q, [0, 0, 1])
    deg = lambda x: math.degrees(math.asin(max(-1.0, min(1.0, x))))
    return deg(-float(np.dot(a, face))), deg(-float(np.dot(a, thumb)))


def over_limits(flex, radial):
    """The comfort limits a wrist bend passes (LIMITS)."""
    return [name for name, past in (("flex", flex > LIMITS["flex"]), ("ext", -flex > LIMITS["ext"]),
                                    ("radial", radial > LIMITS["radial"]), ("ulnar", -radial > LIMITS["ulnar"])) if past]


def elbow_at(shoulder, wrist, upper, fore, pole):
    """Where a two-bone arm of lengths (upper, fore) from `shoulder` puts its elbow for `wrist`, bent toward the point `pole`
    (None when the wrist is out of reach)."""
    d = np.array(wrist) - shoulder
    dist = np.linalg.norm(d)
    if dist > upper + fore - 1e-3:
        return None
    u = d / dist
    p = np.array(pole, float) - shoulder
    p = unit(p - u * np.dot(p, u))
    x = (upper * upper - fore * fore + dist * dist) / (2 * dist)
    return shoulder + u * x + p * math.sqrt(max(0.0, upper * upper - x * x))


ELBOW_MARGIN = 0.05  # half-screen widths: how far the elbow lies to its own side of the hand in the picture (outward_goal)
ELBOW_RAISE = 0.3    # how far up (the bend direction's view-up part) an elbow may point before it reads as a raised wing (outward_goal)


def outward_goal(shoulder, wrist, upper, fore, goal, right, tan, aspect=16 / 9, margin=ELBOW_MARGIN, hand=None):
    """The owner's rule for every arm: the left elbow points left and the left forearm comes into the picture from the left of its
    hand (the right arm mirrored). `goal` is an elbow goal in the view; the elbow it gives is checked in 3D (bent to the arm's own
    side) and on screen (the elbow `margin` to the hand's outer side, `tan` the camera's tan of half the vertical view). A goal that
    passes comes back as it is; otherwise the bend is turned round the shoulder-to-hand line (the upper arm and forearm reach the
    same hand from the outer side): by the least angle that passes, or, given `hand` (the hand's ahead and thumb axes in the view),
    by the passing angle that bends the wrist least past LIMITS; as far outward as the arm goes when none passes.
    Returns (goal, degrees turned)."""
    S, H, G = (np.array(x, float) for x in (shoulder, wrist, goal))
    d = H - S
    dist = float(np.linalg.norm(d))
    if dist < 1e-6 or dist > upper + fore - 1e-3:
        return G, 0.0
    u = d / dist
    off = G - S - u * np.dot(G - S, u)
    if np.linalg.norm(off) < 1e-6:
        return G, 0.0
    p0 = unit(off)
    sgn = 1.0 if right else -1.0
    x = (upper * upper - fore * fore + dist * dist) / (2 * dist)
    h = math.sqrt(max(0.0, upper * upper - x * x))
    sx = lambda P: P[0] / (max(P[2], 0.02) * tan * aspect)
    hand_x = sx(H)

    def out(p):  # how far past the rule this bend is (>= 0 passes); an elbow raised over the shoulder-to-hand line never passes
        E = S + u * x + p * h
        return min(sgn * p[0], sgn * (sx(E) - hand_x) - margin, ELBOW_RAISE - p[1])

    def turn(a):
        r = math.radians(a)
        return p0 * math.cos(r) + np.cross(u, p0) * math.sin(r)

    if out(p0) >= 0:
        return G, 0.0

    def past(a):  # degrees the wrist bends past LIMITS with the elbow turned by a
        if hand is None:
            return 0.0
        ahead, thumb = (unit(np.array(v, float)) for v in hand)
        face = np.cross(ahead, thumb) * (1 if right else -1)
        along = unit(H - (S + u * x + turn(a) * h))
        deg = lambda v: math.degrees(math.asin(max(-1.0, min(1.0, v))))
        flex, radial = deg(-float(np.dot(along, face))), deg(-float(np.dot(along, thumb)))
        return (max(0, flex - LIMITS["flex"]) + max(0, -flex - LIMITS["ext"]) + max(0, radial - LIMITS["radial"])
                + max(0, -radial - LIMITS["ulnar"]))

    hits = [b for b in range(-180, 181, 5) if b and out(turn(b)) >= 0]
    if hits:
        a = min(hits, key=lambda b: (round(past(b) / 5), abs(b)))
    else:
        a = max(range(-180, 181, 5), key=lambda b: out(turn(b)))
    p = turn(a)
    return S + u * np.dot(G - S, u) + p * np.linalg.norm(off), float(a)


def least_bent_turn(cases, base, centre_in_palm=(-0.06, 0, 0), limits=(45, 35, 10, 22), span=60, step=6, side="Left"):
    """Turns a hand's grip on a part about the middle of its palm (so the fingers stay round the part) to keep the wrist in range
    through every case: `cases` [(part turn in the view, forearm direction in the view)] read from a take while the hand holds
    the part, `base` (pos, rot) the grip in the part's frame. Searches turns up to `span` degrees about each axis; returns the new
    (pos, rot) and each case's (flex, radial). `limits` are the soft (flex, ext, radial, ulnar) the search keeps under."""
    p0, r0 = np.array(base[0], float), np.array(base[1], float)
    mid = p0 + qrot(r0, centre_in_palm)
    fl, ex, ra, ul = limits

    def score(dq):
        rr = qmul(dq, r0)
        out = [bend(a, qmul(m, rr), side) for m, a in cases]
        cost = sum((max(0, f - fl) + max(0, -f - ex) + max(0, d - ra) + max(0, -d - ul)) ** 2 for f, d in out)
        return cost + 0.5 * math.degrees(2 * math.acos(min(1, abs(dq[3])))), out

    grid = np.radians(np.arange(-span, span + 1e-9, step))
    best = min(((score(qexp(np.array([x, y, z]))), qexp(np.array([x, y, z]))) for x in grid for y in grid for z in grid), key=lambda b: b[0][0])
    (_, out), dq = best
    rr = qmul(dq, r0)
    return (r5(mid - qrot(rr, centre_in_palm)), r6(rr)), out


# ---- the arm from the shoulder and the hand (inspect_arm.py): two bones, the elbow's turn about the shoulder-to-wrist line free

def swivel_axes(shoulder, wrist, right):
    """(u, down, out) of an arm: u the unit line from the shoulder to the wrist, down the view's down square to it, out square to
    both toward the arm's own side (left for the left arm). The elbow's swivel is measured from down toward out."""
    u = unit(np.asarray(wrist, float) - shoulder)
    down = np.array([0.0, -1.0, 0.0]) - u * -u[1]
    if np.linalg.norm(down) < 1e-6:  # (the arm straight up or down: the view's back stands in for down)
        down = np.array([0.0, 0.0, -1.0]) - u * -u[2]
    down = unit(down)
    out = np.cross(u, down) * (1.0 if right else -1.0)
    return u, down, out


def swivel_goal(shoulder, wrist, deg, right, reach=0.3):
    """An elbow goal (the point the arm bends toward, `elbow` on a hand key) for the swivel `deg`: 0 the elbow straight down,
    90 straight out to the arm's own side, 180 up. The goal lies off the middle of the shoulder-to-wrist line by `reach`."""
    S, H = np.asarray(shoulder, float), np.asarray(wrist, float)
    u, down, out = swivel_axes(S, H, right)
    a = math.radians(deg)
    return S + (H - S) / 2 + (down * math.cos(a) + out * math.sin(a)) * reach


def swivel_of(shoulder, wrist, point, right):
    """The swivel (degrees, as swivel_goal) of an elbow or an elbow goal `point`."""
    S = np.asarray(shoulder, float)
    u, down, out = swivel_axes(S, wrist, right)
    p = np.asarray(point, float) - S
    p = p - u * np.dot(p, u)
    return math.degrees(math.atan2(float(np.dot(p, out)), float(np.dot(p, down))))


def arm_ik(shoulder, wrist, upper, fore, deg, right):
    """The two-bone arm the game's IK makes (InspectArm.Reach and Elbow) for a wrist and a swivel: a wrist past the arm's reach
    stops at full reach (as the plugin does, logging skin-inspect-reach-short), one nearer than |upper - fore| at that distance.
    Returns {"wrist": where it ends, "short": metres it fell short, "elbow", "upper", "fore": the bones' unit directions,
    "bend": the bend plane's normal (InspectArm.GoalBend of the goal), "goal": the elbow goal to write, "straight": shoulder to
    wrist over the arm's length}."""
    S, H = np.asarray(shoulder, float), np.asarray(wrist, float)
    d = H - S
    dist = float(np.linalg.norm(d))
    lo, hi = abs(upper - fore), upper + fore
    reached = S + d / max(dist, 1e-9) * min(max(dist, lo), hi)
    goal = swivel_goal(S, reached, deg, right)
    u, down, out = swivel_axes(S, reached, right)
    a = math.radians(deg)
    side = down * math.cos(a) + out * math.sin(a)
    l = min(max(dist, lo), hi)
    x = (upper * upper - fore * fore + l * l) / (2 * l)
    elbow = S + u * x + side * math.sqrt(max(0.0, upper * upper - x * x))
    return {"wrist": reached, "short": max(0.0, dist - hi), "elbow": elbow, "upper": unit(elbow - S), "fore": unit(reached - elbow),
            "bend": unit(np.cross(goal - S, reached - S)), "goal": goal, "straight": dist / hi}


def palm_into_limits(along, palm_q, side="Left", limits=None):
    """The least turn of a palm (about the wrist) that brings its bend against the forearm direction `along` inside the wrist
    comfort limits (LIMITS, or `limits`): returns (the turned palm, the turn as a quaternion in the view, degrees turned)."""
    lim = limits or LIMITS
    flex, radial = bend(along, palm_q, side)
    f2 = max(-lim["ext"], min(lim["flex"], flex))
    r2 = max(-lim["ulnar"], min(lim["radial"], radial))
    if abs(f2 - flex) < 1e-6 and abs(r2 - radial) < 1e-6:
        return np.array(palm_q, float), np.array([0.0, 0.0, 0.0, 1.0]), 0.0
    # the forearm direction in the palm's frame, and the same with the bend clamped: face (-y left, +y right), thumb +z, ahead -x
    a = qrot(qinv(palm_q), unit(along))
    fy = -1.0 if side == "Left" else 1.0
    sf, sr = -math.sin(math.radians(f2)), -math.sin(math.radians(r2))
    rest = max(0.0, 1 - sf * sf - sr * sr)
    want = unit(np.array([math.copysign(math.sqrt(rest), a[0]) if abs(a[0]) > 1e-9 else -math.sqrt(rest), sf * fy, sr]))
    # turn the palm so that `along` reads as `want` in it: palm' = palm * R with R taking want to a
    axis_ = np.cross(want, a)
    s, c = np.linalg.norm(axis_), float(np.dot(want, a))
    ang = math.atan2(s, c)
    r = np.r_[unit(axis_) * math.sin(ang / 2), math.cos(ang / 2)] if s > 1e-9 else np.array([0.0, 0.0, 0.0, 1.0])
    turned = qmul(palm_q, r)
    return turned, qmul(turned, qinv(palm_q)), math.degrees(ang)


# ---- reading takes (Inspect.DevRecord frames.jsonl) and posed rows (ForgeSkin.Backend --trace-inspect, inspect_trace.py)

def load_rows(path):
    return [json.loads(line) for line in Path(path).read_text(encoding="utf-8-sig").splitlines() if line.strip()]


def _q(d):
    return np.array([d["X"], d["Y"], d["Z"], d["W"]]) if isinstance(d, dict) else np.array(d, float)


def _v(d):
    return np.array([d["X"], d["Y"], d["Z"]]) if isinstance(d, dict) else np.array(d, float)


def row_at(rows, t):
    """The take's row nearest clip time t."""
    return min(rows, key=lambda r: abs(r["input"]["ClipTime"] - t))


def hand_keys(row, frame="gun"):
    """Both hands of a take's row as keys of a frame: "gun" (from the gun's origin, in its axes) or a part index. A hand key in the
    gun frame is written from the grip point: subtract the gun's grip point (inspect_trace.py hold) from `pos`."""
    f = row["gun"] if frame == "gun" else row["parts"][int(frame)]
    fq, fp = _q(f["rot"]), _v(f["at"])
    out = {}
    for name, bone_q, hand in (("LeftHand", BONE_LEFT, "off"), ("RightHand", BONE_RIGHT, "grip")):
        b = row["bones"][name]
        out[hand] = {"pos": r5(qrot(qinv(fq), _v(b["at"]) - fp)), "rot": r6(qmul(qinv(fq), qmul(_q(b["rot"]), bone_q)))}
    return out


def wrist_from_bones(at, side):
    """(bend, flex, radial) of a wrist from bone positions, as ForgeSkin.Backend measures it (the hand's axes off its own bones:
    ahead to the middle knuckle, across from the little finger's knuckle to the index finger's)."""
    along = unit(at[side + "Hand"] - at[side + "LowerArm"])
    ahead = unit(at[side + "Middle1"] - at[side + "Hand"])
    across = at[side + "Index1"] - at[side + "Pinky1"]
    thumb = unit(across - ahead * np.dot(across, ahead))
    face = np.cross(ahead, thumb) * (1 if side == "Right" else -1)
    deg = lambda x: math.degrees(math.asin(max(-1.0, min(1.0, x))))
    return math.degrees(math.acos(max(-1.0, min(1.0, float(np.dot(along, ahead)))))), deg(-float(np.dot(along, face))), deg(-float(np.dot(along, thumb)))


def unfold(bend, flex, radial):
    """flex and radial read by asin fold a wrist bent past 90 deg back toward 0 (a hand turned back on its forearm, bend 146, reads
    flex -34): past 90 both are scaled up until together they are as large as the whole bend, so the limits see it."""
    size = math.hypot(flex, radial)
    if bend <= 90.0 or size < 1e-6:
        return bend, flex, radial
    return bend, flex * bend / size, radial * bend / size


def wrists(row):
    """{"grip": (bend, flex, radial), "off": ...} of a posed row or a take's row (flex and radial unfolded past 90 deg: unfold)."""
    if "wrist" in row:
        return {h: unfold(*v) for h, v in row["wrist"].items()}
    at = {n: _v(b["at"]) for n, b in row["bones"].items()}
    return {h: unfold(*wrist_from_bones(at, s)) for h, s in (("grip", "Right"), ("off", "Left"))
            if all(s + n in at for n in ("Hand", "LowerArm", "Middle1", "Index1", "Pinky1"))}


def row_time(row):
    return row["input"]["ClipTime"] if "input" in row else row.get("clipTime", row["time"])


def _bone_at(b):
    """A bone's position from a take's row ({"at": ...}) or a posed row (a 4x4 matrix, row-major)."""
    return _v(b["at"]) if isinstance(b, dict) else np.array([b[3], b[7], b[11]], float)


def _bone_axes(b):
    """A bone's axes (columns) from a take's row ({"rot": quaternion}) or a posed row (a 4x4 matrix, row-major)."""
    if isinstance(b, dict):
        q = _q(b["rot"])
        return np.column_stack([qrot(q, e) for e in np.eye(3)])
    m = np.array(b, float).reshape(4, 4)[:3, :3]
    return m / np.linalg.norm(m, axis=0)


def gear_of(clip, stem=""):
    """The gear a clip is for: its ref, its gear list, else the number a file name ends in ("compact-look-4"); None if none."""
    g = (clip.get("ref") or {}).get("gear") or (clip.get("gear") or [None])[0]
    m = re.search(r"-(\d+)$", stem)
    return int(g) if g else int(m.group(1)) if m else None


def pose_clip(clip, path, gear):
    """The rows of a clip (a dict) played at 60 frames a second: written to `path` (a file in artifacts, never the Core folder),
    posed by the backend with its chatter held back. Returns (rows, gun read-back path)."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
    with contextlib.redirect_stdout(io.StringIO()):
        return _posed(str(path), gear)


def bare_clip(clip, tracks=("grip", "off")):
    """A copy of the clip whose hand tracks are the game's own hold (bare keys at the ends), to read where the hold goes."""
    out = json.loads(json.dumps(clip))
    for name in tracks:
        out[name] = [{"t": 0.0}, {"t": out["gun"][-1]["t"]}]
        # (a per-gun block naming a frame of this hand would name a frame no key is written in any more: refused by the reader)
        for entry in out.get("per", {}).values():
            entry.pop(name, None)
    return out


def gun_frame(row):
    """(axes as columns, origin) of the gun in the view at a posed row."""
    return np.column_stack([qrot(_q(row["gun"]["rot"]), e) for e in np.eye(3)]), _v(row["gun"]["at"])


def in_gun(row, p):
    """The view point p in the gun's frame at that row."""
    axes, at = gun_frame(row)
    return axes.T @ (np.asarray(p, float) - at)


def arm_length(row, side):
    """Upper arm plus forearm of a posed row's arm (side "Left" or "Right")."""
    u, f, h = (_bone_at(row["bones"][side + n]) for n in ("UpperArm", "LowerArm", "Hand"))
    return float(np.linalg.norm(f - u) + np.linalg.norm(h - f))


def offer(t, q, items):
    """The holding hand helps the other one: each item {"at": [a, b, c, d], "turn": [[axis, deg], ...], "shift": [x, y, z]} eases
    in over a..b and out over c..d (view axes). Returns (shift, turned q): add the shift to the gun's path and use the turned q
    (the gun turns its face to the other hand and comes a few cm toward it while that hand works)."""
    p = np.zeros(3)
    for it in items or []:
        w = window(t, *it["at"])
        if w <= 0:
            continue
        p = p + np.array(it.get("shift", [0, 0, 0]), float) * w
        q = view_turn(q, [[ax, deg * w] for ax, deg in it.get("turn", [])])
    return p, q


def hand_fore_angle(row, side):
    """The angle between the hand bone's Z and the lower arm bone's Z, degrees (None without the bones). The game aims the forearm
    roll bones' up between these two axes (arms-pose.json rolls: upAxis 2, blend 0.6 / 0.2; InspectPlayback.Roll), so this angle
    is what the skin follows: near 180 the blend has no side and the roll bones flip, near 0 the hand is wrung against them. The
    game's foregrip hold reads about 65-79."""
    b = row["bones"]
    if not all(side + n in b for n in ("LowerArm", "Hand")):
        return None
    h, lo = _bone_axes(b[side + "Hand"])[:, 2], _bone_axes(b[side + "LowerArm"])[:, 2]
    return math.degrees(math.acos(max(-1.0, min(1.0, float(np.dot(h, lo))))))


ROLL_WINDOW, ROLL_LIMIT = 0.1, 60.0


def roll_turns(rows, side):
    """Per row, the largest turn (degrees) of the forearm roll bones (LowerArm_Roll1 and _Roll2, in the lower arm bone's axes) over
    the last ROLL_WINDOW seconds; None for rows without them. A turn past ROLL_LIMIT is the skin wringing thin or the roll bones
    flipping (the hand's own twist about the forearm reads neither: it stays small while they flip and large while they are fine)."""
    names = [side + "LowerArm", side + "LowerArm_Roll1", side + "LowerArm_Roll2"]
    rel, times = [], [row_time(r) for r in rows]
    for r in rows:
        b = r["bones"]
        rel.append([_bone_axes(b[names[0]]).T @ _bone_axes(b[n]) for n in names[1:]] if all(n in b for n in names) else None)
    out, j = [], 0
    for i, cur in enumerate(rel):
        while times[j + 1] <= times[i] - ROLL_WINDOW + 1e-6:
            j += 1
        if cur is None or rel[j] is None:
            out.append(None)
            continue
        out.append(max(math.degrees(math.acos(max(-1.0, min(1.0, (float(np.trace(x.T @ y)) - 1) / 2)))) for x, y in zip(rel[j], cur)))
    return out


def roll_aim(rows, side, roll="2"):
    """Per row, the inputs of the game's aim of one forearm roll bone (roll "1" or "2"; blend 0.6 / 0.2, as hand_fore_angle):
    look = roll bone to hand, up = hand Z slerped toward lower-arm Z by the blend. Returns (t, up-look angle, handZ-look angle,
    foreZ-look angle, the roll bone's turn over the last 0.1 s) in degrees. Near 0 or 180 up-look the aim has no side and the roll
    bone flips: the singular spot a twisting forearm passes through."""
    turns = roll_turns(rows, side)

    def slerp(x, y, w):
        x, y = unit(x), unit(y)
        ang = math.acos(max(-1.0, min(1.0, float(x @ y))))
        return x if abs(math.sin(ang)) < 1e-5 else (math.sin((1 - w) * ang) * x + math.sin(w * ang) * y) / math.sin(ang)

    deg = lambda a, b: math.degrees(math.acos(max(-1.0, min(1.0, float(a @ b)))))
    out = []
    for r, turn in zip(rows, turns):
        b = r["bones"]
        hand, fore = _bone_axes(b[side + "Hand"]), _bone_axes(b[side + "LowerArm"])
        look = unit(_bone_at(b[side + "Hand"]) - _bone_at(b[side + "LowerArm_Roll" + roll]))
        up = slerp(hand[:, 2], fore[:, 2], 0.6 if roll == "1" else 0.2)
        out.append((row_time(r), deg(up, look), deg(hand[:, 2], look), deg(fore[:, 2], look), turn))
    return out


def bone_spin(rows, names, window=ROLL_WINDOW):
    """Per row from the one `window` seconds before, each named bone's turn in the view (degrees): who is the one that flips.
    Returns [(t, [turn per name])]."""
    ang = lambda x, y: math.degrees(math.acos(max(-1.0, min(1.0, (float(np.trace(x.T @ y)) - 1) / 2))))
    axes = [[_bone_axes(r["bones"][n]) for n in names] for r in rows]
    times = [row_time(r) for r in rows]
    out, j = [], 0
    for i in range(len(rows)):
        while times[j + 1] <= times[i] - window + 1e-6 and j + 1 < i:
            j += 1
        if times[i] - times[0] >= window - 1e-6:
            out.append((times[i], [ang(x, y) for x, y in zip(axes[j], axes[i])]))
    return out


def ergonomics(rows):
    """Text lines: each row's wrists with the limits they pass, the hand-Z/forearm-Z angle `zz` (and its change from the first row,
    the game's hold) and the roll bones' turn over the last 0.1 s `roll`, then the worst of each hand and limit."""
    lines, worst = [], {}
    side = {"grip": "Right", "off": "Left"}
    first = {h: hand_fore_angle(rows[0], s) for h, s in side.items()} if rows else {}
    turns = {h: roll_turns(rows, s) for h, s in side.items()}
    if rows and all(x is None for v in turns.values() for x in v):
        lines.append("roll: not read (the rows carry no LowerArm_Roll bones)")
    for i, row in enumerate(rows):
        t, parts = row_time(row), []
        for hand, (bent, flex, radial) in sorted(wrists(row).items()):
            marks = over_limits(flex, radial)
            zz, roll = hand_fore_angle(row, side[hand]), turns[hand][i]
            if roll is not None and roll > ROLL_LIMIT:
                marks.append("roll")
            parts.append(f"{hand} flex {flex:+6.1f} radial {radial:+6.1f}"
                         + (f" zz {zz:3.0f} ({zz - first[hand]:+4.0f})" if zz is not None and first[hand] is not None else "")
                         + (f" roll {roll:3.0f}" if roll is not None else "") + (f" <- {','.join(marks)}" if marks else ""))
            for m in marks:
                size = roll if m == "roll" else abs(flex) if m in ("flex", "ext") else abs(radial)
                if size > worst.get((hand, m), (0, 0))[0]:
                    worst[(hand, m)] = (size, t)
        lines.append(f"t={t:6.3f}  " + "   ".join(parts))
    limits = ", ".join(f"{k} {v:g}" for k, v in {**LIMITS, "roll in 0.1 s": ROLL_LIMIT}.items())
    lines.append(f"past the limits ({limits}): " + ("; ".join(f"{h} {m} {s:.0f} deg at {t:.2f} s" for (h, m), (s, t) in sorted(worst.items())) or "none"))
    return lines


def screen_path(rows, native_tan, muzzle_z, aspect=16 / 9):
    """Text lines: per posed row, the item view's widening k, and for the grip point and the muzzle (gun +z at `muzzle_z`) the
    place on screen (-1..1 across and up) and the apparent depth z*k: a view widened by k draws (x, y, z) where the game's own view
    draws (x, y, z*k), so a widening reads as the gun pushed away. Then the fastest change of apparent depth (m/s), the
    "hand reaches out" reading. Placement (placementXY) is included."""
    lines = ["#   t      k    grip x     y   depth   | muzzle x     y   depth   (screen -1..1, apparent depth z*k m)"]
    last, fastest = None, (0.0, 0.0, "")
    for row in rows:
        tan, k = row["viewTanHalf"], row["viewTanHalf"] / native_tan
        place = _v(row["placement"])
        g_at, g_q = _v(row["gun"]["at"]), _q(row["gun"]["rot"])
        grip = _v(row["ctl"]["gun"]["at"]) if "ctl" in row else g_at
        muzzle = g_at + qrot(g_q, [0, 0, muzzle_z]) + place
        cells = []
        for p in (grip, muzzle):
            cells.append((p[0] / (p[2] * tan * aspect), p[1] / (p[2] * tan), p[2] * k))
        t = row_time(row)
        lines.append(f"{t:6.3f} {k:6.3f}   {cells[0][0]:+.2f} {cells[0][1]:+.2f}  {cells[0][2]:.3f}   |   {cells[1][0]:+.2f} {cells[1][1]:+.2f}  {cells[1][2]:.3f}")
        if last is not None and t > last[0]:
            for name, i in (("grip", 0), ("muzzle", 1)):
                speed = (cells[i][2] - last[1][i][2]) / (t - last[0])
                if abs(speed) > abs(fastest[0]):
                    fastest = (speed, t, name)
        last = (t, cells)
    lines.append(f"fastest apparent-depth change: {fastest[0]:+.2f} m/s ({fastest[2]}, at {fastest[1]:.2f} s)" if fastest[2] else "fastest apparent-depth change: (one row)")
    return lines


def timing(clip):
    """Text lines: the gun track's first and last authored keys, its bare keys, the grip point's speed and the turn rate along it."""
    g = clip["gun"]
    keyed = [k for k in g if "pos" in k]
    if not keyed:
        return ["the gun track has no authored key"]
    out = [f"{len(g)} gun keys, first authored {keyed[0]['t']:.3f} ({keyed[0].get('in', 'view')}), last {keyed[-1]['t']:.3f}, end {g[-1]['t']:.3f}",
           "bare keys (the game's hold): " + " ".join(f"{k['t']:g}" for k in g if "pos" not in k)]
    rows = []
    for a, b in zip(keyed, keyed[1:]):
        dt = b["t"] - a["t"]
        if a.get("in", "view") != b.get("in", "view") or dt <= 0 or len(a["rot"]) != 4 or len(b["rot"]) != 4:
            continue
        d = qmul(qinv(unit(a["rot"])), unit(b["rot"]))  # (written keys are rounded: normalise before reading an angle)
        rows.append((a["t"], np.linalg.norm(np.array(b["pos"]) - np.array(a["pos"])) / dt, math.degrees(2 * math.acos(min(1, abs(d[3])))) / dt))
    step = max(1, len(rows) // 40)
    out.append("t  m/s  deg/s: " + " | ".join(f"{t:.2f} {v:.2f} {w:.0f}" for t, v, w in rows[::step]))
    return out


def boxes(path, name=None):
    """Text lines: each mesh's box. A gun read back (Inspect.DevGun): the box the game measured, in the gun's space. A glb: the
    mesh's positions in its own space (glbmesh.py), with the nodes above it."""
    path = Path(path)
    out = []
    if path.suffix.lower() == ".glb":
        import glbmesh
        meshes, doc = glbmesh.load(path)
        for node in doc.get("nodes", []):
            out.append("node " + str(node.get("name")) + " " + json.dumps({k: node[k] for k in ("translation", "rotation", "scale", "mesh") if k in node}))
        for mesh, (v, _) in meshes.items():
            if name in (None, mesh):
                lo, hi = v.min(axis=0), v.max(axis=0)
                out.append(f"mesh {mesh}: min {r5(lo)} max {r5(hi)} size {r5(hi - lo)} centre {r5((hi + lo) / 2)} (its own space)")
        return out
    gun = json.loads(path.read_text(encoding="utf-8"))
    for m in gun["meshes"]:
        if name in (None, m["mesh"], m["renderer"]):
            lo, hi = np.array(m["lo"]), np.array(m["hi"])
            out.append(f"mesh {m['mesh'] or m['renderer']}: min {r5(lo)} max {r5(hi)} size {r5(hi - lo)} centre {r5((hi + lo) / 2)} (gun space)"
                       + ("" if m.get("vertices") else "  (no vertices read back: unreadable to the game)"))
    return out


# ---- command line

def _replay(source, gear, stamps, name):
    """Plays a clip (an id or a file) on a gun with the backend at the given times; returns (clip, rows, gun read-back path)."""
    import inspect_trace as trace
    path = trace.motion_file(str(source))
    clip = json.loads(path.read_text(encoding="utf-8"))
    gear = gear or (clip.get("ref") or {}).get("gear") or (clip.get("gear") or [None])[0] or trace.fail("which gun? give --gear")
    root = trace.source_root()
    gun, rig = trace.gun_files(root, gear)
    out = trace.CHECKOUT / "artifacts/inspect-trace" / path.stem / f"{name}-{gear}.jsonl"
    out.parent.mkdir(parents=True, exist_ok=True)
    print(trace.backend("--trace-inspect", path, gun, rig, root / "forge-skin/inspect-rigs/arms-pose.json", out, "--times", stamps,
                        *(["--frames"] if "," in stamps else [])))
    return clip, load_rows(out), gun


def _posed(source, gear):
    """The rows of a posed or take file, or of a clip played at 60 frames a second (rolls aimed on the frame before, as in game)."""
    if Path(source).suffix == ".jsonl":
        return load_rows(source), None
    import inspect_trace as trace
    seconds = json.loads(trace.motion_file(str(source)).read_text(encoding="utf-8"))["gun"][-1]["t"]
    _, rows, gun = _replay(source, gear, ",".join(f"{i / 60:.6f}" for i in range(int(seconds * 60 + 1e-6) + 1)), "motion")
    return rows, gun


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="mode", required=True)
    c = sub.add_parser("check")
    c.add_argument("clip")
    c.add_argument("--gear", type=int)
    for name in ("ergo", "screen"):
        p = sub.add_parser(name)
        p.add_argument("source")
        p.add_argument("--gear", type=int)
        if name == "screen":
            p.add_argument("--native-tan", type=float, help="the game's item view tan(half FOV); default the gun read back's, else 34 degrees")
            p.add_argument("--muzzle", type=float, help="the muzzle's z in the gun's frame; default the farthest mesh box of the read back")
    p = sub.add_parser("palm")
    p.add_argument("take")
    p.add_argument("seconds", type=float)
    p.add_argument("frame", nargs="?", default="gun")
    p = sub.add_parser("hand")
    p.add_argument("take")
    p = sub.add_parser("box")
    p.add_argument("file")
    p.add_argument("mesh", nargs="?")
    p = sub.add_parser("timing")
    p.add_argument("clip")
    for name in ("upaim", "spin"):
        p = sub.add_parser(name)
        p.add_argument("source")
        if name == "spin":
            p.add_argument("bones", nargs="+", help="bone names as the rows carry them, e.g. LeftHand LeftLowerArm_Roll2")
        else:
            p.add_argument("--side", choices=("Left", "Right"), required=True)
            p.add_argument("--roll", choices=("1", "2"), default="2")
        p.add_argument("--gear", type=int)
        p.add_argument("--from", dest="t0", type=float, default=0.0)
        p.add_argument("--to", dest="t1", type=float, default=1e9)
    a = ap.parse_args(argv)

    if a.mode == "check":
        # (The backend reads the clip with the plugin's own reader: a clip it refuses is one the game logs as skin-inspect-failed.)
        clip, _, _ = _replay(a.clip, a.gear, "0", "check")
        keys = lambda name: " ".join(f"{k['t']:.3f}" for k in clip.get(name, []))
        print(f"reads as the plugin reads it. seconds {clip['gun'][-1]['t']:.3f}\n gun {keys('gun')}\n grip {keys('grip')}\n off {keys('off')}")
    elif a.mode == "ergo":
        rows, _ = _posed(a.source, a.gear)
        print("\n".join(ergonomics(rows)))
    elif a.mode == "screen":
        rows, gun = _posed(a.source, a.gear)
        read = json.loads(Path(gun).read_text(encoding="utf-8")) if gun else None
        tan = a.native_tan or (read or {}).get("rig", {}).get("tanHalf") or math.tan(math.radians(NATIVE_FOV / 2))
        if a.muzzle is None and read is None:
            sys.exit("screen: give --muzzle (the muzzle's z in the gun's frame) for a posed file")
        muzzle = a.muzzle if a.muzzle is not None else max(m["hi"][2] for m in read["meshes"])
        aspect = (read or {}).get("rig", {}).get("aspect", 16 / 9)
        print("\n".join(screen_path(rows, tan, muzzle, aspect)))
    elif a.mode == "palm":
        row = row_at(load_rows(a.take), a.seconds)
        print(f"row t {row['input']['ClipTime']:.3f}, frame {a.frame}")
        for hand, key in hand_keys(row, a.frame).items():
            print(hand, json.dumps(key))
    elif a.mode == "hand":
        b = load_rows(a.take)[0]["bones"]
        frame, o = qmul(_q(b["LeftHand"]["rot"]), BONE_LEFT), _v(b["LeftHand"]["at"])
        for f in ("Thumb", "Index", "Middle", "Ring", "Pinky"):
            pts = [qrot(qinv(frame), _v(b[f"Left{f}{i}"]["at"]) - o) for i in range(1, 5)]
            print(f"{f:6s}", " ".join(str(np.round(p, 4)) for p in pts), "lengths", np.round([np.linalg.norm(pts[i + 1] - pts[i]) for i in range(3)], 4))
    elif a.mode == "box":
        print("\n".join(boxes(a.file, a.mesh)))
    elif a.mode == "timing":
        print("\n".join(timing(json.loads(Path(a.clip).read_text(encoding="utf-8")))))
    elif a.mode == "upaim":
        rows, _ = _posed(a.source, a.gear)
        print("up-look: the roll bone's aim (near 0 or 180 it has no side and flips); roll: its turn over 0.1 s")
        for t, ul, hl, fl, turn in roll_aim(rows, a.side, a.roll):
            if a.t0 <= t <= a.t1:
                print(f"t={t:.3f} up-look {ul:5.1f}  handZ-look {hl:5.1f}  foreZ-look {fl:5.1f}  roll {turn if turn is None else round(turn):>4}")
    elif a.mode == "spin":
        rows, _ = _posed(a.source, a.gear)
        for t, turns in bone_spin(rows, a.bones):
            if a.t0 <= t <= a.t1:
                print(f"t={t:.3f} " + "  ".join(f"{n} {x:5.1f}" for n, x in zip(a.bones, turns)))


if __name__ == "__main__":
    main()
