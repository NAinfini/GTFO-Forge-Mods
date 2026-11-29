"""A magazine check on the owner's 11-28 rule (GUIDE §5.6), per gun, under the action table's layer:
python Mods/ForgeSkin/tools/edit/mag_hold.py <motion> [--elbows] [--write]

The left hand closes on the magazine at the start of the base's hold on it and keeps one grip until it lets go
(inspect_motion.hold_part): straight out along the magazine's own axis, up into the picture with one turn of the wrist that shows
the rounds, back the same way and straight home. The magazine is keyed in the palm the whole time; only the hand has a path. The
base's approach and leave are bent onto that grip on one eased path each. Elbow goals are left to the solver (the owner: only the
hand is set) unless --elbows keeps the base's. The new base and the layer without the off hand's old @mag and view entries are built
into artifacts/work/inspect-layer/<motion>/<motion>.json (lay_common.finish); --write writes Core and saves the layer.

Per gun (GUNS below): the grip ("pull": the owner's pull grip fitted by owner_grips in the magazine's own axes, or a hand key on
@mag with fingers; optional "turn": (degrees, axis) turns the hand round the magazine's own axis through its box centre,
"lay": degrees about the palm's normal, "roll": degrees about the hand's finger line (raises the wrist, the thumb toward the
long axis), "press": metres along the palm normal, "fingers": shape overrides), how far out the magazine comes (m; default OUT of its own length), and the show: the magazine's pivot in the view, its top tilted
toward the camera, leaned right and turned about its own up (degrees; + turns its front face to the left), set at the gun's pose when the lift
ends; "owner_part": a time where the owner's layer holds an entry of the magazine in the off hand and one of that hand in the gun:
his magazine-in-hand is the grip for the whole hold (his fingers), his frame the show, and the way in goes straight from the game's
hold; "hold": (t0, t1) when the base's keys on @mag do not span the whole hold. A gun without an entry takes DEFAULT. Times come from the base: the hold on @mag and the cue that seats it (mag-seat or
mag-slap)."""
import copy, json, sys
from pathlib import Path
import numpy as np

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
sys.path.insert(0, str(TOOLS / "layer"))
import inspect_motion as im  # noqa: E402
import owner_grips as og  # noqa: E402
from lay_common import L, PROJECT, frame_at, finish, motion_file, seen  # noqa: E402
from mag_leave import PALM  # noqa: E402

OWNER41 = ("rifle-mag-check-41@1.967", "box")  # the owner's 41 grip (his layer entry at 1.967 s), fitted onto each gun's magazine
DEFAULT = {"grip": "pull", "turn": (-30, "y"), "show": ([-0.04, -0.02, 0.32], 30, 20, -55)}
OUT = 0.56  # of the magazine's own length: out of the well
GUNS = {
    # the owner's grip (his layer entry at 1.967 s) and the show he picked on 11-28 (wrist near neutral, the rounds to the camera)
    "rifle-mag-check-41": {"owner": 1.967, "out": 0.12, "move": ([-0.31657, -0.140162, -0.132407], [-0.412948, -0.274502, 0.404428, 0.76848])},
    "rifle-mag-check-50": {"turn": (-20, "y"), "out": 0.12},
    "rifle-mag-check-46": {"grip": OWNER41, "turn": (0, "y"), "out": 0.12, "show": ([-0.03, 0.02, 0.32], 30, 20, -35), "open": 0.7,
                           "move": ([-0.25637, -0.04073, -0.04466], [-0.191726, -0.159648, 0.386639, 0.887843])},
    # passed by the owner on 11-29: the show clear of the gun light, the rounds to the camera
    "compact-mag-check-4": {"grip": OWNER41, "out": 0.12, "show": ([-0.05, 0.02, 0.34], 40, 20, 0)},
    # the hand laid back 20 degrees on the magazine: the wrist out of its ulnar bend at the pull and the insert
    "compact-mag-check-34": {"grip": OWNER41, "turn": (0, "y"), "lay": -20, "out": 0.12, "show": ([-0.05, 0.02, 0.34], 30, 20, 0)},
    # the hand laid back 20 degrees on the magazine, the magazine kept in the palm (turned round it, the magazine showed through the fingers)
    "pistol-mag-check-29": {"grip": OWNER41, "turn": (0, "y"), "lay": -20, "out": 0.12, "show": ([-0.05, 0.02, 0.34], 30, 20, -20)},
    # the short pistol magazine in the palm, the hand slid down it so the rounds show past the fingers; shown off the pistol's left, its finger side to the camera
    "highcal-mag-check-3": {"grip": OWNER41, "turn": (0, "y"), "slide": -0.03, "out": 0.12, "show": ([-0.10, -0.01, 0.36], 60, 20, -30)},
    # the owner's drum grip (his 12@1.963 entry) refitted, the thumb curled back onto the drum's side, its pad on it (the owner, 11-29:
    # the thumb pressed on the drum, never sticking straight out); held up off the gun's left, its feed lips to the camera
    "rifle-mag-check-12": {"grip": "drum", "turn": (0, "y"), "fingers": {"thumb": [0.1, 0.3, 0.2]}, "out": 0.12, "show": ([-0.04, 0.04, 0.38], 60, 20, 10)},
    # the same drum grip on the pistol drum, the thumb curled onto the drum
    "pistol-mag-check-45": {"grip": "drum", "turn": (0, "y"), "fingers": {"thumb": [0.2, 0.3, 0.2]}, "out": 0.12, "show": ([-0.05, 0.07, 0.34], 30, 20, 0)},
    "highcal-mag-check-63": {"grip": OWNER41, "turn": (0, "y"), "slide": -0.03, "out": 0.12, "show": ([-0.10, -0.01, 0.36], 60, 20, -30)},
    "rifle-mag-check-40": {"hold": (0.5, 2.9367)},  # its base holds the magazine in the gun's frame and the view before and after @mag
    # the shotguns' box magazines: the owner's frame at 2.017 s (his magazine in the off hand and that hand in the gun) is the grip of
    # the whole hold and the show; "hold": the base is this script's own earlier output, with no hand keys on @mag
    "shotgun-mag-31": {"owner_part": 2.017, "out": 0.12, "hold": (0.52, 3.17)},
    "shotgun-mag-56": {"owner_part": 2.017, "out": 0.082, "hold": (0.52, 3.17)},
    "shotgun-mag-61": {"owner_part": 2.017, "out": 0.119, "hold": (0.52, 3.17)},
}
OPEN, OPEN_S = 0.45, 0.05  # of the grip's finger curl, the hand open as it lets the magazine go, and s to open (home())
LEAVE = (0.3, 0.6)  # of the way home spent speeding up (and as much slowing), and s from letting go to the hold (home())
PULL, LIFT, BACK, HOME, DRIFT = 0.30, 0.45, 0.40, 0.27, 6.0  # s out of the well, s up to the show (at least), s back under the well (at least), s home; deg of drift held up
AROUND = np.array([-0.05, -0.01, 0.0])  # m, in the gun's axes: how far the way in from the game's hold bows out past the gun's left side
MOVE, RAMP = 0.015, 0.3  # m: the most the palm moves in a frame (1/60 s) on its way up to the show and back; the share of that way spent speeding up (and as much slowing)


def gentle(s, ramp):
    """Of a way at s of its time: speeding up evenly over `ramp` of it, even, then slowing as evenly (its fastest is 1/(1-ramp)
    times its mean, against 1.875 for a smootherstep, and it starts and stops without a jolt)."""
    s, top = min(1.0, max(0.0, s)), 1 / (1 - ramp)
    if s < ramp:
        return top * s * s / (2 * ramp)
    if s > 1 - ramp:
        return 1 - top * (1 - s) ** 2 / (2 * ramp)
    return top * (s - ramp / 2)


def grip_of(cfg, gear, spec):
    g, (turn, ax) = cfg["grip"], cfg.get("turn", (0.0, "y"))
    lo, hi, pivot = og.part_box(gear, spec)
    q = og.node_turn(gear, spec)
    if isinstance(g, str):  # a grip kind: the owner's default grip of that kind ("pull", "slim"), fitted in the magazine's own axes
        g = og.refit(og.DEFAULT[g][""], g, lo, hi, pivot, q=q)
    elif isinstance(g, (tuple, list)):  # (an owner grip of owner_grips.OWNER, the kind it is fitted as): fitted onto this magazine
        g = og.refit(g[0], g[1], lo, hi, pivot, q=q)
    pos, rot = og.turn_round(g["pos"], im.unit(g["rot"]), turn, ax, lo, hi, q)
    if cfg.get("lay"):  # then about the palm's normal (the hand's own -y), in the magazine's own axes
        normal = im.qrot(im.qmul(im.qinv(q), im.unit(rot)), [0, -1.0, 0])
        pos, rot = og.turn_round(pos, im.unit(rot), cfg["lay"], normal, lo, hi, q)
    if cfg.get("roll"):  # then about the hand's own finger line (its x) through the magazine's box centre: tips the little-finger side
        along = im.qrot(im.qmul(im.qinv(q), im.unit(rot)), [1.0, 0, 0])
        pos, rot = og.turn_round(pos, im.unit(rot), cfg["roll"], along, lo, hi, q)
    if cfg.get("press"):  # the hand moved along its palm normal (the hand's own -y), metres
        pos = np.asarray(pos, float) + im.qrot(im.unit(rot), [0, -cfg["press"], 0])
    if cfg.get("slide"):  # the hand moved along the magazine's own long axis (its y), metres
        pos = np.asarray(pos, float) + im.qrot(q, [0, cfg["slide"], 0])
    return (pos, im.unit(rot)), {**g["fingers"], **cfg.get("fingers", {})}


def main():
    m = sys.argv[1]
    write, keep_elbows = "--write" in sys.argv, "--elbows" in sys.argv
    cfg = {**DEFAULT, **GUNS.get(m, {})}
    s0 = seen(m)
    base, layer, _ = L.base_of(PROJECT, m, motion_file(m))
    gear = base["gear"][0]
    spec = base["parts"]["@mag"]
    own = cfg.get("owner")  # the owner's grip entry on @mag at this time in the layer: the grip for the whole hold, and the show
    mine = next((e for e in layer["entries"] if e.get("hand") == "off" and e.get("in") == "@mag" and abs(e["time"] - own) < 1e-3), None) if own else None
    if own and mine is None:
        sys.exit(f"{m}: no owner grip on @mag at {own} s in the layer")
    if mine:
        cfg = {**cfg, "grip": {k: mine[k] for k in ("pos", "rot", "fingers")}, "turn": (0.0, "y")}
        for k in ("swivel", "elbowPath", "elbowPathBase", "ergo"):  # (the owner set only the grip: the arm is inspect_arm's)
            mine.pop(k, None)
    own_part = cfg.get("owner_part")  # the owner's frame at this time: his magazine entry in the off hand and that hand's entry in the gun
    if own_part is not None:
        at = lambda e: abs(e["time"] - own_part) < 1e-3
        pe = next((e for e in layer["entries"] if e.get("part") == "@mag" and e.get("in") == "off" and at(e)), None)
        he = next((e for e in layer["entries"] if e.get("hand") == "off" and e.get("in") == "gun" and at(e)), None)
        if pe is None or he is None:
            sys.exit(f"{m}: no owner magazine-in-hand and hand entries at {own_part} s in the layer")
        gr = im.qinv(im.unit(pe["rot"]))  # his magazine in the palm, turned round: the hand's grip on the magazine (held_in_palm's inverse)
        cfg = {**cfg, "grip": {"pos": [float(x) for x in -im.qrot(gr, pe["pos"])], "rot": [float(x) for x in gr], "fingers": he["fingers"]},
               "turn": (0.0, "y")}
    held = [k for k in base["off"] if k.get("in") == "@mag"]
    t0, t1 = cfg.get("hold") or (held[0]["t"], held[-1]["t"])
    seat = next(c["t"] for c in base.get("cues", []) if c["cue"] in ("mag-seat", "mag-slap"))
    t_pull, t_lift, t_home = t0 + PULL, t0 + PULL + LIFT, min(seat + 0.02, t1)
    t_back = t_home - HOME
    t_hold = t_back - BACK
    grip, fingers = grip_of(cfg, gear, spec)
    _, _, pivot = og.part_box(gear, spec)
    qn = og.node_turn(gear, spec)
    grip_in = np.array(im._replay(str(motion_file(m)), gear, "0", "mag-hold")[1][0]["ctl"]["rig"]["gripIn"])
    if own_part is not None:  # the show: the magazine where his hand holds it in his frame (held still there, no drift)
        tn = im.qmul(im.unit(he["rot"]), im.qinv(grip[1]))
        cfg["move"] = ((np.array(he["pos"], float) - pivot - im.qrot(tn, grip[0]) + grip_in).tolist(), tn.tolist())
    olo, ohi = og.own_box(*og.part_box(gear, spec)[:2], qn)
    out = cfg.get("out") or round(OUT * float(ohi[1] - olo[1]), 3)
    I, down = np.array([0, 0, 0, 1.0]), im.qrot(qn, [0, -out, 0])

    # the show: the magazine set in the view at the gun's pose when the lift ends
    pv, tilt, lean, yaw = cfg["show"]
    up = im.qrot(im.axis([0, 0, 1], -lean), im.qrot(im.axis([1, 0, 0], -tilt), [0, 1, 0]))
    fwd = im.qrot(im.axis(up, yaw), im.unit(np.array([0, 0, 1.0]) - up * up[2]))

    def show_key(t):
        gk = min((k for k in base["gun"] if "pos" in k), key=lambda k: abs(k["t"] - t))
        if "move" in cfg:  # the magazine's gun-frame move as the owner set it at his time: held still there, no drift
            return {"pos": cfg["move"][0], "rot": cfg["move"][1]}
        return im.part_move_key(t, pv, im.qmul(im.m2q(np.column_stack([np.cross(up, fwd), up, fwd])), im.qinv(qn)), gk["pos"], gk["rot"], grip_in, pivot)

    # the lift up and the way back down long enough that no frame carries the palm more than MOVE (the steepest stretch of the way sets
    # the time)
    def span(a, b, least):
        at = [im.hand_on_part(a[0] + (b[0] - a[0]) * u, im.qpart(a[1], b[1], u), pivot, grip_in, grip) for u in np.linspace(0, 1, 101)]
        ps = [p + im.qrot(q, PALM) for p, q in at]
        return max(least, 100 * max(np.linalg.norm(ps[i + 1] - ps[i]) for i in range(100)) / ((1 - RAMP) * 60 * MOVE))

    k = show_key(t_lift)
    t_lift = t_pull + span((down, I), (np.array(k["pos"]), im.unit(k["rot"])), LIFT)
    k = show_key(t_lift)
    turned = im.unit(k["rot"]) if "move" in cfg else im.qmul(im.unit(k["rot"]), im.axis([0, 1, 0], DRIFT))
    t_hold = t_back - span((np.array(k["pos"]), turned), (down, I), BACK)
    if t_hold <= t_lift:
        sys.exit(f"{m}: no time left to hold the show ({t_lift:.3f}-{t_hold:.3f} s) at {MOVE * 1000:.0f} mm a frame")
    if "move" in cfg and own and not t_lift <= own <= t_hold:
        print(f"note: the owner's time {own} s is outside the show {t_lift:.3f}-{t_hold:.3f} s", file=sys.stderr)
    show_at, show = np.array(k["pos"]), im.unit(k["rot"])
    shown = show if "move" in cfg else im.qmul(show, im.axis([0, 1, 0], DRIFT))

    def path(t):
        s = im.smootherstep
        if t <= t_pull:
            return down * s((t - t0) / (t_pull - t0)), I
        if t <= t_lift:  # (from rest out of the well: speeding up gently, no jolt as it starts up)
            u = gentle((t - t_pull) / (t_lift - t_pull), RAMP)
            return down + (show_at - down) * u, im.qpart(I, show, u)
        if t <= t_hold:
            return show_at, im.qpart(show, shown, s((t - t_lift) / (t_hold - t_lift)))
        if t <= t_back:
            u = gentle((t - t_hold) / (t_back - t_hold), RAMP)
            return show_at + (down - show_at) * u, im.qpart(shown, I, u)
        return down * (1 - s((t - t_back) / (t_home - t_back))), I

    new = copy.deepcopy(base)
    ek = [k for k in base["off"] if "elbow" in k]
    elbow = (lambda t: min(ek, key=lambda k: abs(k["t"] - t))["elbow"]) if keep_elbows else None
    im.hold_part(new, "@mag", "off", t0, t1, path, grip, pivot, grip_in, fingers, elbow, in_gun=lambda t: t <= t_pull or t >= t_back,
                 on_part=bool(mine))
    gun = [k for k in new["gun"] if "pos" in k]

    def gun_at(t):
        """The gun's view pose at t, between its two nearest keys (its keys need not fall on the hold's times)."""
        a = max((k for k in gun if k["t"] <= t + 1e-6), key=lambda k: k["t"])
        b = min((k for k in gun if k["t"] >= t - 1e-6), key=lambda k: k["t"])
        u = 0.0 if b["t"] - a["t"] < 1e-6 else (t - a["t"]) / (b["t"] - a["t"])
        return np.array(a["pos"]) + (np.array(b["pos"]) - np.array(a["pos"])) * u, im.qpart(im.unit(a["rot"]), im.unit(b["rot"]), u)

    if own_part is not None:  # his hand entry (in the gun) governs the layer's whole run of gun-frame keys: the hand keyed in the view
        # on the way out and back (the same pose), so that run is the show alone and his frame cannot pin the hand there all the hold
        for k in new["off"]:
            if k.get("in") == "gun" and t0 - 1e-4 <= k["t"] <= t1 + 1e-4 and not t_lift - 1e-4 <= k["t"] <= t_hold + 1e-4:
                at, turn = gun_at(k["t"])
                k["in"], k["pos"], k["rot"] = "view", im.r5(at + im.qrot(turn, k["pos"])), im.r6(im.qmul(turn, im.unit(k["rot"])))
    ks = {round(k["t"], 4): k for k in new["off"]}

    def bend(a, b, on):
        """The off hand's view keys strictly between a and b on one eased path between the view key at the far end and the grip at `on`."""
        far, (hp, hq) = ks[round(b if on == a else a, 4)], im.hand_on_part(*path(on), pivot, grip_in, grip)
        at, turn = gun_at(on)
        gp, gq = at + im.qrot(turn, hp), im.qmul(turn, hq)
        (p0, q0), (p1, q1) = ((gp, gq), (np.array(far["pos"]), far["rot"])) if on == a else ((np.array(far["pos"]), far["rot"]), (gp, gq))
        e0, e1 = ks[round(a, 4)].get("elbow"), ks[round(b, 4)].get("elbow")
        for k in new["off"]:
            if a + 1e-4 < k["t"] < b - 1e-4:
                u = im.smootherstep((k["t"] - a) / (b - a))
                k["pos"], k["rot"] = im.r5(p0 + (p1 - p0) * u), im.r6(im.qpart(q0, q1, u))
                if elbow and e0 and e1:
                    k["elbow"] = im.r5(np.array(e0) + (np.array(e1) - np.array(e0)) * u)
                else:
                    k.pop("elbow", None)
        if not elbow:  # the far view key too: an elbow goal left on it alone pulls the arm there in one frame
            far.pop("elbow", None)

    def home(a, b):
        """The off hand from the grip it lets go with at a straight onto the game's own hold of the fore end (the owner, 11-28: once
        the magazine is in, the hand goes for the front grip at once: no lift, never over the gun, never by the rear grip, never
        through the gun, the wrist never wrenched over at the release). The palm's middle on a straight line in the gun's frame,
        the hand turning with it, both on one ease that speeds up and slows down gently (`leave`: the share of the way spent on
        each, and the seconds); the fingers open off the magazine (`open` of the grip's curl) and close into the hold's on the last
        third; the hand is in the game's hold from a + leave[1] s (a bare key there; the base's view keys after it go). In the gun's
        frame: eased in the view, the gun moving under the hand would drag it back along the gun."""
        th = min(k["t"] for k in base["off"] if k["t"] > b + 1e-4)
        c = im._replay(str(motion_file(m)), gear, f"{th:g}", "mag-home")[1][0]["ctl"]
        gq = im.unit(c["gun"]["rot"])
        p1, q1 = im.qrot(im.qinv(gq), np.array(c["off"]["at"], float) - np.array(c["gun"]["at"], float)), im.qmul(im.qinv(gq), im.unit(c["off"]["rot"]))
        p0, q0 = im.hand_on_part(*path(a), pivot, grip_in, grip)
        clip01 = lambda x: min(1.0, max(0.0, x))
        ramp, span = cfg.get("leave", LEAVE)
        arrive = round(a + span, 4)
        c0, c1 = p0 + im.qrot(q0, PALM), p1 + im.qrot(q1, PALM)  # (the palm's middle: what the eye follows, not the wrist)
        ease = lambda s: gentle(s, ramp)  # (the owner, 11-28: the wrist must not be wrenched over the moment the magazine is in)

        def along(u, q):
            """The wrist with the palm's middle u of the straight way home and the hand turned q."""
            return c0 + (c1 - c0) * u - im.qrot(q, PALM)
        def mix(f0, f1, w):
            """Two finger shapes mixed value by value (w of the way to f1); a value one of them leaves out is the other's."""
            out_ = {}
            for n in list(f0) + [n for n in f1 if n not in f0]:  # (in the shapes' own order: the same bytes on every run)
                x0, x1 = np.array(f0.get(n, f1.get(n)), float), np.array(f1.get(n, f0.get(n)), float)
                v = x0 + (x1 - x0) * w
                out_[n] = round(float(v), 4) if v.ndim == 0 else [round(float(x), 4) for x in v]
            return out_

        held = ks[round(b, 4)].get("fingers", fingers)  # (the base's last view key's: the hand as it goes into the game's hold)
        e0 = ks[round(a, 4)].get("elbow")
        # (a base that already lands on the hold at `arrive`, as a rebuild of this script's own output does, loses that key too)
        new["off"] = [k for k in new["off"] if not (arrive - 1e-4 <= k["t"] < th - 1e-4 or abs(k["t"] - arrive) < 1e-4)]
        have = {round(k["t"], 4) for k in new["off"]}
        new["off"] += [{"t": round(float(t), 4), "in": "view"} for t in np.arange(a + 1 / 60, arrive - 1e-3, 1 / 60) if round(float(t), 4) not in have]
        new["off"].append({"t": arrive})
        new["off"].sort(key=lambda k: k["t"])
        opened = {n: ([round(float(x) * cfg.get("open", OPEN), 4) for x in v] if n in ("thumb", "index", "middle", "ring", "little") else v) for n, v in fingers.items()}
        for k in new["off"]:
            if a + 1e-4 < k["t"] < arrive - 1e-4:
                u, at, turn = ease((k["t"] - a) / span), *gun_at(k["t"])
                q = im.qpart(q0, q1, u)
                k["in"] = "view"
                k["pos"], k["rot"] = im.r5(at + im.qrot(turn, along(u, q))), im.r6(im.qmul(turn, q))
                w_open, w_close = im.smootherstep(clip01((k["t"] - a) / OPEN_S)), im.smootherstep(clip01((u - 0.65) / 0.35))
                k["fingers"] = mix(mix(fingers, opened, w_open), held, w_close)
                if elbow and e0:
                    k["elbow"] = e0
                else:
                    k.pop("elbow", None)

    views = [k["t"] for k in base["off"] if k.get("in") == "view"]
    bend(min(views), t0, t0)
    if own_part is not None:  # the way in straight from the game's hold (the base's first view keys dip the hand under the picture)
        tb = max(k["t"] for k in base["off"] if k["t"] < min(views) - 1e-4)
        c = im._replay(str(motion_file(m)), gear, f"{tb:g}", "mag-away")[1][0]["ctl"]
        gq = im.unit(c["gun"]["rot"])
        hp, hq = im.qrot(im.qinv(gq), np.array(c["off"]["at"], float) - np.array(c["gun"]["at"], float)), im.qmul(im.qinv(gq), im.unit(c["off"]["rot"]))
        (a0, r0), (a1, r1) = gun_at(tb), gun_at(t0)
        p0, q0 = a0 + im.qrot(r0, hp), im.qmul(r0, hq)
        gp, gq1 = im.hand_on_part(*path(t0), pivot, grip_in, grip)
        p1, q1 = a1 + im.qrot(r1, gp), im.qmul(r1, gq1)
        have = {round(k["t"], 4) for k in new["off"]}
        new["off"] += [{"t": round(float(t), 4), "in": "view"} for t in np.arange(tb + 1 / 60, t0 - 1e-3, 1 / 60) if round(float(t), 4) not in have]
        new["off"].sort(key=lambda k: k["t"])
        opened = {n: ([round(float(x) * OPEN, 4) for x in v] if n in ("thumb", "index", "middle", "ring", "little") else v) for n, v in fingers.items()}
        for k in new["off"]:
            if tb + 1e-4 < k["t"] < t0 - 1e-4:
                s = (k["t"] - tb) / (t0 - tb)
                u, (_, turn) = gentle(s, RAMP), gun_at(k["t"])
                side = im.qrot(turn, AROUND) * np.sin(np.pi * u)  # out past the gun's left side, not through the fore end
                k["in"], k["pos"], k["rot"] = "view", im.r5(p0 + (p1 - p0) * u + side), im.r6(im.qpart(q0, q1, u))
                w = im.smootherstep(min(1.0, max(0.0, (u - 0.65) / 0.35)))  # open on the way, closing on the magazine on the last third
                k["fingers"] = {n: (round(float(v0 + (v1 - v0) * w), 4) if not isinstance(v0, list) else [round(float(a + (b - a) * w), 4) for a, b in zip(v0, v1)])
                                for (n, v0), v1 in zip(opened.items(), fingers.values())}
                k.pop("elbow", None)
    if any(v > t1 for v in views):
        home(t1, max(views))
    else:  # (the base keeps the hand on the seated magazine to its end, as pistol-mag-check-45's does: no hold to go home to)
        print(f"{m}: no view keys after the hold ends at {t1} s: the hand stays on the seated magazine, no way home", file=sys.stderr)
    drop = lambda e: e.get("hand") == "off" and e.get("in") in ("@mag", "view") and e is not mine
    layer["entries"] = [e for e in layer["entries"] if not drop(e)]
    layer["derived"] = [e for e in layer.get("derived", []) if not drop(e)]
    print(m, f"hold {t0}-{t1}, {out} m out: out {t0}-{t_pull:.3f}, up {t_lift:.3f}, held to {t_hold:.3f}, under the well {t_back:.3f}, home {t_home:.3f}")
    finish(m, new, json.dumps(new, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), layer, frame_at(m), s0 if write else False)


if __name__ == "__main__":
    main()
