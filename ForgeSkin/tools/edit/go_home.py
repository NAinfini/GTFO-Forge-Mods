"""The off hand goes straight from where it lets go (--from: the clip's own pose there, e.g. the last key on a part) to its next
grip (--to: a bare key, the game's hold, or a key with a place, the clip's own grip there), on one eased path
(inspect_motion.carry, pushed round the gun's mesh boxes unless --no-avoid) instead of the clip's own keys in between: no
hovering, no wandering. The fingers and the elbow goal go across from the key at --from to the grip's (or, for the game's hold,
the last keyed shape before it; the last 0.1 s is left to the hold so the grip eases in), relaxing to a loose curl (RELAX) on
the way rather than passing through a flat, splayed hand. Then the elbow goals are turned
outward (elbow_out).
--relax-only keeps the clip's own path and only relaxes the fingers between --from and --to (a travel that already goes the
right way).
usage: python go_home.py <motion-id> --from T0 --to T1 [--dip x,y,z] [--no-avoid] [--relax-only] [--write]
(without --write the clip goes to artifacts/work/go-home/<id>.json; a clip under the owner's layer is worked on as a copy, --clip,
and goes in through layer/layer_go_home.py --keys)"""
import sys, json, re, argparse
from pathlib import Path
import numpy as np

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
sys.path.insert(0, str(TOOLS / "edit"))
import inspect_motion as im
import elbow_out

CORE = TOOLS.parent / "Core" / "inspect"
WORK = TOOLS.parents[2] / "artifacts" / "work" / "go-home"
APPROACH = 0.25  # s before the hold in which the boxes of the part taken hold of no longer push the hand away
# a hand at rest, a relaxed half fist, about 0.75: the owner's character hand has thin fingers with short last joints, on
# which about 0.55 still reads as an open hand; on the stock hand 0.75 reads as a loose half fist, not a clenched one
RELAX = {"thumb": [0.3, 0.6, 0.45], "index": [0.7, 0.75, 0.6], "middle": [0.75, 0.8, 0.6], "ring": [0.8, 0.8, 0.6],
         "little": [0.85, 0.8, 0.6], "spread": 0.0, "oppose": 0.25, "splay": [0.0, 0.0, 0.0, 0.0]}


def left_hand(rows):
    """t -> (wrist, palm turn) of the posed left hand, as a view key writes it, between the rows."""
    def at(t):
        x = min(max(t * 60, 0), len(rows) - 1.001)
        i, s = int(x), x - int(x)
        ends = []
        for r in (rows[i], rows[i + 1]):
            b = r["bones"]["LeftHand"]
            ends.append((im._bone_at(b), im.qmul(im.m2q(im._bone_axes(b)), im.BONE_LEFT)))
        return ends[0][0] + (ends[1][0] - ends[0][0]) * s, im.qpart(ends[0][1], ends[1][1], s)
    return at


def gun_avoid(rows, readback, arrive, t1):
    """carry's `avoid` from posed rows: every gun mesh box (as the game read it back) where the row has the gun; over the last
    APPROACH s less the boxes the hand is in where it arrives (`arrive(t1)`: the part it takes hold of, which a box only roughly
    wraps, so the hand can close in on it)."""
    meshes = [(np.linalg.pinv(np.vstack([np.array(m["toGun"], float).reshape(3, 4), [0, 0, 0, 1]])), np.array(m["lo"]), np.array(m["hi"]))
              for m in json.loads(Path(readback).read_text(encoding="utf-8"))["meshes"] if np.all(np.array(m["hi"]) - np.array(m["lo"]) > 0.004)]

    def boxes(t, keep):
        axes, at = im.gun_frame(rows[min(max(round(t * 60), 0), len(rows) - 1)])
        view_to_gun = np.vstack([np.column_stack([axes.T, -axes.T @ at]), [0, 0, 0, 1]])
        return [(m @ view_to_gun, lo, hi) for i, (m, lo, hi) in enumerate(meshes) if i in keep]
    every = set(range(len(meshes)))
    wrist, palm = arrive(t1)
    held = {i for i in every if im._inside(wrist, palm, boxes(t1, {i}))}
    return lambda t: boxes(t, every - held if t > t1 - APPROACH else every)


def relax(keys, t0, t1, ease=0.1):
    """In between t0 and t1 the fingers hold a loose curl instead of passing through a flat, splayed hand: they curl over the
    first `ease` s, stay curled, and open onto the part only over the last `ease` s."""
    n = 0
    for k in keys:
        if t0 < k["t"] < t1 and "fingers" in k:
            w = min(1.0, (k["t"] - t0) / ease, (t1 - k["t"]) / ease)
            k["fingers"] = im.blend_fingers(k["fingers"], RELAX, float(w * w * (3 - 2 * w)))
            n += 1
    return n


def go_home(clip, gear, t0, t1, dip, work, avoid=True, approach=None):
    # posed without "per": the keys written back are the clip's own, which a per-gun shift then moves with the gun
    own = {k: v for k, v in clip.items() if k != "per"}
    rows, readback = im.pose_clip(own, work / "posed.json", gear)
    home, _ = im.pose_clip(im.bare_clip(own, ("off",)), work / "home.json", gear)
    K = clip["off"]
    k0 = min(K, key=lambda k: abs(k["t"] - t0))
    k1 = next(k for k in K if abs(k["t"] - t1) < 1e-3)
    bare = "pos" not in k1  # the game's hold; else the clip's own grip at that key
    to = left_hand(home if bare else rows)
    shaped = [k for k in K if t0 < k["t"] < t1 and "fingers" in k] or [k0]
    elbows = [k for k in K if t0 < k["t"] < t1 and "elbow" in k] or [k0]
    fingers1 = shaped[-1]["fingers"] if bare or "fingers" not in k1 else k1["fingers"]
    elbow1 = (elbows[-1] if bare or "elbow" not in k1 else k1).get("elbow", [0, 0, 0])
    # leaving: the posed hand up to the last frame at or before t0 only; later rows are the path being replaced, and their
    # speed carried into the new path is a one-frame twitch at the release
    lh, last = left_hand(rows), np.floor(t0 * 60 + 1e-6) / 60
    way = im.carry(lambda t: lh(min(t, last)), t0, to, t1, dip, k0.get("elbow", [0, 0, 0]), elbow1, k0.get("fingers", {}), fingers1,
                   settle=(0.0, 0.1 if bare else 0.0), avoid=gun_avoid(rows, readback, to, t1) if avoid else None,
                   approach=(approach[3] if len(approach) > 3 else 0.2, approach[:3]) if approach else None)
    relax(way, t0, t1)
    dropped = sum(t0 < k["t"] < t1 for k in K)
    clip["off"] = sorted([k for k in K if not t0 < k["t"] < t1] + way, key=lambda k: k["t"])
    # the posed wrist lands a little off a view key (the arm's own solve); move the keys by that until the posed path is the
    # carried one, or the release jumps by the offset in one frame
    want = {round(k["t"], 4): np.array(k["pos"], float) for k in way}
    for _ in range(3):
        posed, _ = im.pose_clip({k: v for k, v in clip.items() if k != "per"}, work / "fit.json", gear)
        worst = 0.0
        for k in way:
            d = left_hand(posed)(k["t"])[0] - want[round(k["t"], 4)]
            worst = max(worst, float(np.linalg.norm(d)))
            k["pos"] = [round(float(x), 6) for x in np.array(k["pos"]) - d]
        if worst < 0.001:
            break
    return f"{dropped} keys between {t0} and {t1} replaced by {len(way)} on one path to {'the hold' if bare else 'the grip'} at {k1['t']}"


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("motion"); ap.add_argument("--from", dest="t0", type=float, required=True)
    ap.add_argument("--to", dest="t1", type=float, required=True); ap.add_argument("--dip", default="0,0,0")
    ap.add_argument("--approach", help="x,y,z[,s] (m, view; s default 0.2): s before the grip the hand passes the grip point moved by "
                    "this, so it closes in from that side (round the side of or under a part next to the grip, not straight through it); "
                    "a larger s keeps a long detour from speeding the hand up")
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--no-avoid", dest="avoid", action="store_false", help="do not push the path round the gun's boxes (shape it with --dip)")
    ap.add_argument("--relax-only", action="store_true", help="keep the clip's own path; only relax the fingers between --from and --to")
    ap.add_argument("--hands-from", help="a copy of this clip moved off the parts (edit/clear_fingers.py --out): take its off-hand place, turn "
                    "and elbow between --from and --to, keep this clip's fingers (clear_fingers opens them flat)")
    ap.add_argument("--clip", help="work on this file instead of the Core clip (--write writes it): the way to build keys for a clip under "
                    "the owner's layer, which then go in through layer/layer_go_home.py --keys")
    a = ap.parse_args()
    f = Path(a.clip) if a.clip else CORE / f"{a.motion}.json"
    text = f.read_text(encoding="utf-8")
    clip = json.loads(text)
    gear = int(re.search(r"-(\d+)$", a.motion).group(1))
    if a.hands_from:
        moved = {round(k["t"], 4): k for k in json.loads(Path(a.hands_from).read_text(encoding="utf-8"))["off"]}
        n = 0
        for k in clip["off"]:
            m = moved.get(round(k["t"], 4))
            if a.t0 < k["t"] < a.t1 and m and k.get("in") == m.get("in") and "pos" in k:
                k.update({x: m[x] for x in ("pos", "rot", "elbow") if x in m})
                n += 1
        said, turned = f"hand place from {a.hands_from} on {n} keys between {a.t0} and {a.t1}, fingers kept", {}
    elif a.relax_only:
        said, turned = f"fingers relaxed on {relax(clip['off'], a.t0, a.t1)} keys between {a.t0} and {a.t1}", {}
    else:
        said = go_home(clip, gear, a.t0, a.t1, [float(v) for v in a.dip.split(",")], WORK / a.motion, a.avoid,
                       [float(v) for v in a.approach.split(",")] if a.approach else None)
        turned = elbow_out.outward(clip, gear, WORK / a.motion)
    out = f if a.write else WORK / f"{a.motion}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    laid = dict(indent=1) if "\n" in text.strip() else dict(separators=(",", ":"))
    out.write_bytes((json.dumps(clip, ensure_ascii=False, **laid) + ("\n" if text.endswith("\n") else "")).encode("utf-8"))
    print(a.motion, "->", out, "|", said, "|", turned.get("off", ""), flush=True)
