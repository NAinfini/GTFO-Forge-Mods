"""The off hand on a gun that a look or a toss carries out of its reach (GUIDE.md, "Two hands and the gun"). Each command reads
a clip, poses it at 60 fps with ForgeSkin.Backend, changes only the hand tracks (or, for `scale`, the gun's swing) and writes the
result to --out (a folder in artifacts; never the Core inspect folder: copy a clip in by hand once the picture is right).

    look_hands.py slide    <clip> --out DIR [--gear N] [--dir 0,0,-1]   the left hand slides along the gun to a hold nearer the body
    look_hands.py drop     <clip> --out DIR [--gear N]                  the left hand lets go, rests out of the picture, comes back
    look_hands.py bindtoss <clip> --out DIR [--gear N]                  a toss: the left hand stays bound to the gun, free only in the air
    look_hands.py scale    <clip> --out DIR [--gear N] [--grip-only]    scale the swing down where an arm would pass REACH of its length

`slide` and `drop` act only where the left arm pinned on the game's hold would pass --reach of its length; a clip whose arm
stays within it is reported and not rewritten. --dir is the slide direction in the gun's frame (back along the gun, -z; on a spear
along the shaft, 0,-1,0)."""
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

TIPS = ("Index3", "Middle3", "Ring3", "Pinky3", "Thumb3")


def _hold_axes(row):
    """The off hand's hold axes (columns) in the view at a row."""
    return np.column_stack([im.qrot(im._q(row["ctl"]["off"]["rot"]), e) for e in np.eye(3)])


def _load(a):
    path = Path(a.clip)
    clip = json.loads(path.read_text(encoding="utf-8"))
    gear = a.gear or im.gear_of(clip, path.stem) or sys.exit("which gun? give --gear")
    out = Path(a.out)
    return path.stem, clip, gear, out


def _save(out, stem, clip, indent=None):
    dest = out / f"{stem}.json"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(clip, ensure_ascii=False, indent=indent, separators=None if indent else (",", ":")), encoding="utf-8")
    print("wrote", dest)


def _stretch(rows, L):
    """Worst shoulder-to-hand-target over arm length, and the hand bone's worst miss of its target (mm: the arm cannot reach)."""
    miss = max(float(np.linalg.norm(im._v(r["ctl"]["off"]["at"]) - im._bone_at(r["bones"]["LeftHand"]))) for r in rows)
    far = max(float(np.linalg.norm(im._v(r["ctl"]["off"]["at"]) - im._bone_at(r["bones"]["LeftUpperArm"]))) / L for r in rows)
    return round(far, 3), round(miss * 1000, 1)


def _mesh_boxes(readback):
    """Each mesh's axis-aligned box in the gun's frame (lo, hi) from a gun read back, flat meshes left out."""
    out = []
    for m in json.loads(Path(readback).read_text(encoding="utf-8"))["meshes"]:
        M = np.array(m["toGun"], float).reshape(3, 4)
        lo, hi = np.array(m["lo"]), np.array(m["hi"])
        if np.all(hi - lo > 0.004):
            c = np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]) @ M[:, :3].T + M[:, 3]
            out.append((c.min(0), c.max(0)))
    return out


def _tip_gap(rows, boxes, idx):
    """Worst distance (mm) of a fingertip to the nearest mesh box of the gun over the rows `idx`."""
    worst = 0.0
    for i in idx:
        for n in TIPS:
            p = im.in_gun(rows[i], im._bone_at(rows[i]["bones"]["Left" + n]))
            worst = max(worst, min(float(np.linalg.norm(np.maximum(0, np.maximum(lo - p, p - hi)))) for lo, hi in boxes))
    return worst * 1000


def _eased(x, a0, t_in, t_out, b1):
    """0 before a0, 1 between t_in and t_out, 0 after b1, smootherstep between."""
    return im.ramp(x, a0, t_in) if x < t_in else 1.0 if x <= t_out else 1.0 - im.ramp(x, t_out, b1)


def slide(clip, gear, out, reach=0.94, margin=0.01, ramp=0.4, lead=0.05, direction=(0, 0, -1)):
    """Both hands pinned on the game's hold; where the left arm would pass `reach` of its length the hand slides along `direction`
    (gun frame, the same grip, only translated) before the swing opens out, and back as the gun returns. Returns (report, clip)."""
    d = np.array(direction, float)
    T = clip["gun"][-1]["t"]
    base = im.bare_clip(clip)
    rows, readback = im.pose_clip(base, out / "bare" / "slide.json", gear)
    L, t = im.arm_length(rows[0], "Left"), [im.row_time(r) for r in rows]
    hold = im.in_gun(rows[0], im._v(rows[0]["ctl"]["off"]["at"]))  # the game's hold on the gun (the target is pulled in past reach)
    need = []
    for r in rows:
        R, a = im.gun_frame(r)
        S, O, s = im._bone_at(r["bones"]["LeftUpperArm"]), a + R @ hold, 0.0
        while s < 0.4 and float(np.linalg.norm(O + R @ d * s - S)) / L > reach:
            s += 0.0025
        need.append(s)
    on = [i for i, x in enumerate(need) if x > 0]
    if not on:
        return "the pinned left arm is already within reach", None
    S = max(need) + margin
    t_in, t_out = max(ramp / 2, t[on[0]] - lead), min(T - ramp / 2, t[on[-1]] + lead)
    a0, b1 = max(0.0, t_in - ramp), min(T, t_out + ramp)
    local = _hold_axes(rows[0]).T @ im.gun_frame(rows[0])[0] @ d  # one metre along d, in the hold-relative hand key's axes
    stamps = sorted({0.0, T, *(round(a0 + (t_in - a0) * k / 24, 5) for k in range(25)), *(round(t_out + (b1 - t_out) * k / 24, 5) for k in range(25))})
    off = []
    for x in stamps:
        w = _eased(x, a0, t_in, t_out, b1)
        off.append({"t": x} if w == 0 else {"t": x, "in": "hold", "pos": [round(float(v), 6) for v in local * S * w], "rot": [0, 0, 0, 1]})
    after = json.loads(json.dumps(base))
    after["off"] = off
    rows2, _ = im.pose_clip(after, out / "after" / "slide.json", gear)
    held = [i for i, x in enumerate(t) if t_in <= x <= t_out]
    moved = max(float(np.linalg.norm(im.in_gun(rows2[i], im._v(rows2[i]["ctl"]["off"]["at"])) - hold)) for i in held) if held else 0
    boxes = _mesh_boxes(readback)
    orig, _ = im.pose_clip(clip, out / "orig" / "slide.json", gear)
    return dict(slide_cm=round(S * 100, 1), ramp=(round(a0, 2), round(t_in, 2), round(t_out, 2), round(b1, 2)),
                stretch_orig=_stretch(orig, L), stretch_pinned=_stretch(rows, L), stretch_after=_stretch(rows2, L),
                held_mm=round(moved * 1000, 1), tip_gap_hold_mm=round(_tip_gap(rows2, boxes, [0]), 1),
                tip_gap_slid_mm=round(_tip_gap(rows2, boxes, held[::6]), 1)), after


def _slerp(a, b, w):
    th = math.acos(float(np.clip(np.dot(a, b), -1, 1)))
    return a if th < 1e-6 else (math.sin((1 - w) * th) * a + math.sin(w * th) * b) / math.sin(th)


def _on_screen(row, names, aspect=16 / 9):
    """The nearest-to-centre of the named bones as max(|x|, |y|) on screen (-1..1 is in the picture); None if all are behind the eye."""
    tan, best = row["viewTanHalf"], None
    for n in names:
        p = im._bone_at(row["bones"][n])
        if p[2] > 0.01:
            v = max(abs(p[0] / (p[2] * tan * aspect)), abs(p[1] / (p[2] * tan)))
            best = v if best is None else min(best, v)
    return best


def drop(clip, gear, out, reach=0.94, lead=0.05, ramp=0.45, rest=(0.04, -0.40, 0.24), elbow=(-0.12, -0.20, 0.02), away=0.10):
    """For a short gun: where the left arm cannot stay on the gun it lets go before the swing opens out, lowers to `rest` (from the
    left shoulder, in the view: down, a little forward, out of the picture; `elbow` the elbow goal there), waits still, and comes
    back onto the game's hold before the gun returns. The hand keys stay hold-relative, baked at 60 fps so the rest is fixed in
    the view while the hold moves with the gun. `away` m: how far the hand clears the gun sideways on the way. Returns (report, clip)."""
    T = clip["gun"][-1]["t"]
    base = im.bare_clip(clip)
    rows, _ = im.pose_clip(base, out / "bare" / "drop.json", gear)
    L, t = im.arm_length(rows[0], "Left"), np.array([im.row_time(r) for r in rows])
    r0 = rows[0]
    hold = im.in_gun(r0, im._v(r0["ctl"]["off"]["at"]))
    C = im.gun_frame(r0)[0].T @ _hold_axes(r0)  # the hold's axes in the gun's
    far = [i for i, r in enumerate(rows)
           if np.linalg.norm(im.gun_frame(r)[1] + im.gun_frame(r)[0] @ hold - im._bone_at(r["bones"]["LeftUpperArm"])) / L > reach]
    if not far:
        return "the pinned left arm is within reach", None
    t_in, t_out = t[far[0]] - lead, t[far[-1]] + lead
    a0 = max(0.16, t_in - ramp)
    t_out = min(t_out, T - 0.16 - ramp)  # back on the hold before the motion's own hand-over at the end
    b1 = t_out + ramp
    shoulder = np.mean([im._bone_at(r["bones"]["LeftUpperArm"]) for r in rows if t_in <= im.row_time(r) <= t_out], axis=0)
    rest_p = shoulder + np.array(rest)
    # The hand keeps its turn against the arm: its hold turn (frozen once let go, eased back to the live one on the way back),
    # carried by the turn that takes the shoulder-to-hold direction to the shoulder-to-hand one.
    q_let = im.m2q(im.gun_frame(rows[int(np.argmin(np.abs(t - t_in)))])[0] @ C)
    off, true = [{"t": 0.0}], 0.0
    for i, r in enumerate(rows):
        x = t[i]
        if not a0 <= x <= b1:
            continue
        w = _eased(x, a0, t_in, t_out, b1)
        R, a = im.gun_frame(r)
        O, Ax = a + R @ hold, R @ C
        P = O + (rest_p - O) * w ** 1.6 + R @ np.array([-away, 0, 0]) * math.sin(math.pi * w ** 0.8)  # off the gun's left side first, then down
        S = im._bone_at(r["bones"]["LeftUpperArm"])
        true = max(true, float(np.linalg.norm(P - S)) / L)
        qh = im.m2q(Ax)
        if x >= t_in:
            qh = _slerp(q_let, qh if np.dot(q_let, qh) >= 0 else -qh, 0.0 if x <= t_out else im.ramp(x, t_out, b1))
        u, v = (O - S) / np.linalg.norm(O - S), (P - S) / np.linalg.norm(P - S)
        ax = np.cross(u, v)
        s = float(np.linalg.norm(ax))
        half = math.atan2(s, float(u @ v)) / 2
        swing = np.array([0, 0, 0, 1.0]) if s < 1e-9 else np.append(ax / s * math.sin(half), math.cos(half))
        Q = np.column_stack([im.qrot(im.qmul(swing, qh), e) for e in np.eye(3)])
        key = {"t": round(float(x), 6)}
        if w > 1e-6:
            game = im._v(r["ctl"]["off"]["elbow"])  # the game's elbow goal for the hold (a hold key's elbow is added to it, view axes)
            E = game + (shoulder + np.array(elbow) - game) * w
            key.update({"in": "hold", "pos": im.r6(Ax.T @ (P - O)), "rot": [round(float(c), 9) for c in im.m2q(Ax.T @ Q)],
                        "elbow": im.r6(E - game),
                        # the fingers open off the gun first (they wrap round it), and close on it last
                        "fingers": {**{f: [0.1, 0.1, 0.1] for f in ("thumb", "index", "middle", "ring", "little")}, "weight": round(min(1.0, 2.5 * w ** 0.4), 4)}})
        off.append(key)
    if off[-1]["t"] < T:
        off.append({"t": T})
    after = json.loads(json.dumps(base))
    after["off"] = off
    rows2, _ = im.pose_clip(after, out / "after" / "drop.json", gear)
    plateau = [r for r in rows2 if t_in <= im.row_time(r) <= t_out]
    seen = min((_on_screen(r, ("LeftHand", "LeftIndex3", "LeftMiddle3", "LeftPinky3", "LeftThumb3", "LeftLowerArm")) or 9) for r in plateau)
    still = max(float(np.linalg.norm(im._bone_at(plateau[i]["bones"]["LeftHand"]) - im._bone_at(plateau[i - 1]["bones"]["LeftHand"]))) * 60
                for i in range(1, len(plateau)))
    return dict(release=(round(a0, 2), round(float(t_in), 2)), back=(round(float(t_out), 2), round(b1, 2)), stretch=round(true, 3),
                nearest_on_screen=round(seen, 2), rest_speed_mps=round(still, 3)), after


def bindtoss(clip, gear, out, flight=0.003, land=0.3, coast=0.1, calm=0.5):
    """A toss: the off hand stays on the gun where the game holds it and lets go only while the gun is in the air. The flight is
    the stretch round the grip hand's farthest point from the gun where it is more than `flight` m from its hold (gun frame). The
    off track becomes the game's hold until the throw, the same pose written in the view one 60th later (nothing jumps where the
    frame changes), a coast and one blend in the view to where the hold will be `land` s after the catch, then the hold to the end."""
    step, T = 1 / 60, clip["gun"][-1]["t"]
    hold_key = {"in": "hold", "pos": [0.0, 0.0, 0.0], "rot": [0.0, 0.0, 0.0, 1.0]}
    rows, _ = im.pose_clip(clip, out / "bind" / "toss.json", gear)
    t = np.array([im.row_time(r) for r in rows])
    P = np.array([im.in_gun(r, im._bone_at(r["bones"]["RightHand"])) for r in rows])
    d = np.linalg.norm(P - P[0], axis=1)
    off_gun = d > flight
    clip = json.loads(json.dumps(clip))
    if not off_gun.any():
        clip["off"] = [{"t": 0.0}, {"t": T}]
        return "the grip hand never leaves the gun; the off hand is bare", clip
    a = b = int(np.argmax(d))  # the stretch round the farthest point: the throw (a regrip elsewhere is not one)
    while a > 0 and off_gun[a - 1]:
        a -= 1
    while b < len(off_gun) - 1 and off_gun[b + 1]:
        b += 1
    ts, tc = float(t[max(a - 1, 0)]), float(t[min(b + 1, len(t) - 1)])
    home = min(tc + land, T - 0.1)
    clip["off"] = [{"t": 0.0}, {"t": round(ts, 6), **hold_key}]
    held, _ = im.pose_clip(clip | {"off": [{"t": 0.0}, {"t": T}]}, out / "bind" / "held.json", gear)
    # The off hand lets go at the last moment before the grip hand lets go that its hold moved slower than `calm` m/s (else it
    # would have to stop dead in the air from the swing's speed).
    tt = np.array([im.row_time(r) for r in held])
    H = np.array([im._v(r["ctl"]["off"]["at"]) for r in held])
    sp = np.r_[0.0, np.linalg.norm(np.diff(H, axis=0), axis=1) / step]
    slow = [x for x, v in zip(tt, sp) if x <= ts and v < calm]
    if slow and slow[-1] < ts:
        ts = float(slow[-1])
        clip["off"][1]["t"] = round(ts, 6)

    def view_key(at):
        w = held[int(np.argmin(abs(tt - at)))]["ctl"]["off"]
        return {"pos": im.r6(w["at"]), "rot": im.r6(w["rot"]), "elbow": im.r6(w["elbow"])}

    # The hand does not stop dead where it lets go: it coasts on along its last velocity and eases to a stop (at most `coast` m).
    k0 = view_key(ts)
    p0, p1 = np.array(view_key(ts - step)["pos"]), np.array(k0["pos"])
    v = (p1 - p0) / step
    speed = float(np.linalg.norm(v))
    tau = min(0.2, 2 * coast / speed) if speed > 1e-6 else 0.0
    glide = [{"t": round(ts + step + k * step, 6), **k0, "pos": im.r6(p1 + v * (k * step - (k * step) ** 2 / (2 * tau)))}
             for k in range(1, int(tau / step) + 1)]
    clip["off"] += [{"t": round(ts + step, 6), **k0}] + glide + [{"t": round(home - step, 6), **view_key(home)},
                                                                   {"t": round(home, 6), **hold_key}, {"t": T}]
    return (f"off hand lets go at {ts:.2f} s (speed there {sp[int(np.argmin(abs(tt - ts)))]:.2f} m/s), the grip hand catches at "
            f"{tc:.2f} s, the off hand is back on the hold at {home:.2f} s"), clip


def scale(clip, gear, out, reach=0.93, grip_only=False):
    """Both hands stay on the game's hold (bare tracks); where the look carries the gun past what an arm reaches with a bend left
    (shoulder to target over `reach` of the arm), the gun keys' offsets from the game's hold (position and turn) are scaled by a
    smooth s(t) <= 1, only as much and as long as needed. Returns (report, clip): per hand the worst offset from its hold on the
    gun (mm, deg) and the worst arm stretch, before and after, and the smallest share of the swing kept."""
    from scipy.ndimage import gaussian_filter1d, minimum_filter1d
    sides = (("Left", "off"), ("Right", "grip"))
    sides = tuple(s for s in sides if not (grip_only and s[1] == "off"))
    path = out / "scale" / "scale.json"

    def report(rows):
        res = {}
        for side, n in sides:
            P = np.array([im.in_gun(r, im._bone_at(r["bones"][side + "Hand"])) for r in rows])
            Q = [im.qmul(im.qinv(im._q(r["gun"]["rot"])), im.m2q(im._bone_axes(r["bones"][side + "Hand"]))) for r in rows]
            ang = max(np.degrees(2 * np.arccos(min(1.0, abs(float(np.dot(Q[-1], q)))))) for q in Q)
            L = im.arm_length(rows[0], side)
            st = max(float(np.linalg.norm(im._bone_at(r["bones"][side + "Hand"]) - im._bone_at(r["bones"][side + "UpperArm"]))) / L for r in rows)
            res[n] = (round(float(np.linalg.norm(P - P[-1], axis=1).max() * 1000), 1), round(float(ang), 1), round(st, 3))
        return res

    def share(rows):
        s = np.ones(len(rows))
        for side, n in sides:
            L = im.arm_length(rows[0], side)
            for i, r in enumerate(rows):
                beyond = float(r["reach"][0 if n == "grip" else 1])  # how far the IK pulled the target in (it is past the arm)
                dist = float(np.linalg.norm(im._v(r["ctl"][n]["at"]) - im._bone_at(r["bones"][side + "UpperArm"]))) + beyond
                if dist > reach * L:
                    s[i] = min(s[i], ((reach * L) / dist) ** 1.5)
        return s

    clip = json.loads(json.dumps(clip))
    before = report(im.pose_clip(clip, path, gear)[0])
    for _, n in sides:
        if clip.get(n):
            clip[n] = [{"t": 0.0}, {"t": clip["gun"][-1]["t"]}]
    base = [(k.get("pos"), k.get("rot")) for k in clip["gun"]]
    kt = np.array([k["t"] for k in clip["gun"]])
    kept = np.ones(len(kt))
    rows = im.pose_clip(clip, path, gear)[0]
    for _ in range(24):
        s = share(rows)
        if s.min() > 0.995:
            break
        t = np.array([im.row_time(r) for r in rows])
        fps = 1 / np.median(np.diff(t))
        s = gaussian_filter1d(minimum_filter1d(s, max(3, int(0.3 * fps)) | 1), 0.08 * fps)
        kept = kept * np.interp(kt, t, np.minimum(s, 1.0))
        for k, (p, q), f in zip(clip["gun"], base, kept):
            if p is not None:
                k["pos"] = [round(float(x) * f, 6) for x in p]
            if q is not None:
                k["rot"] = im.r6(im.qpart(np.array([0, 0, 0, 1.0]), np.array(q, float), f))
        rows = im.pose_clip(clip, path, gear)[0]
    return dict(before=before, after=report(rows), swing_kept=round(float(kept.min()), 3)), clip


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="mode", required=True)
    for name in ("slide", "drop", "bindtoss", "scale"):
        p = sub.add_parser(name)
        p.add_argument("clip")
        p.add_argument("--out", required=True, help="a folder under artifacts; the result is written as <out>/<clip name>.json")
        p.add_argument("--gear", type=int)
        if name in ("slide", "drop"):
            p.add_argument("--reach", type=float, default=0.94, help="share of the arm's length the pinned arm may use")
        if name == "slide":
            p.add_argument("--dir", default="0,0,-1", help="slide direction in the gun's frame")
        if name == "scale":
            p.add_argument("--reach", type=float, default=0.93)
            p.add_argument("--grip-only", action="store_true", help="knife and tool looks: the off hand is not on the item")
    a = ap.parse_args(argv)
    stem, clip, gear, out = _load(a)
    if a.mode == "slide":
        report, new = slide(clip, gear, out, a.reach, direction=[float(x) for x in a.dir.split(",")])
    elif a.mode == "drop":
        report, new = drop(clip, gear, out, a.reach)
    elif a.mode == "bindtoss":
        report, new = bindtoss(clip, gear, out)
    else:
        report, new = scale(clip, gear, out, a.reach, a.grip_only)
    print(f"{stem}: {report}")
    if new is not None:
        _save(out, stem, new)


if __name__ == "__main__":
    main()
