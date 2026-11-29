"""Turns every elbow goal of a Core inspect clip to the arm's own side (inspect_motion.outward_goal): the left elbow left, its
forearm into the picture from the left of the hand; the right arm mirrored. The hands do not move; only the bend of the upper arm
and forearm that reaches them changes. Keys on the game's hold (elbow relative to the hold) and keys with no elbow goal are left
as they are and counted. Not for clips under the owner's layer: those take the same rule through gtfo.choose_elbow.
usage: python elbow_out.py <motion-id>... [--write]   (without --write the clip goes to artifacts/work/elbow-out/<id>.json)"""
import sys, json, re
from pathlib import Path
import numpy as np

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im

CORE = TOOLS.parent / "Core" / "inspect"
WORK = TOOLS.parents[2] / "artifacts" / "work" / "elbow-out"


def outward(clip, gear, work):
    rows, _ = im.pose_clip(clip, work / "posed.json", gear)
    tan = rows[0]["viewTanHalf"]
    said = {}
    for track, side in (("off", "Left"), ("grip", "Right")):
        b = rows[0]["bones"]
        upper = float(np.linalg.norm(im._bone_at(b[f"{side}LowerArm"]) - im._bone_at(b[f"{side}UpperArm"])))
        fore = float(np.linalg.norm(im._bone_at(b[f"{side}Hand"]) - im._bone_at(b[f"{side}LowerArm"])))
        turned = kept = skipped = 0
        most = 0.0
        for k in clip.get(track, []):
            if "elbow" not in k or k.get("in") == "hold":
                skipped += "pos" in k
                continue
            r = rows[max(0, min(len(rows) - 1, round(k["t"] * 60)))]
            at = lambda n: im._bone_at(r["bones"][side + n])
            ahead = at("Middle1") - at("Hand")
            across = at("Index1") - at("Pinky1")
            thumb = across - im.unit(ahead) * np.dot(across, im.unit(ahead))
            g, a = im.outward_goal(at("UpperArm"), at("Hand"), upper, fore, k["elbow"], side == "Right", tan, hand=(ahead, thumb))
            if a:
                k["elbow"] = im.r5(g)
                turned += 1
                most = max(most, abs(a))
            else:
                kept += 1
        said[track] = f"{turned} goals turned (up to {most:.0f} deg), {kept} already outward, {skipped} keys without a view goal left as they are"
    return said


if __name__ == "__main__":
    write = "--write" in sys.argv
    for m in [a for a in sys.argv[1:] if not a.startswith("--")]:
        f = CORE / f"{m}.json"
        text = f.read_text(encoding="utf-8")
        clip = json.loads(text)
        said = outward(clip, int(re.search(r"-(\d+)$", m).group(1)), WORK / m)
        out = f if write else WORK / f"{m}.json"
        out.parent.mkdir(parents=True, exist_ok=True)
        laid = dict(indent=1) if "\n" in text.strip() else dict(separators=(",", ":"))  # (the file's own layout)
        out.write_bytes((json.dumps(clip, ensure_ascii=False, **laid) + ("\n" if text.endswith("\n") else "")).encode("utf-8"))
        print(m, "->", out, "|", "; ".join(f"{t}: {s}" for t, s in said.items()), flush=True)
