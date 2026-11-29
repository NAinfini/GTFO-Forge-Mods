"""pinch_fit.py <clip> <gear> <part> <time> [--ref CLIP,GEAR,PART,TIME]: where <part> must sit in the off hand at <time> to lie in
the owner's two-finger pinch with the fingers that hand has there. The pinch is the reference's (default rifle-round-catch-5 at 1.65 s,
the owner's own): the part's place and turn measured against the thumb and index tips, carried to this hand's thumb and index tips.
Prints the "in": "off" pos and rot for that part (for a layer entry's fine adjustment: the hand stays as it is) and the wrist then.
"""
import json
import sys
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation as R

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402

J = lambda x: json.loads(x) if isinstance(x, str) else x


def tips(clip, gear, part, t):
    """At t: the frame the off hand carries parts in (the off control, view axes), its thumb and index tips and the part, all in that frame."""
    c = json.loads(Path(clip).read_text(encoding="utf-8"))
    _, rows, _ = im._replay(str(clip), gear, f"{t:.4f}", "pinch-fit")
    r = rows[0]
    M = np.array(r["bones"]["LeftHand"]).reshape(4, 4)   # (a part "in": "off" rides the posed hand bone, as putback.py's bone())
    F = R.from_quat(im.qmul(im.m2q(M[:3, :3]), np.array(im.BONE_LEFT))), M[:3, 3]
    inv = lambda p: F[0].inv().apply(np.array(p) - F[1])
    bone = lambda n: np.array(r["bones"][n]).reshape(4, 4)[:3, 3]
    p = J(r["parts"])[list(c["parts"]).index(part)]
    return inv(bone("LeftThumb4")), inv(bone("LeftIndex4")), inv(p["at"]), F[0].inv() * R.from_quat(p["rot"]), J(r["wrist"])["off"]


def frame(T, I):
    """A frame on the two tips: the middle between them, x from the thumb to the index, y the hand's y off that line."""
    x = (I - T) / np.linalg.norm(I - T)
    y = np.array([0.0, 1.0, 0.0]) - x * x[1]
    y /= np.linalg.norm(y)
    return R.from_matrix(np.column_stack([x, y, np.cross(x, y)])), (T + I) / 2


def main():
    a = sys.argv[1:]
    clip, gear, part, t = a[0], int(a[1]), a[2], float(a[3])
    ref = (a[a.index("--ref") + 1] if "--ref" in a else str(im.CORE_INSPECT / "rifle-round-catch-5.json") + ",5,@round,1.65").split(",")
    T5, I5, C5, Q5, _ = tips(ref[0], int(ref[1]), ref[2], float(ref[3]))
    F5 = frame(T5, I5)
    T, I, C, Q, wrist = tips(clip, gear, part, t)
    F = frame(T, I)
    pos = F[1] + F[0].apply(F5[0].inv().apply(C5 - F5[1]))
    rot = F[0] * F5[0].inv() * Q5
    print("tips mm apart: ref %.1f, here %.1f" % (np.linalg.norm(I5 - T5) * 1000, np.linalg.norm(I - T) * 1000))
    print("part now", np.round(C, 5).tolist(), "moved by mm %.1f, turned deg %.1f" % (np.linalg.norm(pos - C) * 1000, np.degrees((rot * Q.inv()).magnitude())))
    print("wrist", wrist, "limits", im.LIMITS)
    print(json.dumps({"pos": [round(float(x), 5) for x in pos], "rot": [round(float(x), 6) for x in rot.as_quat()]}))


if __name__ == "__main__":
    main()
