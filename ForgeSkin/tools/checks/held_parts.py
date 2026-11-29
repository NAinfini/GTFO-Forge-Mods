"""Parts a motion moves (magazines, drums, rounds, shells), frame by frame: python held_parts.py <clip> ... [--gear N]

Replays each clip every 1/60 s offline (the same Core playback the game runs) and prints, per moved part:
  jump     a frame where the part turns more than 15 deg or moves more than 40 mm in the view;
  slip     a frame where a held part turns more than 6 deg or moves more than 4 mm against the hand holding it;
  flip     the part's turn against the gun 0.3 s before it goes back into the gun and when it is in, more than 120 deg apart
           (it turns round just before going in), and the same after it comes out;
  sit      a frame where the part moves more than 0.5 mm or 0.5 deg against the gun while its keys hold it still in the gun,
           or that starts or ends at its rest (before it is pulled, when it lands home): a part does not leave or reach its seat
           by a jump;
  handover each frame where the part's keys pass into or out of the gun frame, with how far it moves against the gun across it
           ("<- jumps" above 0.5 mm or 0.5 deg);
and for a round or shell (a part drawn from a cartridge or shell mesh):
  pinch    held frames where the thumb tip or the index tip is more than 8 mm off the round's surface (not between them);
  release  where it is let go: thumb and index tip to the round's base, the round's base to the gun's ejection port (Front_SE);
  alone    after it is let go: how far it moves on in the gun, and the farthest the nearest thumb or index tip gets from its base
           while it moves (above about 10 mm the round slides in by itself: nothing pushes it).
The numbers find problems; the picture (offline and in game) decides. Readings only: nothing is changed."""
import glob
import json
import re
import sys
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation as R

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402
import inspect_trace as trace  # noqa: E402

im.usage(__doc__, 1)
args = sys.argv[1:]
gear_opt = int(args[args.index("--gear") + 1]) if "--gear" in args else None
clips = [a for i, a in enumerate(args) if a != "--gear" and (i == 0 or args[i - 1] != "--gear")]
ROUNDISH = re.compile(r"cartridge|shell|round|bullet", re.I)


def angle(a, b):
    return float(np.degrees((a.inv() * b).magnitude()))


def base_local(rb, mesh):
    return im.round_ends(rb["meshes"][mesh])[0]


def to_gun(m):
    t = np.array(m["toGun"], float)
    return t.reshape(4, 4) if t.size == 16 else np.vstack([t.reshape(3, 4), [0, 0, 0, 1]])


for clip_name in clips:
    path = trace.motion_file(clip_name)
    clip = json.loads(path.read_text(encoding="utf-8"))
    gear = gear_opt or im.gear_of(clip, path.stem)
    dur = max(k["t"] for k in clip["gun"])
    _, rows, gun_file = im._replay(str(path), gear, ",".join(f"{i / 60:.6f}" for i in range(int(dur * 60) + 1)), "held")
    rb = json.loads(Path(gun_file).read_text(encoding="utf-8"))
    names = list(clip.get("parts", {}))
    moved = [n for n in names if clip.get("move", {}).get(n)]
    nodes = {n["name"]: n for n in rb["nodes"]}
    se = np.array(nodes["Front_SE"]["at"], float) if "Front_SE" in nodes else None
    print(f"== {path.stem} on gear {gear} ({len(rows)} frames)")
    for name in moved:
        k = names.index(name)
        keys = clip["move"][name]
        def frame_in(t):
            seg = None
            for key in keys:
                if key["t"] <= t + 1e-3 and "in" in key:  # (key times are written to 0.1 ms: a frame at i/60 may read 0.05 ms early)
                    seg = key["in"]
            return seg

        def gun_still(t):
            """The keys from t on hold the part at one pose in the gun (it sits there: nothing may move it)."""
            framed = [key for key in keys if "in" in key]
            now = [key for key in framed if key["t"] <= t + 1e-3]
            nxt = [key for key in framed if key["t"] > t + 1e-3]
            if not now or now[-1]["in"] != "gun":
                return False
            if not nxt:
                return True
            pose = lambda key: (key.get("pos", [0, 0, 0]), key.get("rot", [0, 0, 0, 1]))
            return nxt[0]["in"] == "gun" and np.allclose(np.r_[pose(now[-1])[0], pose(now[-1])[1]], np.r_[pose(nxt[0])[0], pose(nxt[0])[1]], atol=1e-6)

        def home(at_gun, rel_gun, r):
            """The part sits at its rest in the gun (its pivot where the rig has it, not turned): within 0.05 mm and 0.05 deg."""
            return (np.linalg.norm(at_gun - np.array(r["ctl"]["rig"]["pivots"][k], float)) < 5e-5
                    and float(np.degrees(rel_gun.magnitude())) < 0.05)
        # The round's mesh: the drawn copy (an "@" part copied from the gun) or the part's own node mesh.
        node_names = [nodes_i if not nodes_i.startswith("@") else None for nodes_i in clip["parts"][name].get("nodes", [])]
        own = [i for i, m in enumerate(rb["meshes"]) if m.get("renderer") in node_names or m.get("under") in node_names]
        roundish = bool(ROUNDISH.search(name)) or any(ROUNDISH.search(rb["meshes"][i].get("mesh") or "") for i in own)
        out, prev, pinch_bad, last_held, released, alone, hist, came_out = [], None, [], None, None, None, [], None
        hold_side = "Left"
        for r in rows:
            t = im.row_time(r)
            p = r["parts"][k]
            at, rot = np.array(p["at"], float), R.from_quat(p["rot"])
            g_at, g_rot = np.array(r["gun"]["at"], float), R.from_quat(r["gun"]["rot"])
            rel_gun = g_rot.inv() * rot
            at_gun = g_rot.inv().apply(at - g_at)
            held = next((h for h in r.get("held", []) if h["part"] == name), None)
            hand = None
            if held:
                side = "Right" if held["hand"] == "grip" else "Left"
                hb = r["bones"][side + "Hand"]
                hA = R.from_matrix(im._bone_axes(hb)); hp = im._bone_at(hb)
                hand = (hA.inv() * rot, hA.inv().apply(at - hp))
            if prev is not None:
                d, mv = angle(prev["rot"], rot), np.linalg.norm(at - prev["at"]) * 1000
                if d > 15 or mv > 40:
                    out.append(f"  jump    t={t:.3f} turn {d:.0f} deg, move {mv:.0f} mm  (in {frame_in(t)})")
                if hand and prev["hand"]:
                    hd, hm = angle(prev["hand"][0], hand[0]), np.linalg.norm(hand[1] - prev["hand"][1]) * 1000
                    if hd > 6 or hm > 4:
                        out.append(f"  slip    t={t:.3f} against the hand: turn {hd:.0f} deg, move {hm:.0f} mm")
                if prev["seg"] != frame_in(t) and frame_in(t) == "gun" and prev["seg"] not in (None, "gun"):
                    back = [q for q in hist if t - 0.3 - 1e-6 <= q[0] <= t - 0.3 + 1 / 60]
                    if back and angle(back[0][1], rel_gun) > 120:
                        out.append(f"  flip    t={t:.3f} into the gun: {angle(back[0][1], rel_gun):.0f} deg against the gun from 0.3 s before")
                seg = frame_in(t)
                moved_g = np.linalg.norm(at_gun - prev["atgun"]) * 1000, angle(prev["relgun"], rel_gun)
                home_now = home(at_gun, rel_gun, r)
                drawn = p.get("shown", True) and prev["shown"]  # (a hidden part may go anywhere)
                if drawn and seg == "gun" and prev["seg"] == "gun" and (moved_g[0] > 0.5 or moved_g[1] > 0.5) and (
                        gun_still(prev["t"]) or home_now or prev["home"]):
                    where = "lands home" if home_now and not prev["home"] else "leaves home" if prev["home"] and not home_now else "sits still"
                    out.append(f"  sit     t={t:.3f} {where} in the gun with a jump: {moved_g[0]:.1f} mm, {moved_g[1]:.1f} deg against the gun")
                if drawn and seg != prev["seg"] and "gun" in (seg, prev["seg"]) and None not in (seg, prev["seg"]):
                    way = "into" if seg == "gun" else "out of"
                    out.append(f"  handover t={t:.3f} {way} the gun ({prev['seg']} -> {seg}): {moved_g[0]:.1f} mm, {moved_g[1]:.1f} deg against the gun"
                               + ("  <- jumps" if moved_g[0] > 0.5 or moved_g[1] > 0.5 else ""))
            hist.append((t, rel_gun))
            if prev is not None and prev["seg"] == "gun" and frame_in(t) not in (None, "gun"):
                came_out = (t, prev["relgun"])
            if came_out and abs(t - came_out[0] - 0.3) < 1 / 120:
                if angle(came_out[1], rel_gun) > 120:
                    out.append(f"  flip    t={t:.3f} out of the gun: {angle(came_out[1], rel_gun):.0f} deg against the gun 0.3 s after it came out")
                came_out = None
            if roundish:
                copy = None
                if own:
                    m = rb["meshes"][own[0]]; T = to_gun(m)
                    piv = np.array(r["ctl"]["rig"]["pivots"][k], float)
                    base = at + rot.apply(T[:3, :3] @ base_local(rb, own[0]) + T[:3, 3] - piv)
                else:
                    cps = [c for c in r.get("copies", []) if c.get("shown", True)]
                    cps = [c for c in cps if ROUNDISH.search(rb["meshes"][c["mesh"]].get("mesh") or "")] or cps
                    if cps:
                        copy = min(cps, key=lambda c: np.linalg.norm(np.array(c["matrix"], float).reshape(4, 4)[:3, 3] - at))
                        M = np.array(copy["matrix"], float).reshape(4, 4)
                        base = M[:3, :3] @ base_local(rb, copy["mesh"]) + M[:3, 3]
                    else:
                        base = at
                if held:
                    hold_side = "Right" if held["hand"] == "grip" else "Left"
                tip_d = {f: np.linalg.norm(im._bone_at(r["bones"][hold_side + f + "4"]) - base) * 1000 for f in ("Thumb", "Index")}
                if held:
                    c = next((c for c in r.get("contact", []) if c["part"] == name), None)
                    if c and c["fingers"][0] is not None and c["fingers"][1] is not None and max(c["fingers"][0], c["fingers"][1]) > 0.008:
                        pinch_bad.append((t, c["fingers"][0] * 1000, c["fingers"][1] * 1000))
                    last_held = (t, base, tip_d)
                elif last_held and released is None and frame_in(t) == "gun":
                    port = g_at + g_rot.apply(se) if se is not None else None
                    released = t
                    out.append(f"  release t={t:.3f} thumb tip to base {tip_d['Thumb']:.0f} mm, index tip to base {tip_d['Index']:.0f} mm"
                               + (f", base to the ejection port {np.linalg.norm(base - port) * 1000:.0f} mm" if port is not None else "")
                               + f"; base in the gun's space {np.round(g_rot.inv().apply(base - g_at), 4).tolist()}")
                    alone = {"start": g_rot.inv().apply(base - g_at), "far": 0.0, "far_t": t, "moved": 0.0}
                elif alone is not None and frame_in(t) == "gun":
                    here = g_rot.inv().apply(base - g_at)
                    step = np.linalg.norm(here - alone["start"]) * 1000
                    if step > alone["moved"] + 0.5:
                        near = min(tip_d.values())
                        if near > alone["far"]:
                            alone["far"], alone["far_t"] = near, t
                    alone["moved"] = max(alone["moved"], step)
            prev = {"rot": rot, "at": at, "hand": hand, "seg": frame_in(t), "relgun": rel_gun, "atgun": at_gun, "t": t, "home": home(at_gun, rel_gun, r), "shown": p.get("shown", True)}
        if pinch_bad:
            runs, cur = [], [pinch_bad[0]]
            for q in pinch_bad[1:]:
                if q[0] - cur[-1][0] > 1.5 / 60:
                    runs.append(cur); cur = [q]
                else:
                    cur.append(q)
            runs.append(cur)
            for run in runs:
                worst = max(run, key=lambda q: max(q[1], q[2]))
                out.append(f"  pinch   t={run[0][0]:.3f}-{run[-1][0]:.3f} a tip off the round: worst t={worst[0]:.3f} thumb {worst[1]:+.0f} mm, index {worst[2]:+.0f} mm")
        if alone is not None:
            out.append(f"  alone   moves {alone['moved']:.0f} mm in the gun after release; nearest thumb/index tip up to {alone['far']:.0f} mm from its base (t={alone['far_t']:.3f})")
        print(f"- {name}{' (round)' if roundish else ''}: " + ("ok" if not out else ""))
        for line in out:
            print(line)
