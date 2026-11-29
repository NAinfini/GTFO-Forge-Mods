"""Default look-left/right of a two-handed gun (GUIDE §5.7): the left side first with the muzzle toward the screen's upper-left,
then the gun rolls about its handguard axis to show the right side, the muzzle still toward the upper-left, then back to the hold.

    python Mods/ForgeSkin/tools/motions/look_flip.py <base look id | base.json> <gear> <out.json> [--a S --b S --c S]
        [--roll DEG] [--bore X Y Z] [--k K] [--z M] [--grip-left SX SY] [--grip-right SX SY] [--grip-elbow-left X Y Z]
        [--grip-elbow-right X Y Z] [--off-elbow X Y Z] [--regrip S] [--lift M] [--off-from X Y Z] [--slide M]

The base look (Core, or a file: pass the original when Core already holds this script's output) gives the entry into the left-side
view, the framing (item view widening) and the cues; from its left-side view on, this script writes the rest. The gun turns the
least from the base's left view so the bore points along `--bore` (the SMG look's: muzzle to the upper-left, left side shown),
the grip point at `--grip-left` on screen `--z` m ahead with the item view widened `--k` times, held from --a; the roll (`--roll`,
default 128 about the bore, the SMG look's sense) runs --a..--b to show the right side with the grip at `--grip-right`; from --c
the gun unrolls and returns to the hold. Elbow goals: `--grip-elbow-*` offsets of the right elbow in each view, `--off-elbow` the
left elbow from the left wrist while looking.
The right hand stays where the game holds it. The left hand is written on the gun (gun frame) at the game's foregrip and rides
with it; around the middle of the roll it lifts `--lift` m and moves over `--regrip` s to its right-view hold: under the handguard as
it is in the right view, palm up cradling it, turned about the palm so the forearm comes from `--off-from`; it moves
back the same way around the middle of the unroll. `--slide` moves the left hand that far back along the gun (metres) while the
gun is turned, for a gun whose foregrip is out of reach.
"""
import argparse
import functools
import json
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402
import inspect_trace as trace  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "edit"))
from elbow_out import outward
from clear_fingers import gun_boxes  # noqa: E402

# The supporting left hand while the gun is looked at: an open C round the handguard (GUIDE 5.3: a cradle is a C, not a fist),
# eased in from the game's hold with the entry and back out with the return.
FINGERS = ("thumb", "index", "middle", "ring", "little")
# Points of the loosened fingers in the hand's frame (fingers along -x from the wrist, the palm facing -y): their middles and tips,
# and the thumb's root
FINGER_POINTS = [np.array(v) for v in ([-0.10, -0.015, 0.03], [-0.10, -0.015, -0.03], [-0.15, -0.025, 0.03], [-0.15, -0.025, -0.03],
                                       [-0.07, -0.03, 0.05], [-0.03, -0.025, 0.035])]
FINGER_TIPS = [np.array([-0.17, -0.01, z]) for z in (0.035, 0.012, -0.012, -0.035)] + [np.array([-0.11, -0.02, 0.07])]
SUPPORT = {"thumb": [0.1, 0.3, 0.3], "index": [0.2, 0.35, 0.25], "middle": [0.25, 0.4, 0.3], "ring": [0.3, 0.4, 0.3],
           "little": [0.35, 0.4, 0.3], "spread": 0.15, "oppose": 0.3}

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("base")
ap.add_argument("gear", type=int)
ap.add_argument("out")
ap.add_argument("--a", type=float, default=None, help="roll starts (default: base's left view end)")
ap.add_argument("--b", type=float, default=None, help="roll ends")
ap.add_argument("--c", type=float, default=None, help="return starts")
ap.add_argument("--e", type=float, default=0.65, help="entry into the left view ends")
ap.add_argument("--roll", type=float, default=128.0)
ap.add_argument("--bore", type=float, nargs=3, default=[-0.83, 0.47, 0.31], help="the bore's direction in the view while the left side shows (the SMG look's)")
ap.add_argument("--regrip", type=float, default=0.45, help="s the left hand takes to move to its right-view hold, and back")
ap.add_argument("--guard", type=float, default=0.03, help="m from the palm to the handguard's middle")
ap.add_argument("--lift", type=float, default=0.0, help="m the left hand lifts off the handguard while it moves")
ap.add_argument("--standoff", type=float, default=0.02, help="m the palm's middle keeps outside the outline of the gun's parts while it goes round (light contact)")
ap.add_argument("--edge-roll", type=float, default=30.0, help="deg the hand rolls onto its little-finger edge halfway round (thumb off the gun)")
ap.add_argument("--right-fingers", action="store_true", help="the right view's hold also keeps the fingers' reach off the attachments (not only the palm)")
ap.add_argument("--thumb", type=float, nargs=4, default=None, help="the holding thumb's three curls and its opposition (default: the cradle's)")
ap.add_argument("--hold-roll", type=float, default=0.0, help="deg the hand rolls onto its little-finger edge on the looking holds (the thumb's root off the part)")
ap.add_argument("--finger-lift", type=float, default=0.02, help="m at most the hand lifts further so its loosened fingers clear the parts on the way round")
ap.add_argument("--off-from", type=float, nargs=3, default=[-0.45, -0.8, -0.4], help="the way from the left wrist to its elbow (view) in the right view: the elbow goal; the cradling hand is turned to the forearm the arm solver then gives")
ap.add_argument("--slide", type=float, default=0.0)
ap.add_argument("--k", type=float, default=2.4, help="item view widening while looking")
ap.add_argument("--k-right", type=float, default=None, help="item view widening in the right view (default --k); a long gun may leave the frame")
ap.add_argument("--z-right", type=float, default=None, help="grip point's distance ahead of the eye in the right view (default --z)")
ap.add_argument("--round", type=float, default=None, help="deg the cradling hand goes round the handguard (default: searched)")
ap.add_argument("--cradle-tilt", type=float, default=0.6, help="how far the cradling palm faces away from the camera (0: straight up)")
ap.add_argument("--slide-right",type=float, default=0.0, help="m the left hand slides back along the gun to its right-view hold")
ap.add_argument("--grip-left", type=float, nargs=2, default=[0.35, -0.40], help="grip point on screen in the left view")
ap.add_argument("--grip-right", type=float, nargs=2, default=[0.42, -0.45], help="grip point on screen in the right view")
ap.add_argument("--grip-elbow-left", type=float, nargs=3, default=[0.0, 0.0, 0.0], help="right elbow goal offset in the left view")
ap.add_argument("--grip-elbow-right", type=float, nargs=3, default=[0.2, -0.05, -0.05], help="right elbow goal offset in the right view")
ap.add_argument("--off-elbow", type=float, nargs=3, default=None, help="set: the left elbow goal follows --off-from-left / --off-from while looking (the values are not used)")
ap.add_argument("--debug-left", action="store_true", help="print the left hand's palm normal and place round the handguard in the left view")
ap.add_argument("--round-left", type=float, default=None, help="deg the left view's hold goes round the handguard from the game's (default: searched)")
ap.add_argument("--left-up", type=float, default=1.0, help="weight of the palm facing up into the gun against the straight wrist, for the left view's hold")
ap.add_argument("--off-from-left", type=float, nargs=3, default=[-0.45, -0.85, 0.15], help="the way from the left wrist to its elbow (view) in the left view: the forearm from the lower left, elbow out")
ap.add_argument("--z", type=float, default=0.27, help="grip point's distance ahead of the eye while looking (m)")
ap.add_argument("--off-magazine", action="store_true", help="the holds keep off the magazine as off the attachments")
args = ap.parse_args()

base_path = im.CORE_INSPECT / f"{args.base}.json" if not args.base.endswith(".json") else Path(args.base)
base = json.loads(base_path.read_text(encoding="utf-8"))
T = base["gun"][-1]["t"]
a = args.a if args.a is not None else round(T * 0.36, 3)
b = args.b if args.b is not None else a + 0.6
c = args.c if args.c is not None else T - 1.25
e = args.e

work = im.WORK / "look_flip"
rows, gunfile = im.pose_clip(base, work / f"base-{base_path.stem}.json", args.gear)
times = np.array([im.row_time(r) for r in rows])


def row(t):
    return rows[int(np.argmin(np.abs(times - t)))]


def gun_view(r):
    return im._q(r["gun"]["rot"]), im._v(r["ctl"]["gun"]["at"])


Qh, Gh = gun_view(rows[0])
Qh_inv = im.qinv(Qh)

# The game's foregrip in the gun frame (from the grip point, gun axes), and the handguard axis point under the palm.
r0 = rows[0]
H0 = im._bone_at(r0["bones"]["LeftHand"])
Qhand0 = im.qmul(im._q(r0["bones"]["LeftHand"]["rot"]) if isinstance(r0["bones"]["LeftHand"], dict)
                 else im.m2q(im._bone_axes(r0["bones"]["LeftHand"])), im.BONE_LEFT)
Qg0_inv = im.qinv(Qh)
hand_p = im.qrot(Qg0_inv, H0 - Gh)
hand_q = im.qmul(Qg0_inv, Qhand0)
palm_mid = hand_p + im.qrot(hand_q, [-0.05, 0.0, 0.0])

def hold_hand(side, bone_q):
    """The game's hold of one hand: (wrist from the grip point in gun axes, palm turn in gun axes, the forearm from the wrist to
    the elbow in the palm's axes). Keeping that forearm on the hand keeps the wrist as the game bends it while the gun turns."""
    b = r0["bones"]
    w = im._bone_at(b[side + "Hand"])
    q = im.qmul(im.m2q(im._bone_axes(b[side + "Hand"])), bone_q)
    fore = im.qrot(im.qinv(q), im._bone_at(b[side + "LowerArm"]) - w)
    return im.qrot(Qg0_inv, w - Gh), im.qmul(Qg0_inv, q), fore


_, _, fore_left = hold_hand("Left", im.BONE_LEFT)
grip_p, grip_q, fore_right = hold_hand("Right", im.BONE_RIGHT)


def tilt_to(q, g, deg_target):
    """The picture-plane turn (about the view z through the grip point) that points the muzzle `deg_target` on screen."""
    z = im.qrot(q, [0, 0, 1])
    p1 = g + 0.3 * z
    d = np.array([p1[0] / p1[2] - g[0] / g[2], p1[1] / p1[2] - g[1] / g[2]])
    return deg_target - math.degrees(math.atan2(d[1], d[0]))


ss = lambda u: im.smootherstep(min(1.0, max(0.0, u)))
QLa, GLa = gun_view(row(a))
# The left view: the bore along `--bore` (view), turned the least from the base's left view, then rolled about the bore so the
# gun's left side faces the camera squarely (its top stays up).
za, zt = im.qrot(QLa, [0, 0, 1]), im.unit(args.bore)
cross = np.cross(za, zt)
D = im.axis(cross, math.degrees(math.asin(min(1.0, np.linalg.norm(cross))))) if np.linalg.norm(cross) > 1e-6 else np.array([0, 0, 0, 1.0])
if za @ zt < 0:
    D = im.axis(cross, 180 - math.degrees(math.asin(min(1.0, np.linalg.norm(cross)))))
QL = im.qmul(D, QLa)
psi = max(range(-180, 180), key=lambda d: im.qrot(im.qmul(im.axis(zt, d), QL), [1, 0, 0])[2])
D = im.qmul(im.axis(zt, psi), D)
QL = im.qmul(D, QLa)

# Framing: the item view widened to --k while looking, the grip point at --grip-left (left view) and --grip-right (right view) on
# screen (-1..1 across and up) at the base's depth.
native_tan = rows[0]["viewTanHalf"]
aspect = 16 / 9
depth = args.z


k_right = args.k if args.k_right is None else args.k_right
z_right = depth if args.z_right is None else args.z_right


def on_screen(sx, sy, k, z):
    tan = native_tan * k
    return np.array([sx * z * tan * aspect, sy * z * tan, z])


GL, GR = on_screen(*args.grip_left, args.k, depth), on_screen(*args.grip_right, k_right, z_right)
print(f"left view: bore {np.round(im.qrot(QL, [0, 0, 1]), 2)}, gun x {np.round(im.qrot(QL, [1, 0, 0]), 2)}, y {np.round(im.qrot(QL, [0, 1, 0]), 2)},"
      f" grip {np.round(GL, 3)} -> right view grip {np.round(GR, 3)}")

fov_base = base.get("itemFovScale") or [{"t": 0, "scale": 1}, {"t": T, "scale": 1}]
fs = lambda t: float(np.interp(t, [k["t"] for k in fov_base], [k["scale"] for k in fov_base]))


def entry(t):
    return ss((t - 0.1) / (e - 0.1))


def back(t):
    return ss((t - (c + 0.15)) / (T - 0.12 - (c + 0.15)))


def roll_of(t):
    if t < c:
        return args.roll * ss((t - a) / (b - a))
    return args.roll * (1 - ss((t - c) / 0.6))


def pose(t):
    """The base's entry turned to the left view and moved to its framing; held from a; rolled about the bore over a..b (the grip
    point going over to the right view's place); from c unrolled and back to the hold."""
    if t <= a:
        q, g = gun_view(row(t))
        w = entry(t)
        q, g = im.qmul(im.qpart(np.array([0, 0, 0, 1.0]), D, w), q), g + (GL - GLa) * w
    else:
        s = back(t)
        q, g = im.qpart(QL, Qh, s), GL + (Gh - GL) * s
    phi = roll_of(t)
    R = im.axis(im.qrot(q, [0, 0, 1]), phi)
    return im.qmul(R, q), g + (GR - GL) * (phi / args.roll) * (1 - back(t)), phi


def slide_of(t):
    if args.slide == 0:
        return 0.0
    return args.slide * min(ss((t - (e - 0.3)) / 0.5), 1 - ss((t - (c + 0.2)) / 0.6))


# The left hand's right-view hold: under the handguard in the right view, palm up cradling it, turned about
# the palm's normal so the wrist and forearm come from `--off-from` (the lower left). The hand goes round the handguard (about the
# gun's z through the middle of the gun's section where the hand slides to) and turns about its palm; both are searched.
QRv = pose(b)[0]
print(f"right view: gun up {np.round(im.qrot(QRv, [0, 1, 0]), 2)}, bore {np.round(im.qrot(QRv, [0, 0, 1]), 2)}, palm normal at the hold {np.round(im.qrot(QRv, im.qrot(hand_q, [0, -1, 0])), 2)}")
n_palm = im.qrot(hand_q, [0.0, -1.0, 0.0])
# What the support hand never holds, matched in lower case: every sight, scope, light or laser the guns carry (Sight_*, IronSights_*,
# IronSight_10, g_ironsight_hologlass, Gun_Light_*, PEQ_1); with --off-magazine the magazine too (where the slide would put the
# cradling palm on it).
ATTACHMENTS = ("sight", "scope", "light", "peq", "laser")
attachment = lambda n: any(k in n.lower() for k in ATTACHMENTS)
magazine = lambda n: n.lower().startswith(("mag_", "cartridge", "catridge"))


BOXES = gun_boxes(rows, gunfile)  # (mesh name, its box's corners in the gun frame), from the base's first frame


def section_middle(z):
    """The middle (gun frame, x and y) and half size of the boxes of the gun's long meshes (receiver, handguard, barrel: 12 cm or
    more along the bore; magazines, drums and sights are left out) that span `z` along the bore."""
    lo_xy, hi_xy = np.full(2, np.inf), np.full(2, -np.inf)
    for n, g in BOXES:
        if np.ptp(g[:, 2]) >= 0.12 and g[:, 2].min() <= z <= g[:, 2].max() and not magazine(n) and not attachment(n):
            lo_xy, hi_xy = np.minimum(lo_xy, g[:, :2].min(0)), np.maximum(hi_xy, g[:, :2].max(0))
    if not np.all(np.isfinite(lo_xy)):
        print(f"no gun mesh spans z {z:.3f}: the hand goes round its palm's own middle")
        return palm_mid[:2], np.zeros(2)
    return (lo_xy + hi_xy) / 2, (hi_xy - lo_xy) / 2


def clear_of_attachments(slide, name, side, fingers=True):
    """The slide (m back along the bore) nearest `slide` that keeps the hand (the palm's width, 4.5 cm either way along the bore, or
    as far as the game hold's fingers reach) off every attachment
    (and with --off-magazine the magazine) on the hand's side of the gun or beside it (`side`, gun x and y from the section's middle
    towards the palm) and still on the gun's body (handguard ahead of them, or receiver behind): the support hand never holds an attachment."""
    side = im.unit(np.r_[side[:2], 0.0])[:2]
    spans = []
    for n, g in BOXES:
        if attachment(n) or (args.off_magazine and magazine(n)):
            mid = g.mean(0)
            # (beside the palm too: the cradling fingers wrap up the gun's sides; only the far side is out of their reach)
            if im.unit(np.r_[mid[:2] - section_middle(mid[2])[0], 0.0])[:2] @ side > -0.3:
                spans.append((g[:, 2].min() - 0.005, g[:, 2].max() + 0.005))
    # from 30 cm ahead of the hold back to 16 cm ahead of the trigger hand's grip (z 0), so the two hands never touch
    # the hand's reach along the bore from the palm's middle: the palm's width and (for a hold turned as the game's) its fingers
    reach_z = [palm_mid[2] - (hand_p + im.qrot(hand_q, f))[2] for f in FINGER_POINTS + FINGER_TIPS] if fingers else [0.0]
    back, ahead = max(0.045, max(reach_z)), max(0.045, -min(reach_z))
    for s_ in sorted(np.arange(-0.3, palm_mid[2] - 0.16, 0.005), key=lambda v: abs(v - slide)):
        z = palm_mid[2] - s_
        if all(z + ahead < lo or z - back > hi for lo, hi in spans) and np.any(section_middle(z)[1] > 0):
            if abs(s_ - slide) > 1e-6:
                print(f"{name}: the support hand slides {s_:.3f} m instead of {slide:.3f} m to stay off the attachments"
                      f" (palm at z {palm_mid[2]:.3f}, attachments span z {[(round(lo, 3), round(hi, 3)) for lo, hi in spans]})")
            return float(s_)
    print(f"{name}: no place on the body clear of the attachments; {slide:.3f} m kept")
    return slide


# the left view keeps the game hold's side of the gun; the right view cradles from below the view
# (each from the slide asked for: the left view's move to clear its side's attachments does not carry into the right view)
_asked = args.slide
args.slide = clear_of_attachments(args.slide, "left view", palm_mid[:2] - section_middle(palm_mid[2])[0])
args.slide_right = clear_of_attachments(_asked + args.slide_right, "right view", im.qrot(im.qinv(QRv), [0.0, -1.0, 0.0]), args.right_fingers) - args.slide
mid_xy, _ = section_middle(palm_mid[2] - args.slide - args.slide_right)
centre = np.r_[mid_xy, palm_mid[2]]
print(f"the hand goes round the gun's section middle {np.round(centre, 3)} (palm {np.round(palm_mid, 3)})")
BOX_LIMITS = [(g.min(0), g.max(0)) for _, g in BOXES]  # every part's box (gun frame), for where the fingers go halfway round


@functools.lru_cache(maxsize=None)
def section_at(z_mm):
    """At `z_mm` along the bore, over the palm's length (5 cm either way, in 1 cm slices, so nothing jumps where a part begins or
    ends): the section's middle (gun x, y) averaged, and per slice the boxes (x, y) of the parts there, all of them (magazines,
    drums and attachments too) and the gun's body only."""
    z = z_mm / 1000
    dzs = np.arange(-0.05, 0.051, 0.01)
    mid = np.mean([section_middle(z + dz)[0] for dz in dzs], axis=0)
    slices = []
    for dz in dzs:
        here = [(n, g[:, :2].min(0), g[:, :2].max(0)) for n, g in BOXES if g[:, 2].min() <= z + dz <= g[:, 2].max()]
        slices.append(([(lo, hi) for _, lo, hi in here], [(lo, hi) for n, lo, hi in here if not magazine(n) and not attachment(n)]))
    return mid, slices


def outline(u, z, body=False):
    """How far from the section's middle at `z` the gun's parts reach in the gun-frame direction `u` (x, y): where a ray that way
    leaves the last part box it goes through (the outline follows the parts, not their joint hull, so a drum does not hold the hand
    off the barrel beside it): the most over the palm's length, which the way round keeps outside. `body`: the gun's body only (no
    magazine or attachment), averaged over the palm's length, what a hold rests on (smoothly, as the hold slides along)."""
    mid, slices = section_at(int(round(z * 1000)))
    total, most = 0.0, 0.0
    for every, bodies in slices:
        far = 0.0
        for lo, hi in (bodies if body else every):
            t0, t1 = -np.inf, np.inf
            for k in range(2):
                if abs(u[k]) < 1e-9:
                    if not lo[k] <= mid[k] <= hi[k]:
                        t0, t1 = np.inf, -np.inf
                    continue
                a_, b_ = (lo[k] - mid[k]) / u[k], (hi[k] - mid[k]) / u[k]
                t0, t1 = max(t0, min(a_, b_)), min(t1, max(a_, b_))
            if t1 >= max(t0, 0.0):
                far = max(far, t1)
        total, most = total + far, max(most, far)
    return total / len(slices) if body else most
want = im.unit(args.off_from)


def placed(round_deg, spin_deg):
    r1 = im.axis(n_palm, spin_deg)
    p, q = palm_mid + im.qrot(r1, hand_p - palm_mid), im.qmul(r1, hand_q)
    r2 = im.axis([0.0, 0.0, 1.0], round_deg)
    return centre + im.qrot(r2, p - centre), im.qmul(r2, q), im.qrot(r2, n_palm)


rounds = range(-180, 180, 4) if args.round is None else [args.round]


def score(rs):
    p, q, n = placed(*rs)
    # The palm faces up at the gun, and away from the camera by --cradle-tilt: the hand cradles it from below on the near side, in view.
    up = im.qrot(QRv, n) @ im.unit([0.0, 1.0, args.cradle_tilt])
    fore = im.unit(im.qrot(im.qmul(QRv, q), fore_left)) @ want  # the game's forearm on that hand: a straight wrist
    return up + fore


# The left view's hold: the game's hold turned a little round the handguard and about the palm so the game's forearm on that hand
# comes from `--off-from-left` (the lower left, elbow out): a straight wrist instead of the hold bent against a forearm from below.
QLv = pose(a)[0]
want_left = im.unit(args.off_from_left)


def left_fit(rs):
    """How well (round, spin) holds in the left view: the forearm along `want_left` (a straight wrist) with the palm under or
    beside the handguard facing up into it, never over the camera side of the gun."""
    p, q, n = placed(*rs)
    up = im.qrot(QLv, n) @ im.unit([0.0, 1.0, args.cradle_tilt])
    near =-im.qrot(QLv, p - centre)[2]  # how far the palm sits on the camera's side of the handguard's middle
    return (im.unit(im.qrot(im.qmul(QLv, q), fore_left)) @ want_left + args.left_up * up - abs(rs[0]) / 360
            - 40 * max(0.0, near - 0.01))


def left_hold():
    rs_ = range(-90, 91, 4) if args.round_left is None else [args.round_left]
    return max(((r, s_) for r in rs_ for s_ in range(-180, 180, 4)), key=left_fit)


LEFT = left_hold()
if args.debug_left:
    for r_ in range(-180, 180, 30):
        _, q_, n_ = placed(r_, 0)
        print(f"  round {r_}: palm normal (view) {np.round(im.qrot(QLv, n_), 2)}, palm at {np.round(im.qrot(QLv, placed(r_, 0)[0] - centre), 3)}")
    for r_ in range(-30, 91, 10):
        s_ = max(range(-180, 180, 4), key=lambda v: left_fit((r_, v)))
        p_, q_, n_ = placed(r_, s_)
        print(f"  round {r_} spin {s_}: fit {left_fit((r_, s_)):.2f}, forearm {im.unit(im.qrot(im.qmul(QLv, q_), fore_left)) @ want_left:.2f},"
              f" palm normal (view) {np.round(im.qrot(QLv, n_), 2)}, near {-im.qrot(QLv, p_ - centre)[2]:.3f}")
print(f"left view: the left hand turns {LEFT[0]} deg round the handguard and {LEFT[1]} deg about its palm (forearm from the lower left)")
best = max(((r, s_) for r in rounds for s_ in range(-180, 180, 4)), key=score)
regrip_p, regrip_q, _ = placed(*best)
print(f"left hand regrips {best[0]} deg round the handguard, turned {best[1]} deg about its palm, for the right view")
m_on, m_off = (a + b) / 2, c + 0.3


def regrip_of(t):
    """0 at the game's hold, 1 at the right-view hold: the move runs --regrip s around the middle of the roll, and back around the
    middle of the unroll."""
    h = args.regrip / 2
    return ss((t - (m_on - h)) / args.regrip) * (1 - ss((t - (m_off - h)) / args.regrip))


step = 1 / 60
first = next(k["t"] for k in base["gun"] if "rot" in k)


def elbow_for(q, g, p, hq, fore):
    """The elbow goal (view) that keeps the forearm where the game's hold has it against the hand."""
    return im.r5(g + im.qrot(q, p) + im.qrot(im.qmul(q, hq), fore))


PALM = np.array([-0.05, 0.0, 0.0])  # the palm's middle in the hand's frame


def reach_at(v, z, body=False):
    """The outline's reach in the direction `v` at `z`, averaged over 25 deg either way (the hand eases over a part's edge instead
    of jumping onto it)."""
    return np.mean([outline(np.array([v[0] * math.cos(x) - v[1] * math.sin(x), v[0] * math.sin(x) + v[1] * math.cos(x)]), z, body)
                    for x in np.radians(np.arange(-25, 26, 5))])


def from_section(p):
    """The point's offset (gun x, y) from the section's middle where it lies along the bore."""
    return p[:2] - section_at(int(round(p[2] * 1000)))[0]


# How far the game's own hold keeps the palm's middle outside the outline: the contact every hold is seated at.
_d = from_section(palm_mid)
SEAT = float(np.linalg.norm(_d) - reach_at(im.unit(_d), palm_mid[2], True))
print(f"the game's hold keeps the palm's middle {SEAT * 1000:.0f} mm outside the gun body's outline: every hold is seated there")


def way_round(r, turn, e=1.0, dz=0.0):
    """The hand `r` of the way from the left view's hold (`e` of the way there from the game's) round to the right view's (turned
    `turn` deg in all about the gun's z), slid `dz` m back along the bore; on each hold seated on the outline of the parts beside it
    as the game's hold is (SEAT), on the way round riding it at --standoff; and how far it was moved out (+) or in (-)."""
    rd, sp = LEFT[0] * e * (1 - r) + turn * r, LEFT[1] * e * (1 - r) + best[1] * r
    # On the way round the hand turns about its palm so the fingers lie along the bore (they slide along the gun instead of
    # curling across its top), and turns back onto each hold.
    m = ss(r / 0.35) * ss((1 - r) / 0.35)
    p, hq, _ = placed(rd, sp + ALONG * m)
    # ...and rolls onto the little-finger edge, the thumb side lifted off the gun, turning about the palm's middle
    mid = p + im.qrot(hq, PALM)
    # (on the holds by --hold-roll, which lifts the thumb's root off the part the palm cradles)
    hq = im.qmul(hq, im.axis([1.0, 0.0, 0.0], -(args.edge_roll * m + args.hold_roll * e * (1 - m))))
    p = mid - im.qrot(hq, PALM) - np.array([0.0, 0.0, dz])
    pm = p + im.qrot(hq, PALM)
    d = from_section(pm)
    rad = np.linalg.norm(d)
    push = 0.0
    if rad > 1e-6:
        # The palm sits on the outline (in or out to it): on a hold where the game's hold would, so a hold slid onto a narrower or
        # wider part of the gun still rests on it; on the way at --standoff, sliding round the gun, never through it or far off.
        u = d / rad
        w_mid = ss(r / 0.4) * ss((1 - r) / 0.4)
        reach = reach_at(u, pm[2])
        push = reach + args.standoff - rad
        # ...and the loosened fingers lift off what they would curl into, by at most --finger-lift (a light lift, not a float)
        need = 0.0
        for f in FINGER_POINTS:
            x = p + im.qrot(hq, f) + np.r_[u * push, 0.0]
            fd = from_section(x)
            fr = np.linalg.norm(fd)
            if fr > 1e-6:
                need = max(need, (reach_at(fd / fr, x[2]) + 0.005 - fr) * max(0.0, (fd / fr) @ u))
        # (the seat comes in with the entry and goes with the return: the game's hold is kept at the ends)
        # (a hold only moves out onto a wider section: in toward the body it would put the thumb into a magazine beside it)
        push = (push + min(need, args.finger_lift)) * w_mid + max(0.0, reach_at(u, pm[2], True) + SEAT - rad) * e * (1 - w_mid)
        p = p + np.r_[u * push, 0.0]
    return p, hq, push


hold_fingers = trace.hold_fingers(args.gear)
CRADLE = dict(SUPPORT)
if args.thumb:  # the holding thumb's own curls and opposition (tucked in off a thick receiver)
    CRADLE["thumb"], CRADLE["oppose"] = [float(x) for x in args.thumb[:3]], float(args.thumb[3])


def build():
    """The clip's tracks."""
    # The short way round (the long way turns the hand too fast for the regrip's time).
    turn = best[0]
    global ALONG  # how far the hand turns about its palm halfway round: the turn whose fingers go least into the gun's parts

    def into_parts(dl):
        global ALONG
        ALONG = dl
        p_, hq_, _ = way_round(0.5, turn, 1.0, args.slide + args.slide_right * 0.5)
        depth = 0.0
        for f in FINGER_POINTS + FINGER_TIPS:
            x = p_ + im.qrot(hq_, f)
            for lo, hi in BOX_LIMITS:
                depth += max(0.0, min(np.min(x - lo), np.min(hi - x)))
        return depth + abs(dl) / 3000  # the least turn among equally clear ones
    ALONG = float(min(range(-120, 121, 4), key=into_parts))
    print(f"halfway round the left hand turns {ALONG:.0f} deg about its palm (fingers {into_parts(ALONG) * 1000:.0f} mm into parts)")
    print(f"left hand goes {turn:.0f} deg round the gun (pushed out at most {max(way_round(r_, turn, 1.0, args.slide + args.slide_right * r_)[2] for r_ in np.linspace(0, 1, 41)) * 1000:.0f} mm)")
    gun_keys, off_keys, grip_keys = [{"t": 0.0}], [{"t": 0.0}], [{"t": 0.0}]
    t = first
    while t < T - 0.1:
        q, g, phi = pose(t)
        gun_keys.append({"t": round(t, 5), "in": "hold", "pos": im.r6(g - Gh), "rot": im.r6(im.qmul(q, Qh_inv))})
        # The left hand rides on the gun in the game's hold, and lifts and moves over to its right-view hold while the gun turns.
        r = regrip_of(t)
        # The hand goes round the gun (not through it) and turns about its palm on the way.
        w = entry(t) * (1 - back(t))
        p, hq, _ = way_round(r, turn, w, slide_of(t) + args.slide_right * r)
        p = p + im.qrot(hq, [0.0, args.lift * math.sin(math.pi * r), 0.0])
        elbow = np.array(elbow_for(q, g, p, hq, fore_left))
        if args.off_elbow is not None:
            # The forearm comes from `--off-from-left` in the left view and from `--off-from` in the right view; the hand was turned
            # in each to line up with it (a straight wrist).
            off = (want_left * (1 - r) + im.unit(args.off_from) * r) * np.linalg.norm(fore_left)
            elbow = elbow + (g + im.qrot(q, p) + off - elbow) * w
        # the fingers loosen while the hand slides round (they would curl into what it passes), and close again on each hold
        fingers = im.blend_fingers(hold_fingers, dict(CRADLE, splay=hold_fingers.get("splay", [0.0] * 4)), entry(t) * (1 - back(t)))
        loose = 1 - ss(math.sin(math.pi * r) / 0.8)  # flat along the bore through the middle of the change
        fingers = {k: ([round(c_ * loose, 4) for c_ in v] if k in FINGERS else round(v * loose, 4) if k == "oppose" else v)
                   for k, v in fingers.items()}  # the thumb lies alongside too
        off_keys.append({"t": round(t, 5), "in": "gun", "pos": im.r6(p), "rot": im.r6(hq), "elbow": im.r5(elbow), "fingers": fingers})
        # The right hand stays on the grip (the game's hold); its elbow goes out to the right as the gun rolls (the SMG look's).
        u = min(1.0, max(0.0, phi / args.roll)) if args.roll else 0.0
        el = np.array(args.grip_elbow_left) * entry(t) * (1 - back(t)) * (1 - u) + np.array(args.grip_elbow_right) * u
        grip_keys.append({"t": round(t, 5), "in": "hold", "pos": [0, 0, 0], "rot": [0, 0, 0, 1], "elbow": im.r5(el)})
        t += step
    for keys in (gun_keys, off_keys, grip_keys):
        keys.append({"t": T})

    # The item view widens with the entry as the base's does, holds --k while looking and narrows with the return.
    fa = fs(a)
    fov = []
    for i in range(1, int(T * 30) + 1):
        t = i / 30
        if t >= T - 0.05:
            break
        if t <= a:
            u = (fs(t) - 1) / (fa - 1) if abs(fa - 1) > 1e-6 else entry(t)
            v = 1 + (args.k - 1) * min(1.0, max(0.0, u))
        else:
            kv = args.k + (k_right - args.k) * ss(2 * roll_of(t) / args.roll)  # narrowed by mid-roll: the near left arm never fills the wide view
            v = kv + (1 - kv) * back(t)
        fov.append({"t": round(t, 5), "scale": round(v, 5)})
    fov = [{"t": 0.0, "scale": 1.0}] + fov + [{"t": T, "scale": 1.0}]

    cues = [k for k in base.get("cues", []) if k["t"] < a] + [{"t": round(a + 0.05, 3), "cue": "turn"}]
    return {"gear": base["gear"], "gun": gun_keys, "grip": grip_keys, "off": off_keys, "itemFovScale": fov, "cues": cues}


out = build()
# The arm solver puts the elbow where the shoulder lets it, so the forearm in the right view is read back from the posed clip and
# the cradling hand turned again to line up with it; a few rounds settle it.
for _ in range(3):
    posed, _ = im.pose_clip(out, work / f"regrip-check-{base_path.stem}.json", args.gear)
    held = min(posed, key=lambda r_: abs(im.row_time(r_) - (b + c) / 2))["bones"]
    want = im.unit(im._bone_at(held["LeftLowerArm"]) - im._bone_at(held["LeftHand"]))
    held_left = min(posed, key=lambda r_: abs(im.row_time(r_) - (a + m_on - args.regrip / 2) / 2))["bones"]
    want_left = im.unit(im._bone_at(held_left["LeftLowerArm"]) - im._bone_at(held_left["LeftHand"]))
    LEFT = left_hold()
    best = max(((r_, s_) for r_ in rounds for s_ in range(-180, 180, 4)), key=score)
    regrip_p, regrip_q, _ = placed(*best)
    out = build()
print(f"left hand cradles at {best[0]} deg round the handguard, turned {best[1]} deg about its palm, forearm {np.round(want, 2)}")
# The owner's elbow rule for both arms (left elbow left, forearm into the picture from the hand's left; the right mirrored).
for track, said in outward(out, args.gear, work / f"elbow-{base_path.stem}").items():
    print(f"elbow rule, {track}: {said}")
Path(args.out).parent.mkdir(parents=True, exist_ok=True)
Path(args.out).write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
print(f"wrote {args.out}: {len(out['gun'])} gun keys, roll {args.roll:.0f} over {a:.2f}-{b:.2f}, return from {c:.2f}, length {T:.3f}")
