"""The off hand's way home after a magazine check lets go of the magazine, for every gun (the owner passed 46 on 11-28):
python Mods/ForgeSkin/tools/edit/mag_leave.py <clip> <out> --gear G [--ramp S] [--taper S]
python Mods/ForgeSkin/tools/edit/mag_leave.py <motion> --gear G [--write]

Run on mag_hold's clip once inspect_arm has written the arm. Given a motion, the Core file under the action table's layer: the
leave set on the built motion goes into the base (refused when a layer entry of the off hand lies in the leave) and is built with
lay_common.finish into artifacts/work/inspect-layer/<motion>/; --write writes Core and saves the layer (Core's hash = builtHash). The leave is the off hand's view keys from the last key on the
magazine (the release) to the game's own hold (the first key after them without a pose). Over it:
- the elbow eased from the arm's own swivel at the release onto the game's arm at the hold, so the arm does not jump when the
  game's hold takes over;
- each palm turned toward its forearm just far enough for the wrist limits, eased in over `ramp` s after the release (no wrench
  the moment the magazine is in; longer when the wrist is far out then, no frame adding more than STEP) and out over the
  last `taper` s onto the game's hold, by time and not by key count, and turned about the palm's middle, so the palm keeps mag_hold's path and only the wrist gives."""
import argparse, json, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import inspect_motion as im  # noqa: E402
import inspect_arm as ia  # noqa: E402

PALM = np.array([-0.05, 0.0, 0.0])  # the palm's middle from the hand bone (the hand's fingers along -x)
LIM, TOTAL = {"flex": 55, "ext": 45, "radial": 12, "ulnar": 26}, 45.0  # a margin under the hard limits; the whole bend too
RAMP, TAPER = 0.15, 0.45  # s: the palm turn eased in after the release (at least), and out onto the game's hold
STEP = 3.0  # deg: the most of the palm turn one frame of its ease in adds
SIG = 2.5  # keys: the turn's smoothing
I = np.array([0, 0, 0, 1.0])


def window(clip):
    """(release time, the leave's view keys, the game's hold time)."""
    off = clip["off"]
    release = max(k["t"] for k in off if k.get("in") not in (None, "view", "hold") and "pos" in k)  # (a "hold" key is on the game's own hold)
    hold = min(k["t"] for k in off if k["t"] > release + 1e-4 and "pos" not in k)
    keys = [k for k in off if release + 1e-4 < k["t"] < hold - 1e-4 and k.get("in") == "view" and "rot" in k]
    return release, keys, hold


def straighten(palm, along):
    """The turn that lays the hand's finger line along the forearm."""
    ahead = im.qrot(palm, [-1.0, 0, 0])
    ax = np.cross(ahead, along)
    s, c = np.linalg.norm(ax), float(np.dot(ahead, along))
    ang = np.arctan2(s, c)
    return np.r_[im.unit(ax) * np.sin(ang / 2), np.cos(ang / 2)] if s > 1e-9 else I


def within(palm, along):
    f, d = im.bend(along, palm, "Left")
    tot = np.degrees(np.arccos(np.clip(np.dot(im.qrot(palm, [-1.0, 0, 0]), along), -1, 1)))
    return f <= LIM["flex"] and -f <= LIM["ext"] and d <= LIM["radial"] and -d <= LIM["ulnar"] and tot <= TOTAL


def leave(clip, gear, work, ramp=RAMP, taper=TAPER, log=print):
    """The clip with its leave's elbow and palms set (in place); returns it."""
    release, keys, hold = window(clip)
    if not keys:
        log(f"mag_leave: no view keys between the release at {release:g} s and the game's hold at {hold:g} s; left as it is")
        return clip
    T = [k["t"] for k in keys]
    sw = []
    for r in ia.pose(clip, [release, hold], gear, work / "ends.json"):
        S, E, H = ia.arm_points(r, "Left")
        sw.append(im.swivel_of(S, H, E, False))
    goals = {}
    for t, r in zip(T, ia.pose(clip, T, gear, work / "own.json")):
        S, E, H = ia.arm_points(r, "Left")
        u = im.smootherstep((t - release) / (hold - release))
        goals[round(t, 4)] = im.swivel_goal(S, H, sw[0] + (sw[1] - sw[0]) * u, False)
    clip = ia.with_goals(clip, "off", goals)
    keys = window(clip)[1]
    need, turns = [], []
    for k, r in zip(keys, ia.pose(clip, T, gear, work / "elbowed.json")):
        S, E, H = ia.arm_points(r, "Left")
        along, P0 = im.unit(H - E), im.unit(k["rot"])
        R = straighten(P0, along)
        need.append(next((u for u in np.linspace(0, 1, 41) if within(im.qmul(im.qpart(I, R, u), P0), along)), 1.0))
        turns.append(R)
    need, x = np.array(need), np.arange(len(keys))
    sm = np.array([max(need[j], np.sum(need * np.exp(-0.5 * ((x - j) / SIG) ** 2)) / np.sum(np.exp(-0.5 * ((x - j) / SIG) ** 2))) for j in x])
    sm = np.array([np.max(sm[max(0, j - 2): j + 3]) for j in x])  # (never under what a key needs, no notch between neighbours)
    last = T[-1]
    # (a wrist far out at the release needs a long ease in: no frame adds more than STEP of the turn)
    early = [s * np.degrees(2 * np.arccos(min(1.0, abs(R[3])))) for k, R, s in zip(keys, turns, sm) if k["t"] < (release + last) / 2]
    ramp = max(ramp, 1.875 * max(early, default=0.0) / (60 * STEP))
    for k, R, s in zip(keys, turns, sm):
        w = im.smootherstep(min(1.0, (k["t"] - release) / ramp)) * im.smootherstep(min(1.0, max(0.0, (last - k["t"]) / taper)))
        if s * w > 1e-4:
            P0 = im.unit(k["rot"])
            P1 = im.unit(im.qmul(im.qpart(I, R, float(s * w)), P0))
            k["rot"] = im.r6(P1)
            k["pos"] = im.r5(np.array(k["pos"], float) + im.qrot(P0, PALM) - im.qrot(P1, PALM))
    log(f"mag_leave: release {release:g} s, game's hold {hold:g} s, {len(keys)} keys; elbow {sw[0]:.0f} -> {sw[1]:.0f} deg; "
        f"palm turn needed up to {need.max():.2f}, eased in over {ramp:.2f} s")
    return clip


def layered(m, gear, write, ramp=RAMP, taper=TAPER):
    """The motion's leave set through the layer protocol (see the module's text)."""
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "layer"))
    from lay_common import L, PROJECT, finish, frame_at, motion_file, seen
    s0 = seen(m)
    base, layer, _ = L.base_of(PROJECT, m, motion_file(m))
    built = json.loads(motion_file(m).read_bytes())
    release, _, hold = window(built)
    inside = [e["time"] for e in layer["entries"] if e.get("hand") == "off" and release + 1e-4 < e["time"] < hold - 1e-4]
    if inside:
        sys.exit(f"mag_leave: {m}: the layer has off-hand entries in the leave ({inside}); not changed")
    done = leave(built, gear, im.WORK / "mag-leave" / m, ramp, taper)
    base["off"] = [k for k in base["off"] if not release + 1e-4 < k["t"] < hold - 1e-4] + window(done)[1]
    base["off"].sort(key=lambda k: k["t"])
    data = json.dumps(base, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    finish(m, base, data, layer, frame_at(m), s0 if write else False)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("clip", help="a clip file, or a motion's name")
    p.add_argument("out", nargs="?")
    p.add_argument("--gear", type=int, required=True)
    p.add_argument("--ramp", type=float, default=RAMP)
    p.add_argument("--taper", type=float, default=TAPER)
    p.add_argument("--write", action="store_true")
    a = p.parse_args()
    if not a.clip.endswith(".json"):
        return layered(a.clip, a.gear, a.write, a.ramp, a.taper)
    out = Path(a.out)
    clip = leave(json.loads(Path(a.clip).read_text(encoding="utf-8")), a.gear, out.parent / (out.stem + "-work"), a.ramp, a.taper)
    out.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
    print("->", out)


if __name__ == "__main__":
    main()
