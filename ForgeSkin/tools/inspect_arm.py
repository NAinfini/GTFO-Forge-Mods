"""The arm from the hand: only the hands are authored; the upper arm, the forearm and the elbow are computed (tools/GUIDE.md §2.6).

The game bends each arm by two-bone IK from its shoulder to the wrist a hand key gives; the one thing a key leaves free is the
elbow's turn about the shoulder-to-wrist line (the swivel, written as the key's `elbow` goal). This tool picks that turn for every
key so that the wrist, the forearm's twist and the elbow stay natural, the elbow moves smoothly and the arm leaves and rejoins the
game's hold where it is; the hand's place and turn are never changed unless the wrist-fix candidate is asked for by name.

    python inspect_arm.py solve <motion> <seconds> [--hand off|grip] [--at x,y,z] [--palm x,y,z,w] [--swivel DEG | --toward x,y,z]
        [--gear N] [--out DIR] [--no-render]
    python inspect_arm.py plan <motion> [--hand off|grip] [--gear N] [--times a,b,c] [--out DIR] [--no-render] [--no-video] [--blender 4] [--fix-most 30]
    python inspect_arm.py write <motion> <candidate> [--hand off|grip] [--plan DIR] [--write]

solve: one frame. The shoulder is where the motion has it at <seconds>; the hand is the motion's own there, or --at (the wrist, in
the view the motion starts in) and --palm (the palm's turn in that view). The elbow: --swivel (0 straight down, 90 out to the arm's
own side, 180 up), --toward (a point it bends toward), or by default the best swivel by the same score `plan` uses. Prints the
upper arm, the forearm and the wrist (directions, the bend plane, the wrist's bend, the forearm's twist), the elbow goal to write,
and says when the hand is out of reach (it stops at full reach, as in game) or the wrist is past its limits. Renders the frame
(item camera, and the whole arm from outside) with the asked wrist marked red.

plan: the whole motion. Poses the hand's keys with the elbow turned to every swivel from -60 to 150 degrees (ForgeSkin.Backend,
the game's own IK), scores each key, and finds per candidate the smoothest elbow path through the scores (dynamic programming,
then a light smoothing): C the motion as it is now (to compare; never written), 0 the recommended path (best score, a weak preference for the elbow down and a little out), 1-6 paths held
near swivels 0, 20, 40, 60, 80, 100 (elbow low to high; only the elbow's side is binding there, so the high ones may lift the
elbow over the shoulder: the report says by how much), and W the recommended path with the palm turned by the least amount that
puts the wrist and the forearm twist back inside their limits (only where they were past them, at most --fix-most
degrees, eased in and out; a key that needs more is listed: that is the grip itself, the owner's call; keys where the hand holds a
part, written in that part, are never turned, since the part hangs on the palm: the report says how far the part would have moved). Writes <out>/plan.json, cand-<id>.json
(the motion with that path), report.txt (per candidate the worst wrist, twist, roll flips, elbow height and speed, and every key
the recommended path leaves past a limit), sheet-view.png and sheet-arm.png (one column per candidate, rows the same times) and
<id>.mp4 per candidate (item camera beside the whole arm). Default <out>: artifacts/work/inspect-arm/<motion>.

write: writes a candidate of the last plan into the motion. A motion with a layer in the action table goes through the layer
protocol (the layer re-read, the elbow goals put into the base, entries' own elbows cleared, built with frame_at, saved: the Core
file's hash equals builtHash); one without a layer is written directly. W also turns the palm of the keys no layer entry covers and
lists the keys under the owner's grips it leaves alone. Without --write it only builds into artifacts. Refused when the motion
changed since the plan.

Scores (per key, the posed arm): degrees past the wrist limits (inspect_motion.LIMITS) and past 45 of forearm twist (the hand's
roll about the forearm since the game's hold, the wrist's bend left out: twist_of) x10; the elbow on the wrong side of its hand on screen (inspect_motion.outward_goal)
+1000; the elbow above the shoulder +3 per mm; plus the plain bend and twist. Between keys the elbow's turning speed is
charged; near the motion's ends its distance from the game's own swivel.
"""
import argparse
import json
import math
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import inspect_motion as im  # noqa: E402
import inspect_trace as trace  # noqa: E402

SIDE = {"off": "Left", "grip": "Right"}
GRID = [x * 7.5 for x in range(-8, 21)]           # swivels posed by the backend: -60 .. 150
FINE = np.arange(-60.0, 150.0 + 1e-9, 2.5)         # swivels the path is chosen among (scores interpolated)
BANDS = [0, 20, 40, 60, 80, 100]                    # candidates 1-6: elbow from low to high
TWIST = 45.0                                        # degrees the forearm may twist from the game's hold (GUIDE §5.3)
ARM_VIEW = "60:25@{hand}"                           # the whole arm from the outside, behind and above
FIX_MOST = 30.0                                     # degrees W turns a palm at most; past that the grip itself is the question


def say(*a):
    print(*a, flush=True)


# ---- posing

def files(gear):
    root = trace.source_root()
    gun, rig = trace.gun_files(root, gear)
    return gun, rig, root / "forge-skin/inspect-rigs/arms-pose.json"


def pose(clip, times, gear, path, frames=False):
    """The backend's rows for a clip (a dict, written to `path`) at `times`."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
    gun, rig, arms = files(gear)
    out = path.with_suffix(".jsonl")
    trace.backend("--trace-inspect", path, gun, rig, arms, out, "--times", ",".join(f"{t:.6f}" for t in times), *(["--frames"] if frames else []))
    return im.load_rows(out)


def to_view(row, p):
    """A point of a row's bones (the moved eye) in the view the motion starts in (where keys and elbow goals are written)."""
    h = row["ctl"]["head"]
    return im.qrot(np.array(h["rot"], float), np.asarray(p, float)) + np.array(h["at"], float)


def arm_points(row, side):
    b = row["bones"]
    return [to_view(row, im._bone_at(b[side + n])) for n in ("UpperArm", "LowerArm", "Hand")]


TWIST_BONES = ("LowerArm", "Hand", "Middle1", "Index1", "Pinky1")


def arm_frame(row, side):
    """What the twist is read off, in the bones' space: the forearm's direction (elbow to wrist), the lower arm bone's Y (square to
    it: the bone looks along its X), the hand's ahead (wrist to the middle knuckle) and its thumb side (little finger's knuckle
    to the index finger's, square to ahead): the Backend's own wrist axes ("wrist" in a row). None without the bones."""
    b = row["bones"]
    if not all(side + n in b for n in TWIST_BONES):
        return None
    at = lambda n: im._bone_at(b[side + n])
    ahead = im.unit(at("Middle1") - at("Hand"))
    across = at("Index1") - at("Pinky1")
    return (im.unit(at("Hand") - at("LowerArm")), im._bone_axes(b[side + "LowerArm"])[:, 1], ahead,
            im.unit(across - ahead * float(np.dot(across, ahead))))


def roll_about(along, ref, ahead, thumb):
    """The hand's roll about the forearm, degrees: the hand's thumb side carried back along the wrist's bend (the least turn that
    lays ahead on along) against the forearm's `ref`, seen down the forearm. The bend itself (any direction, up to the hand
    pointing back) does not count: it is the swing a swing-twist split leaves out, taken about the hand's own length, where the
    wrist bends, so a hold with a bent wrist reads its twist as cleanly as a straight one."""
    k, c = np.cross(ahead, along), float(np.dot(ahead, along))
    t = thumb * c + np.cross(k, thumb) + k * float(np.dot(k, thumb)) / (1 + c) if c > -0.999 else thumb
    r = ref - along * float(np.dot(ref, along))
    return math.degrees(math.atan2(float(np.dot(along, np.cross(r, t))), float(np.dot(r, t))))


def twist_of(row, side, hold):
    """The forearm twist against the game's hold, degrees, -180..180: roll_about now less `hold` (roll_about in the hold:
    hold_roll). None without the bones or the hold."""
    f = arm_frame(row, side)
    return None if f is None or hold is None else (roll_about(*f) - hold + 180.0) % 360.0 - 180.0


def hold_roll(row, side):
    """roll_about in a row of the game's hold (twist_of's `hold`), or None."""
    f = arm_frame(row, side)
    return None if f is None else roll_about(*f)


def reading(row, hand, tw0):
    """One posed row of one arm: wrist, twist (twist_of against the game's hold), side, height and the instant score."""
    side = SIDE[hand]
    b = row["bones"]
    _, flex, radial = im.wrists(row)[hand]  # (unfolded past 90 deg: inspect_motion.unfold)
    tw = twist_of(row, side, tw0)
    tw = 0.0 if tw is None else tw
    S, E, H = (im._bone_at(b[side + n]) for n in ("UpperArm", "LowerArm", "Hand"))
    upper, fore = float(np.linalg.norm(E - S)), float(np.linalg.norm(H - E))
    _, inward = im.outward_goal(S, H, upper, fore, E, side == "Right", row["viewTanHalf"])
    high = max(0.0, float(E[1] - S[1]))
    past = (max(0, flex - im.LIMITS["flex"]) + max(0, -flex - im.LIMITS["ext"]) + max(0, radial - im.LIMITS["radial"])
            + max(0, -radial - im.LIMITS["ulnar"]))
    hard = (1000.0 if inward else 0.0) + 3000.0 * high
    score = hard + 10 * (past + max(0.0, abs(tw) - TWIST)) + abs(flex) / 60 + abs(radial) / 30 + abs(tw) / 80
    return {"hard": hard, "side": 1000.0 if inward else 0.0, "flex": flex, "radial": radial, "twist": tw, "inward": bool(inward), "high": high, "past": past, "score": score,
            "straight": float(np.linalg.norm(H - S)) / (upper + fore), "reach": row["reach"][0 if hand == "grip" else 1]}


def full(k):
    return "pos" in k and "rot" in k


def hand_keys(clip, hand):
    """The keys of the hand's track the tool sets the elbow of (pos and rot; `hold` keys carry an offset, not a point: left)."""
    keys = [k for k in clip.get(hand, []) if full(k)]
    held = [k["t"] for k in keys if k.get("in") == "hold"]
    if held:
        say(f"{len(held)} {hand} key(s) written in `hold` keep their elbow (an offset from the game's, not a point): {held[:8]}")
    return [k for k in keys if k.get("in") != "hold"]


def with_goals(clip, hand, goals):
    """A copy of the clip whose hand keys at the goals' times carry those elbow goals."""
    out = json.loads(json.dumps(clip))
    for k in out[hand]:
        g = goals.get(round(k["t"], 4))
        if g is not None:
            k["elbow"] = [round(float(x), 5) for x in g]
    return out


# ---- the path

def native_swivel(clip, hand, gear, work):
    """The game's own swivel in its hold (the bare clip at 0 s) and the hand's roll there (hold_roll: twist_of's hold)."""
    row = pose(im.bare_clip(clip), [0.0], gear, work / "hold.json")[0]
    S, E, H = arm_points(row, SIDE[hand])
    return im.swivel_of(S, H, E, hand == "grip"), hold_roll(row, SIDE[hand])


def scan(clip, hand, gear, work, workers=6):
    """Every key at every GRID swivel: (key times, shoulders and wrists per key, score table [key][grid], readings)."""
    keys = hand_keys(clip, hand)
    times = [k["t"] for k in keys]
    rows = pose(clip, times, gear, work / "scan-base.json")
    SH = [arm_points(r, SIDE[hand])[0::2] for r in rows]
    right = hand == "grip"

    def one(i_deg):
        i, deg = i_deg
        goals = {round(t, 4): im.swivel_goal(S, H, deg, right) for t, (S, H) in zip(times, SH)}
        return pose(with_goals(clip, hand, goals), times, gear, work / f"scan-{i:02d}.json")

    with ThreadPoolExecutor(max_workers=workers) as pool:
        posed = list(pool.map(one, enumerate(GRID)))
    return times, SH, posed


def choose(times, table, native, prefer, weight, ends=0.3):
    """The elbow path: per key a swivel from FINE minimising the scores (interpolated from GRID), a pull toward `prefer`
    (weight per (30 deg)^2), the turning speed between keys, and near the ends the distance from the game's own swivel
    (`native`: one swivel, or one per key)."""
    T = np.array(times)
    cost = np.array([np.interp(FINE, GRID, row) for row in table])            # keys x FINE
    cost += weight * ((FINE[None, :] - prefer) / 30.0) ** 2
    edge = np.minimum(T - T[0], T[-1] - T)
    cost += (5.0 * np.exp(-edge / ends))[:, None] * ((FINE[None, :] - np.asarray(native, float).reshape(-1, 1)) / 20.0) ** 2
    n, m = cost.shape
    acc, back = cost[0].copy(), np.zeros((n, m), int)
    diff = FINE[None, :] - FINE[:, None]                                       # from j (rows) to i (cols)
    for k in range(1, n):
        dt = max(T[k] - T[k - 1], 1 / 120)
        step = 2.0 * (diff / dt / 60.0) ** 2 * (dt * 30)                       # turning speed, per 1/30 s
        tot = acc[:, None] + step
        back[k] = np.argmin(tot, axis=0)
        acc = tot[back[k], np.arange(m)] + cost[k]
    path = [int(np.argmin(acc))]
    for k in range(n - 1, 0, -1):
        path.append(back[k][path[-1]])
    phi = FINE[path[::-1]]
    return smooth(T, phi, 0.05)


def smooth(T, values, sigma):
    """Gaussian over time (seconds), the window narrowed at the ends so they stay."""
    T, v = np.asarray(T, float), np.asarray(values, float)
    out = v.copy()
    for i in range(len(T)):
        reach = min(3 * sigma, T[i] - T[0], T[-1] - T[i])
        near = np.abs(T - T[i]) <= reach + 1e-9
        w = np.exp(-0.5 * ((T[near] - T[i]) / sigma) ** 2)
        out[i] = float((v[near] * w).sum() / w.sum())
    return out


PIN = 0.15  # seconds: how far an owner's swivel (a pin) holds the path around its time before the path goes its own way
EDGE = 0.1  # seconds: at a window's edges the path eases into the clip's own elbow


def window_path(clip, hand, gear, work, lo, hi, pins=(), workers=6):
    """The elbow path the motion table writes for the hand's keys in [lo, hi] (a hold and its transitions): the recommended
    path of `plan` (candidate 0), anchored at the window's edges to the elbow the clip has there (eased in over EDGE, so it joins
    what is outside), and through each pin (time, swivel) the owner set, exactly at its time and pulled toward it within PIN.
    Returns ({key time: goal}, {key time: swivel}, {key time: reading of the posed path}); empty when no key is in the window."""
    work = Path(work)
    keys = [k for k in hand_keys(clip, hand) if lo - 1e-4 <= k["t"] <= hi + 1e-4]
    if not keys:
        return {}, {}, {}
    times = [k["t"] for k in keys]
    right = hand == "grip"
    _, tw0 = native_swivel(clip, hand, gear, work)
    rows = pose(clip, times, gear, work / "win-base.json")
    SH = [arm_points(r, SIDE[hand])[0::2] for r in rows]
    own = np.array([im.swivel_of(S, H, arm_points(r, SIDE[hand])[1], right) for r, (S, H) in zip(rows, SH)])

    def one(i_deg):
        i, deg = i_deg
        goals = {round(t, 4): im.swivel_goal(S, H, deg, right) for t, (S, H) in zip(times, SH)}
        return pose(with_goals(clip, hand, goals), times, gear, work / f"win-{i:02d}.json")

    with ThreadPoolExecutor(max_workers=workers) as pool:
        posed = list(pool.map(one, enumerate(GRID)))
    table = [[reading(posed[g][k], hand, tw0)["score"] for g in range(len(GRID))] for k in range(len(times))]
    T = np.array(times)
    for tp, sp in pins:  # (a strong pull toward the owner's swivel near its time)
        near = np.exp(-(((T - tp) / PIN) ** 2))
        table = [[c + 50.0 * w * ((d - sp) / 10.0) ** 2 for c, d in zip(row, GRID)] for row, w in zip(table, near)]
    phi = choose(times, table, np.clip(own, GRID[0], GRID[-1]), 30.0, 0.3, ends=EDGE)
    for tp, sp in pins:  # (and exactly through it)
        phi = phi + (sp - float(np.interp(tp, T, phi))) * np.exp(-(((T - tp) / PIN) ** 2))
    own = phi + (own - phi + 180.0) % 360.0 - 180.0  # (the clip's own elbow, the nearer way round)
    edge = np.minimum(T - T[0], T[-1] - T)
    ramp = np.where(edge >= EDGE, 1.0, 0.5 - 0.5 * np.cos(np.pi * np.clip(edge / EDGE, 0, 1)))
    phi = own + ramp * (phi - own)
    goals = {round(t, 4): im.swivel_goal(S, H, p, right) for t, (S, H), p in zip(times, SH, phi)}
    got = pose(with_goals(clip, hand, goals), times, gear, work / "win-path.json")
    return goals, {round(t, 4): float(p) for t, p in zip(times, phi)}, {round(t, 4): reading(r, hand, tw0) for t, r in zip(times, got)}


# ---- the wrist-fix candidate

def frame_turn(row, clip, frame):
    """A key frame's turn in the view at a row: view, gun or a part."""
    if frame in (None, "view"):
        return np.array([0.0, 0.0, 0.0, 1.0])
    if frame == "gun":
        return np.array(row["ctl"]["gun"]["rot"], float)
    return np.array(row["ctl"]["parts"][list(clip.get("parts", {})).index(frame)]["rot"], float)


def palm_fix(row, hand, tw0, prev=None):
    """The least palm turn (a quaternion in the view, about the wrist) that puts this posed row's wrist inside its limits: first
    the bend (inspect_motion.palm_into_limits), then the forearm twist, by turning the palm about the forearm (which leaves the
    bend as it is) until the twist (twist_of, as reading reads it) lies within TWIST of the game's hold; the turn either way that
    reaches it nearest `prev` (the last key's, so neighbouring keys do not turn opposite ways), else the smaller. Returns (turn,
    degrees, degrees about the forearm or None)."""
    side = SIDE[hand]
    S, E, H = arm_points(row, side)
    along = im.unit(H - E)
    palm = np.array(row["ctl"][hand]["rot"], float)
    _, dq, _ = im.palm_into_limits(along, palm, side)
    best = None
    if tw0 is not None:
        head = np.array(row["ctl"]["head"]["rot"], float)
        _, ref, ahead, thumb = (im.qrot(head, v) for v in arm_frame(row, side))  # (into the view; the palm turns there)
        past = lambda q: max(0.0, abs((roll_about(along, ref, im.qrot(q, ahead), im.qrot(q, thumb)) - tw0 + 180.0) % 360.0 - 180.0) - TWIST)
        if past(dq) > 0:
            best = min(range(-150, 151), key=lambda d: (round(past(im.qmul(im.axis(along, d), dq)), 1), abs(d - (prev or 0))))
            dq = im.qmul(im.axis(along, best), dq)
    deg = math.degrees(2 * math.acos(min(1.0, abs(float(dq[3])))))
    return dq, deg, best


def held_parts(clip, hand):
    """{key time: part} for the hand's keys written in a part (the hand holds it: a part built from the palm follows a turned palm)."""
    parts = set(clip.get("parts", {}))
    return {round(k["t"], 4): k["in"] for k in clip.get(hand, []) if full(k) and k.get("in") in parts}


def wrist_fix(hand, rows, times, tw0, most=FIX_MOST, held=None, clip=None):
    """Per key the least palm turn (a rotation vector in the view) that puts the wrist and the forearm twist inside their limits
    under the posed arm (palm_fix), at most FIX_MOST, eased over time (Gaussian 0.08 s, so the hand does not snap). Keys in
    `held` ({time: part}, the hand holding a part) are not turned: the part hangs on the palm there and would move with it.
    Returns (vectors per key, [(time, degrees needed)], [(time, part, mm, degrees) the part would have moved, per held key])."""
    need, vecs, prev, kept = [], [], None, []
    held = held or {}
    for t, row in zip(times, rows):
        dq, deg, turn = palm_fix(row, hand, tw0, prev)
        prev = turn if turn is not None else prev
        need.append((t, deg))
        v = im.qlog(dq) if deg > 0.05 else np.zeros(3)
        v = v * min(1.0, math.radians(most) / max(np.linalg.norm(v), 1e-9))  # (a touch, not a new grip: `most` at most)
        part = held.get(round(t, 4))
        if part and np.linalg.norm(v) > 1e-9:
            q = im.qexp(v)
            H = arm_points(row, SIDE[hand])[2]
            P = np.array(row["ctl"]["parts"][list(clip["parts"]).index(part)]["at"], float)
            kept.append((t, part, 1000 * float(np.linalg.norm(im.qrot(q, P - H) - (P - H))), math.degrees(float(np.linalg.norm(v)))))
            v = np.zeros(3)
        vecs.append(v)
    vecs = np.array(vecs)
    out = np.column_stack([smooth(times, vecs[:, i], 0.08) for i in range(3)])
    for i, t in enumerate(times):
        if round(t, 4) in held:
            out[i] = 0.0  # (the easing does not spill a turn onto a held key either)
    return out, [(t, d) for t, d in need if d > 0.05], kept


def turned_clip(clip, hand, rows, times, turns):
    out = json.loads(json.dumps(clip))
    for k in out[hand]:
        dq = turns.get(round(k["t"], 4))
        if dq is None or not full(k):
            continue
        row = rows[min(range(len(times)), key=lambda i: abs(times[i] - k["t"]))]
        F = frame_turn(row, clip, k.get("in"))
        k["rot"] = [round(float(x), 6) for x in im.unit(im.qmul(im.qinv(F), im.qmul(dq, im.qmul(F, np.array(k["rot"], float)))))]
    return out


# ---- reports

def report(name, rows, hand, tw0, span):
    """Text lines for one candidate posed at 60 fps, over `span` (the hand's first to last keyed time; outside it the hand is
    the game's own hold and its numbers are the game's): the worst of each reading, then each run of frames past a limit."""
    side = SIDE[hand]
    keep = [i for i, r in enumerate(rows) if span[0] - 1e-6 <= im.row_time(r) <= span[1] + 1e-6]
    rolls = im.roll_turns(rows, side)
    rows, rolls = [rows[i] for i in keep], [rolls[i] for i in keep]
    reads = [reading(r, hand, tw0) for r in rows]
    E = [arm_points(r, side)[1] for r in rows]
    T = [im.row_time(r) for r in rows]
    step = [float(np.linalg.norm(E[i] - E[i - 1])) for i in range(1, len(E))]
    speed = max((s / max(T[i + 1] - T[i], 1e-6) for i, s in enumerate(step)), default=0.0)
    flips = [t for t, x in zip(T, rolls) if x is not None and x > im.ROLL_LIMIT]
    big = lambda f: max((f(r) for r in reads), default=0.0)
    lines = [f"{name}: wrist flex {big(lambda r: r['flex']):.0f} ext {big(lambda r: -r['flex']):.0f} radial {big(lambda r: r['radial']):.0f} "
             f"ulnar {big(lambda r: -r['radial']):.0f}; forearm twist {big(lambda r: abs(r['twist'])):.0f}; roll flips {len(flips)} frames; "
             f"elbow above shoulder {1000 * big(lambda r: r['high']):.0f} mm; elbow on the wrong side {sum(r['inward'] for r in reads)} frames; "
             f"elbow fastest {speed:.2f} m/s ({1000 * max(step, default=0):.1f} mm in a frame); arm straight {big(lambda r: r['straight']):.2f}; "
             f"short of reach {1000 * big(lambda r: r['reach']):.0f} mm"]
    limits = (("flex", lambda r: r["flex"], im.LIMITS["flex"]), ("ext", lambda r: -r["flex"], im.LIMITS["ext"]),
              ("radial", lambda r: r["radial"], im.LIMITS["radial"]), ("ulnar", lambda r: -r["radial"], im.LIMITS["ulnar"]),
              ("twist", lambda r: abs(r["twist"]), TWIST))
    run = []
    for i, (t, r) in enumerate(zip(T, reads)):
        bad = any(f(r) > lim for _, f, lim in limits)
        if bad:
            run.append(i)
        if run and (not bad or i == len(T) - 1):
            what = [f"{n} {max(f(reads[j]) for j in run):.0f}" for n, f, lim in limits if any(f(reads[j]) > lim for j in run)]
            lines.append(f"    {T[run[0]]:.2f}-{T[run[-1]]:.2f} s past the limits, at most: " + ", ".join(what))
            run = []
    if flips:
        lines.append("    roll bones turn more than 60 deg in 0.1 s at: " + ", ".join(f"{t:.2f}" for t in flips[:30]) + (" ..." if len(flips) > 30 else ""))
    return lines, reads

def render(clip_file, gear, times, out, hand, video, marks=None, width=480):
    """Runs inspect_trace.py for one clip: frames at `times` (item view + the whole arm), and with `video` an mp4."""
    base = [sys.executable, str(Path(trace.__file__)), str(clip_file), "--gear", str(gear), "--plain", "--width", str(width),
            f"--view={ARM_VIEW.format(hand=hand)}"] + ([f"--mark={marks}"] if marks else [])
    done = subprocess.run(base + ["--times", ",".join(f"{t:g}" for t in times), "--out", str(out)], capture_output=True, text=True,
                          encoding="utf-8", errors="replace", **trace.NO_WINDOW)
    if done.returncode != 0:
        say(f"render of {clip_file} failed:\n{(done.stdout + done.stderr)[-1500:]}")
    if video:
        done = subprocess.run(base + ["--mp4", "--out", str(Path(out) / "video")], capture_output=True, text=True, encoding="utf-8",
                              errors="replace", **trace.NO_WINDOW)
        if done.returncode != 0:
            say(f"video of {clip_file} failed:\n{(done.stdout + done.stderr)[-1500:]}")


def sheets(out, cands, times, width):
    """sheet-view.png (item camera) and sheet-arm.png (whole arm): one column per candidate, one row per time."""
    from PIL import Image, ImageDraw
    for panel, name in ((0, "view"), (1, "arm")):
        cells = {}
        for c in cands:
            for t in times:
                f = out / f"render-{c['id']}" / "frames" / f"t{t:07.3f}.png"
                if f.exists():
                    img = Image.open(f).convert("RGB")
                    h = img.height
                    cells[(c["id"], t)] = img.crop((panel * width, 0, (panel + 1) * width, h))
        if not cells:
            say(f"no frames rendered for sheet-{name}")
            continue
        h = next(iter(cells.values())).height
        head = 28
        sheet = Image.new("RGB", (width * len(cands), head + h * len(times)), (20, 20, 24))
        d = ImageDraw.Draw(sheet)
        for i, c in enumerate(cands):
            d.text((i * width + 8, 8), f"{c['id']}  {c['label']}", fill=(255, 235, 60))
            for j, t in enumerate(times):
                if (c["id"], t) in cells:
                    sheet.paste(cells[(c["id"], t)], (i * width, head + j * h))
                d.text((i * width + 8, head + j * h + 22), f"{c['id']}  t={t:.2f}", fill=(255, 255, 255))
        sheet.save(out / f"sheet-{name}.png")


# ---- commands

def load(motion):
    path = trace.motion_file(motion)
    return path, json.loads(path.read_text(encoding="utf-8"))


def cmd_plan(a):
    path, clip = load(a.motion)
    gear = a.gear or im.gear_of(clip, path.stem)
    out = Path(a.out).resolve() if a.out else im.WORK / "inspect-arm" / path.stem
    work = out / "work"
    work.mkdir(parents=True, exist_ok=True)
    right = a.hand == "grip"
    native, tw0 = native_swivel(clip, a.hand, gear, work)
    say(f"the game's hold: swivel {native:.0f} deg")
    times, SH, posed = scan(clip, a.hand, gear, work, a.workers)
    if not times:
        sys.exit(f"the {a.hand} track has no keys with a place and a turn: nothing to solve")
    reads = [[reading(posed[g][k], a.hand, tw0) for g in range(len(GRID))] for k in range(len(times))]
    table = [[r["score"] for r in row] for row in reads]
    # (The bands keep to their swivel wherever the elbow stays on its own side: the wrist, the twist and the elbow's height weigh
    # little there, so the columns show the whole range to pick from, high elbows included; their readings are in the report.)
    loose = [[r["side"] + 0.1 * (r["score"] - r["side"]) for r in row] for row in reads]
    paths = [("0", "recommended", choose(times, table, native, 30.0, 0.3))]
    paths += [(str(i + 1), f"swivel ~{b}", choose(times, loose, native, float(b), 30.0)) for i, b in enumerate(BANDS)]
    # C: the motion as it is now, to compare against (not a candidate to write)
    now = [im.swivel_of(S, H, k["elbow"], right) if "elbow" in k else float("nan") for (S, H), k in zip(SH, hand_keys(clip, a.hand))]
    cands = [{"id": "C", "label": "current", "swivel": [round(float(p), 2) if p == p else None for p in now], "goals": {}, "clip": clip}]
    for cid, label, phi in paths:
        goals = {round(t, 4): im.swivel_goal(S, H, p, right) for t, (S, H), p in zip(times, SH, phi)}
        cands.append({"id": cid, "label": label, "swivel": [round(float(p), 2) for p in phi],
                      "goals": {f"{t:.4f}": [round(float(x), 5) for x in g] for t, g in goals.items()}, "clip": with_goals(clip, a.hand, goals)})
    # W: the recommended arm with the palm turned back inside the wrist limits where it is past them
    # (Two passes: easing lowers the peaks, so the second adds what the first left past the limits.)
    # (Keys where the hand holds a part are not turned: the part follows the palm there; what it would have moved is reported.)
    held = held_parts(clip, a.hand)
    rec = pose(cands[1]["clip"], times, gear, work / "rec-keys.json")
    vec, need, kept = wrist_fix(a.hand, rec, times, tw0, a.fix_most, held, clip)
    turns = {round(t, 4): im.qexp(v) for t, v in zip(times, vec)}
    wclip = turned_clip(cands[1]["clip"], a.hand, rec, times, turns)
    more, _, _ = wrist_fix(a.hand, pose(wclip, times, gear, work / "fix-keys.json"), times, tw0, a.fix_most, held, clip)
    cap = lambda v: v * min(1.0, math.radians(a.fix_most) / max(np.linalg.norm(v), 1e-9))
    turns = {round(t, 4): im.qexp(np.zeros(3) if round(t, 4) in held else cap(v + m)) for t, v, m in zip(times, vec, more)}
    wclip = turned_clip(cands[1]["clip"], a.hand, rec, times, turns)
    cands.append({"id": "W", "label": "0 + palm into wrist limits", "swivel": cands[1]["swivel"], "goals": cands[1]["goals"],
                  "palmTurns": {f"{t:.4f}": [round(float(x), 7) for x in q] for t, q in turns.items()}, "clip": wclip})
    seconds = clip["gun"][-1]["t"]
    lines = [f"{path.stem} {a.hand} hand: {len(times)} keys, the game's hold swivel {native:.0f} deg; motion sha {sha(path)}", ""]
    for c in cands:
        f = out / f"cand-{c['id']}.json"
        f.write_text(json.dumps(c["clip"], ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        rows = pose(c["clip"], [i / 60 for i in range(int(seconds * 60 + 1e-6) + 1)], gear, work / f"full-{c['id']}.json", frames=True)
        got, _ = report(f"[{c['id']}] {c['label']}", rows, a.hand, tw0, (times[0], times[-1]))
        lines += got + [""]
    need = [(t, d) for t, d in need if round(t, 4) not in held]
    if need:
        far =[(t, d) for t, d in need if d > a.fix_most]
        lines.append("W turns the palm where the recommended arm leaves the wrist or the twist past its limits (degrees needed): "
                     + runs(need))
        if far:
            lines.append(f"  needing more than {a.fix_most:.0f} deg (W turns {a.fix_most:.0f} there and the rest stays past the limits; that is "
                         "the grip itself, for the owner to decide): " + runs(far))
    if kept:
        by = {}
        for t, part, mm, deg in kept:
            by.setdefault(part, []).append((t, mm, deg))
        for part, got in by.items():
            lines.append(f"W leaves the palm unturned where the hand holds {part} (it hangs on the palm and would move with it): "
                         + runs([(t, mm) for t, mm, _ in got]) + " mm of the part, "
                         + f"turns up to {max(d for _, _, d in got):.1f} deg; turning there is a grip change for the owner")
    (out / "report.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    say("\n".join(lines))
    plan = {"motion": path.stem, "file": str(path), "sha": sha(path), "hand": a.hand, "gear": gear, "native": native,
            "times": times, "candidates": [{k: v for k, v in c.items() if k != "clip"} for c in cands]}
    (out / "plan.json").write_text(json.dumps(plan, ensure_ascii=False, indent=1), encoding="utf-8")
    if a.no_render:
        return
    show = [float(t) for t in a.times.split(",")] if a.times else pick_times(times)
    with ThreadPoolExecutor(max_workers=max(1, min(6, a.blender))) as pool:
        list(pool.map(lambda c: render(out / f"cand-{c['id']}.json", gear, show, out / f"render-{c['id']}", a.hand, not a.no_video), cands))
    sheets(out, cands, show, 480)
    for c in cands:
        mp4 = out / f"render-{c['id']}" / "video" / f"cand-{c['id']}.mp4"
        if mp4.exists():
            mp4.replace(out / f"{c['id']}.mp4")
    say(f"-> {out / 'sheet-view.png'}, {out / 'sheet-arm.png'}, <id>.mp4, report.txt, plan.json")


def runs(pairs):
    """[(time, degrees)] as runs of neighbouring keys: "a-b s up to N"."""
    out, cur = [], []
    for t, d in pairs:
        if cur and t - cur[-1][0] > 0.07:
            out.append(cur)
            cur = []
        cur.append((t, d))
    out += [cur] if cur else []
    return ", ".join(f"{c[0][0]:.2f}-{c[-1][0]:.2f} s up to {max(d for _, d in c):.0f}" for c in out)


def pick_times(times):
    """Six times spread over the keyed span, its first and last tenth left out (the hand is coming from or going to the hold,
    mostly out of the picture)."""
    lo, hi = times[0], times[-1]
    return [round(lo + (hi - lo) * (0.1 + 0.8 * i / 5), 3) for i in range(6)]


def sha(path):
    import hashlib
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()[:16]


def cmd_solve(a):
    path, clip = load(a.motion)
    gear = a.gear or im.gear_of(clip, path.stem)
    out = Path(a.out).resolve() if a.out else im.WORK / "inspect-arm" / path.stem / f"solve-{a.seconds:g}"
    work = out / "work"
    work.mkdir(parents=True, exist_ok=True)
    side, right = SIDE[a.hand], a.hand == "grip"
    row = pose(clip, [a.seconds], gear, work / "here.json")[0]
    S, E0, H0 = arm_points(row, side)
    upper, fore = float(np.linalg.norm(E0 - S)), float(np.linalg.norm(H0 - E0))
    H = np.array([float(x) for x in a.at.split(",")]) if a.at else np.array(row["ctl"][a.hand]["at"], float)
    palm = im.unit(np.array([float(x) for x in a.palm.split(",")])) if a.palm else np.array(row["ctl"][a.hand]["rot"], float)
    _, tw0 = native_swivel(clip, a.hand, gear, work)
    # the probe: the hand's track with one view key at this time (the asked wrist and palm)
    probe = json.loads(json.dumps(clip))
    track = [k for k in probe.get(a.hand, []) if abs(k["t"] - a.seconds) > 1e-4]
    if not track:
        track = [{"t": 0.0}, {"t": clip["gun"][-1]["t"]}]

    def at(deg):
        p = json.loads(json.dumps(probe))
        g = im.arm_ik(S, H, upper, fore, deg, right)["goal"]
        key = {"t": round(a.seconds, 4), "in": "view", "pos": [round(float(x), 5) for x in H], "rot": [round(float(x), 6) for x in palm],
               "elbow": [round(float(x), 5) for x in g]}
        p[a.hand] = sorted(track + [key], key=lambda k: k["t"])
        return p

    if a.toward:
        deg = im.swivel_of(S, H, [float(x) for x in a.toward.split(",")], right)
    elif a.swivel is not None:
        deg = a.swivel
    else:
        def score(i_deg):
            i, d = i_deg
            return reading(pose(at(d), [a.seconds], gear, work / f"try-{i:02d}.json")[0], a.hand, tw0)["score"]
        with ThreadPoolExecutor(max_workers=6) as pool:
            scores = list(pool.map(score, enumerate(GRID)))
        deg = float(FINE[int(np.argmin(np.interp(FINE, GRID, scores) + 0.3 * ((FINE - 30.0) / 30.0) ** 2))])
    ik = im.arm_ik(S, H, upper, fore, deg, right)
    clipfile = out / "solved.json"
    solved = at(deg)
    clipfile.write_text(json.dumps(solved, separators=(",", ":")), encoding="utf-8")
    got = pose(solved, [a.seconds], gear, work / "solved.json")[0]
    r = reading(got, a.hand, tw0)
    gS, gE, gH = arm_points(got, side)
    flex, radial = im.bend(ik["fore"], palm, side)
    f3 = lambda v: "[" + ", ".join(f"{x:+.4f}" for x in v) + "]"
    say(f"{path.stem} {a.hand} at {a.seconds:g} s (the view the motion starts in, metres)")
    say(f"  shoulder {f3(S)}  arm {upper:.3f} + {fore:.3f} m")
    say(f"  wrist asked {f3(H)}  palm {f3(palm)}")
    if ik["short"] > 0:
        say(f"  OUT OF REACH by {1000 * ik['short']:.0f} mm: the wrist stops at {f3(ik['wrist'])} (full reach, as the game does)")
    if ik["straight"] > 0.95:
        say(f"  arm {ik['straight']:.2f} of its length: past 0.95 (GUIDE §5.3), bring the hand toward the body")
    say(f"  swivel {deg:.1f} deg (0 down, 90 out, 180 up); elbow goal to write {f3(ik['goal'])}")
    say(f"  elbow {f3(ik['elbow'])}  upper arm along {f3(ik['upper'])}  forearm along {f3(ik['fore'])}  bend plane normal {f3(ik['bend'])}")
    say(f"  wrist bend flex {flex:+.1f} radial {radial:+.1f}" + (f"  PAST LIMITS: {', '.join(im.over_limits(flex, radial))}" if im.over_limits(flex, radial) else ""))
    if abs(r["twist"]) > TWIST:
        say(f"  FOREARM TWIST {r['twist']:+.0f} from the hold: past {TWIST:.0f}")
    dq, d, _ = palm_fix(got, a.hand, tw0)
    if d > 0.05:
        turned = im.unit(im.qmul(dq, palm))
        say(f"  the palm turned {d:.1f} deg puts the wrist and the twist inside their limits (the hand's place kept): --palm {','.join(f'{x:.6f}' for x in turned)}")
    say(f"  game (backend) elbow {f3(gE)} ({1000 * float(np.linalg.norm(gE - ik['elbow'])):.1f} mm from the tool's), wrist "
        f"{f3(gH)} ({1000 * float(np.linalg.norm(gH - ik['wrist'])):.1f} mm), forearm twist {r['twist']:+.0f} from the hold"
        + (", elbow above the shoulder" if r["high"] > 0 else "") + (", elbow on the wrong side of the hand" if r["inward"] else ""))
    if not a.no_render:
        render(clipfile, gear, [a.seconds], out / "render", a.hand, False, marks=",".join(f"{x:.5f}" for x in H), width=960)
        f = out / "render" / "frames" / f"t{a.seconds:07.3f}.png"
        say(f"  picture: {f}" if f.exists() else "  picture: not rendered")


def cmd_write(a):
    path, clip = load(a.motion)
    plan_dir = Path(a.plan).resolve() if a.plan else im.WORK / "inspect-arm" / path.stem
    plan = json.loads((plan_dir / "plan.json").read_text(encoding="utf-8"))
    if plan["sha"] != sha(path):
        sys.exit(f"{path.name} changed since the plan ({plan_dir / 'plan.json'}): run plan again")
    if plan["hand"] != a.hand:
        sys.exit(f"the plan is for the {plan['hand']} hand")
    cand = next((c for c in plan["candidates"] if c["id"] == a.candidate and c["id"] != "C"), None) or sys.exit(f"no candidate {a.candidate} to write in the plan (C is the motion as it is)")
    T = np.array([float(t) for t in cand["goals"]])
    G = np.array(list(cand["goals"].values()))
    goal_at = lambda t: np.array([np.interp(t, T, G[:, i]) for i in range(3)])
    turns = {float(t): np.array(q) for t, q in cand.get("palmTurns", {}).items()}
    sys.path.insert(0, str(Path(__file__).resolve().parent / "layer"))
    L, gtfo, PROJECT = im.motion_table()
    layered = L.layer_files(PROJECT, path.stem)[0].exists()
    base, layer, base_bytes = L.base_of(PROJECT, path.stem, path) if layered else (json.loads(path.read_bytes()), {"entries": []}, path.read_bytes())
    s0 = (L.sha(path.read_bytes()), [L.sha(f.read_bytes()) if f.exists() else None for f in L.layer_files(PROJECT, path.stem)])
    mine = [e for e in layer["entries"] if e.get("hand") == a.hand]
    covered = lambda t: any(L.covers(base, e, t) for e in mine)
    rows = None
    if turns:
        keyed = [k["t"] for k in base[a.hand] if full(k)]
        rows = pose(base, keyed, plan["gear"], im.WORK / "inspect-arm" / path.stem / "work" / "write-base.json")
    skipped, holding, n = [], [], 0
    for k in base[a.hand]:
        if not full(k) or k.get("in") == "hold" or not (T[0] - 1e-4 <= k["t"] <= T[-1] + 1e-4):
            continue
        k["elbow"] = [round(float(x), 5) for x in goal_at(k["t"])]
        n += 1
        dq = turns.get(min(turns, key=lambda t: abs(t - k["t"]))) if turns else None
        if dq is not None and np.linalg.norm(im.qlog(dq)) > 1e-6:
            if covered(k["t"]):
                skipped.append(k["t"])
                continue
            if k.get("in") in base.get("parts", {}):
                holding.append(k["t"])  # (the hand holds a part here: the part follows the palm, so the palm is not turned)
                continue
            row = rows[min(range(len(rows)), key=lambda i: abs(im.row_time(rows[i]) - k["t"]))]
            F = frame_turn(row, base, k.get("in"))
            k["rot"] = [round(float(x), 6) for x in im.unit(im.qmul(im.qinv(F), im.qmul(dq, im.qmul(F, np.array(k["rot"], float)))))]
    for e in mine:
        if "elbow" in e:
            e["elbow"] = None  # (the entry's own elbow gave way to the path: build keeps the base's goals)
    say(f"{path.stem}: candidate {a.candidate} ({cand['label']}) on {n} {a.hand} keys"
        + (f"; palm left alone on {len(skipped)} keys under the owner's grips: {', '.join(f'{t:.3f}' for t in skipped)}" if skipped else "")
        + (f"; palm left alone on {len(holding)} keys where the hand holds a part: {', '.join(f'{t:.3f}' for t in holding)}" if holding else ""))
    new_base = json.dumps(base, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if layered:
        from lay_common import finish, frame_at
        built = finish(path.stem, base, new_base, layer, frame_at(path.stem), s0 if a.write else False, log=say)
    else:
        built = base
        out = im.WORK / "inspect-layer" / path.stem / f"{path.stem}.json"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(new_base)
        say("built", out)
        if a.write:
            if sha(path) != plan["sha"]:
                sys.exit("changed meanwhile: not written")
            path.write_bytes(new_base)
            say("wrote", path)
    # how far the built goals are from the plan's (an entry's transition or a key the build inserted can move them)
    worst = max((float(np.linalg.norm(np.array(k["elbow"]) - goal_at(k["t"]))) for k in built[a.hand]
                 if full(k) and "elbow" in k and T[0] <= k["t"] <= T[-1]), default=0.0)
    say(f"built elbow goals off the plan's by up to {1000 * worst:.1f} mm")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="mode", required=True)
    s = sub.add_parser("solve")
    s.add_argument("motion")
    s.add_argument("seconds", type=float)
    s.add_argument("--at")
    s.add_argument("--palm")
    s.add_argument("--swivel", type=float)
    s.add_argument("--toward")
    s.add_argument("--no-render", action="store_true")
    p = sub.add_parser("plan")
    p.add_argument("motion")
    p.add_argument("--times")
    p.add_argument("--no-render", action="store_true")
    p.add_argument("--no-video", action="store_true")
    p.add_argument("--blender", type=int, default=4, help="Blender processes at once (at most 6)")
    p.add_argument("--workers", type=int, default=6, help="backend processes at once")
    p.add_argument("--fix-most", type=float, default=FIX_MOST, help="degrees W may turn a palm (default 30: a touch; more is a new grip)")
    w = sub.add_parser("write")
    w.add_argument("motion")
    w.add_argument("candidate")
    w.add_argument("--plan")
    w.add_argument("--write", action="store_true")
    for x in (s, p, w):
        x.add_argument("--hand", choices=("off", "grip"), default="off")
        if x is not w:
            x.add_argument("--gear", type=int)
            x.add_argument("--out")
    a = ap.parse_args()
    {"solve": cmd_solve, "plan": cmd_plan, "write": cmd_write}[a.mode](a)


if __name__ == "__main__":
    main()
