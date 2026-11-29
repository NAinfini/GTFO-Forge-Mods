"""Grip-point check over every inspect motion: per frame (60 fps, played by ForgeSkin.Backend as inspect_trace poses it), each
hand's palm against its hold point on the gun (the game's hold carried with the gun), while that hand is meant to be on the gun:
no track, or a key segment whose both ends are the game's own (bare), "hold" or "gun". Prints spans with a gap over --mm
("hold": the drawn palm off its hold on the gun; "reach": the drawn palm off the palm the keys ask for) and spans where an arm
is stretched past --stretch of its length (shoulder to the asked wrist over upper arm plus forearm; the owner's limit is 0.95).

    python Mods/ForgeSkin/tools/checks/gripcheck.py [--mm 10] [--stretch 0.95] [--only id,id] [--dir DIR] [--jobs 6] > report.txt

--dir reads the motions from another folder (default Mods/ForgeSkin/Core/inspect); --only names motion ids in it.
"""
import argparse, json, os, re, sys, glob
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402
import inspect_trace as trace  # noqa: E402

ON = {"bare", "hold", "gun"}
SIDE = {"grip": "RightHand", "off": "LeftHand"}


def frame_of(k):
    return "bare" if set(k) == {"t"} else k.get("in", "view")


def on_gun(keys, t):
    if not keys:
        return True
    for a, b in zip(keys, keys[1:]):
        if a["t"] <= t + 1e-6 <= b["t"] + 1e-6:
            return frame_of(a) in ON and frame_of(b) in ON
    return frame_of(keys[-1]) in ON


def mat(flat):
    return np.array(flat, float).reshape(4, 4)


def gunmat(row):
    m = np.eye(4)
    m[:3, :3] = im.rmat(row["gun"]["rot"]) if hasattr(im, "rmat") else qm(row["gun"]["rot"])
    m[:3, 3] = row["gun"]["at"]
    return m


def qm(q):
    return np.column_stack([im.qrot(q, e) for e in np.eye(3)])


def check(stem, mm, folder, stretch_limit):
    path = Path(folder) / f"{stem}.json"
    clip = json.loads(path.read_text(encoding="utf-8"))
    gear = im.gear_of(clip, stem)
    if gear is None:
        return stem, None, "no gear named; not run"
    try:
        rows, _ = im._posed(str(path), gear)
    except SystemExit as e:
        return stem, gear, f"not run: {e}"
    r0 = rows[0]
    G = lambda r: np.block([[qm(r["gun"]["rot"]), np.array(r["gun"]["at"])[:, None]], [np.zeros((1, 3)), np.ones((1, 1))]])
    out = []
    for hand, bone in SIDE.items():
        ctl, h0 = r0["ctl"][hand], r0["ctl"]["head"]
        assert np.allclose(h0["at"], 0) and abs(abs(h0["rot"][3]) - 1) < 1e-6, "head moved at 0"
        palm = np.array(ctl["at"]) + im.qrot(ctl["rot"], (-0.05, 0, 0))  # palm centre at the hold
        H0 = mat(r0["bones"][bone])
        local = np.linalg.inv(H0) @ np.array([*palm, 1.0])
        in_gun = np.linalg.inv(G(r0)) @ np.array([*palm, 1.0])
        keys = clip.get(hand) or []
        side = "Right" if hand == "grip" else "Left"
        B0 = lambda n: mat(r0["bones"][f"{side}{n}"])[:3, 3]
        arm = np.linalg.norm(B0("LowerArm") - B0("UpperArm")) + np.linalg.norm(B0("Hand") - B0("LowerArm"))
        per = []
        for r in rows:
            c, h = r["ctl"][hand], r["ctl"]["head"]  # (ctl is in the starting view; the bones in the eye's, moved by the head)
            target = np.array(c["at"]) + im.qrot(c["rot"], (-0.05, 0, 0))
            target = im.qrot(im.qinv(h["rot"]), target - np.array(h["at"]))
            drawn = (mat(r["bones"][bone]) @ local)[:3]
            hold = (G(r) @ in_gun)[:3]
            wrist = im.qrot(im.qinv(h["rot"]), np.array(c["at"]) - np.array(h["at"]))  # the wrist the arm is asked to reach
            stretch = np.linalg.norm(wrist - mat(r["bones"][f"{side}UpperArm"])[:3, 3]) / arm
            beyond = r["reach"][0 if hand == "grip" else 1]  # (a driven hand's target is already pulled in to the arm's length)
            stretch = max(stretch, 1 + beyond / arm) if beyond > 0 else stretch
            per.append((r["clipTime"], np.linalg.norm(drawn - hold) * 1000, np.linalg.norm(drawn - target) * 1000, np.linalg.norm(target - hold) * 1000, stretch * 1000))
        times = np.array([p[0] for p in per])
        def at_hold(k):
            if frame_of(k) == "bare":
                return True
            return frame_of(k) in ("hold", "gun") and per[int(np.argmin(abs(times - k["t"])))][3] < 15
        flags = [at_hold(k) for k in keys]
        def meant(t):
            if not keys:
                return True
            for i in range(len(keys) - 1):
                if keys[i]["t"] - 1e-6 <= t <= keys[i + 1]["t"] + 1e-6:
                    return flags[i] and flags[i + 1]
            return flags[-1]
        for kind, test, col, limit in (("hold", meant, 1, mm), ("reach", lambda t: True, 2, mm), ("stretch", lambda t: True, 4, stretch_limit * 1000)):
            span = None
            for p in per:
                v = p[col] if test(p[0]) else 0
                if v > limit:
                    if span is None:
                        span = [p[0], p[0], v, p[0]]
                    span[1] = p[0]
                    if v > span[2]:
                        span[2], span[3] = v, p[0]
                elif span is not None:
                    out.append((hand, kind, *span)); span = None
            if span is not None:
                out.append((hand, kind, *span))
    return stem, gear, out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mm", type=float, default=10.0)
    ap.add_argument("--only")
    ap.add_argument("--stretch", type=float, default=0.95)
    ap.add_argument("--dir", default=str(TOOLS.parent / "Core/inspect"))
    ap.add_argument("--jobs", type=int, default=6)
    a = ap.parse_args()
    stems = a.only.split(",") if a.only else sorted(Path(p).stem for p in glob.glob(str(Path(a.dir) / "*.json")))
    with ThreadPoolExecutor(a.jobs) as ex:
        res = list(ex.map(lambda s: check(s, a.mm, a.dir, a.stretch), stems))
    bad = 0
    for stem, gear, out in res:
        if isinstance(out, str):
            print(f"{stem} (gear {gear}): {out}"); continue
        for hand, kind, t0, t1, worst, tw in out:
            bad += 1
            amount = f"max {worst / 1000:.3f} of the arm" if kind == "stretch" else f"max {worst:.0f} mm"
            print(f"{stem}	gear {gear}	{hand}	{kind}	{t0:.3f}-{t1:.3f} s	{amount} at {tw:.3f}")
    print(f"# {len(res)} motions, {bad} spans over {a.mm:g} mm", file=sys.stderr)


if __name__ == "__main__":
    main()
