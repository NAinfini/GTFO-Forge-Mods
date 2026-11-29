"""Blender worker for the library importer, camera fit and editable backend bake."""
import json
import math
from pathlib import Path
import runpy
import sys

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

TOOLS = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(TOOLS))
import inspect_library_contact as contact
import inspect_library_curves as curves
import inspect_library_screen as screen
from inspect_library_visible import visible_contacts, MIN_SEAM_PX, RAY_TOLERANCE
GUN_AXES = Matrix(((-1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
VIEW_AXES = Matrix.Diagonal((1, 1, -1, 1))
SWAP = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
HANDS = {"grip": "r", "off": "l"}
FINGERS = {"thumb": (45, 60, 80), "index": (90, 110, 80), "middle": (90, 110, 80),
           "ring": (90, 110, 80), "pinky": (90, 110, 80)}
ASPECT = 16 / 9


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def write(path, obj):
    Path(path).write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def lines(path):
    with path.open(encoding="utf-8-sig") as f:
        return [json.loads(line) for line in f if line.strip()]


def xyzw(q):
    return [q.x, q.y, q.z, q.w]


def quat(v):
    return Quaternion((v[3], *v[:3])).normalized()


def matrix(values):
    return Matrix(np.asarray(values).reshape(4, 4).tolist())


def transform(p, q):
    return Matrix.Translation(p) @ q.to_matrix().to_4x4()


def rigid(m):
    return transform(m.translation, m.to_quaternion())


def phases(job):
    duration = (job["frames"] - 1) / 60
    intro = max(1, round(min(job["intro"], duration / 4) * 60)) / 60
    closing = max(2, round((duration - min(job["return"], duration / 2)) * 60)) / 60
    times = np.arange(job["frames"]) / 60
    x = np.minimum(1, times / intro)
    start = x ** 2 * (3 - 2 * x)
    y = np.clip((times - closing) / (duration - closing), 0, 1)
    finish = y ** 3 * (10 - 15 * y + 6 * y ** 2)
    return times, start, finish, round(closing * 60)


def source_samples(job):
    source = Path(job["source"])
    bpy.ops.import_scene.fbx(filepath=str(source), use_image_search=False, use_anim=True, anim_offset=0)
    rig = next(obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE" and "weapon" in obj.pose.bones)
    bones = rig.pose.bones
    scene = bpy.context.scene
    fps = scene.render.fps / scene.render.fps_base
    action = rig.animation_data.action
    first, last = action.frame_range
    if abs((last - first) / fps - (job["frames"] - 1) / 60) > 1.5 / 60:
        raise ValueError(f"catalog and standard FBX duration disagree: {last - first} source frames at {fps:g} fps")
    body_path = source.parent / "body-tracks.json"
    body = read(body_path).get(source.name, {}).get("body", []) if body_path.is_file() else []
    frames = []
    part_origins = {}
    part_travel = {}
    part_frames = {}

    def bone(name):
        return rig.matrix_world @ bones[name].matrix

    for i in range(job["frames"]):
        frame = min(last, first + i * fps / 60)
        scene.frame_set(math.floor(frame), subframe=frame % 1)
        view = VIEW_AXES @ rigid(bone("camera")).inverted()
        root = rigid(bone("weapon")) @ Matrix.Diagonal((-1, -1, 1, 1))
        if body:
            value = body[min(i, len(body) - 1)]
            pos, rot = (value[:3], value[3:]) if len(value) == 7 else value
            root @= transform(pos, quat(rot))
        gun = view @ root @ GUN_AXES.transposed()
        local = GUN_AXES @ root.inverted()
        wrists = {side: local @ rigid(bone("hand_" + letter)) @ GUN_AXES.transposed()
                  for side, letter in HANDS.items()}
        poles = {side: (view.to_3x3() @ (bone("forearm_" + letter).translation -
                                         bone("upperarm_" + letter).translation)).normalized()
                 for side, letter in HANDS.items()}
        palms = [view @ bone("hand_" + letter).translation for letter in HANDS.values()]
        fingers, screen_points = {}, {}
        for side, letter in HANDS.items():
            wrist = bone(f"hand_{letter}").translation
            fingers[side] = {}
            screen_points[side] = ([view @ wrist], [view @ bone(f"forearm_{letter}").translation,
                                                     view @ bone(f"upperarm_{letter}").translation])
            if not all(f"{name}_{i:02}_{letter}" in bones for name in FINGERS for i in (1, 2, 3)):
                continue
            middle = bone(f"middle_01_{letter}").translation - wrist
            for name, limits in FINGERS.items():
                a, b, c = [rigid(bone(f"{name}_{i:02}_{letter}")) for i in (1, 2, 3)]
                screen_points[side][0].extend(view @ joint.translation for joint in (a, b, c))
                d1, d2 = b.translation - a.translation, c.translation - b.translation
                d3 = c.to_quaternion() @ (b.to_quaternion().inverted() @ d2)
                base = a.translation - wrist if name == "thumb" else middle
                fingers[side]["little" if name == "pinky" else name] = [
                    min(1., math.degrees(x.angle(y, 0)) / limit)
                    for x, y, limit in zip((base, d1, d2), (d1, d2, d3), limits)]
        frames.append((gun, wrists, poles, palms, fingers, screen_points))
        for name in ("mag", "bolt", "slide", "pump", "cylinder"):
            if name in bones:
                part = local @ rigid(bone(name)) @ GUN_AXES.transposed()
                origin = part_origins.setdefault(name, part)
                part_frames.setdefault(name, []).append((part.translation - origin.translation,
                                                         part.to_quaternion() @ origin.to_quaternion().inverted()))
                move, turn = part_travel.get(name, (0., 0.))
                part_travel[name] = (max(move, (part.translation - origin.translation).length),
                                     max(turn, abs(part.to_quaternion().rotation_difference(origin.to_quaternion()).angle)))
    return frames, part_travel, part_frames


def key(time, at, rot):
    return {"t": round(time, 7), "in": "hold", "pos": list(at), "rot": xyzw(rot)}


def calibrated(job, config, out, times, start, finish):
    """Apply export conventions to an upstream authored pose, before final packaging."""
    clip = read(config["pose"])
    hold = config["hold"]
    if clip.get("gear") != [job["gear"]] or any(len(clip[name]) != len(times) for name in ("gun", *HANDS, "itemFovScale")):
        raise ValueError("the calibration does not match this gear and duration")
    rig = read(job["rig"])["rig"]
    gun = quat(rig["gun"])
    pivot = Vector(rig["gripArm"]["target"])
    own = {side: (gun.inverted() @ (Vector(rig[side + "Arm"]["target"]) - pivot),
                  gun.inverted() @ quat(hold[side]["rot"])) for side in HANDS}
    gain = 1 + (job["magnification"] - 1) * start * (1 - finish)
    scales = np.array([frame["scale"] for frame in clip["itemFovScale"]]) / gain
    scales[[0, -1]] = 1
    if (np.diff(scales[start < 1]) < -1e-7).any() or (np.diff(scales[finish > 0]) > 1e-7).any():
        raise ValueError("magnification reverses an authored end transition")
    for i in range(1, len(times) - 1):
        g = clip["gun"][i]
        g.update(key(g["t"], Vector(g["pos"]) - pivot, quat(g["rot"]) @ gun.inverted()))
        for side, (at, turn) in own.items():
            hand = clip[side][i]
            if hand["in"] != "gun":
                raise ValueError("the upstream calibration must store hands in gun space")
            hand.update(key(hand["t"], turn.inverted() @ (Vector(hand["pos"]) - at),
                            turn.inverted() @ quat(hand["rot"])))
            hand["elbow"] = list(Vector(hand["elbow"]) - Vector(hold[side]["elbow"]))
    for i, frame in enumerate(clip["itemFovScale"]):
        frame["scale"] = float(scales[i])
    # At a new lens multiplier the geometry fit must solve all placements anew.
    if job["magnification"] == config.get("magnification") and config.get("placement"):
        placement = read(config["placement"])
        if len(placement) != len(times):
            raise ValueError("the authored placement count does not match the clip")
        clip["placementXY"] = [{"t": g["t"], "xy": xy} for g, xy in zip(clip["gun"], placement)]
    else:
        clip.pop("placementXY", None)
    write(out / "draft.json", clip)



def grip_targets(job, stock):
    name = job.get("contacts")
    if not name:
        return {}
    config = read(name)
    if config["gear"] != job["gear"] or config["candidate"] != job["candidate"]:
        raise ValueError("the authored hand contacts must match the source entry and target gear")
    meshes = {mesh["mesh"]: mesh for mesh in read(job["gun"])["meshes"]}
    datum = Vector(stock["rig"]["gripIn"])
    result = {}
    for side, authored in config["hands"].items():
        part = meshes[authored["part"]]
        lo, hi = Vector(part["lo"]), Vector(part["hi"])
        face = Vector(authored["outward"]).normalized()
        along = Vector(authored["fingersToward"]).normalized()
        across = (-along).cross(face).normalized()
        axes = Matrix((-along, face, across)).transposed().to_quaternion()
        plane = Vector([a + x * (b - a) for a, b, x in zip(lo, hi, authored["onBounds"])])
        palm = plane + face * authored["palmOffset"]
        wrist = palm - along * authored.get("wristToPalm", .073)
        result[side] = (authored["begin"], authored["seated"], wrist - datum, axes)
    return result



def pose(job, out):
    times, start, finish, cut = phases(job)
    source, parts, part_frames = source_samples(job)
    source_tan = math.tan(math.radians(job["fov"]) / 2)
    moving = {name: [a, b] for name, (a, b) in parts.items() if a > .003 or min(b, 2 * math.pi - b) > .03}
    framing = []
    off_screen = []
    visibility = []
    extent = 2 * source_tan * np.array([ASPECT, 1.])
    first, src_arms, src_poles, *_ = source[0]
    # Clips without weapon geometry use the source wrist as a scale anchor for a pistol volume.
    anchor = src_arms["grip"].translation
    proxy = [anchor + Vector((x, y, z)) for x in (-.021, .021)
             for y in (-.036, .105) for z in (-.048, .175)]
    for g, _, _, palms, _, screen_points in source:
        samples = [g @ point for point in proxy]
        points = np.asarray([*samples, *palms])
        screen = points[:, :2] / np.maximum(points[:, 2:], .08) / (2 * source_tan * np.array([ASPECT, 1]))
        framing.append(float(max(np.ptp(screen[:len(proxy), 0]), .065)))
        off_screen.append((screen[-1] + .5).tolist())
        frame_visibility = []
        for limb in range(2):
            for side in ("off", "grip"):
                points = np.asarray(screen_points[side][limb])
                if limb:
                    points = np.asarray([points[0] * (1 - x) + points[1] * x for x in np.linspace(0, 1, 14)])
                front = points[:, 2] > .04
                uv = points[front, :2] / (points[front, 2:] * extent)
                tolerance = (.015 if not limb else .038) / np.maximum(points[front, 2:], .04) / extent
                frame_visibility.append(bool(np.any(np.all(np.abs(uv) < .5 + tolerance, axis=1))))
        visibility.append(frame_visibility)
    measured = out / "source-width.json"
    reference = read(measured) if measured.is_file() else {}
    if reference.get("hands"):
        for frame_visibility, observed in zip(visibility, reference["hands"], strict=True):
            frame_visibility[:2] = observed
    if reference.get("upper"):
        for frame_visibility, observed in zip(visibility, reference["upper"], strict=True):
            frame_visibility[2:] = observed
    # Off-screen visibility only schedules a movement. Its binary edge is not a wrist key.
    # Thirty 60 Hz frames leave time to move around the weapon before the hand re-enters.
    offscreen = np.array([not flags[0] for flags in visibility])
    edges = np.flatnonzero(np.diff(np.r_[False, offscreen, False]))
    park_envelope = np.zeros(len(visibility))
    frames = np.arange(len(visibility))
    for enter_at, leave_at in edges.reshape(-1, 2):
        if leave_at - enter_at < 5:
            continue
        enter = np.clip((frames - enter_at + 15) / 30, 0., 1.)
        leave = np.clip((leave_at + 15 - frames) / 30, 0., 1.)
        u = np.minimum(enter, leave)
        park_envelope = np.maximum(park_envelope, u ** 3 * (10 - 15 * u + 6 * u ** 2))
    write(out / "source-readings.json", {"partsNeedingContactReview": moving, "span": framing, "offWristUV": off_screen,
                                        "visibility": visibility, "visibilityBasis": "source camera and skinned-rig joint bounds (occlusion not inferred)"})
    if job["calibration"]:
        config = read(job["calibration"])
        if config.get("candidate") != job["candidate"]:
            raise ValueError("the authored calibration is for another library entry")
        calibrated(job, config, out, times, start, finish)
        return

    stock = lines(out / "hold.jsonl")[0]["ctl"]
    rig = read(job["rig"])["rig"]
    home, home_turn = Vector(stock["gun"]["at"]), quat(stock["gun"]["rot"])
    shoulders = {s: Vector(rig[s + "Arm"]["shoulder"]) for s in HANDS}
    at = {s: Vector(stock[s]["at"]) for s in HANDS}
    turn = {s: quat(stock[s]["rot"]) for s in HANDS}
    elbow = {s: Vector(stock[s]["elbow"]) for s in HANDS}
    reach = {s: (elbow[s] - shoulders[s]).length + (at[s] - elbow[s]).length for s in HANDS}
    local = {s: home_turn.inverted() @ (at[s] - home) for s in HANDS}
    contact_targets = grip_targets(job, stock)
    tangent = float(rig["tanHalf"])
    clip = {"gear": [job["gear"]], "interpolation": "linear", "fov": math.degrees(2 * math.atan(tangent)),
            "ref": {"fbx": Path(job["source"]).name, "license": "purchased" if job["license"] == "purchased" else "local-only",
                    "gear": job["gear"], "from": 0, "to": round(times[-1], 7)}, "gun": [], "grip": [], "off": []}
    # The right-hand datum is the target gun's captured grip. Left-hand support returns to
    # its captured contact. The source hand supplies the release and swing between contacts.
    origin = first.translation
    poses = []
    for j, (g, wrists, poles, _, fingers, _) in enumerate(source[:cut + 1]):
        q = g.to_quaternion() @ first.to_quaternion().inverted()
        delta = g.translation - origin
        displacement = Vector((delta.x * .45, delta.y * .55, 0))
        if displacement.length > .09:
            displacement.length = .09
        displacement.z = job.get("standoff", 0.)
        shifts = {}
        slips = {}
        for side in HANDS:
            offset = wrists[side].translation - src_arms[side].translation
            if offset.length > (.14 if side == "off" else .075):
                offset.length = .14 if side == "off" else .075
            shifts[side] = offset
            turn_delta = wrists[side].to_quaternion() @ src_arms[side].to_quaternion().inverted()
            slips[side] = Quaternion().slerp(turn_delta, .76)
        # Exchange source and target contact bases before taking source elbow-direction change.
        poles = {s: elbow[s] + (poles[s] - src_poles[s]) * .055 for s in HANDS}
        # A wrist beyond the edge can still have visible fingers. Park only when
        # the source visibility test loses the hand, then ease into and out of it.
        park = float(park_envelope[j])
        poses.append((q, displacement, shifts, slips, poles, park, fingers))
    for i, t in enumerate(times):
        if not i or i == len(times) - 1:
            for name in ("gun", *HANDS):
                clip[name].append({"t": round(t, 7)})
            continue
        q, d, shifts, slips, pole, park, fingers = poses[min(i, cut)]
        weight = float(start[i] * (1 - finish[i]))
        delta_q = Quaternion().slerp(q, weight)
        pivot = home + weight * d
        rotation = delta_q @ home_turn
        clip["gun"].append(key(t, pivot - home, delta_q))
        for side in HANDS:
            path = local[side] + weight * shifts[side] * (.72 if side == "off" else .75)
            target = pivot + rotation @ path
            if side == "off" and i >= cut:
                entry = poses[cut]
                entry_at = home + entry[1] + (entry[0] @ home_turn) @ (local[side] + entry[2][side] * .72)
                target.z = (1 - finish[i]) * entry_at.z + finish[i] * at[side].z
            if side == "off":
                parked = shoulders[side] + Vector((-.30, -.40, .045))
                target = target.lerp(parked, park * weight)
                from_shoulder = target - shoulders[side]
                if from_shoulder.length > reach[side] * .985:
                    target = shoulders[side] + from_shoulder.normalized() * reach[side] * .985
            facing = rotation @ Quaternion().slerp(slips[side], weight)
            target_turn = facing @ home_turn.inverted() @ turn[side]
            binding = 0.
            if side in contact_targets:
                begin, seated, pocket, axes = contact_targets[side]
                u = min(1., max(0., (float(t) - begin) / (seated - begin)))
                binding = u * u * (3 - 2 * u) * (1 - finish[i])
                target = target.lerp(pivot + rotation @ pocket, binding)
                target_turn = target_turn.slerp(rotation @ axes, binding)
            # Runtime carries the live hold with the posed receiver before applying hand keys.
            carried_at = pivot + rotation @ local[side]
            carried_turn = delta_q @ turn[side]
            h = key(t, carried_turn.inverted() @ (target - carried_at), carried_turn.inverted() @ target_turn)
            outward = -1 if side == "off" else 1
            low_goal = shoulders[side] + Vector((.074 * outward, -.62, -.53))
            pole_target = pole[side].lerp(low_goal, .83)
            if side == "off":
                pole_target = pole_target.lerp(shoulders[side] + Vector((-.39, -.40, -.14)), park)
            h["elbow"] = list(weight * (pole_target - elbow[side]))
            if fingers[side]:
                h["fingers"] = {**fingers[side], "weight": weight}
            clip[side].append(h)
    bind_source_parts(clip, job, out, moving, part_frames, times, start, finish, cut)
    write(out / "draft.json", clip)


def bind_source_parts(clip, job, out, active, samples, times, start, finish, cut):
    gun = read(job["gun"])
    draw_nodes = [mesh["renderer"] for mesh in gun["meshes"] if mesh["mesh"]]
    binds, moves = {}, {}
    for name in active:
        if name == "mag":
            options = ["@mag"] if gun.get("special", {}).get("@mag", -1) >= 0 and any("mag" in node.lower() for node in draw_nodes) else []
        else:
            options = [node for node in draw_nodes if name in node.lower()
                       and "decal" not in node.lower() and "sight" not in node.lower()]
        if not options:
            continue
        binds[name] = {"nodes": options[:1], "optional": False}
        moves[name] = []
        for i, t in enumerate(times):
            shift, spin = samples[name][min(i, cut)]
            ease = start[i] * (1 - finish[i])
            moves[name].append({"t": round(t, 7), "in": "gun", "pos": list(shift * ease),
                                "rot": xyzw(Quaternion().slerp(spin, ease))})
    if binds:
        clip["parts"], clip["move"] = binds, moves
    p = out / "source-readings.json"
    meta = read(p)
    meta["boundParts"] = list(binds)
    meta["partsNeedingContactReview"] = {n: x for n, x in active.items() if n not in binds}
    write(p, meta)


def renderer(job, out, row_file):
    argv = sys.argv
    sys.argv = ["blender", "--", job["gun"], job["parts"], job["mesh"], job["arms"],
                str(row_file), str(out), "1920", "1080"]
    try:
        return runpy.run_path(str(TOOLS / "inspect_render.py"))
    finally:
        sys.argv = argv


def project(points):
    return points[:, (0, 2)] / np.maximum(points[:, 1:2], .055) / (2 * np.array([ASPECT, 1]))


def gun_projection(data, row):
    points = data["gun_verts"](row)
    return points[points[:, 1] > .055]


def framing_reference(job, out):
    data = renderer(job, out, out / "runtime-pose.jsonl")
    rows = data["posed_lines"]
    times, start, _, cut = phases(job)
    first = int(np.flatnonzero(start >= 1)[0])
    measures = []
    for row in rows:
        size = np.ptp(project(gun_projection(data, row)), axis=0) / row["viewTanHalf"]
        measures.append(size.tolist())
    path = out / f"{job['name']}.json"
    if not path.is_file():
        raise ValueError("the reference replay's clip JSON must be beside runtime-pose.jsonl")
    write(out / "rhythm-reference.json", {"seconds": float(times[-1]), "tracks": rhythm(rows, read(path))})
    screens={}
    for rate in screen.RATES:
        trace=out/f"reference-trace-{rate}.jsonl"
        screen.trace(job,path,trace,rate)
        screens[str(rate)]=screen.group_limits({k:screen.metrics(v)
                                                for k,v in screen.measure(screen.read_trace(trace),rate).items()})
    write(out / "screen-reference.json", screens)
    write(out / "view-reference.json", {
        "gear": job["gear"], "first": first, "last": cut,
        "seconds": float(times[-1]), "size": measures,
        "maxScale": max(row["viewTanHalf"] / rows[0]["viewTanHalf"] for row in rows),
    })


def centered_gun(gun, target_y=0.):
    """Translate only the rendered item view. Depth and the articulated pose stay intact."""
    shift = np.zeros(2)
    lever = np.median(gun[:, 1]) * 2 * np.array([ASPECT, 1])
    for _ in range(8):
        bounds = project(gun + np.array([shift[0], 0, shift[1]]))
        center = (bounds.min(axis=0) + bounds.max(axis=0)) / 2
        shift -= .8 * (center - np.array([0., target_y])) * lever
    return shift


def view(job, out):
    clip = read(out / "draft.json")
    if "placementXY" not in clip:
        data = renderer(job, out, out / "draft.jsonl")
        rows = data["posed_lines"]
        times, start, finish, cut = phases(job)
        intro = int(np.flatnonzero(start >= 1)[0])
        weight = start * (1 - finish)
        reference = read(job["viewReference"])
        ref_size = np.max(np.asarray(reference["size"])[reference["first"]:reference["last"] + 1], axis=1)
        if not len(ref_size) or not np.isfinite(ref_size).all() or np.min(ref_size) <= 0:
            raise ValueError("approved weapon screen sizes must be finite and positive")
        # Same elapsed phase for the same source; map active poses proportionally
        # when durations differ. The native hold stays in its original position.
        normalized = np.clip((np.arange(len(rows)) - intro) / (cut - intro), 0, 1)
        target = np.interp(normalized, np.linspace(0., 1., len(ref_size)), ref_size) * job["magnification"]
        tan = rows[0]["viewTanHalf"]
        cap = min(1.6, reference["maxScale"])
        minimum = 1.
        desired = []
        guns = []
        heights = []
        for row, size in zip(rows, target, strict=True):
            gun = gun_projection(data, row)
            if not len(gun):
                raise ValueError(f"gun is behind the item camera at {row['time']}s")
            shift = centered_gun(gun)
            span = np.ptp(project(gun + np.array([shift[0], 0, shift[1]])), axis=0)
            desired.append(np.clip(np.max(span) / (size * tan), minimum, cap))
            guns.append(gun)
            heights.append(span[1])
        kernel = np.array([1, 2, 3, 4, 5, 4, 3, 2, 1]) / 25
        scales = np.convolve(np.pad(desired, 4, mode="edge"), kernel, mode="valid")
        scales[:intro] = scales[intro]
        scales[cut:] = scales[cut]
        scales = 1 + weight * (scales - 1)
        shifts = []
        for gun, s, extent in zip(guns, scales, heights, strict=True):
            # Slightly below the reticle, while keeping tall receiver poses inside the screen.
            center_y = min(0., max(-.07 * tan * s, extent / 2 - .48 * tan * s))
            shifts.append(centered_gun(gun, center_y))
        shifts = np.asarray(shifts)
        shifts[:intro] = shifts[intro]
        shifts[cut:] = shifts[cut]
        shifts *= weight[:, None]
        clip["itemFovScale"] = [{"t": key["t"], "scale": float(s)} for key, s in zip(clip["gun"], scales)]
        clip["placementXY"] = [{"t": key["t"], "xy": shift.tolist()} for key, shift in zip(clip["gun"], shifts)]
        write(out / "view-fit.json", {"referenceGear": reference["gear"], "cap": cap, "targetSize": target.tolist(),
                                      "introFrame": intro, "returnFrame": cut})
    write(out / f"{job['name']}.json", clip)


def curve(owner, label):
    ad = owner.animation_data_create()
    action = bpy.data.actions.new(label)
    ad.action = action
    slot = action.slots.new(owner.id_type if hasattr(owner, "id_type") else
                            "CAMERA" if isinstance(owner, bpy.types.Camera) else "OBJECT", owner.name)
    ad.action_slot = slot
    return action.layers.new("Replay").strips.new(type="KEYFRAME").channelbag(slot, ensure=True)


def keys(bag, path, samples):
    values = np.asarray(samples)
    if values.ndim == 1:
        values = values[:, None]
    for axis, series in enumerate(values.T):
        f = bag.fcurves.new(path, index=axis)
        f.keyframe_points.add(len(series))
        f.keyframe_points.foreach_set("co", np.column_stack((np.arange(len(series)) + 1, series)).ravel())
        for k in f.keyframe_points:
            k.interpolation = "LINEAR"
        f.update()


def transforms(bag, matrices, path=""):
    values = [m.decompose() for m in matrices]
    for i in range(1, len(values)):
        if values[i - 1][1].dot(values[i][1]) < 0:
            values[i][1].negate()
    for j, prop in enumerate(("location", "rotation_quaternion", "scale")):
        keys(bag, path + prop, [list(v[j]) for v in values])



# Near threshold is the captured item near plane plus 30 mm, as in the inspect reviews.
AUDIT_W, AUDIT_H = 480, 270
REGIONS = ("gun", "left_hand", "right_hand", "left_forearm", "right_forearm", "left_elbow_upper",
           "right_elbow_upper", "left_cut", "right_cut", "shoulder_or_torso", "left_cuff", "right_cuff")
FOREGROUND_LIMITS = {"hand": ("Hand", .18, .05), "forearm": ("LowerArm", .23, .02)}


def foreground_readings(row, visible):
    """Measure close, large silhouettes using the visible region and its proximal joint."""
    for side, prefix in (("left", "Left"), ("right", "Right")):
        for limb, (bone, distance, coverage) in FOREGROUND_LIMITS.items():
            name = side + "_" + limb
            pixels = visible.get(name, {}).get("pixels", 0)
            depth = row["bones"][prefix + bone][11]
            fraction = pixels / (AUDIT_W * AUDIT_H)
            large = fraction >= coverage
            if limb == "forearm":
                hand_pixels = visible.get(side + "_hand", {}).get("pixels", 0)
                paired_fraction = (pixels + hand_pixels) / (AUDIT_W * AUDIT_H)
                # A modest cuff in the mid-distance only dominates when the same hand fills the view.
                large = large and (depth < .16 or fraction >= .05 or paired_fraction >= .09)
            yield name, {"depthMm": depth * 1000, "pixels": pixels, "fraction": fraction,
                         "over": 0. < depth < distance and large}


def region_labels(skin):
    _, names, _, bind, verts, indices, weights, triangles = skin
    dominant = indices[weights.argmax(axis=0), np.arange(len(verts))]
    labels = np.full(len(verts), 9)
    for side, prefix in enumerate(("Left", "Right")):
        for i, name in enumerate(names):
            if not name or not name.startswith(prefix):
                continue
            suffix = name[len(prefix):]
            if suffix.startswith(("Hand", "Thumb", "Index", "Middle", "Ring", "Pinky")):
                labels[dominant == i] = 1 + side
            elif suffix.startswith("LowerArm"):
                labels[dominant == i] = 3 + side
                elbow_idx = names.index(prefix + "LowerArm")
                elbow = np.linalg.inv(bind[elbow_idx])[:3, 3]
                # The first 40 mm of the forearm next to the hinge travels with the elbow.
                at_elbow = np.linalg.norm(verts[:, :3] - elbow, axis=1) <= .04
                labels[(dominant == i) & at_elbow] = 5 + side
            else:
                labels[dominant == i] = 5 + side
    face_labels = np.array([int(np.bincount(labels[np.asarray(tri)], minlength=len(REGIONS)).argmax())
                            for tri in triangles], dtype=np.int32)
    if skin[0] == "Robot_JacketArms001":
        # Record intact wrist collars as diagnostics. Only a visible open rim is a cut.
        surface = verts[np.asarray(triangles), :3]
        centroids = surface.mean(axis=1)
        normals = np.cross(surface[:, 1] - surface[:, 0], surface[:, 2] - surface[:, 0])
        normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-9)
        for side, prefix in enumerate(("Left", "Right")):
            wrist = np.linalg.inv(bind[names.index(prefix + "Hand")])[:3, 3]
            elbow = np.linalg.inv(bind[names.index(prefix + "LowerArm")])[:3, 3]
            direction = wrist - elbow
            direction /= np.linalg.norm(direction)
            along = (centroids - wrist) @ direction
            around_wrist = np.linalg.norm(centroids - wrist, axis=1) < .075
            end = (abs(along) < .032) & around_wrist & (np.abs(normals @ direction) > .78)
            face_labels[end & np.isin(face_labels, [1 + side, 3 + side])] = 10 + side
    return labels, face_labels


def open_rims(skin, labels):
    # Weld coincident vertices for topology only. Material seams must not register as cuts.
    verts, polygons = skin[4], skin[7]
    _, representative, points = np.unique(np.rint(verts[:, :3] * 100000).astype(np.int64), axis=0,
                                         return_index=True, return_inverse=True)
    counts = {}
    for t in polygons:
        for x, y in zip(t, (*t[1:], t[0])):
            a, b = sorted((int(points[x]), int(points[y])))
            if a != b:
                counts[a, b] = counts.get((a, b), 0) + 1
    neighbours = {}
    for (a, b), count in counts.items():
        if count == 1:
            neighbours.setdefault(a, set()).add(b)
            neighbours.setdefault(b, set()).add(a)
    remaining = set(neighbours)
    rims = []
    while remaining:
        first = min(remaining)
        todo, connected = [first], set()
        while todo:
            p = todo.pop()
            if p not in connected:
                connected.add(p)
                todo.extend(neighbours[p] - connected)
        remaining.difference_update(connected)
        if len(connected) < 5 or any(len(neighbours[p]) != 2 for p in connected):
            continue
        loop, prev = [first], -1
        while len(loop) < len(connected):
            x = min(neighbours[loop[-1]] - {prev, first}) if prev != -1 else min(neighbours[first])
            prev = loop[-1]
            loop.append(x)
        idx = representative[loop]
        rest = verts[idx, :3]
        if np.linalg.norm(np.ptp(rest, axis=0)) < .023:
            continue
        label = int(np.bincount(labels[idx]).argmax())
        side = int(label in (2, 4, 6, 8))
        if label in (1, 2, 3, 4, 5, 6):
            rims.append((idx, 7 + side))
    return rims



def audit_pixels(scene, file, palette):
    scene.render.filepath = str(file)
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(str(file), check_existing=False)
    raw = np.empty(AUDIT_W * AUDIT_H * 4, dtype=np.float32)
    image.pixels.foreach_get(raw)
    bpy.data.images.remove(image)
    view = raw.reshape(AUDIT_H, AUDIT_W, 4)
    mask = np.square(view[:, :, None, :3] - palette[None, None]).sum(axis=3).argmin(axis=2)
    mask[view[:, :, 3] <= .5] = -1
    visible = {}
    for i, name in enumerate(REGIONS):
        ys, xs = np.where(mask == i)
        if len(xs):
            visible[name] = {"pixels": len(xs), "xyxy": [int(xs.min()), int(AUDIT_H - 1 - ys.max()),
                                                          int(xs.max()), int(AUDIT_H - 1 - ys.min())]}
    return mask, visible


def rest_screen(data, row, material, affected, scene, palette, output):
    # Pose the independent stock take in the same camera with stock optics.
    hidden = [*data.get("animated_gun", [data["gun_obj"]]), *data["arm_objs"], *(cap for _, _, cap in affected)]
    old_hide = [obj.hide_render for obj in hidden]
    for obj in hidden:
        obj.hide_render = True
    def static_mesh(name, vertices, faces):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(vertices.tolist(), [], faces)
        obj = bpy.data.objects.new(name, mesh)
        scene.collection.objects.link(obj)
        mesh.materials.append(material[0])
        return obj

    stock = {**row, "copies": [{"shown": False}] * len(data["copy_parts"])}
    objects = [static_mesh("stock gun mask", data["gun_verts"](stock), data["faces"])]
    for skin in data["arm_skins"]:
        posed = data["arm_verts"](skin, row["bones"])
        _, faces = region_labels(skin)
        obj = static_mesh("stock arm mask", posed, skin[7])
        obj.data.materials.clear()
        for mask_material in material:
            obj.data.materials.append(mask_material)
        obj.data.polygons.foreach_set("material_index", faces)
        objects.append(obj)
    camera = scene.camera
    stock_camera = camera.copy()
    stock_camera.data = camera.data.copy()
    stock_camera.animation_data_clear()
    stock_camera.data.animation_data_clear()
    stock_camera.data.lens = .5 * stock_camera.data.sensor_height / row["viewTanHalf"]
    scene.collection.objects.link(stock_camera)
    scene.camera = stock_camera
    try:
        return audit_pixels(scene, output, palette)
    finally:
        scene.camera = camera
        bpy.data.objects.remove(stock_camera, do_unlink=True)
        for obj in objects:
            bpy.data.objects.remove(obj, do_unlink=True)
        for obj, hidden_value in zip(hidden, old_hide):
            obj.hide_render = hidden_value


def contact_id(hit):
    return hit["region"], hit["bone"], hit["mesh"]


def contact_depths(hits):
    baseline = {}
    for hit in hits:
        pair = contact_id(hit)
        baseline[pair] = max(baseline.get(pair, 0.), hit["mm"])
    return baseline


def excess_contacts(hits, stock):
    return [{**hit, "stockMm": stock.get(contact_id(hit), 0.),
             "addedMm": max(0., hit["mm"] - stock.get(contact_id(hit), 0.))}
            for hit in hits]



def track_rhythm(points, noise):
    steps = np.linalg.norm(np.diff(points, axis=0), axis=1) * 1000
    odd, even = (float(np.sum(steps[i::2])) for i in range(2))
    acceleration = np.diff(points, n=2, axis=0) * 1000
    significant = acceleration[np.linalg.norm(acceleration, axis=1) >= noise]
    reversals = int(np.count_nonzero(np.sum(significant[1:] * significant[:-1], axis=1) < 0))
    return {"oddMm": odd, "evenMm": even, "parityRatio": max(odd, even) / max(1e-6, min(odd, even)) if odd + even else 1.,
            "accelerationReversals": reversals, "peakStepMm": float(steps.max()),
            "peakFrame": int(np.argmax(steps) + 1)}


def rhythm(rows, clip=None):
    values = {}
    guns = [contact.gun_frame(row) for row in rows]
    shifts = ([Vector((*key["xy"], 0.)) for key in clip["placementXY"]]
              if clip and len(clip.get("placementXY", [])) == len(rows) else [Vector()] * len(rows))
    values["gun"] = track_rhythm([g.translation - shift for g, shift in zip(guns, shifts, strict=True)], 1.)
    for side, (prefix, _) in contact.SIDES.items():
        values[side] = track_rhythm([g.inverted() @ Vector(row["ctl"][side]["at"])
                                     for g, row in zip(guns, rows, strict=True)], 1.)
        values[side]["physical"] = track_rhythm([Vector(row["ctl"][side]["at"]) - shift
                                                  for row, shift in zip(rows, shifts, strict=True)], 1.)
        values[side + ".fingers"] = {}
        names = [name for name in rows[0]["bones"] if name.startswith(prefix)
                 and any(name[len(prefix):].startswith(digit) for digit in contact.DIGITS)]
        hand_frames = [matrix(row["bones"][prefix + "Hand"]).inverted() for row in rows]
        for name in names:
            points = [hand @ Vector(row["bones"][name][3:12:4])
                      for hand, row in zip(hand_frames, rows, strict=True)]
            values[side + ".fingers"][name] = track_rhythm(points, .18)
        if clip and len(clip[side]) == len(rows):
            raw = track_rhythm([key.get("pos", [0, 0, 0]) for key in clip[side]], 1.)
            spaces = [key.get("in", "hold") for key in clip[side]]
            switches = [i for i, (a, b) in enumerate(zip(spaces, spaces[1:]), 1) if a != b]
            values[side]["authoredKeys"] = {**raw, "spaceSwitchFrames": switches}
    return values


def rhythm_gate(values, reference, seconds, reference_seconds):
    violations = []
    limits = {}

    def check(track, observed, parity, peak, turns, *, encoding=False, motion=None):
        limits[track] = {"parityRatio": parity, "peakStepMm": peak, "accelerationReversals": turns}
        steps = observed["oddMm"] + observed["evenMm"]
        if steps >= 15 and observed["parityRatio"] > parity:
            violations.append({"track": track, "kind": "mixed_space_keys" if encoding else "alternating_steps",
                               "value": observed["parityRatio"], "limit": parity,
                               "frames": observed.get("spaceSwitchFrames", [])})
        if encoding:
            return
        physical = motion or observed
        for field, limit in (("peakStepMm", peak), ("accelerationReversals", turns)):
            item = physical if field == "peakStepMm" else observed
            if item[field] > limit:
                violations.append({"track": track, "kind": field, "value": item[field], "limit": limit,
                                   "frame": item["peakFrame"] if field == "peakStepMm" else None})

    for track in ("gun", "grip", "off"):
        base = reference[track]
        item = values[track]
        parity = max(1.25, 1.10 * base["parityRatio"])
        peak = max(12., 1.6 * base.get("physical", base)["peakStepMm"])
        turns = math.ceil(1.6 * base["accelerationReversals"] * seconds / reference_seconds + 4)
        check(track, item, parity, peak, turns, motion=item.get("physical"))
        raw = item.get("authoredKeys")
        if raw and raw["spaceSwitchFrames"]:
            check(track + ".keys", raw, parity, None, None, encoding=True)
    for side in HANDS:
        track = side + ".fingers"
        base = list(reference[track].values())
        parity = max(1.25, max(v["parityRatio"] for v in base) * 1.10)
        peak = 1.6 * max(v["peakStepMm"] for v in base)
        turns = math.ceil(1.5 * max(v["accelerationReversals"] for v in base) * seconds / reference_seconds + 4)
        for name, observed in values[track].items():
            check(name, observed, parity, peak, turns)
    return {"status": "fail" if violations else "pass", "limits": limits, "failures": violations}


def check_rhythm(job, out):
    path = out / f"{job['name']}.json"
    rows = lines(out / "runtime-pose.jsonl")
    tracks = rhythm(rows, read(path))
    ref = read(job["rhythmReference"])
    result = rhythm_gate(tracks, ref["tracks"], (len(rows) - 1) / 60, ref["seconds"])
    write(out / "rhythm.json", {"tracks": tracks, **result})
    return tracks, result


def audit_scene(job, out, data):
    """Rasterize the saved scene's evaluated occluders and jointly check the same replay rows."""
    scene = bpy.context.scene
    rig = read(job["rig"])["rig"]
    clearance = float(rig.get("near", .05)) + .03
    palette = np.asarray([(.12 + .38 * (i % 3), .12 + .38 * ((i // 3) % 3), .20 + .56 * (i // 9))
                          for i in range(len(REGIONS))])
    materials = []
    for name, rgb in zip(REGIONS, palette):
        m = bpy.data.materials.new("Audit " + name)
        m.diffuse_color = (*rgb, 1.)
        materials.append(m)
    for gun in data.get("animated_gun", [data["gun_obj"]]):
        gun.data.materials.clear()
        gun.data.materials.append(materials[0])
    affected = []
    sleeve = None
    sealed_cut_faces = 0
    for mesh, skin in zip(data["arm_objs"], data["arm_skins"]):
        labels, faces = region_labels(skin)
        sealed_cut_faces += int(np.count_nonzero(np.isin(faces, (10, 11))))
        mesh.data.materials.clear()
        for m in materials:
            mesh.data.materials.append(m)
        mesh.data.polygons.foreach_set("material_index", faces)
        if skin[0] == "Robot_JacketArms001":
            sleeve = (skin, labels)
            for indices, label in open_rims(skin, labels):
                cap = bpy.data.meshes.new("Sleeve cut test")
                n = len(indices)
                cap.from_pydata([(0., 0., 0.)] * (n + 1), [], [(i, (i + 1) % n, n) for i in range(n)])
                obj = bpy.data.objects.new("Hidden in the delivery scene", cap)
                scene.collection.objects.link(obj)
                cap.materials.append(materials[label])
                affected.append((mesh, indices, obj))
    scene.render.resolution_x, scene.render.resolution_y = AUDIT_W, AUDIT_H
    scene.display.render_aa = "OFF"
    shading = scene.display.shading
    shading.light, shading.color_type = "FLAT", "MATERIAL"
    shading.show_shadows = shading.show_cavity = shading.show_specular_highlight = False
    shading.background_type, shading.background_color = "VIEWPORT", (0, 0, 0)
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Raw"
    scene.render.image_settings.compression = 5
    folder = out / "audit-masks"
    folder.mkdir(exist_ok=True)
    meta = read(out / "source-readings.json")
    visibility = meta.get("visibility")
    source_basis = meta.get("visibilityBasis", "missing")
    # Pixel noise is excluded below four pixels (0.003% of the 480x270 image).
    visible_pixels, jump_floor, jump_factor = 4, .0025, .45
    frames, failures, counts = [], [], {}
    transitions = []
    all_penetration = []
    on_camera = []
    camera_near = float(rig.get("near", .05))
    hold_row = {**lines(out / "hold.jsonl")[0], "viewTanHalf": float(rig["tanHalf"])}
    stock_hits = skin_penetration(data, hold_row)
    stock_penetration = contact_depths(stock_hits)
    hand_base = {(h["region"], h["bone"], h["mesh"]): h["mm"] for h in contact.frame_measure(data, hold_row, {}, pairs_only=True)}
    previous_elbow = {}
    _, intro, outro, cut = phases(job)
    stock_mask, stock_visible = rest_screen(data, hold_row, materials, affected, scene, palette, out / "stock-mask.png")
    raw_width = read(out / "source-width.json") if (out / "source-width.json").is_file() else None
    if raw_width and raw_width.get("hands"):
        for flags, hands in zip(visibility, raw_width["hands"], strict=True):
            flags[:2] = hands
        source_basis = "hands: reference color silhouettes; upper arm: source joint projection"
    if raw_width and raw_width.get("upper"):
        for flags, upper in zip(visibility, raw_width["upper"], strict=True):
            flags[2:] = upper
        source_basis = "hands and upper arms: reference mesh silhouettes"
    for frame, row in enumerate(data["posed_lines"]):
        scene.frame_set(frame + 1)
        deps = bpy.context.evaluated_depsgraph_get()
        for mesh, indices, cap in affected:
            obj = mesh.evaluated_get(deps)
            pts = [obj.matrix_world @ obj.data.vertices[int(i)].co for i in indices]
            center = sum(pts, Vector()) / len(pts)
            cap.data.vertices.foreach_set("co", np.asarray([*pts, center]).ravel())
            cap.data.update()
        mask, visible = audit_pixels(scene, folder / f"{frame:04}.png", palette)
        raw_counts = {name: item["pixels"] for name, item in visible.items()}
        is_handoff = intro[frame] < 1 or frame > cut
        # Pixel subtraction is spatial: the stock sleeve does not excuse a new patch elsewhere.
        added_pixels = {name: int(np.count_nonzero((mask == i) & (stock_mask != i)))
                        for i, name in enumerate(REGIONS)}
        reference = dict(zip(("left_hand", "right_hand", "left_elbow_upper", "right_elbow_upper"), visibility[frame])) if visibility else {}
        row_summary = {"frame": frame, "time": row["time"], "visible": visible, "sourceVisible": reference,
                       "newPixelsAgainstStock": added_pixels, "holdTransition": bool(is_handoff)}
        frames.append(row_summary)

        def failure(code, region, detail=None):
            entry = {"frame": frame, "time": row["time"], "rule": code, "region": region,
                     "xyxy": visible.get(region, {}).get("xyxy")}
            if detail is not None:
                entry["detail"] = detail
            failures.append(entry)
            counts[code] = counts.get(code, 0) + 1

        for name, expected in reference.items():
            seen = visible.get(name, {}).get("pixels", 0) >= visible_pixels
            if "hand" in name and expected != seen:
                stock_seen = stock_visible.get(name, {}).get("pixels", 0) >= visible_pixels
                detail = {"sourceVisible": expected, "targetVisible": seen, "stockVisible": stock_seen}
                if is_handoff and seen == stock_seen and (not seen or added_pixels[name] < visible_pixels):
                    transitions.append({"frame": frame, "region": name, **detail})
                else:
                    failure("hand_visibility", name, detail)
            elif "elbow_upper" in name and seen and not expected and added_pixels[name] >= visible_pixels:
                failure("extra_upper_or_elbow", name, {"newPixels": added_pixels[name]})
        for name in ("left_cut", "right_cut", "shoulder_or_torso"):
            if added_pixels[name] >= visible_pixels:
                failure("cut_or_shoulder_visible", name, {"newPixels": added_pixels[name]})
        foreground = dict(foreground_readings(row, visible))
        row_summary["foreground"] = foreground
        for name, reading in foreground.items():
            if reading["over"]:
                failure("oversized_foreground_limb", name, reading)
        for name in ("left_forearm", "right_forearm", "left_elbow_upper", "right_elbow_upper"):
            area = raw_counts.get(name, 0)
            if frame:
                prev = frames[-2]["visible"].get(name, {}).get("pixels", 0)
                if abs(area - prev) > max(AUDIT_W * AUDIT_H * jump_floor, max(prev, area) * jump_factor):
                    failure("area_jump", name, {"previousPixels": prev, "pixels": area})
            if area >= visible_pixels:
                if sleeve:
                    skin, labels = sleeve
                    v = data["arm_verts"](skin, row["bones"])[labels == REGIONS.index(name)]
                    uv = project(v) / row["viewTanHalf"] + .5
                    inside = np.all((uv >= 0) & (uv <= 1), axis=1) & (v[:, 1] >= float(rig.get("near", .05)))
                    depth = min(v[inside, 1], default=math.inf)
                    if depth < clearance:
                        failure("near_arm", name, {"cameraMm": round(depth * 1000, 2)})
        # The clearance check measures actual skin vertices inside closed gun components.
        depths = excess_contacts(skin_penetration(data, row), stock_penetration)
        depths.extend(contact.frame_measure(data, row, hand_base, pairs_only=True))
        for side, prefix in (("left", "Left"), ("right", "Right")):
            shoulder, hinge, wrist = (matrix(row["bones"][prefix + name]).translation
                                      for name in ("UpperArm", "LowerArm", "Hand"))
            axis = (wrist - shoulder).normalized()
            bend = hinge - shoulder
            bend -= bend.dot(axis) * axis
            if bend.length > .005:
                normal = bend.normalized()
                if side in previous_elbow and previous_elbow[side].dot(normal) < 0.:
                    failure("elbow_flip", side + "_elbow_upper")
                previous_elbow[side] = normal
        all_penetration.extend({"frame": frame, **h} for h in depths)
        row_summary["peakSkinPenetrationMm"] = max((h["mm"] for h in depths), default=0.)
        row_summary["peakAddedPenetrationMm"] = max((h["addedMm"] for h in depths), default=0.)
        if job.get("screenReference"):
            on_camera.extend({"frame":frame, "time":row["time"], **hit}
                             for hit in visible_contacts(data,row,camera_near))
        else:
            for hit in depths:
                if hit["addedMm"] > 2:
                    failure("hands_overlap" if hit.get("target") == "hand" else "penetration", hit["region"], hit)
        source_width = raw_width["width"] if raw_width else meta.get("span")
        region = visible.get("gun", {}).get("xyxy")
        row_summary["sourceGunWidth"] = source_width[frame] if source_width else None
        row_summary["targetGunWidth"] = (region[2] - region[0] + 1) / AUDIT_W if region else 0.
        row_summary["sourceGunHeight"] = raw_width["height"][frame] if raw_width and "height" in raw_width else None
        row_summary["targetGunHeight"] = (region[3] - region[1] + 1) / AUDIT_H if region else 0.
    report = {"status": "fail" if failures else "pass", "candidate": job["candidate"], "gear": job["gear"],
              "resolution": [AUDIT_W, AUDIT_H], "bounds": "zero-based inclusive x1,y1,x2,y2 from upper left",
              "regionColorsLinear": dict(zip(REGIONS, palette.tolist())),
              "thresholds": {"minVisiblePixels": visible_pixels, "jumpFloorOfFrame": jump_floor, "jumpFactor": jump_factor,
                             "nearArmMm": clearance * 1000,
                             **({} if job.get("screenReference") else {"penetrationMm": 2}),
                             "foreground": {name: {"joint": bone, "depthMm": depth * 1000, "minAreaFraction": area}
                                            for name, (bone, depth, area) in FOREGROUND_LIMITS.items()}
                             | {"forearmSevereDepthMm": 160., "forearmStandaloneFraction": .05,
                                "forearmAndHandFraction": .09}},
              "sourceVisibilityBasis": source_basis,
              "penetrationBasis": "added skinned-vertex depth against the same stock hand bone and closed gun mesh",
              "stockVisible": stock_visible, "stockPenetration": stock_hits,
              "closedHandComponents": {k: len(v) for k, v in contact.hand_components(data).items()},
              "stockHandoffVisibility": transitions,
              "referenceWidthBasis": raw_width.get("basis", "reference mask") if raw_width else "source pistol volume projection estimate",
              "openPartsWithoutSignedInterior": [m[0] for m in data["gun_solids"] if not m[3]],
              "missingPartMeshes": data["missing"],
              "numberOfOpenCutRims": len(affected), "numberOfSealedEndFaces": sealed_cut_faces,
              "peakPenetration": max(all_penetration, key=lambda p: p["mm"], default=None),
              "peakAddedPenetration": max((p for p in all_penetration if p.get("target") != "hand"),
                                          key=lambda p: p["addedMm"], default=None),
              "peakAddedHandsOverlap": max((p for p in all_penetration if p.get("target") == "hand"),
                                           key=lambda p: p["addedMm"], default=None),
              "failureCounts": counts, "frames": frames, "failures": failures}
    if job.get("screenReference"):
        report["visibleContact"] = {"candidates":len(on_camera),"minSeamPx":MIN_SEAM_PX,
                                    "depthNumericalToleranceMm":1000*RAY_TOLERANCE,
                                    "method":"in-frame hand surface crossings with item-camera depth test"}
        write(out / "visible-contacts.json", on_camera)
        report["screenRhythm"] = screen.audit(job,out,out/f"{job['name']}.json",read(job["screenReference"]))
        if report["screenRhythm"]["status"] == "fail":
            report["status"] = "fail"
    if job.get("rhythmReference"):
        report["rhythm"], report["rhythmGate"] = check_rhythm(job, out)
        if report["rhythmGate"]["status"] == "fail":
            report["status"] = "fail"
    if not visibility:
        report["status"] = "incomplete"
    write(out / "audit.json", report)
    line = (f"{job['candidate']} gear {job['gear']}: {report['status']}, {len(frames)} frames, "
            f"{len({x['frame'] for x in failures})} flagged frames, {counts}")
    (out / "audit-summary.txt").write_text(line + "\n", encoding="utf-8")
    print(line, flush=True)


def skin_vertices(data):
    samples = {"left_hand": [], "right_hand": []}
    for skin in data["arm_skins"]:
        if skin[0] in ("Left_Glove", "Right_Robot_Hand"):
            label = "left_hand" if skin[0] == "Left_Glove" else "right_hand"
            names = skin[1]
            ids, weights = skin[5:7]
            dominant = ids[weights.argmax(axis=0), np.arange(ids.shape[1])]
            for i, name in enumerate(names):
                if not name or not any(x in name for x in ("Hand", "Thumb", "Index", "Middle", "Ring", "Pinky")):
                    continue
                j = np.flatnonzero(dominant == i)
                if len(j):
                    samples[label].append((skin, j, name))
    return samples



def skin_penetration(data, row, shifts=None, details=True, only=None):
    samples = data.get("skin_samples")
    if samples is None:
        samples = data["skin_samples"] = skin_vertices(data)
    if data.get("contact_row") is not row:
        matrices = np.asarray(row["items"]).reshape(-1, 4, 4)
        solids = [(i, name, tree, np.linalg.inv(matrices[i]), lo, hi)
                  for name, i, tree, closed, lo, hi in data["gun_solids"] if closed]
        context = []
        for label, entries in samples.items():
            posed = {}
            for skin, ids, name in entries:
                mesh = skin[0]
                if mesh not in posed:
                    pts = data["arm_verts"](skin, row["bones"])[:, (0, 2, 1)]
                    posed[mesh] = np.c_[pts, np.ones(len(pts))]
                world = posed[mesh][ids]
                for mesh_id, part, tree, inv, lo, hi in solids:
                    local = (world @ inv.T)[:, :3]
                    if np.all(local.max(axis=0) > lo - .04) and np.all(local.min(axis=0) < hi + .04):
                        context.append((label, name, mesh_id, part, tree, inv[:3, :3], lo, hi, local))
        data["contact_row"], data["contact_context"] = row, context
    hits = []
    for label, name, mesh_id, part, tree, rotation, lo, hi, original in data["contact_context"]:
        if only and label != only:
            continue
        local = original if not shifts else original + rotation @ shifts.get(label, np.zeros(3))
        interior = local[np.all((local > lo) & (local < hi), axis=1)]
        best = 0.
        for pos in interior:
            v = Vector(pos)
            near, _, _, gap = tree.find_nearest(v)
            if gap <= best or not data["inside"](tree, v):
                continue
            best = gap
            normal = rotation.T @ np.asarray((near - v).normalized())
        if best:
            hit = {"region": label, "bone": name, "part": part, "mesh": mesh_id, "mm": float(best * 1000)}
            if not details:
                hit["normal"] = normal.tolist()
            hits.append(hit)
    return hits



def editable(job, out):
    data = renderer(job, out, out / "runtime-pose.jsonl")
    scene = data["scene"]
    rows = data["posed_lines"]
    scene.render.fps = 60
    scene.frame_start, scene.frame_end = 1, len(rows)
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.render_aa = "8"
    shade = scene.display.shading
    shade.light, shade.color_type = "STUDIO", "MATERIAL"
    shade.show_shadows = shade.show_cavity = True
    shade.cavity_type, shade.background_type, shade.background_color = "BOTH", "VIEWPORT", (.055, .065, .08)
    scene.view_settings.view_transform = "Standard"
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.compression = 8
    cam = data["cam_data"]
    keys(curve(cam, "Item layer"), "lens", [.5 * cam.sensor_height / row["viewTanHalf"] for row in rows])
    _, start, _, cut = phases(job)
    for name, frame in (("Live hold", 1), ("Inspect", int(np.flatnonzero(start >= 1)[0]) + 1),
                        ("Return", cut + 1), ("Live hold", len(rows))):
        scene.timeline_markers.new(name, frame=frame)
    ctrls = {}
    for name in ("gun", *HANDS):
        obj = bpy.data.objects.new(name + " · replay control", None)
        scene.collection.objects.link(obj)
        obj.empty_display_size, obj.rotation_mode = .04, "QUATERNION"
        obj.empty_display_type = "ARROWS"
        sweep = []
        for row in rows:
            c = row["ctl"][name]
            sweep.append(SWAP @ transform(Vector(c["at"]), quat(c["rot"])) @ SWAP)
        transforms(curve(obj, obj.name), sweep)
        ctrls[name] = (obj, sweep)
    gun_obj = data["gun_obj"]
    inv = np.array(ctrls["gun"][1][0].inverted())
    points = data["gun_verts"](rows[0])
    data["move"](gun_obj, points @ inv[:3, :3].T + inv[:3, 3])
    gun_obj.parent = ctrls["gun"][0]
    if read(out / f"{job['name']}.json").get("move"):
        gun_obj.hide_render = True
        data["animated_gun"] = []
        for index, (verts, _, tris) in data["gun_parts"].items():
            mat = gun_obj.data.materials[0]
            name = data["gun"]["meshes"][index]["renderer"]
            obj = data["add"](name, verts[:, (0, 2, 1)], tris, mat)
            obj.parent = ctrls["gun"][0]
            obj.rotation_mode = "QUATERNION"
            world = [SWAP @ matrix(row["items"][index]) @ SWAP for row in rows]
            transforms(curve(obj, name), [pivot.inverted() @ m for pivot, m in zip(ctrls["gun"][1], world)])
            data["animated_gun"].append(obj)

    for mesh, (skin, names, capture, bind, verts, idx, weights, _) in zip(data["arm_objs"], data["arm_skins"]):
        arm = bpy.data.armatures.new(skin)
        obj = bpy.data.objects.new(skin + " · baked IK", arm)
        scene.collection.objects.link(obj)
        obj.display_type = "WIRE"
        obj.hide_render = True
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.mode_set(mode="EDIT")
        lookup = {}
        for i, name in enumerate(names):
            if not name or name in lookup:
                continue
            m = SWAP @ matrix(bind[i]).inverted() @ SWAP
            bone = arm.edit_bones.new(name)
            bone.head, bone.tail = m.translation, m @ Vector((0, .025, 0))
            bone.align_roll(m.to_3x3().col[2])
            lookup[name] = i
        bpy.ops.object.mode_set(mode="OBJECT")
        data["move"](mesh, verts[:, (0, 2, 1)])
        groups = {name: mesh.vertex_groups.new(name=name) for name in lookup}
        for v in range(len(verts)):
            mix = {}
            for k, i in enumerate(idx[:, v]):
                name, value = names[i], float(weights[k, v])
                if name in groups and value > 0:
                    mix[name] = mix.get(name, 0.) + value
            for name, value in mix.items():
                groups[name].add([v], min(1., value), "REPLACE")
        modifier = mesh.modifiers.new("Captured skin and weights", "ARMATURE")
        modifier.object = obj
        bag = curve(obj, obj.name)
        for name, i in lookup.items():
            bone = obj.pose.bones[name]
            bone.rotation_mode = "QUATERNION"
            rest = bone.bone.matrix_local.copy()
            inverse = rest.inverted()
            correction = SWAP @ matrix(bind[i]) @ SWAP @ rest
            transforms(bag, [inverse @ SWAP @ matrix(row["bones"].get(name, capture[i])) @ SWAP @ correction
                             for row in rows], bone.path_from_id() + ".")

    checks = []
    pose_error = {}
    wrist_error = []
    penetration = []
    for i, row in enumerate(rows):
        points = {"gun": data["gun_verts"](row)}
        for skin in data["arm_skins"]:
            if skin[0] in {"Left_Glove", "Right_Robot_Hand"}:
                points[skin[0]] = data["arm_verts"](skin, row["bones"])
        bounds = {}
        for name, v in points.items():
            v = v[v[:, 1] > -.5]
            s = project(v) / row["viewTanHalf"] + .5
            bounds[name] = {"min": s.min(axis=0).tolist(), "max": s.max(axis=0).tolist(),
                            "nearDepth": float(v[:, 1].min())}
        checks.append({"frame": i, "depth": row["ctl"]["off"]["at"][2], "fov": math.degrees(2 * math.atan(row["viewTanHalf"])),
                       "objects": bounds})
        right = np.asarray(row["bones"]["RightHand"]).reshape(4, 4)[:3, 3]
        wrist_error.append(float(np.linalg.norm(right - row["ctl"]["grip"]["at"]) * 1000))
        scene.frame_set(i + 1)
        dep = bpy.context.evaluated_depsgraph_get()
        targets = [(gun_obj, points["gun"])] if "animated_gun" not in data else []
        if "animated_gun" in data:
            for obj, (_, start, tris) in zip(data["animated_gun"], data["gun_parts"].values()):
                targets.append((obj, points["gun"][start:start + len(obj.data.vertices)]))
        targets.extend((obj, data["arm_verts"](skin, row["bones"]))
                       for obj, skin in zip(data["arm_objs"], data["arm_skins"]))
        for obj, expected in targets:
            evaluated = obj.evaluated_get(dep)
            vertices = np.empty(len(expected) * 3, np.float32)
            evaluated.data.vertices.foreach_get("co", vertices)
            mat = np.asarray(evaluated.matrix_world)
            actual = vertices.reshape(-1, 3) @ mat[:3, :3].T + mat[:3, 3]
            error = float(np.linalg.norm(actual - expected, axis=1).max() * 1000)
            pose_error[obj.name] = max(error, pose_error.get(obj.name, 0.))
        if job["preview"]:
            data["clips"].__globals__["CLIP"] = .002
            penetration.extend(data["clips"](row))
    write(out / "readings.json", checks)
    write(out / "verification.json", {"frames": len(rows), "maxBlenderMeshDeltaMm": pose_error,
                                      "rightWristToGripMm": max(wrist_error), "missingMeshes": data["missing"],
                                      "fingerPenetration": penetration if job["preview"] else None})
    scene.frame_set(max(1, len(rows) // 2))
    bpy.ops.object.select_all(action="DESELECT")
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.region_3d.view_perspective = "CAMERA"
    bpy.context.preferences.filepaths.save_version = 0
    bpy.context.preferences.filepaths.file_preview_type = "NONE"
    bpy.ops.wm.save_as_mainfile(filepath=str(out / f"{job['name']}.blend"))
    if job.get("preview") or job.get("sheet"):
        directory = out / "frames"
        directory.mkdir(exist_ok=True)
        scene.render.filepath = str(directory) + "/"
        scene.render.use_file_extension = True
        if job.get("preview"):
            bpy.ops.render.render(animation=True)
            # Blender filenames are one-based; preserve all frames and expose time-zero naming.
            for i in range(len(rows)):
                (directory / f"{i + 1:04}.png").replace(directory / f"{i:04}.png")
        else:
            for i in job["stages"]:
                scene.frame_set(i + 1)
                scene.render.filepath = str(directory / f"{i:04}.png")
                bpy.ops.render.render(write_still=True)
    audit_scene(job, out, data)



def fit_contact_scene(job, clip, data, stock, out):
    rows=data["posed_lines"]
    guides=job.get("visibleGuides",[])
    if not any(job.get(name) for name in ("contactSeed", "gripMap", "supportShift")):
        reference=read(job["screenReference"])
        initial=screen.compare(screen.measure(rows,60),reference["60"],60)
        if initial["status"]=="pass":
            trace_path=out/"trace-prefit-144.jsonl"
            screen.trace(job,out/f"{job['name']}.json",trace_path,144)
            faster=screen.compare(screen.measure(screen.read_trace(trace_path),144),reference["144"],144)
            if faster["status"]=="pass":
                return curves.visible_guides(clip,guides),{"method":"preserve audited curves","guides":guides}
    if job.get("contactSeed"):
        seed=read(job["contactSeed"])
        if {k:v for k,v in seed.items() if k not in HANDS} != {k:v for k,v in clip.items() if k not in HANDS}:
            raise ValueError("the contact seed changes a non-hand track")
        clip=seed
        rows=contact.replay(job,clip,"authored-hand-seed")
    if job.get("gripMap"):
        contact.reseat_hands(job,data,clip,stock,rows,contact.correction_weights(job["gripMap"],len(clip["gun"])))
        rows=contact.replay(job,clip,"authored-hand-seated")
    support=job.get("supportShift")
    for side in HANDS:
        keys=clip[side]
        mixed=any(k.get("in","hold")!="hold" for k in keys)
        if not (mixed or support and support["hand"]==side):
            continue
        for i,row in enumerate(rows[1:-1],1):
            pose=row["ctl"][side]
            at=Vector(pose["at"])
            if support and support["hand"]==side:
                lo,hi=support["interval"]
                fade=float(support["fade"])
                u=contact.smoothstep(min((row["time"]-lo)/fade,(hi-row["time"])/fade))
                at+=u*Vector(support["delta"])
            placement=clip.get("placementXY")
            contact.hold_hand_key(keys[i],side,stock,contact.gun_frame(row),at,quat(pose["rot"]),
                                  Vector(pose["elbow"]),placement[i]["xy"] if placement else (0.,0.))
    fitted=curves.visible_guides(curves.fit_hands(clip,.085),guides)
    if not job.get("calibration"):
        curves.fit_view(fitted,.07)
    return fitted,{"method":"one temporal fit, plus reviewed continuous contact phases","guides":guides}


def contact_solve(job, out):
    path = out / f"{job['name']}.json"
    clip = read(path)
    data = renderer(job, out, out / "runtime-pose-before.jsonl")
    stock=lines(out/"hold.jsonl")[0]
    if job.get("screenReference"):
        fitted, results = fit_contact_scene(job,clip,data,stock,out)
    else:
        fitted, results = contact.solve(job, data, clip, stock, data["posed_lines"])
    write(path, fitted)
    write(out / "contact-changes.json", results)


def audit_existing(job, out):
    data = renderer(job, out, out / "runtime-pose.jsonl")
    names = [obj.name for obj in data["arm_objs"]]
    gun_name = data["gun_obj"].name
    bpy.ops.wm.open_mainfile(filepath=job["existingBlend"])
    data["arm_objs"] = [bpy.data.objects[name] for name in names]
    data["gun_obj"] = bpy.data.objects[gun_name]
    if data["gun_obj"].hide_render:
        data["animated_gun"] = [o for o in data["gun_obj"].parent.children if o.type == "MESH" and not o.hide_render]
    audit_scene(job, out, data)


if __name__ == "__main__":
    stage, config = sys.argv[sys.argv.index("--") + 1:]
    job = read(config)
    out = Path(job["out"])
    {"pose": pose, "view": view, "scene": editable, "reference": framing_reference, "rhythm": check_rhythm, "audit": audit_existing, "contact": contact_solve}[stage](job, out)

