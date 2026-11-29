"""round_pinch.py <clip> <gear> <part> [--out FILE] [--show-hand x,y,z,w] [--own x,y,z[,qx,qy,qz,qw]] [--edge S] [--in T]: a round held in the off hand is held in the
owner's two-finger pinch (tools/GUIDE.md section 2.5): wherever the clip has <part> "in": "off" and shown, the round is written in the
pinch (OWN_P, not turned: rifle-round-catch-5 at 1.6-1.7 s) and the hand is moved so the round stays where the clip had it.

The hand's turn in the view is the owner's look at a round (SHOW_HAND, rifle-round-catch-5 at 1.65 s) while it is only held; next to
a key where the round sits on the gun (taken from it or put into it) the hand turns over `edge` seconds to the turn that keeps the
round's own turn there (so it still goes in along the bore as the clip had it). Next to a flight the flight's turn is carried to the
pinch's over the flight, so the catch and the toss do not pop. The fingers are the owner's pinch fingers while it is held.

The hand keys are written where the round should ride; ridefix.py (heavy_round) then moves them by what the offline replay shows the
part really riding. Writes <clip> (or --out) and prints the held spans for ridefix.
"""
import json
import sys
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation as R, Slerp

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402

OWN_P = [-0.15372, -0.09112, 0.06512]                       # rifle-round-catch-5 "@round" in the off hand, 1.6-1.7 s
SHOW_HAND = [-0.791233, 0.548923, 0.213821, 0.164057]       # its off hand's turn in the view at 1.65 s
PINCH_FINGERS = {"thumb": [0.6, 0.1, 0.1], "index": [0.3, 0.4, 0.2], "middle": [0.9, 1.0, 0.7], "ring": [0.9, 1.0, 0.7],
                 "little": [0.9, 1.0, 0.7], "spread": 0.6, "oppose": 1.0, "splay": [1.0, 0.2, 0.0, -0.2]}
STEP = 1 / 60


def spans(track):
    """[(a, b, before, after)]: the times the round is held (keys "in": "off" and shown) and what the key before and after is
    ("air" for a view key or a flight, "gun" for a key on the gun or hidden)."""
    out, i = [], 0
    ks = [k for k in track if "in" in k]
    while i < len(ks):
        if ks[i]["in"] == "off" and ks[i].get("show", True):
            j = i
            while j + 1 < len(ks) and ks[j + 1]["in"] == "off" and ks[j + 1].get("show", True):
                j += 1
            kind = lambda k: "air" if k and k["in"] in ("view", "air") else "gun"
            out.append((ks[i]["t"], ks[j]["t"] if j + 1 >= len(ks) else ks[j + 1]["t"], kind(ks[i - 1] if i else None), kind(ks[j + 1] if j + 1 < len(ks) else None)))
            i = j + 1
        else:
            i += 1
    return out


def main():
    a = sys.argv[1:]
    opt = lambda n, d: a[a.index(n) + 1] if n in a else d
    src, gear, part = Path(a[0]), int(a[1]), a[2]
    out = Path(opt("--out", str(src)))
    show = R.from_quat([float(x) for x in opt("--show-hand", ",".join(map(str, SHOW_HAND))).split(",")])
    own = [float(x) for x in opt("--own", ",".join(map(str, OWN_P))).split(",")]   # (a part the owner pinched otherwise: its "in": "off" key)
    own_p, own_q = own[:3], R.from_quat(own[3:] if len(own) == 7 else [0.0, 0.0, 0.0, 1.0])
    show = show * own_q   # (below, turns are the part's: the hand's show turn with the part turned in it)
    edge = float(opt("--edge", "0.35"))
    c = json.loads(src.read_text(encoding="utf-8"))
    track = c["move"][part]
    held = spans(track)
    idx = list(c["parts"]).index(part)
    end = c["gun"][-1]["t"]
    stamps = [round(i * STEP, 4) for i in range(int(end / STEP) + 1)]
    _, rows, _ = im._replay(str(src), gear, ",".join(f"{t:.4f}" for t in stamps), "round-pinch")
    J = lambda x: json.loads(x) if isinstance(x, str) else x
    drawn = {round(r["time"], 4): J(r["parts"])[idx] for r in rows}
    guns = {round(r["time"], 4): r["gun"] for r in rows}
    near = lambda d, t: d[min(d, key=lambda s: abs(s - t))]
    # --shift x,y,z: the round's path out of the gun (flights and held) moved this far in the view, so the hand holding it stays
    # clear of the gun on the camera side; it grows over the first flight (from the gun to the first catch)
    shift = np.array([float(x) for x in opt("--shift", "0,0,0").split(",")])
    s0 = next((k["t"] for k in track if k.get("in") in ("view", "air")), 0.0)
    s1 = held[0][0] if held else s0

    def shift_at(t):
        u = min(1.0, max(0.0, (t - s0) / (s1 - s0))) if s1 > s0 else 1.0
        return shift * (u * u * (3 - 2 * u)) if t >= s0 - 1e-4 else shift * 0.0

    at = lambda t: dict(near(drawn, t), at=list(np.array(near(drawn, t)["at"]) + shift_at(t)))
    off0 =sorted((k for k in c["off"] if "pos" in k), key=lambda k: k["t"])
    # --in T: the round goes back into the gun at T (its rest pose there, slid in along its own length over SLIDE s) and is hidden
    # after it, instead of staying in the hand
    t_in = float(opt("--in", "nan"))
    if t_in == t_in:
        k_rest = next(k for k in track if k.get("in") == "gun" and k.get("show"))
        g0 = near(guns, k_rest["t"])
        rest_in_gun = (R.from_quat(g0["rot"]).inv() * R.from_quat(at(k_rest["t"])["rot"]),
                       R.from_quat(g0["rot"]).inv().apply(np.array(at(k_rest["t"])["at"]) - np.array(g0["at"])))
        true_rest = rest_in_gun[0]   # (the part's own rest: its "gun" keys are from this)
        if "--bore-align" in a:   # (--bore-align x,y,z: the round's nose at rest, gun axes, when its mesh lies tilted in the magazine; it is put in along the bore)
            nose = np.array([float(x) for x in opt("--bore-align", "0,0,1").split(",")])
            rest_in_gun = (R.align_vectors([[0.0, 0.0, 1.0]], [nose / np.linalg.norm(nose)])[0] * true_rest, rest_in_gun[1])
        # (held to T, also past the clip's own put back: its keys up to where the clip hides the round go)
        t_hide = next((k["t"] for k in track if k["t"] >= max(b for _, b, _, aft in held if aft == "gun") - 1e-4 and k.get("show") is False), t_in)
        held = [(a0, t_in if after == "gun" else b0, before, after) for a0, b0, before, after in held]
    keep_before = float(opt("--keep-before", "-1"))   # (the clip's keys before this stay; the held span is written from here on)
    held = [(max(a0, keep_before), b0, before, after) for a0, b0, before, after in held if b0 > keep_before]

    # The put back (the owner's rule: palm down onto the gun, the back of the hand up, the fingertips pinching the round from above
    # until it is seated). The show pinch has the round running out of the fingertips; going in it changes to a pencil pinch, the
    # thumb behind and the index in front, the round across the fingertips under the hand: --put-hand y,p,r is the hand's turn in
    # the gun's axes at the put back (degrees about the gun's y, x, z), --put-fingers the fingers then (JSON), --put-tips the thumb
    # and index tips in the hand for those fingers (pinch_fit.tips of a build). Both blend in from the show pinch over `edge`.
    put_fingers = json.loads(opt("--put-fingers", "null")) or PINCH_FINGERS
    put_fore = np.array([float(x) for x in opt("--put-elbow-dir", "").split(",")]) if "--put-elbow-dir" in a else None
    if put_fore is not None:
        put_fore = put_fore / np.linalg.norm(put_fore)
    T5, I5 = pinch_tips()
    roll = 0.0
    own_put = (np.array(own_p), own_q)
    if t_in == t_in and "--put-hand" in a:
        y, p_, r_ = (float(x) for x in opt("--put-hand", "0,0,0").split(","))
        H_gun = R.from_euler("YXZ", [y, p_, r_], degrees=True)
        tips = [float(x) for x in opt("--put-tips", ",".join(map(str, list(T5) + list(I5)))).split(",")]
        I_put = tips[3:]
        mid = (np.array(tips[:3]) + np.array(tips[3:])) / 2
        put_q = H_gun.inv() * rest_in_gun[0]   # (the round's turn in the hand that puts the hand at H_gun when the round lies at rest)
        along = float(opt("--put-along", "0"))   # (the round slid this far along its own length in the pinch: + the hand further back on it)
        own_put = (mid + (put_q * own_q.inv()).apply(np.array(own_p) - (T5 + I5) / 2) + put_q.apply([0.0, 0.0, along])
                   + np.array([0.0, -float(opt("--put-drop", "0")), 0.0]), put_q)   # (--put-drop: the round this far further from the palm, below the fingertips)

    def own_at(w):
        return np.array(own_p) + (own_put[0] - np.array(own_p)) * w, Slerp([0, 1], R.concatenate([own_q, own_put[1]]))(w)
    def rest(t):
        """The round's rest pose in the gun at t, rolled about its own length (see above)."""
        g = near(guns, t)
        q = R.from_quat(g["rot"]) * rest_in_gun[0] * R.from_euler("z", roll, degrees=True)
        return q, np.array(g["at"]) + R.from_quat(g["rot"]).apply(rest_in_gun[1])

    # --push P: the pinch opens P s before --in with the round sitting in the port mouth (--seat of the way in); the index tip goes
    # behind its base (--push-back m behind its origin along it) over the first PUSH_SHIFT of that and pushes it home along the bore
    PUSH = float(opt("--push", "0"))
    PUSH_BACK = float(opt("--push-back", "0.035"))
    PUSH_SHIFT = 0.4
    push_fingers = json.loads(opt("--push-fingers", "null")) or {"thumb": [0.1, 0.0, 0.1], "index": [0.25, 0.3, 0.25], "middle": [0.6, 0.7, 0.5],
                                                                 "ring": [0.7, 0.8, 0.6], "little": [0.75, 0.85, 0.6], "spread": 0.4, "oppose": 0.4, "splay": [0.6, 0.1, 0.0, -0.1]}

    def put_w(t, b0, after):
        """How far the pinch has pivoted at t (0 as the owner holds it, 1 at the put back)."""
        if after != "gun" or t_in != t_in:
            return 0.0
        b0 = b0 - PUSH
        if t >= b0:
            return 1.0
        u = 1.0 - min(1.0, abs(t - b0) / edge)
        return u * u * (3 - 2 * u)

    SLIDE = 0.15
    SEAT = float(opt("--seat", "1"))
    MOUTH = np.array([float(x) for x in opt("--mouth", "nan").split(",")])   # (--mouth: where it sits when let go, gun axes from the port; else --seat of the way in)
    FROM = np.array([float(x) for x in opt("--from", "0,0.04,-0.03").split(",")])   # where the slide in starts (gun axes, from the port)
    if t_in == t_in:
        sys.path.insert(0, str(Path(__file__).resolve().parent / "heavy_round"))
        import hv
        SE = np.array(hv.gun_data(gear)["se"])   # the ejection port (the gun's Front_SE), where the round goes back in

    def round_pos(t, b0, after):
        """Where the round is: as the clip had it, but into the port (from --from, behind it along the bore) at --in."""
        p = np.array(at(t)["at"])
        if after != "gun" or t_in != t_in or t < b0 - PUSH - edge:
            return p
        b0 = b0 - PUSH
        g = near(guns, t)
        rq, rp = rest(t)   # (it ends at its rest inside the gun, so it is out of sight when it is hidden)
        port = np.array(g["at"]) + R.from_quat(g["rot"]).apply(SE)
        start = port + R.from_quat(g["rot"]).apply(FROM)
        if t > b0 and PUSH:   # (let go in the mouth: it stays there while the index goes behind it, then slides home)
            s = min(1.0, max(0.0, (t - b0 - PUSH * PUSH_SHIFT) / (PUSH * (1 - PUSH_SHIFT))))
            mouth = port + (rp - port) * SEAT if MOUTH[0] != MOUTH[0] else port + R.from_quat(g["rot"]).apply(MOUTH)
            return mouth + (rp - mouth) * (s * s * (3 - 2 * s))
        if t >= b0 - SLIDE:
            s = min(1.0, (t - (b0 - SLIDE)) / SLIDE)
            rp = port + (rp - port) * SEAT if MOUTH[0] != MOUTH[0] else port + R.from_quat(g["rot"]).apply(MOUTH)   # (--seat / --mouth: where it is let go)
            return start + (rp - start) * (s * s * (3 - 2 * s))
        u = (t - (b0 - edge)) / (edge - SLIDE)
        return p + (start - p) * (u * u * (3 - 2 * u))

    def hand_turn(t, a0, b0, before, after):
        q = show
        for t_edge, kind, sign in ((a0, before, 1), (b0, after, -1)):
            if kind == "gun":
                u = 1.0 - min(1.0, abs(t - t_edge) / edge)
                w = u * u * (3 - 2 * u)
                if w > 0:
                    there = rest(t)[0] if sign < 0 and t_in == t_in else R.from_quat(at(t_edge + sign * 2 * STEP)["rot"])   # (its last shown turn there)
                    q = Slerp([0, 1], R.concatenate([q, there]))(w)
        return q

    new_off = []
    for a0, b0, before, after in held:
        ts = list(im.times(a0, b0, STEP)) + ([b0] if list(im.times(a0, b0, STEP))[-1] < b0 - 1e-4 else [])
        if PUSH and after == "gun" and t_in == t_in and all(abs(t - (b0 - PUSH)) > 1e-4 for t in ts):   # (a hand key where it lets go, off the frame grid too)
            ts = sorted(ts + [b0 - PUSH])
        for t in ts:   # (the last at the span's end: the hand holds it up to the key there)
            h = hand_turn(t, a0, b0, before, after)
            rp = round_pos(t, b0, after)
            op, oq = own_at(put_w(t, b0, after))
            if "--put-hand" in a and put_w(t, b0, after) > 0:   # (the hand turns straight from the show pinch to the put back's; the round turns in the fingers)
                h = Slerp([0, 1], R.concatenate([show * own_q.inv(), rest(t)[0] * own_put[1].inv()]))(put_w(t, b0, after))
            else:
                h = h * oq.inv()   # (h is the part's turn; the hand is turned back by the part's turn in it)
            hp = rp - h.apply(op)
            pushing = PUSH and after == "gun" and t > b0 - PUSH + 1e-4
            if pushing:   # (the index tip, from where it let go, to behind the base, then along with it; the hand keeps its turn on the gun)
                t_rel = b0 - PUSH
                G = R.from_quat(near(guns, t)["rot"])
                G_rel = R.from_quat(near(guns, t_rel)["rot"])
                h = rest(t)[0] * own_put[1].inv()
                h_rel = rest(t_rel)[0] * own_put[1].inv()
                # (--push-thumb: the thumb, behind the round in the pencil pinch, pushes the base instead of the index: with the palm
                # down and the forearm from the lower left it is the finger already at the base)
                tip = np.array(tips[:3]) if "--push-thumb" in a else np.array(I_put)
                tip_push = np.array([float(x) for x in opt("--push-tip", ",".join(map(str, tip))).split(",")])   # (that tip in the hand with the push fingers)
                rel0 = G_rel.inv().apply(h_rel.apply(tip - own_put[0]))   # (the tip from the round as it let go, gun axes)
                rel1 = rest_in_gun[0].apply([0.0, 0.0, -PUSH_BACK]) + np.array([float(x) for x in opt("--push-off", "0,0.004,0").split(",")])   # (--push-off: the tip from the base, gun axes)
                u = min(1.0, (t - t_rel) / (PUSH * PUSH_SHIFT))
                u = u * u * (3 - 2 * u)
                # (it pushes from outside: the tip keeps the mouth's place across the bore and follows the base only along it, so no
                # finger goes into the gun; the round's last bit in is the push's, unseen)
                g_at = np.array(near(guns, t)["at"])
                rl = G.inv().apply(rp - g_at)
                m_l = SE + (MOUTH if MOUTH[0] == MOUTH[0] else (rest_in_gun[1] - SE) * SEAT)
                along_l = rest_in_gun[0].apply([0.0, 0.0, 1.0])
                base_l = rl + rel1
                out_l = m_l + rel1 + along_l * np.dot(base_l - (m_l + rel1), along_l)   # (the base's place along the bore, at the mouth across it)
                tip_w = (rp + G.apply(rel0)) * (1 - u) + (g_at + G.apply(out_l)) * u
                hp = tip_w - h.apply(tip + (tip_push - tip) * u)
            k0 = min(off0, key=lambda k: abs(k["t"] - t))
            fade = min(1.0, (t - a0) / 0.08, (b0 - t) / 0.08)
            pinch = im.blend_fingers(PINCH_FINGERS, put_fingers, put_w(t, b0, after))
            if pushing:
                pinch = im.blend_fingers(put_fingers, push_fingers, u)
            # (pushing, the fingers stay the push's to the end: a fade to the clip's own fingers there would curl the index off the base)
            fingers = im.blend_fingers(k0.get("fingers", pinch), pinch, max(0.0, fade)) if k0.get("fingers") and not pushing else pinch
            key = {"t": round(float(t), 4), "in": "view", "pos": [round(float(x), 5) for x in hp],
                   "rot": [round(float(x), 6) for x in h.as_quat()], "fingers": fingers}
            if k0.get("elbow"):
                k0p = np.array(k0["pos"]) if k0.get("in") == "view" else hp
                e = np.array(k0["elbow"]) + (hp - k0p)
                if put_fore is not None:   # (--put-elbow-dir: the forearm into the put back from that way, the wrist straight along it)
                    w = put_w(t, b0, after)
                    if w > 0:   # (the forearm turns from the way it had to the put back's way, its length kept: the elbow follows the hand)
                        d0 = (hp - e) / np.linalg.norm(hp - e)
                        ax = np.cross(d0, put_fore)
                        ang = np.arctan2(np.linalg.norm(ax), np.dot(d0, put_fore))
                        d = R.from_rotvec(ax / max(np.linalg.norm(ax), 1e-9) * ang * w).apply(d0)
                        e = hp - d * (np.linalg.norm(hp - e) + (0.26 - np.linalg.norm(hp - e)) * w)
                key["elbow"] = [round(float(x), 5) for x in e]
            new_off.append(key)
    # the off track: the held spans written anew, the rest as it was
    inside = lambda t: any(a0 - 1e-4 <= t <= b0 + 1e-4 for a0, b0, _, _ in held)
    c["off"] = sorted([k for k in c["off"] if not inside(k["t"])] + new_off, key=lambda k: k["t"])
    if t_in == t_in:
        # the hand, empty after --in, goes on from its key there to the clip's own key where the clip's hand let go of the round
        # (it held it up to then), instead of jumping back to the clip's held pose
        t_back = float(opt("--back", str(t_hide)))
        BACK_LIFT = np.array([float(x) for x in opt("--back-lift", "0,0,0").split(",")])
        k_in = next(k for k in new_off if abs(k["t"] - t_in) < 1e-4)
        k_back = min((k for k in c["off"] if k.get("in") == "view" and "pos" in k and k["t"] >= t_back - 1e-4), key=lambda k: k["t"])
        for k in c["off"]:
            if t_in < k["t"] < k_back["t"] and k.get("in") == "view" and "pos" in k:
                s = (k["t"] - t_in) / (k_back["t"] - t_in)
                s = s * s * s * (s * (6 * s - 15) + 10)
                lift = R.from_quat(near(guns, k["t"])["rot"]).apply(BACK_LIFT) * np.sin(np.pi * (k["t"] - t_in) / (k_back["t"] - t_in))   # (--back-lift: up off the gun on the way, gun axes)
                k["pos"] = [round(float(x), 5) for x in np.array(k_in["pos"]) + (np.array(k_back["pos"]) - np.array(k_in["pos"])) * s + lift]
                if k.get("elbow") is not None and not (k_in.get("elbow") and k_back.get("elbow")):
                    k["elbow"] = [round(float(x), 5) for x in np.array(k["elbow"]) + lift]
                k["rot"] = [round(float(x), 6) for x in Slerp([0, 1], R.from_quat([k_in["rot"], k_back["rot"]]))(s).as_quat()]
                k["fingers"] = im.blend_fingers(k_in["fingers"], k_back.get("fingers", k_in["fingers"]), s)
                if k_in.get("elbow") and k_back.get("elbow"):
                    k["elbow"] = [round(float(x), 5) for x in np.array(k_in["elbow"]) + (np.array(k_back["elbow"]) - np.array(k_in["elbow"])) * s + lift]
    # the round: in the pinch while held; a flight next to a held span turns from its own turn to the pinch's over the flight
    def pinch_key(t, w=0.0):
        op, oq = own_at(w)
        return {"t": round(float(t), 4), "in": "off", "pos": [round(float(x), 5) for x in op], "rot": [round(float(x), 6) for x in oq.as_quat()], "show": True}
    gone = lambda t: t_in == t_in and t_in < t <= t_hide + 1e-4
    on_gun_end = lambda k: k.get("in") == "gun" and any(abs(k["t"] - b0) < 1e-4 for _, b0, _, aft in held if aft == "gun")
    keep = [k for k in track if (not inside(k["t"]) and not gone(k["t"])) or "in" not in k or (on_gun_end(k) and not gone(k["t"]))]   # (the key where it goes back on the gun stays)
    adds = []
    for a0, b0, before, after in held:
        b1 = b0 - PUSH if after == "gun" else b0
        adds += [pinch_key(a0, put_w(a0, b0, after)), pinch_key(b1 - 1e-4, put_w(b1, b0, after)) if after == "gun" else pinch_key(b0 - STEP)]
        if after == "gun" and t_in == t_in:   # (the round turning in the fingertips as it goes in)
            adds += [pinch_key(t, put_w(t, b0, after)) for t in im.times(max(a0, b1 - edge) + 2 * STEP, b1 - 2 * STEP, 3 * STEP)]
        if after == "gun" and PUSH:   # (in the port mouth, let go; it waits for the index tip, then slides home)
            mouth = SE + (rest_in_gun[1] - SE) * SEAT if MOUTH[0] != MOUTH[0] else SE + MOUTH
            mouth = true_rest.inv().apply(mouth - rest_in_gun[1])   # (a part's "gun" key is from its own rest there: pos 0, no turn)
            m_rot = [round(float(x), 6) for x in (true_rest.inv() * rest_in_gun[0]).as_quat()]
            for tt in (b1, b1 + PUSH * PUSH_SHIFT):
                adds.append({"t": round(float(tt), 4), "in": "gun", "pos": [round(float(x), 5) for x in mouth], "rot": m_rot, "show": True})
    if t_in == t_in:
        if not any(abs(k["t"] - t_in) < 1e-4 and k.get("in") == "gun" and k.get("show") for k in keep):   # (home at --in: the clip may have had no key there)
            adds.append({"t": round(t_in, 4), "in": "gun", "pos": [0.0, 0.0, 0.0], "rot": [0.0, 0.0, 0.0, 1.0], "show": True})
        adds.append({"t": round(t_in + 0.02, 4), "in": "gun", "pos": [0.0, 0.0, 0.0], "rot": [0.0, 0.0, 0.0, 1.0], "show": False})
    track[:] = sorted(keep + adds, key=lambda k: k["t"])
    # flights: the drawn turn at the catch (or toss) is what the hand now gives; carry the difference over the flight
    lands = {}
    for a0, b0, before, after in held:
        lands[a0] = R.from_quat(drawn_turn_new(c, a0, held, hand_turn, at)) * R.from_quat(at(a0)["rot"]).inv()
        lands[b0] = R.from_quat(drawn_turn_new(c, b0 - STEP, held, hand_turn, at)) * R.from_quat(at(b0 - STEP)["rot"]).inv()
    fl = [k for k in track if k.get("in") in ("view", "air")]
    if fl:
        groups, g = [], [fl[0]]
        for k in fl[1:]:
            if any(g[-1]["t"] < x < k["t"] for x in lands):
                groups.append(g)
                g = [k]
            else:
                g.append(k)
        groups.append(g)
        for g in groups:
            t0, t1 = g[0]["t"], g[-1]["t"]
            d0 = next((lands[x] for x in sorted(lands, reverse=True) if x <= t0 + 1e-3), R.identity())
            d1 = next((lands[x] for x in sorted(lands) if x >= t1 - 1e-3), R.identity())
            sl = Slerp([0, 1], R.concatenate([d0, d1]))
            for k in g:
                u = (k["t"] - t0) / (t1 - t0) if t1 > t0 else 1.0
                k["rot"] = [round(float(x), 6) for x in (sl(u) * R.from_quat(k["rot"])).as_quat()]
                if k["in"] == "view" and shift.any():
                    k["pos"] = [round(float(x), 5) for x in np.array(k["pos"]) + shift_at(k["t"])]
    out.write_text(json.dumps(c, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("held", " ".join(f"{a0:.4f}-{b0:.4f}({before}/{after})" for a0, b0, before, after in held))


def pinch_tips():
    """The thumb and index tips of the owner's pinch (rifle-round-catch-5 at 1.65 s) in the frame a part "in": "off" rides."""
    import pinch_fit
    T, I, _, _, _ = pinch_fit.tips(str(im.CORE_INSPECT / "rifle-round-catch-5.json"), 5, "@round", 1.65)
    return np.array(T), np.array(I)


def drawn_turn_new(c, t, held, hand_turn, at):
    """The round's turn in the view at t once it rides the pinch (the hand's turn there: the pinch does not turn it)."""
    for a0, b0, before, after in held:
        if a0 - 1e-4 <= t <= b0 + 1e-4:
            return hand_turn(t, a0, b0, before, after).as_quat()
    return at(t)["rot"]


if __name__ == "__main__":
    main()
