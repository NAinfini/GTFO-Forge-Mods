"""Takes one hand's fingers out of the gun over a time window of any Core inspect clip, from the renderer's own measure: each round
renders the window offline (inspect_trace, the real meshes), reads how deep each finger segment lies in which part (clipping.txt),
and moves that hand's keys in the window. A finger hit at its middle or tip, and the thumb anywhere, first opens (its curl and
the thumb's opposition ease off); a hit at a knuckle, or on a finger already open, moves the hand off the part it is in: away from that part's long axis (its box
in the gun's frame, for keys held in the gun's frame) or, for keys in another frame, along the back of the hand. The amounts are
spread over neighbouring times (a running maximum then a Gaussian of --sigma s) and fade to nothing at the window's ends, so
nothing snaps; each round adds to the last until the window is under --tolerance or --rounds are spent. A part only measured by its
bounding box (a mesh that could not be drawn) is not acted on and is counted. Not for clips under the owner's layer: those change
through the layer protocol. Check the result with checks/snaps.py and on large frames (inspect_trace --red).
usage: python clear_fingers.py <clip.json> --gear N --from T0 --to T1 [--hand off|grip] [--out clip.json] [--write]
       (without --out or --write the result goes to artifacts/work/clear-fingers/<clip>.json; --write replaces the clip)"""
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402

WORK = TOOLS.parents[2] / "artifacts" / "work" / "clear-fingers"
FINGERS = ("thumb", "index", "middle", "ring", "little")
LINE = re.compile(r"t=([\d.]+)\s+(\w+) (\w+) (\d)\s+in (.+?)\s+([\d.]+) mm")
PALM = np.array([-0.05, 0.0, 0.0])  # the palm's middle from the hand bone (inspect_motion's palm frame: fingers along -x, palm -y)


def gun_boxes(rows, gunfile):
    """(mesh name, the 8 corners of its box) for every mesh of the gun read back (im.pose_clip's rows and gun file), in the frame
    of keys held "in": "gun" (the grip point and the gun's axes), from the first row."""
    r0 = rows[0]
    q_inv, at = im.qinv(im._q(r0["gun"]["rot"])), im._v(r0["ctl"]["gun"]["at"])
    out = []
    for item, m in zip(r0["items"], json.loads(Path(gunfile).read_text(encoding="utf-8"))["meshes"]):
        lo, hi = np.array(m["lo"]), np.array(m["hi"])
        if np.any(hi - lo < 0.004):
            continue
        M = np.array(item, float).reshape(4, 4) if len(item) == 16 else np.vstack([np.array(item, float).reshape(3, 4), [0, 0, 0, 1]])
        c = np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])])
        out.append((m.get("mesh") or "", np.array([im.qrot(q_inv, (M @ np.r_[p, 1.0])[:3] - at) for p in c])))
    return out


def hits(folder, hand, t0, t1):
    """{time: [(finger, joint, part, metres)]} in the window, and how many hits were on bounding boxes only."""
    out, boxed = {}, 0
    for line in (folder / "clipping.txt").read_text(encoding="utf-8").splitlines():
        m = LINE.match(line.strip())
        if not m or m.group(2) != hand or not t0 <= float(m.group(1)) <= t1:
            continue
        if "(bounding box)" in m.group(5):
            boxed += 1
            continue
        out.setdefault(round(float(m.group(1)), 3), []).append((m.group(3), int(m.group(4)), m.group(5).strip(), float(m.group(6)) / 1000))
    return out, boxed


def spread(values, times, sigma):
    """A running maximum over +-sigma, then a Gaussian of sigma: the peak is kept and its neighbours ease into it."""
    if sigma <= 0:
        return values
    held = np.array([values[np.abs(times - t) <= sigma].max() for t in times])
    w = np.exp(-0.5 * ((times[:, None] - times[None, :]) / sigma) ** 2)
    return np.maximum(values, (w @ held) / w.sum(1))


def smooth(vectors, times, sigma):
    w = np.exp(-0.5 * ((times[:, None] - times[None, :]) / sigma) ** 2) if sigma > 0 else np.eye(len(times))
    return (w @ vectors) / w.sum(1)[:, None]


def away(box, at):
    """Unit direction from the part's box out to `at` (gun frame), across the box's longest side (never along a barrel)."""
    lo, hi = box
    d = at - (lo + hi) / 2
    d[int(np.argmax(hi - lo))] = 0.0
    n = np.linalg.norm(d)
    return d / n if n > 1e-6 else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("clip")
    ap.add_argument("--gear", type=int, required=True)
    ap.add_argument("--from", dest="t0", type=float, required=True)
    ap.add_argument("--to", dest="t1", type=float, required=True)
    ap.add_argument("--hand", default="off", choices=("off", "grip"))
    ap.add_argument("--step", type=float, default=1 / 30, help="s between measured frames")
    ap.add_argument("--sigma", type=float, default=0.06, help="s the moves spread over")
    ap.add_argument("--fade", type=float, default=0.1, help="s the moves fade in and out at the window's ends")
    ap.add_argument("--tolerance", type=float, default=0.004, help="m a segment may lie in a part (the renderer lists from 3 mm)")
    ap.add_argument("--margin", type=float, default=0.003, help="m added to every measured depth")
    ap.add_argument("--max-move", type=float, default=0.04, help="m the hand moves off at most")
    ap.add_argument("--open-per-m", type=float, default=60.0, help="share of a finger's curl let go per metre of its depth")
    ap.add_argument("--rounds", type=int, default=5)
    ap.add_argument("--width", type=int, default=480, help="render width of the measuring frames")
    ap.add_argument("--out")
    ap.add_argument("--write", action="store_true")
    a = ap.parse_args()

    src = Path(a.clip).resolve()
    clip = json.loads(src.read_text(encoding="utf-8"))
    keys = [k for k in clip.get(a.hand, []) if a.t0 <= k["t"] <= a.t1 and "pos" in k]
    if not keys:
        sys.exit(f"no {a.hand} keys with a position between {a.t0} and {a.t1} s")
    original = {id(k): (np.array(k["pos"], float), np.array(k["rot"], float) if "rot" in k else None,
                        json.loads(json.dumps(k.get("fingers")))) for k in keys}
    in_gun = all(k.get("in") == "gun" for k in keys)
    if not in_gun:
        print("keys not all in the gun's frame: the hand moves along the back of the hand, not away from the part")
    work = WORK / src.stem
    work.mkdir(parents=True, exist_ok=True)
    rows, gunfile = im.pose_clip(clip, work / "posed.json", a.gear)
    boxes = {}
    for name, g in gun_boxes(rows, gunfile):
        boxes.setdefault(name, []).append((g.min(0), g.max(0)))
    times = np.arange(a.t0, a.t1 + 1e-9, a.step)
    fade = np.array([im.smoothstep(max(0.0, min(1.0, (t - a.t0) / a.fade, (a.t1 - t) / a.fade))) if a.fade > 0 else 1.0 for t in times])
    move = np.zeros((len(times), 3))
    opened = {f: np.zeros(len(times)) for f in FINGERS}
    key_t = np.array([k["t"] for k in keys])

    def palm_at(t):
        k = keys[int(np.argmin(np.abs(key_t - t)))]
        pos, rot, _ = original[id(k)]
        return pos + (im.qrot(rot, PALM) if rot is not None else 0), rot

    trial = work / src.name  # inspect_trace names the motion after the file
    for rnd in range(a.rounds + 1):
        trial.write_text(json.dumps(clip, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        folder = work / f"r{rnd}"
        run = subprocess.run([sys.executable, str(TOOLS / "inspect_trace.py"), str(trial), "--gear", str(a.gear), "--from", f"{a.t0:.4f}",
                              "--to", f"{a.t1:.4f}", "--step", f"{a.step:.4f}", "--plain", "--width", str(a.width), "--out", str(folder)],
                             capture_output=True, text=True, encoding="utf-8", errors="replace")
        if not (folder / "clipping.txt").exists():
            sys.exit(f"inspect_trace failed:\n{run.stdout[-2000:]}\n{run.stderr[-2000:]}")
        found, boxed = hits(folder, a.hand, a.t0 - 1e-6, a.t1 + 1e-6)
        deep = {t: [h for h in hs if h[3] > a.tolerance] for t, hs in found.items()}
        deep = {t: hs for t, hs in deep.items() if hs}
        worst = max((h[3] for hs in deep.values() for h in hs), default=0.0)
        print(f"round {rnd}: {sum(map(len, deep.values()))} {a.hand} segments deeper than {a.tolerance * 1000:.0f} mm at {len(deep)} times,"
              f" deepest {worst * 1000:.1f} mm; hand moved up to {np.linalg.norm(move, axis=1).max() * 1000:.0f} mm, fingers opened up to"
              f" {max(o.max() for o in opened.values()):.2f}" + (f" ({boxed} hits on bounding boxes only, not acted on)" if boxed else ""))
        if deep:
            print("  at " + ", ".join(f"{t:.2f}" for t in sorted(deep)))
        if not deep or rnd == a.rounds:
            break
        need = np.zeros((len(times), 3))
        need_open = {f: np.zeros(len(times)) for f in FINGERS}
        for t, hs in deep.items():
            i = int(np.argmin(np.abs(times - t)))
            at, rot = palm_at(t)
            depth, way = 0.0, np.zeros(3)
            for finger, joint, part, d in hs:
                if (joint > 1 or finger == "thumb") and opened[finger][i] < 0.95:  # the thumb opens out of its wrap first
                    need_open[finger][i] = max(need_open[finger][i], (d + a.margin) * a.open_per_m)
                    continue
                u = None
                if in_gun and part in boxes:
                    u = min((away(b, at + move[i]) for b in boxes[part]), key=lambda v: 0 if v is None else 1, default=None)
                if u is None:
                    u = im.qrot(rot, [0.0, 1.0, 0.0]) if rot is not None else np.array([0.0, 1.0, 0.0])
                way += u * d
                depth = max(depth, d + a.margin)
            if depth > 0:
                need[i] = way / np.linalg.norm(way) * depth
        size = spread(np.linalg.norm(need, axis=1), times, a.sigma)
        heading = smooth(need, times, a.sigma)
        norms = np.linalg.norm(heading, axis=1)
        step = np.where(norms[:, None] > 1e-9, heading / np.maximum(norms, 1e-9)[:, None], 0.0) * (size * fade)[:, None]
        move = move + step
        size_now = np.linalg.norm(move, axis=1)
        over = size_now > a.max_move
        if over.any():
            move[over] *= (a.max_move / size_now[over])[:, None]
            print(f"  the move reached --max-move {a.max_move * 1000:.0f} mm at {times[over].round(3).tolist()} s")
        for f in FINGERS:
            opened[f] = np.minimum(opened[f] + spread(need_open[f], times, a.sigma) * fade, 1.0)
        for k in keys:
            pos, rot, fingers = original[id(k)]
            shift = np.array([np.interp(k["t"], times, move[:, j]) for j in range(3)])
            if in_gun:
                k["pos"] = im.r6(pos + shift)
            elif rot is not None:
                k["pos"] = im.r6(pos + im.qrot(rot, [0.0, float(np.linalg.norm(shift)), 0.0]))
            if fingers:
                share = {n: 1 - float(np.interp(k["t"], times, opened[n])) for n in FINGERS}
                k["fingers"] = {n: ([round(c * share[n], 4) for c in v] if n in FINGERS
                                    else round(v * share["thumb"], 4) if n == "oppose" else v) for n, v in fingers.items()}
    out = src if a.write else Path(a.out).resolve() if a.out else WORK / src.name
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(clip, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"-> {out}")


if __name__ == "__main__":
    main()
