"""putback.py <gear> <outdir> [write] [--params FILE] [--base CLIP] [--t reg0,push0,push1,out1,land] [--from dx,dy,dz] [--lift x,y,z]:
rifle-round-catch-<gear>, the caught round is pushed back into the ejection port with the thumb (rules: fist, thumb out, thumb pushes), instead of the hand
dropping out of the frame with it.
  reg0..push0  the hand carries the round to the port while the fingers roll it from the owner's pinch into the owner's fist
               (long-round-14 at 2.867 s: the same @round mesh, the same round-in-hand pose);
  push0..push1 the round slides from `from` (gun axes, from its rest at the port) to its rest, the hand riding behind it;
               the round is hidden on the next frame (it is in);
  push1..out1  the hand backs off the port (`lift`, gun axes) and opens;
  out1..land   the hand goes on to the clip's own key at `land` (its handguard approach), which is kept.
The round is written in the gun while it is pushed; the hand keys are view keys solved so the posed hand bone holds the round
where it is written (the plugin's arm lags its target by 1-3 cm, so the keys are corrected from the posed bones, 3 passes).
On a gear with a layer the same keys are written on its base and on Core (the entries lie before reg0).
  --params FILE  more options from a text file (params5-ins.txt: gears 5 and 50; params6.txt: 12, 30, 41, 46; params6-40.txt: 40)
  --base CLIP    the clip the edit starts from (default the shipped Core/inspect/rifle-round-catch-<gear>.json, which already
                 carries a written put-back: give the clip from before it to rebuild one)
  write          also writes Core and, on a gear with a layer, the action table's layer (the layer protocol)
Without `write` it writes only <outdir>/rifle-round-catch-<gear>.json. Needs FORGE_MOTION_TABLE and FORGE_MOTION_TABLE_PROJECT."""
import json, sys, copy
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import inspect_motion as im  # noqa: E402
from inspect_motion import qmul, qinv, qrot, qpart, blend_fingers, m2q  # noqa: E402

im.usage(__doc__, 2)
L, _, proj = im.motion_table()
args = sys.argv[1:]
if "--params" in args:   # options kept in a file, spliced in where --params stands
    i = args.index("--params")
    args = args[:i] + Path(args[i + 1]).read_text(encoding="utf-8").split() + args[i + 2:]
opt = lambda k, d: [float(x) for x in args[args.index(k) + 1].split(",")] if k in args else d
gear, out = args[0], Path(args[1])
motion = f"rifle-round-catch-{gear}"
out.mkdir(parents=True, exist_ok=True)
REG0, PUSH0, PUSH1, OUT1, LAND = opt("--t", [2.52, 2.70, 2.86, 3.0, 3.25])
D0 = np.array(opt("--from", [-0.01, 0.035, -0.01]))
LIFT = np.array(opt("--lift", [-0.05, 0.03, 0.0]))
STOP = opt("--stop", [0.5])[0]   # the thumb rides the round this part of the push (to the port's lip); the round goes on in alone
T_STOP = PUSH0 + STOP * (PUSH1 - PUSH0)
EBOW = np.array(opt("--ebow", [0.0, -0.25, 0.0]))   # and the elbow drops this far on the way, so the forearm comes up from below, not across
CEBOW = np.array(opt("--cebow", [-0.15, 0.1, 0.0]))
RTURN = opt("--rturn", [0.0, 1.0])   # the hand's turn on the way back runs over this part of it   # the elbow's arc on the carry
TURN_LEAD = opt("--turn-lead", [0.9])[0]   # the hand's turn on the carry ends this part of the way in
CBOW = np.array(opt("--cbow", [0.04, 0.06, 0.08]))   # the carry to the port arcs this far (view axes) at its middle: up and away from the eye
BOW = np.array(opt("--bow", [-0.05, -0.04, -0.08]))
VIA = np.array(opt("--via", [])) if "--via" in args else None   # the way back pulls toward this point (gun frame, from its origin)
GBOW = np.array(opt("--gbow", [0.0, 0.0, 0.0]))   # and this far in the gun's axes (out to the near side: -x)   # the way back to the handguard arcs this far (view axes) at its middle: over the gun
PITCH = opt("--pitch", [25.0])[0]   # the round comes in nose down (about the gun's x) and levels as it goes in: the hand comes from above
# the owner's thumb push (shotgun-shell-13 at 2.467 s, posed): the shell in the hand bone, turned so the round's length lies where the
# shell's does and it is pushed the same way (round z = shell y): the thumb behind it, the push along the forearm
R_F = (np.array([-0.1553, -0.10074, 0.02606]), np.array([0.528337, -0.500718, -0.456784, 0.511361]))
F_FIST = {"thumb": [0.2, 0.3429, 0.3], "index": [1.0, 1.0, 1.0], "middle": [0.9, 1.0, 0.6], "ring": [0.95, 0.9, 0.6],
          "little": [1.0, 0.9, 0.6], "spread": 0.6, "oppose": 0.8}
if "--grip" in args and args[args.index("--grip") + 1] == "thumb":
    # a fist with the thumb out (thumb [0,0,0], oppose 0: posed on gear 5 its tip at THUMB_TIP, pointing THUMB_DIR in the hand bone,
    # about 60 degrees off the forearm): the round lies on the thumb's line with its base at the pad, so the thumb pushes it along
    # its length while the forearm comes in from the side, not from behind it
    THUMB_TIP, THUMB_DIR = np.array([-0.1144, -0.1086, 0.0937]), im.unit(np.array([-0.482, -0.567, 0.668]))
    z = np.array([0, 0, 1.0])
    ax = np.cross(z, THUMB_DIR)
    R_F = (THUMB_TIP + THUMB_DIR * opt("--seat", [0.0325])[0], im.axis(ax, np.degrees(np.arccos(np.dot(z, THUMB_DIR)))))
    F_FIST = dict(F_FIST, thumb=[0.0, 0.0, 0.0], oppose=0.0)
if "--grip" in args and args[args.index("--grip") + 1] == "press":
    # the same thumb-out fist pressing the round sideways into the port: the round lies across the thumb's pad (its length
    # square to the thumb, turned `spin` degrees about the thumb), the thumb pointing along the round's x, so with no roll the
    # thumb points along the gun's x, into the port
    THUMB_TIP, THUMB_DIR = np.array([-0.1144, -0.1086, 0.0937]), im.unit(np.array([-0.482, -0.567, 0.668]))
    a0 = im.unit(np.cross(THUMB_DIR, [0, 1.0, 0]))
    zr = qrot(im.axis(THUMB_DIR, opt("--spin", [0.0])[0]), a0)
    yr = np.cross(zr, THUMB_DIR)
    R_F = (THUMB_TIP + THUMB_DIR * opt("--seat", [0.006])[0], m2q(np.column_stack([THUMB_DIR, yr, zr])))
    F_FIST = dict(F_FIST, thumb=[0.0, 0.0, 0.0], oppose=0.0)
F = 1 / 60
J = lambda v: json.loads(v) if isinstance(v, str) else v
rr = lambda a, n=5: [round(float(x), n) for x in a]


def comp(a, b):
    return a[0] + qrot(a[1], b[0]), qmul(a[1], b[1])


def inv(a):
    q = qinv(a[1])
    return -qrot(q, a[0]), q


def times(a, b):
    n = int(round((b - a) * 60))
    return [round(a + i * F, 4) for i in range(n + 1)]


def posed(c, tag):
    rows, _ = im.pose_clip(c, out / f"{tag}.json", int(gear))
    return {round(float(r["clipTime"]), 4): r for r in rows}


def near(rows, t):
    return rows[min(rows, key=lambda x: abs(x - t))]


def gunpose(r):
    g = J(r["gun"])
    return np.array(g["at"], float), np.array(g["rot"], float)


def bone(r):
    M = np.array(r["bones"]["LeftHand"]).reshape(4, 4)
    return M[:3, 3], qmul(m2q(M[:3, :3]), np.array(im.BONE_LEFT))


def ctl(r):
    c = J(r["ctl"])["off"]
    return np.array(c["at"], float), np.array(c["rot"], float)


smooth = im.smootherstep
core = json.loads(Path(args[args.index("--base") + 1] if "--base" in args else im.CORE_INSPECT / f"{motion}.json").read_bytes())
# the holding hand brings the port to the other hand: the gun rolls about its barrel (at the grip point, where its keys are
# written) so the port side comes up, easing in over the first two times while the hand comes, out over the last two
OFFER = opt("--offer", [35.0])[0]
OFFER_T = opt("--offer-t", [2.45, 2.72, 2.90, 3.20])
OFFER_PITCH = opt("--offer-pitch", [0.0])[0]   # and tips this many degrees about the view's x (through the grip)
OFFER_SHIFT = np.array(opt("--offer-shift", [0.0, 0.0, 0.0]))   # and comes this far toward that hand (view axes)
OFFER_YAW = opt("--offer-yaw", [0.0])[0]   # and turns this many degrees about the view's y (through the grip)


def offer_w(t):
    return im.window(t, *OFFER_T)


if OFFER:
    gk = core["gun"]
    k0 = L.value_at(gk, OFFER_T[0])
    AXIS = qrot(np.array(k0["rot"]), [0, 0, 1.0])   # the barrel
    if "--offer-forearm" in args:   # or the holding forearm (elbow to grip): the hand turns with its forearm, the wrist keeps its bend
        g0 = J(near(posed(core, "pre"), OFFER_T[0])["ctl"])["grip"]
        AXIS = im.unit(np.array(g0["at"]) - np.array(g0["elbow"]))
    up = lambda s: qrot(qmul(im.axis(AXIS, s * OFFER), np.array(k0["rot"])), [-1.0, 0, 0])[1]
    SIGN = 1.0 if up(1.0) > up(-1.0) else -1.0   # the way that turns the port (the gun's -x side) up
    if "--offer-side" in args:   # or the other way: the port turns to the off hand's side (toward the eye), pressed from the side
        SIGN = -SIGN
    have = {round(k["t"], 4) for k in gk}
    for t in times(OFFER_T[0], OFFER_T[3]):
        if t not in have:
            k = L.value_at(gk, t)
            k["t"] = t
            gk.append(k)
    gk.sort(key=lambda k: k["t"])
    for k in gk:
        w = offer_w(k["t"]) if OFFER_T[0] < k["t"] < OFFER_T[3] else 0.0
        if w > 0:
            q = np.array(k["rot"], float)
            k["rot"] = rr(im.unit(qmul(im.axis([0, 1.0, 0], OFFER_YAW * w), qmul(im.axis([1.0, 0, 0], OFFER_PITCH * w), qmul(im.axis(AXIS, SIGN * OFFER * w), q)))), 6)
            k["pos"] = rr(np.array(k["pos"], float) + OFFER_SHIFT * w)
rows0 = posed(core, "orig")
# the round's rest in the gun: where it shows at the port before it flies (its first shown key, written in the gun)
rk = core["move"]["@round"]
t_rest = next(k["t"] for k in rk if k.get("in") == "gun" and k.get("show"))
r0 = near(rows0, t_rest)
REST = comp(inv(gunpose(r0)), (np.array(J(r0["parts"])[1]["at"]), np.array(J(r0["parts"])[1]["rot"])))
off0 = sorted(core["off"], key=lambda k: k["t"])
k_reg0 = L.value_at(off0, REG0)
k_land = next((k for k in off0 if abs(k["t"] - LAND) < 1e-3), None)
if k_land is None:   # land between keys: on the game's own hold (--land-hold), the fingers of the last view key before it
    assert "--land-hold" in args, "land is not a key: give --land-hold"
    k_land = dict([k for k in off0 if k["t"] < LAND and k.get("in") == "view"][-1], t=LAND)
if "--land-hold" in args:
    # the key at land is set to the game's own hold of this gun (where the clip ends at 3.9) moved `land-hold` (view axes) off it,
    # so the hand comes back to the handguard already turned the way it will hold it
    # The hold is carried in the gun's frame (from where the gun is at 3.9 to where it is at land), so the hand lands on the
    # handguard even while the gun is still coming back
    r_end = rows0[max(rows0)]
    to_land = comp(gunpose(near(rows0, LAND)), inv(gunpose(r_end)))
    end = comp(to_land, ctl(r_end))
    rel = np.array(opt("--land-hold", [0.0, 0.0, 0.0]))
    el = to_land[0] + qrot(to_land[1], np.array(J(r_end["ctl"])["off"]["elbow"], float))
    k_land = dict(k_land, pos=rr(end[0] + rel), rot=rr(end[1], 6), elbow=rr(el))
    print("land on the game's hold", k_land["pos"], flush=True)
RF0 = opt("--round-from", [REG0])[0]   # the round's keys are kept up to here (a part entry of the layer may reach past reg0)
R_PINCH = L.value_at(rk, RF0)
assert R_PINCH.get("in") == "off", "the round is not in the hand at reg0"
R_P = (np.array(R_PINCH["pos"], float), np.array(R_PINCH.get("rot", [0, 0, 0, 1]), float))


def press_rf(spin):   # the press fist's round seat for a spin about the thumb (as --grip press builds it)
    zr = qrot(im.axis(THUMB_DIR, spin), a0)
    return (THUMB_TIP + THUMB_DIR * opt("--seat", [0.006])[0], m2q(np.column_stack([THUMB_DIR, np.cross(zr, THUMB_DIR), zr])))





# --ins ins,regrip,frac: the pinch sets the round into the port (from `from` to frac of it, push0..ins), lets go and the fist
# comes round behind it (ins..regrip), and the thumb presses it the rest of the way (regrip..push1)
INS = opt("--ins", []) if "--ins" in args else None
if INS:
    T_INS, T_REG, FRAC = INS
    T_STOP = T_REG + STOP * (PUSH1 - T_REG)
REGRIP_LIFT = np.array(opt("--regrip-lift", [-0.02, 0.0, 0.0]))   # the hand backs this far off the round (gun axes) while it regrips


def disp(t):   # the round's displacement from its rest (gun axes) while pushed
    if INS:
        if t <= T_INS:
            return D0 * (1 - (1 - FRAC) * smooth((t - PUSH0) / (T_INS - PUSH0)))
        return D0 * FRAC * (1 - smooth((t - T_REG) / (PUSH1 - T_REG)))
    return D0 * (1 - smooth((t - PUSH0) / (PUSH1 - PUSH0)))


# a round is round: it may lie in the port turned any way about its own length. Its length in its own axes is the gun's z at rest;
# the roll is the one that leaves the fist turned least from the hand at reg0 (the comfortable pinch), unless --roll says
AX = im.unit(qrot(qinv(REST[1]), np.array([0, 0, 1.0])))
B_REG0 = bone(near(rows0, REG0))


def rolled(deg):
    return im.axis(AX, deg)


def turn_deg(a, b):
    d = qmul(qinv(a), b)
    return float(np.degrees(2 * np.arccos(min(1.0, abs(d[3])))))


def roll_cost(deg):
    G = gunpose(near(rows0, PUSH0))
    q = qmul(qmul(G[1], qmul(im.axis([1.0, 0, 0], PITCH), REST[1])), rolled(deg))
    return turn_deg(B_REG0[1], qmul(q, qinv((R_P if INS else R_F)[1])))


ROLL = opt("--roll", [min(range(0, 360, 5), key=roll_cost)])[0]
Q_ROLL = rolled(ROLL)
print("roll", ROLL, "fist turned", round(roll_cost(ROLL), 1), "deg from the pinch hand", flush=True)
if "--ins" in args:
    # the round lies in the port turned ROLL about its length (as the pinch set it), so the press fist's seat turns with it: the thumb
    # still points along the gun's x, into the port; its spin about the thumb is the one that turns least from the pinch
    _tq = lambda a, b: float(np.degrees(2 * np.arccos(min(1.0, abs(qmul(qinv(a), b)[3])))))
    _rf = lambda d: (press_rf(d)[0], qmul(press_rf(d)[1], Q_ROLL))
    SPIN = opt("--spin", [min(range(0, 360, 5), key=lambda d: _tq(R_P[1], _rf(d)[1]))])[0]
    R_F = _rf(SPIN)
    print("spin", SPIN, "fist turned", round(_tq(R_P[1], R_F[1]), 1), "deg from the pinch", flush=True)




def pitch_q(t):
    return im.axis([1.0, 0, 0], PITCH * (1 - smooth((t - PUSH0) / (PUSH1 - PUSH0))))


def round_view(rows, t):   # where the round is wanted in the view at t (push phase)
    G = gunpose(near(rows, t))
    return comp(G, (REST[0] + disp(t), qmul(pitch_q(t), qmul(REST[1], Q_ROLL))))


def round_in_gun(t):   # the key written "in gun": a displacement in gun axes from the rest, no turn
    return disp(t)


def bone_target(rows, t):
    """The hand bone wanted at t in the push phases (push0..out1): the fist holding the round where it is (after push1 the
    round is gone and the hand backs off by LIFT)."""
    if INS and t <= T_INS:
        return comp(round_view(rows, t), inv(R_P))
    if INS and t < T_REG:
        a = comp(round_view(rows, T_INS), inv(R_P))
        b = comp(round_view(rows, T_REG), inv(R_F))
        s = smooth((t - T_INS) / (T_REG - T_INS))
        G = gunpose(near(rows, t))
        return a[0] + (b[0] - a[0]) * s + qrot(G[1], REGRIP_LIFT) * np.sin(np.pi * s), qpart(a[1], b[1], s)
    if t <= T_STOP:
        return comp(round_view(rows, t), inv(R_F))
    G = gunpose(near(rows, t))
    b1 = comp(round_view(rows, T_STOP), inv(R_F))
    s = smooth((t - PUSH1) / (OUT1 - PUSH1))
    return b1[0] + qrot(G[1], LIFT) * s, b1[1]


ELB = np.array(opt("--elbow", [0.26, -0.06, 0.0]))   # the elbow target in the hand bone's axes while it pushes: behind it along the forearm


def elbow_at(rows, t):
    b = bone_target(rows, min(max(t, PUSH0), OUT1))
    return b[0] + qrot(b[1], ELB)


def build(keyfix):
    c = copy.deepcopy(core)
    off = [k for k in c["off"] if not (REG0 < k["t"] < LAND - 1e-4)]
    rows = rows0
    new = []
    # the key of the hand at push0: the bone target corrected by the lag found last pass
    for t in times(REG0, LAND)[1:-1]:
        if t < PUSH0:   # carry to the port, the fingers rolling the round into the fist
            s = smooth((t - REG0) / (PUSH0 - REG0))
            a = (np.array(k_reg0["pos"]), np.array(k_reg0["rot"]))
            b = keyfix(PUSH0, bone_target(rows, PUSH0))
            p, q = a[0] + (b[0] - a[0]) * s + CBOW * np.sin(np.pi * s), qpart(a[1], b[1], smooth(min(1.0, (t - REG0) / (TURN_LEAD * (PUSH0 - REG0)))))
            fing = k_reg0["fingers"] if INS else blend_fingers(k_reg0["fingers"], F_FIST, s)
            elbow = np.array(k_reg0["elbow"]) + (elbow_at(rows, PUSH0) - np.array(k_reg0["elbow"])) * s + CEBOW * np.sin(np.pi * s)
        elif t <= OUT1:
            p, q = keyfix(t, bone_target(rows, t))
            s = smooth((t - PUSH1) / (OUT1 - PUSH1)) if t > PUSH1 else 0.0
            fing = blend_fingers(F_FIST, k_land["fingers"], 0.4 * s)
            if INS and t < T_REG:
                fing = blend_fingers(k_reg0["fingers"], F_FIST, smooth((t - T_INS) / (T_REG - T_INS)))
            elbow = elbow_at(rows, t)
        else:           # on to the clip's own key at land
            s = smooth((t - OUT1) / (LAND - OUT1))
            a = keyfix(OUT1, bone_target(rows, OUT1))
            sw = smooth(min(1.0, max(0.0, ((t - OUT1) / (LAND - OUT1) - RTURN[0]) / (RTURN[1] - RTURN[0]))))
            p, q = a[0] + (np.array(k_land["pos"]) - a[0]) * s + (BOW + qrot(gunpose(near(rows, t))[1], GBOW)) * np.sin(np.pi * s), qpart(a[1], np.array(k_land["rot"]), sw)
            if VIA is not None:   # round a point given in the gun (a quadratic curve through its pull)
                G = gunpose(near(rows, t))
                C = G[0] + qrot(G[1], VIA)
                p = (1 - s) ** 2 * a[0] + 2 * s * (1 - s) * C + s * s * np.array(k_land["pos"])
            fing = blend_fingers(blend_fingers(F_FIST, k_land["fingers"], 0.4), k_land["fingers"], s)
            elbow = elbow_at(rows, OUT1) + (np.array(k_land["elbow"]) - elbow_at(rows, OUT1)) * s + EBOW * np.sin(np.pi * s)
        new.append({"t": t, "in": "view", "pos": rr(p), "rot": rr(im.unit(q), 6), "elbow": rr(elbow),
                    "fingers": {kk: (rr(vv, 4) if isinstance(vv, list) else round(float(vv), 4)) for kk, vv in sorted(fing.items())}})   # sorted: the action table's value_at gives the fingers in set order
    off = [dict(k_land, t=k["t"]) if abs(k["t"] - LAND) < 1e-3 else k for k in off]
    if not any(abs(k["t"] - LAND) < 1e-3 for k in off):
        off.append(dict(k_land))
    c["off"] = sorted(off + new, key=lambda k: k["t"])
    # the round: in the hand (rolling into the fist) to push0, then in the gun to push1, hidden after
    keep = [k for k in c["move"]["@round"] if k["t"] <= RF0 + 1e-4]
    last = c["move"]["@round"][-1]
    rnew = []
    for t in [x for x in times(REG0, PUSH0)[1:] if x > RF0 + 1e-4]:
        s = smooth((t - REG0) / (PUSH0 - REG0))
        if INS:
            s = 0.0   # held in the pinch all the way
        rnew.append({"t": t, "in": "off", "pos": rr(R_P[0] + (R_F[0] - R_P[0]) * s), "rot": rr(qpart(R_P[1], R_F[1], s), 6), "show": True})
    for t in times(PUSH0, PUSH1)[1:]:
        rnew.append({"t": t, "in": "gun", "pos": rr(round_in_gun(t)), "rot": rr(qmul(pitch_q(t), Q_ROLL), 6), "show": True})
    rnew.append({"t": round(PUSH1 + F, 4), "in": "gun", "pos": [0, 0, 0], "rot": rr(Q_ROLL, 6), "show": False})
    c["move"]["@round"] = keep + rnew + [last]
    return c


lag = {}   # t -> (key in bone frame): bone = key ∘ K


def keyfix(t, b):
    K = lag[min(lag, key=lambda x: abs(x - t))] if lag else (np.zeros(3), np.array([0, 0, 0, 1.0]))
    return comp(b, inv(K))


rep = []
for it in range(int(opt("--passes", [4])[0])):
    clip = build(keyfix)
    rows = posed(clip, f"it{it}")
    err = []
    for t in times(PUSH0, OUT1):
        r = near(rows, t)
        bp, bq = bone(r)
        cp, cq = ctl(r)
        K = comp(inv((cp, cq)), (bp, bq))
        lag[t] = K
        want = bone_target(rows0, t)
        e = [float(np.linalg.norm(bp - want[0])) * 1000, 0.0, J(r["wrist"])["off"]]
        if t <= PUSH1:
            e[1] = float(np.linalg.norm(np.array(J(r["parts"])[1]["at"]) - round_view(rows0, t)[0])) * 1000
        err.append(e)
    print("pass", it, "worst hand miss mm %.1f, round (written in the gun) miss mm %.1f" % (max(e[0] for e in err), max(e[1] for e in err)),
          "wrist bend max", max(e[2][0] for e in err), flush=True)

nc = json.dumps(clip, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
(out / f"{motion}.json").write_bytes(nc)
print("ok", L.sha(nc))
if "write" in args:
    lf, bf = L.layer_files(proj, motion)
    corep = im.CORE_INSPECT / f"{motion}.json"
    if lf.exists():
        lay = json.loads(lf.read_text(encoding="utf-8"))
        base_bytes = bf.read_bytes()
        assert L.sha(base_bytes) == lay["baseHash"] and L.sha(corep.read_bytes()) == lay["builtHash"], "layer out of step"
        assert all(e["time"] + 0.25 < (RF0 if e.get("part") else REG0) for e in lay["entries"]), "an entry reaches into the edit"
        base = json.loads(base_bytes)
        base["off"] = [k for k in base["off"] if not (REG0 < k["t"] < LAND + 1e-4)] + [k for k in clip["off"] if REG0 < k["t"] < LAND + 1e-4]
        base["off"].sort(key=lambda k: k["t"])
        base["gun"] = [k for k in base["gun"] if not (OFFER_T[0] < k["t"] < OFFER_T[3])] + [k for k in clip["gun"] if OFFER_T[0] < k["t"] < OFFER_T[3]]
        base["gun"].sort(key=lambda k: k["t"])
        base["move"]["@round"] = [k for k in base["move"]["@round"] if k["t"] <= RF0 + 1e-4] + [k for k in clip["move"]["@round"] if k["t"] > RF0 + 1e-4]
        nb = json.dumps(base, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        corep.write_bytes(nc)
        L.save(proj, motion, nb, lay, nc)
    else:
        corep.write_bytes(nc)
    print("written", L.sha(nc))
