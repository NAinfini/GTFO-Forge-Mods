"""Rebuilds the twenty two-handed default looks (rifle, shotgun, long and heavy families) with look_flip.py, each family's framing
and the few per-look settings, from the original looks in git (the versions before look_flip first wrote them).

    python Mods/ForgeSkin/tools/motions/look_flip_all.py [name ...] [--out DIR] [--jobs N]

Without names it rebuilds all twenty into Mods/ForgeSkin/Core/inspect (or --out); the build log's lines on slides, holds and the way
round are printed per look.
"""
import argparse
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]
CORE = REPO / "Mods/ForgeSkin/Core/inspect"
WORK = REPO / "artifacts/work/look_flip_all"

# The left view of a gun with a magazine or drum under its body: the hold stays on the handguard ahead of it (--off-magazine),
# so the bore lies flatter (not away from the camera), keeping the reach under 60% at the shared view distance.
FLAT = ["--bore", "-0.9", "0.43", "-0.05"]
# Right view of the lighter guns a little further, so the cradling left hand is in the frame (reach still under 55%).
RIGHT = ["--z-right", "0.28"]
# (look ids, base revision, --a --b --c, --slide, --slide-right, framing)
FAMILIES = {
    "heavy": ((16, 38, 39, 43), "8f70f0859^", (1.6, 2.2, 3.25), 0.16, 0.0,
              ["--grip-left", "0.2", "-0.6", "--grip-right", "0.55", "-1.0", *FLAT]),
    "rifle": ((5, 12, 30, 40, 41, 46, 50), "e05a1169a^", (1.45, 2.0, 2.75), 0.12, 0.0, ["--grip-left", "0.2", "-0.6", *RIGHT, *FLAT]),
    "shotgun": ((13, 31, 44, 56, 61, 65), "e05a1169a^", (1.45, 2.0, 2.75), 0.25, 0.13, ["--z", "0.3", "--grip-left", "0.2", "-0.6", *RIGHT]),
    "long": ((14, 42, 62), "e05a1169a^", (1.55, 2.15, 3.0), 0.33, 0.0, ["--grip-left", "0.1", "-0.65", *RIGHT, *FLAT]),
}
# The view shared by all: wide left view, the right view nearer, the hand riding the parts' outline on the way round.
VIEW = ["--z", "0.36", "--k", "2.8", "--grip-left", "0.35", "-0.5", "--k-right", "2.4", "--z-right", "0.22", "--grip-right", "0.72", "-0.96",
        "--cradle-tilt", "0.3", "--roll", "170", "--off-from", "-0.55", "-0.83", "0.05", "--regrip", "0.7", "--standoff", "0.06",
        "--finger-lift", "0.02", "--hold-roll", "30", "--off-magazine", "--grip-elbow-right", "0.1", "0.1", "0", "--off-elbow", "-0.05", "-0.25", "-0.1"]
# After the family's: 13's left view lower, so the camera looks along the side and the hand cradles from below.
ONE = {
    13: ["--z", "0.28", "--grip-left", "0.25", "-1.0", "--left-up", "2.0", "--off-from-left", "-0.1", "-0.95", "0.3"],
}
# 43: the hold ahead of its magazine is also ahead of its laser: the bore flatter still.
ONE[43] = ["--bore", "-0.9", "0.4", "-0.18"]
# 38, 39: the left view's hold clear of the magazine and light lies far forward: the gun higher for the reach; the right view's
# hold there too (going back to the receiver the thumb would sweep through the sight beside the drum), the gun further right.
ONE[38] = ONE[39] = ["--grip-left", "0.35", "-0.9", "--slide-right", "-0.365", "--grip-right", "0.7", "-1.0"]
# 12: the clear place ahead of the magazine and the light is far forward: the gun lower, for the reach.
ONE[12] = ["--grip-left", "0.2", "-0.9"]
# 30 and 31: held ahead of the magazine (the nearest clear place to the game's hold), not behind it on the receiver.
ONE[30] = ["--slide", "0"]
# 30: its right-view hold sat on the thick receiver with the thumb root in it: turned further round to the handguard's side, the
# thumb tucked.
ONE[30] += ["--round", "-110", "--thumb", "0.1", "0.6", "0.6", "0.0"]
ONE.setdefault(31, []).extend(["--slide", "0"])
# 5: the right view's clear place behind its light is the receiver, too thick to cradle: ahead of the light instead.
ONE[5] = ["--slide-right", "-0.2"]
# Framing, last: the gun far enough and placed so the supporting left hand is in the frame and seen holding in both views, with
# the arm's reach at most 60%; the gun itself may leave the frame. Chosen per look on the offline item-view pictures and the game's
# screenshots; the lighter guns share one, the rest have their own.
_L = {"L1": "--z 0.42 --grip-left 0.4 -0.7", "L2": "--z 0.38 --grip-left 0.4 -0.7", "L3": "--z 0.36 --grip-left 0.45 -0.6", "L4": "--z 0.34 --grip-left 0.5 -0.6"}
_R = {"R1": "--z-right 0.36 --grip-right 0.45 -0.2", "R2": "--z-right 0.32 --grip-right 0.45 -0.3", "R3": "--z-right 0.28 --grip-right 0.5 -0.4",
      "R4": "--z-right 0.24 --grip-right 0.6 -0.5"}
FRAME = {i: f"{_L['L2']} {_R['R2']}" for i in (5, 12, 14, 30, 31, 40, 41, 42, 44, 46, 50, 56, 61, 62, 65)}
FRAME.update({12: f"{_L['L1']} {_R['R1']}",
              65: f"{_L['L3']} {_R['R2']}", 16: f"{_L['L4']} {_R['R3']}", 13: _R["R2"],
              # 43, 62: the right view's hold keeps the fingers off the sight beside it (43 ahead of it on the long handguard)
              43: "--z 0.4 --grip-left 0.6 -0.6 --right-fingers --slide-right -0.3 --z-right 0.4 --grip-right 0.75 -0.1",
              62: f"{_L['L2']} --right-fingers --z-right 0.38 --grip-right 0.4 0.0",
              # 41: lifted further on the way back, the thumb clear of its PEQ
              41: "--z 0.36 --grip-left 0.45 -0.5 --z-right 0.32 --grip-right 0.45 -0.2 --finger-lift 0.05 --standoff 0.08",
              # 5, 30, 50: the right view's gun further right and the hand round onto the handguard's upturned face, reached from the
              # upper left with the forearm from the left, so it shows holding instead of hidden behind or under the gun (50 ahead of its
              # light, as 5)
              5: f"{_L['L2']} --z-right 0.34 --grip-right 0.95 -0.3",
              30: f"{_L['L2']} --z-right 0.3 --grip-right 0.95 -0.3 --round -150 --off-from -0.9 -0.4 0.05",
              50: f"{_L['L1']} --slide-right -0.32 --z-right 0.34 --grip-right 0.95 -0.3 --round -124",
              # 14, 42: the right view higher, so the hand going round under the gun stays in the frame (wrist above -0.95)
              14: f"{_L['L2']} --z-right 0.32 --grip-right 0.45 0.0", 42: f"{_L['L1']} --z-right 0.36 --grip-right 0.45 0.1",
              # 38: the right view further and to the right, the cradling hand off the frame's left edge
              38: "--grip-left 0.5 -0.8 --slide-right -0.2 --z-right 0.28 --grip-right 1.0 -0.3",
              39: "--grip-left 0.5 -0.8 --slide-right -0.1 --z-right 0.3 --grip-right 0.8 0.05",
              # 40 (bullpup): the hold nearer the grip, the gun close; 61% at the left view, the nearest to 60 with the hand in frame
              40: "--z 0.3 --grip-left 0.3 -0.3 --slide 0.16 --z-right 0.32 --grip-right 0.45 -0.3"})
SAID = ("slides", "no place", "round the gun (", "halfway round", "seated", "Error", "Traceback")


def base_of(name, rev):
    """The original look from git, into the work folder."""
    out = WORK / "base" / f"{name}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(subprocess.run(["git", "show", f"{rev}:Mods/ForgeSkin/Core/inspect/{name}.json"], cwd=REPO, check=True,
                                   capture_output=True).stdout)
    return out


def build(name, look, rev, abc, slide, slide_right, more, out_dir, extra=()):
    cmd = [sys.executable, str(HERE / "look_flip.py"), str(base_of(name, rev)), str(look), str(Path(out_dir) / f"{name}.json"),
           "--a", str(abc[0]), "--b", str(abc[1]), "--c", str(abc[2]), "--slide", str(slide), "--slide-right", str(slide_right),
           *VIEW, *more, *ONE.get(look, []), *FRAME.get(look, "").split(), *extra]
    run = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", env={**os.environ, "PYTHONUTF8": "1"})
    lines = [s for s in (run.stdout + run.stderr).splitlines() if any(k in s for k in SAID)]
    return f"{name}: " + (" | ".join(lines[:3] + lines[-3:]) if lines else "built") + ("" if run.returncode == 0 else f" (exit {run.returncode})")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("names", nargs="*")
    ap.add_argument("--out", default=str(CORE))
    ap.add_argument("--jobs", type=int, default=6)
    ap.add_argument("--extra", default="", help="more look_flip options after the presets, for a trial (one string)")
    a = ap.parse_args()
    todo = [(f"{fam}-look-{i}", i, rev, abc, s, sr, more) for fam, (ids, rev, abc, s, sr, more) in FAMILIES.items() for i in ids]
    if a.names:
        unknown = set(a.names) - {t[0] for t in todo}
        if unknown:
            sys.exit(f"not a two-handed look here: {sorted(unknown)}")
        todo = [t for t in todo if t[0] in a.names]
    Path(a.out).mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(a.jobs) as pool:
        for said in pool.map(lambda t: build(*t, a.out, a.extra.split()), todo):
            print(said)


if __name__ == "__main__":
    main()
