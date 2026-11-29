"""compact-break-51: the left hand and the barrel break taken from the game's own reload (Short_Shotgun_2_Parts_Reload).
python break51_vanilla.py <in clip> <out clip>      (in: the draft before this, Core/inspect/compact-break-51.json at 8830d9b62)

The reload's leftHand joint is the left hand bone in the gun's frame with x mirrored (the export is right-handed):
pos -> (-x, y, z) + offset, rot -> (x, -y, -z, w) * BONE_LEFT; its first frame is the game's hold, which gives the offset
(the gun's LeftHand node less its RightHand node agrees to 1 cm, the turn to 3 degrees). "fold" is the barrel (part brk),
mirrored the same way. Clip time -> reload time below (the game's first frame is the hold and its next one already
reaching out, so the way in starts there): the hand comes onto the barrel and opens it as in the game, holds it open while
the gun is shown (the game's shell loading left out), and closes it as in the game. The hand follows the game until it
lets go for the flick shut; the game's way back to the hold comes past the camera in the inspect's close framing, so it
goes straight home from there instead. The draft's gun turn and shift away from the hold are kept at GUN_TURN of their
size: at full size the gun's left side, where the game's hand holds the barrel, faces the camera and the hand covers half
the picture."""
import json, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402
import inspect_trace as it  # noqa: E402
im.usage(__doc__, 2)

SRC = it.source_root() / "animations" / "Short_Shotgun_2_Parts_Reload.json"
HOLD_OFF = np.array([-0.0592, -0.0519, -0.0166])  # inspect_trace.py hold 51: the left hand in the gun's frame
# (clip time, reload time) pairs; between them the reload time runs linearly
MAP = [(0.30, 0.05), (0.45, 0.20), (0.80, 0.55), (1.35, 0.55), (1.60, 1.65), (2.05, 2.10)]
HAND_END, HOME = 1.85, 2.35  # the hand leaves the game's path at HAND_END (it has let go) and is on the hold at HOME
GRIP_FINGERS = {"thumb": [0.1, 0.2, 0.1], "index": [0.4, 0.45, 0.3], "middle": [0.45, 0.5, 0.3], "ring": [0.5, 0.5, 0.3],
                "little": [0.55, 0.5, 0.3], "spread": 0.4, "oppose": 0.15}
ELBOW = [-0.4, -0.5, 0.3]  # the draft's elbow target, unchanged (arms come from the arm tool later)
LEVER_SHIFT = -0.12
GUN_TURN = 0.4
# The game's hand on the open barrel bends the wrist 60 degrees to the little finger side on our arm (the game's own reload
# reads the same on it), so while the barrel opens the hand rolls ROLL degrees about the barrel's axis (from the top to under
# its left side; a hand wrapped on a cylinder keeps its contact) and slides SLIDE metres toward the muzzle, eased over
# ROLL_FROM..ROLL_TO and held while the barrel is held open; the closing is the game's again.
ROLL, SLIDE, ROLL_FROM, ROLL_TO, ROLL_END = 75.0, 0.025, 0.50, 0.65, 1.35
LEAVE = (1.47, [-0.10, -0.04, 0.0])  # from under the barrel the hand first drops out left (gun frame), then goes the game's way

src, out = sys.argv[1:3]
clip = json.load(open(src, encoding="utf-8-sig"))
anim = json.load(open(SRC, encoding="utf-8-sig"))
rate, frames = anim["rate"], anim["frames"]


def at(t):  # reload pose at reload time t: frames are 20 per second, linear between them
    f = t / rate
    i = min(int(f), len(frames) - 2)
    a, b, w = frames[i]["joints"], frames[i + 1]["joints"], f - i

    def lerp(k, sub):
        return np.array([a[k][sub][c] * (1 - w) + b[k][sub][c] * w for c in "xyzw"[:len(a[k][sub])]])

    def nlerp(k):  # frames 50 ms apart: normalised lerp is enough
        qa, qb = (np.array([j[k]["rot"][c] for c in "xyzw"]) for j in (a, b))
        return im.unit(qa * (1 - w) + (qb if qa.dot(qb) >= 0 else -qb) * w)
    return lerp("leftHand", "pos"), nlerp("leftHand"), nlerp("fold")


p0 = np.array([frames[0]["joints"]["leftHand"]["pos"][c] for c in "xyz"])
OFFSET = HOLD_OFF - p0 * [-1, 1, 1]


def mirror_q(q):
    return np.array([q[0], -q[1], -q[2], q[3]])


def reload_time(t):
    for (c0, r0), (c1, r1) in zip(MAP, MAP[1:]):
        if c0 - 1e-6 <= t <= c1 + 1e-6:
            return r0 + (r1 - r0) * (t - c0) / (c1 - c0)
    raise ValueError(t)


# keys at every reload frame inside each mapped stretch (the hold stretch only at its ends)
times = []
for (c0, r0), (c1, r1) in zip(MAP, MAP[1:]):
    n = max(1, round(abs(r1 - r0) / rate)) if abs((r1 - r0) - (c1 - c0)) < 1e-6 else 1
    times += [round(c0 + (c1 - c0) * i / n, 4) for i in range(n)]
times.append(MAP[-1][0])


# the barrel's hinge and axis from the gun's read back (the gear's space; the keys' gun frame is it moved by OFFSET, as the hand)
GUN = json.load(open(next((it.source_root() / "forge-skin" / "inspect-rigs" / "guns").glob("gun-51-*.json")), encoding="utf-8"))
PIVOT = np.array(next(n["at"] for n in GUN["nodes"] if n["name"] == "BreakPoint")) + OFFSET
BORE = next((np.array(m["lo"]) + np.array(m["hi"])) / 2 for m in GUN["meshes"] if m["mesh"] == "Front_Short_Shotgun_2") + OFFSET


def roll_share(t):
    if t < ROLL_FROM or t > ROLL_END + 1e-6:
        return 0.0
    w = min(1.0, (t - ROLL_FROM) / (ROLL_TO - ROLL_FROM))
    return w * w * (3 - 2 * w)


def hand(t, fold):  # the hand at clip time t, in the gun's frame (palm frame, as keys are); fold: the barrel's turn then
    p, q, _ = at(reload_time(t))
    p, q = p * [-1, 1, 1] + OFFSET, im.qmul(mirror_q(q), im.BONE_LEFT)
    s = roll_share(t)
    if s:
        on = im.qrot(fold, BORE - PIVOT) + PIVOT          # a point on the barrel's axis, the barrel turned
        along = im.qrot(fold, [0.0, 0.0, 1.0])
        turn = im.axis(along, ROLL * s)
        p, q = on + im.qrot(turn, p - on) + along * SLIDE * s, im.qmul(turn, q)
    return p, q


off = [{"t": 0.0}, {"t": 0.1}]
brk = [{"t": 0.0}, {"t": MAP[0][0] - 0.05, "rot": [0.0, 0.0, 0.0, 1.0]}]
for t in times:
    fold = mirror_q(at(reload_time(t))[2])
    brk.append({"t": t, "rot": im.r6(fold)})
    if t <= HAND_END + 1e-6:
        p, q = hand(t, fold)
        off.append({"t": t, "in": "gun", "pos": im.r6(p), "rot": im.r6(q), "fingers": GRIP_FINGERS, "elbow": ELBOW})
held = next(k for k in off if abs(k["t"] - ROLL_END) < 1e-6)
nxt = next(k for k in off if k["t"] > LEAVE[0])  # turns halfway back to the game's hand while it drops out
off.append(dict(held, t=LEAVE[0], pos=im.r6(np.array(held["pos"]) + LEAVE[1]),
                rot=im.r6(im.unit(np.array(held["rot"]) + np.array(nxt["rot"]) * np.sign(np.dot(held["rot"], nxt["rot"]))))))
off.sort(key=lambda k: k["t"])
off += [{"t": HOME}, {"t": clip["off"][-1]["t"]}]
brk += [{"t": round(MAP[-1][0] + 0.05, 4), "rot": [0.0, 0.0, 0.0, 1.0]}, {"t": clip["move"]["brk"][-1]["t"]}]
clip["off"], clip["move"]["brk"] = off, brk
gun = [k for k in clip["gun"] if "pos" in k]
hp, hq = np.array(gun[0]["pos"]), np.array(gun[0]["rot"])
for k in gun:
    q = np.array(k["rot"])
    k["pos"] = im.r6(hp + (np.array(k["pos"]) - hp) * GUN_TURN)
    k["rot"] = im.r6(im.unit(hq * (1 - GUN_TURN) + (q if q.dot(hq) >= 0 else -q) * GUN_TURN))
for k in clip["move"]["lever"][1:-1]:
    k["t"] = round(k["t"] + LEVER_SHIFT, 4)
open_t = next(k["t"] for k in brk if "rot" in k and abs(k["rot"][0]) > 0.2)
close_t = next(k["t"] for k in reversed(brk) if "rot" in k and abs(k["rot"][0]) > 0.2)
for c in clip["cues"]:
    c["t"] = {"crane-open": open_t, "crane-close": close_t}.get(c["cue"], c["t"])
json.dump(clip, open(out, "w", encoding="utf-8", newline="\n"), ensure_ascii=False, indent=1)
print(out, "open", open_t, "close", close_t, "offset", im.r6(OFFSET))
