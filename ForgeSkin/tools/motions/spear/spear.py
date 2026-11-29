"""Shared pieces of the spear inspect motions (gear 54, 70): the gun's measured hold, the shaft frame, hands on the shaft (slid
along it, turned about it, loosened off it), key writers sampled at 60 fps. Candidate to move into inspect_motion.py once a
second two-handed pole weapon needs it.

Spear gun frame: the shaft runs along gun +y (head at +y), on the gun's y axis (x = z = 0)."""
import json, math, re, subprocess, sys
from pathlib import Path
import numpy as np

TOOLS = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402
from inspect_motion import qmul, qinv, qrot, axis, qpart, r5, r6, smootherstep, times, unit, m2q  # noqa: E402,F401

ROOT = im.CHECKOUT
OUT = im.WORK / "inspect-motions" / "spear"  # scratch output and the per-gear hold cache
STEP = 1 / 60
v = im.vec
seg = im.ramp
Y = v([0, 1, 0])


def _objects(line):
    out, depth, start = [], 0, None
    for i, c in enumerate(line):
        if c == "{":
            if depth == 0:
                start = i
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                out.append(json.loads(line[start:i + 1]))
    return out


def _main_source():
    import inspect_trace
    return inspect_trace.source_root() / "forge-skin/inspect-rigs/guns"


def gear_data(g):
    cache = OUT / f"gear-{g}.json"
    if cache.exists():
        return json.loads(cache.read_text(encoding="utf-8"))
    env = dict(__import__("os").environ, PYTHONUTF8="1")
    out = subprocess.run([sys.executable, str(TOOLS / "inspect_trace.py"), "hold", str(g)], capture_output=True, text=True, env=env, cwd=ROOT).stdout
    d = {}
    for line in out.splitlines():
        objs = _objects(line)
        tag = line.split()[0] if line.strip() else ""
        if tag == "gun":
            d["hold"] = objs[0]
        elif tag in ("grip", "off"):
            d[tag] = {"view": objs[0], "gun": objs[1]}
        elif tag == "fingers":
            d.setdefault("fingers", {})[line.split()[1]] = objs[0]
        elif tag == "shoulders":
            nums = [float(x) for x in re.findall(r"-?\d+\.\d+", line)]
            d["shoulders"] = {"grip": nums[:3], "off": nums[3:6]}
    rb = json.loads(next(_main_source().glob(f"gun-{g}-*.json")).read_text(encoding="utf-8"))
    d["gunAt"], d["gunQ"] = rb["rig"]["gunAt"], rb["rig"]["gun"]
    d["arms"] = {"grip": rb["rig"]["gripArm"], "off": rb["rig"]["offArm"]}
    q, o = v(d["gunQ"]), v(d["gunAt"])
    d["gripIn"] = r6(qrot(qinv(q), v(d["grip"]["view"]["pos"]) - o))
    d["boxes"] = {}
    for m in rb["meshes"]:
        lo, hi = m.get("lo"), m.get("hi")
        if lo and hi and any(abs(x) > 1e-6 for x in lo + hi):
            d["boxes"][m["mesh"] or m["renderer"]] = {"lo": lo, "hi": hi}
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(d, indent=1), encoding="utf-8")
    return d


class Spear:
    def __init__(self, g):
        self.g = g
        self.d = d = gear_data(g)
        self.HP, self.HQ = v(d["hold"]["pos"]), v(d["hold"]["rot"])
        self.grip_in = v(d["gripIn"])
        # native hands in gun-origin coordinates (wrist) and gun axes (palm turn)
        self.native = {h: (v(d[h]["gun"]["pos"]) + self.grip_in, v(d[h]["gun"]["rot"])) for h in ("grip", "off")}
        self.fingers = d["fingers"]
        heads = [b for n, b in d["boxes"].items() if n.lower().startswith("head")]
        self.head = (min(b["lo"][1] for b in heads), max(b["hi"][1] for b in heads))
        self.shoulder = {h: v(d["shoulders"][h]) for h in ("grip", "off")}
        # the forearm's direction (elbow to wrist) in the native palm frame: an elbow goal that keeps it puts the forearm
        # where the game's own hold has it against the hand (no added twist)
        self.fore = {}
        for h in ("grip", "off"):
            arm = d["arms"][h]
            pq = v(d[h]["view"]["rot"])
            self.fore[h] = qrot(qinv(pq), unit(v(arm["wrist"]) - v(arm["elbow"])))

    def elbow_goal(self, hand, wrist, palm_q, bias=(0.0, 0.0, 0.0)):
        """An elbow goal for a hand at (wrist, palm turn) in the view: behind the wrist along the forearm direction the
        game's hold has against this palm, plus `bias` (view metres) to lean it."""
        return v(wrist) - qrot(palm_q, self.fore[hand]) * 0.3 + v(bias)

    # ---- the spear in the view
    def turn(self, d, zhint, roll=0.0):
        """The gun turn with its shaft (+y) along view direction d, its +z as near zhint as that allows, then rolled `roll`
        degrees about the shaft."""
        y = unit(v(d))
        z = unit(v(zhint) - y * np.dot(zhint, y))
        q = m2q(np.column_stack([np.cross(y, z), y, z]))
        return qmul(axis(y, roll), q) if roll else q

    def place(self, at_y, point, q):
        """Grip point (the gun key's pos) that puts the shaft point at gun y = at_y on view `point` with turn q."""
        origin = v(point) - qrot(q, v([0, at_y, 0]))
        return origin + qrot(q, self.grip_in)

    def point(self, gp, q, p_gun):
        """View position of a point given in gun-origin coordinates."""
        return gp - qrot(q, self.grip_in) + qrot(q, v(p_gun))

    def roll_in_hold(self, gp, q, deg, about_y=None):
        """Roll the spear `deg` about its own shaft, keeping the shaft point at gun y = about_y (default: grip point) still."""
        r = axis(qrot(q, Y), deg)
        piv = self.point(gp, q, [0, self.grip_in[1] if about_y is None else about_y, 0])
        o = gp - qrot(q, self.grip_in)
        q2 = qmul(r, q)
        o2 = piv + qrot(r, o - piv)
        return o2 + qrot(q2, self.grip_in), q2

    # ---- hands on the shaft (gun frame keys: pos from the grip point in gun axes)
    def on_shaft(self, hand, slide=0.0, roll=0.0, loose=0.0):
        """The hand's native grip slid `slide` m along the shaft and turned `roll` degrees about it; `loose` m backed off the
        shaft (a loosened ring the shaft turns or slides in). Returns (pos, rot) in the gun frame."""
        w0, q0 = self.native[hand]
        w = w0 + v([0, slide, 0])
        radial = v([w[0], 0, w[2]])
        if loose and np.linalg.norm(radial) > 1e-6:
            w = w + unit(radial) * loose
        R = axis(Y, roll)
        return qrot(R, w) - self.grip_in, qmul(R, q0)

    def to_view(self, gp, q, hg):
        return gp + qrot(q, hg[0]), qmul(q, hg[1])

    def from_view(self, gp, q, hv):
        return qrot(qinv(q), v(hv[0]) - gp), qmul(qinv(q), hv[1])

    def loose_fingers(self, hand, s=0.55, thumb=None):
        f = self.fingers[hand]
        out = {}
        for k, x in f.items():
            if k in ("thumb", "index", "middle", "ring", "little"):
                out[k] = [round(a * s, 3) for a in x]
            elif k == "splay":
                out[k] = x
            else:
                out[k] = round(x * (s if k == "oppose" else 1), 3)
        if thumb is not None:
            out["thumb"] = thumb
        return out


# ---- key writers
def gun_track(gun, t0, t1, end):
    keys = [{"t": 0.0}]
    for t in times(t0, t1):
        p, q = gun(t)
        keys.append({"t": round(float(t), 4), "in": "view", "pos": r5(p), "rot": r6(q)})
    return keys + [{"t": end}]


def hand_track(hand, t0, t1, end, sp=None, gun=None, side=None):
    """hand(t) -> None (skip) or dict(frame, pos, rot[, fingers][, elbow]). With sp, gun and side, a key with no elbow (or
    elbow "auto"; or a dict {"bias": [x, y, z]}) gets the goal that keeps the game's forearm-to-hand relation."""
    keys = [{"t": 0.0}]
    for t in times(t0, t1):
        h = hand(t)
        if h is None:
            continue
        if sp is not None and (h.get("elbow") is None or isinstance(h.get("elbow"), (str, dict))):
            if h["frame"] == "gun":
                gp, gq = gun(t)
                wv, qv = sp.to_view(gp, gq, (v(h["pos"]), v(h["rot"])))
            else:
                wv, qv = v(h["pos"]), v(h["rot"])
            bias = h["elbow"].get("bias", (0, 0, 0)) if isinstance(h.get("elbow"), dict) else (0, 0, 0)
            h = dict(h, elbow=sp.elbow_goal(side, wv, qv, bias))
        k = {"t": round(float(t), 4), "in": h["frame"], "pos": r5(h["pos"]), "rot": r6(h["rot"])}
        if h.get("fingers"):
            k["fingers"] = h["fingers"]
        if h.get("elbow") is not None:
            k["elbow"] = r5(h["elbow"])
        keys.append(k)
    return keys + [{"t": end}]


def fov_track(w, t0, t1, end):
    """itemFovScale from a 0..1 weight function and the widening it reaches."""
    return [{"t": 0.0, "scale": 1.0}] + [{"t": round(float(t), 4), "scale": round(float(w(t)), 5)} for t in times(t0, t1) if 0 < t < end] + [{"t": end, "scale": 1.0}]


def head_track(head, t0, t1, end, step=1 / 30):
    keys = [{"t": 0.0}]
    for t in times(t0, t1, step):
        p, e = head(t)
        keys.append({"t": round(float(t), 4), "pos": r5(p), "rot": r5(e)})
    return keys + [{"t": end}]


def blend_f(a, b, s):
    return im.blend_fingers(a, b, s)


def write(clip, name):
    out = OUT / f"{name}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(clip, separators=(",", ":")), encoding="utf-8")
    print("ok", out.name, "len", clip["gun"][-1]["t"])
    return out


def shortest(a, b):
    """The smallest turn taking direction a to direction b."""
    a, b = unit(v(a)), unit(v(b))
    c = np.cross(a, b)
    s, co = np.linalg.norm(c), float(np.dot(a, b))
    if s < 1e-9:
        return v([0, 0, 0, 1])
    return axis(c, math.degrees(math.atan2(s, co)))


def aim(sp, d, roll=0.0):
    """The hold turn carried the shortest way so the shaft runs along view direction d, then rolled about the shaft."""
    q = qmul(shortest(qrot(sp.HQ, Y), d), sp.HQ)
    return qmul(axis(unit(v(d)), roll), q) if roll else q


def mix(a, b, s):
    """Pose (point, turn) part way from a to b."""
    return a[0] + (b[0] - a[0]) * s, qpart(a[1], b[1], s)


def frame_q(fingers_dir, palm_normal, side="Left"):
    """A palm turn from where the fingers point and where the palm faces (view directions)."""
    x = -unit(v(fingers_dir))
    face = unit(v(palm_normal))
    face = unit(face - x * np.dot(face, x))
    y = -face if side == "Left" else face
    return m2q(np.column_stack([x, y, np.cross(x, y)]))


def spin_about(pose, centre, ax, deg):
    """A pose (point, turn) turned `deg` about the line through `centre` along `ax`."""
    r = axis(ax, deg)
    return v(centre) + qrot(r, pose[0] - v(centre)), qmul(r, pose[1])


def palm_point(hand_pose, local):
    """A point given in a hand's palm frame, in the view."""
    return hand_pose[0] + qrot(hand_pose[1], v(local))


def wrist_for(palm_local, at, q):
    """The wrist that puts the palm-frame point `palm_local` on view point `at` with palm turn q."""
    return v(at) - qrot(q, v(palm_local))


def entered(sp, T, look, lead=0.12, arc=(0.0, 0.0, 0.0)):
    """gun(t): the hold carried into the look path look(t) -> (grip point, turn) over T["in"], back over T["out"]; the turn
    leads the travel on the way in and trails it on the way out (the wrist rolls before the arm moves). `arc` bows the path
    (a half sine at mid travel: away from the eye, so the hands do not sweep past the lens)."""
    def gun(t):
        we = seg(t, *T["in"]) - seg(t, *T["out"])
        wr = seg(t, T["in"][0], T["in"][1] - lead) - seg(t, T["out"][0] + lead, T["out"][1])
        lp, lq = look(t)
        return sp.HP + (lp - sp.HP) * we + v(arc) * math.sin(math.pi * we), qpart(sp.HQ, lq, wr)
    return gun


def weight(T, t):
    return seg(t, *T["in"]) - seg(t, *T["out"])


def bound_hand(sp, hand, T, elbow, elbow0, slide=None, roll=None, loose=None, fingers=None):
    """A hand on the shaft in the gun frame all through, its elbow goal eased from the game's to `elbow` with the entry.
    slide/roll/loose/fingers: optional functions of t."""
    def f(t):
        w = weight(T, t)
        pos, rot = sp.on_shaft(hand, slide(t) if slide else 0.0, roll(t) if roll else 0.0, loose(t) if loose else 0.0)
        k = {"frame": "gun", "pos": pos, "rot": rot, "elbow": elbow if elbow in (None, "auto") else v(elbow0) + (v(elbow) - v(elbow0)) * w}
        if fingers:
            fs = fingers(t)
            if fs:
                k["fingers"] = fs
        return k
    return f


NATIVE_ELBOW = {"grip": [0.3825, -0.438, 0.0949], "off": [0.179, -0.563, 0.422]}


def assemble(sp, name, T, end, gun, grip, off, widen, head, cues, widen_fn=None):
    g0, g1 = T["in"][0], T["out"][1]
    clip = {"gear": [sp.g], "interpolation": "linear"}
    clip["gun"] = gun_track(gun, g0, g1, end)
    clip["grip"] = hand_track(grip, g0 + 0.1, g1 - 0.1, end, sp, gun, "grip")
    clip["off"] = hand_track(off, g0 + 0.1, g1 - 0.1, end, sp, gun, "off")
    clip["itemFovScale"] = fov_track(widen_fn or (lambda t: 1 + (widen - 1) * weight(T, t)), g0, g1, end)
    im.put_head(clip, head_track(head, g0, g1, end))
    clip["cues"] = cues
    return write(clip, f"{name}-{sp.g}")
