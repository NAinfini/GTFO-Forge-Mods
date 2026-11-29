"""Free contact fitting against authoritative backend poses and captured skin."""
import copy
import json
import math
import subprocess
from pathlib import Path

import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

DIGITS = dict(zip(("Thumb", "Index", "Middle", "Ring", "Pinky"), ("thumb", "index", "middle", "ring", "little")))
SIDES = {"grip": ("Right", "right_hand"), "off": ("Left", "left_hand")}
CONTACT_MM = .65
PALM_LIMIT = .042


def replay(job, clip, stem):
    folder = Path(job["out"])
    input_path, output_path = folder / (stem + ".json"), folder / (stem + ".jsonl")
    input_path.write_text(json.dumps(clip, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    times = ",".join(f"{i / 60:.9f}" for i in range(job["frames"]))
    subprocess.run(["dotnet", job["backend"], "--trace-inspect", str(input_path), job["gun"], job["rig"],
                    job["arms"], str(output_path), "--times", times, "--frames"], check=True)
    with output_path.open(encoding="utf-8-sig") as f:
        return [json.loads(line) for line in f]


def quat(q):
    return Quaternion((q[3], *q[:3])).normalized()


def gun_frame(row):
    gun = row["ctl"]["gun"]
    return Matrix.Translation(gun["at"]) @ quat(gun["rot"]).to_matrix().to_4x4()


def smoothstep(q):
    q = max(0., min(1., q))
    return q * q * (3 - 2 * q)


def correction_weights(mapping, length):
    frames = np.arange(length)
    weights = np.ones((length, len(SIDES)))
    for j, side in enumerate(SIDES):
        spans = mapping.get("protect", []) + mapping.get("protectHands", {}).get(side, [])
        for first, last, fade in spans:
            distance = np.maximum(0, np.maximum(first - frames, frames - last))
            a = np.clip(distance / max(1, fade), 0, 1)
            weights[:, j] = np.minimum(weights[:, j], a * a * (3 - 2 * a))
    return weights


def tucked_goal(row, side, hand, goal):
    """Choose the nearest elbow plane that keeps the sleeve's upper segment below the camera."""
    prefix = SIDES[side][0]
    shoulder, elbow, wrist = (Vector(row["bones"][prefix + bone][3:12:4])
                             for bone in ("UpperArm", "LowerArm", "Hand"))
    upper, fore = (elbow - shoulder).length, (wrist - elbow).length
    span = hand - shoulder
    axis = span.normalized()
    reach = max(abs(upper - fore) + .0001, min(upper + fore - .0001, span.length))
    base = (upper * upper - fore * fore + reach * reach) / (2 * reach)
    lift = max(0., upper * upper - base * base) ** .5
    plane = goal - shoulder
    radial = (plane - axis * plane.dot(axis)).normalized()
    if radial.length < .9:
        return goal
    across = axis.cross(radial)
    lens = row["viewTanHalf"]
    def exposure(hinge):
        value = 0.
        for u in (.25, .45, .65, .82, 1.):
            point = shoulder.lerp(hinge, u)
            if point.z < .005:
                continue
            screen = min(point.z * lens * (16 / 9) - abs(point.x), point.z * lens - abs(point.y))
            value = max(value, screen + .064)
        return value
    hinge = shoulder + axis * base + radial * lift
    if exposure(hinge) == 0.:
        return goal
    best = (exposure(hinge), goal)
    for degrees in range(9, 91, 9):
        for sign in (-1, 1):
            angle = sign * math.radians(degrees)
            bent = radial * math.cos(angle) + across * math.sin(angle)
            candidate = shoulder + axis * base + bent * lift
            score = exposure(candidate) + .00025 * degrees
            if score < best[0]:
                best = (score, candidate)
    return best[1]


def hold_hand_key(key, side, stock, gun, at, turn, elbow, placement=(0., 0.)):
    """Write the target in the live hold carried by the gun, including the elbow offset."""
    hand = stock["ctl"]["rig"][side]
    axes = gun.to_quaternion() @ quat(hand["rot"])
    inverse = axes.inverted()
    rotation = inverse @ turn
    key.update({"in": "hold", "pos": list(inverse @ (at - (gun @ Vector(hand["at"])))),
                "rot": [rotation.x, rotation.y, rotation.z, rotation.w],
                "elbow": list(elbow - Vector((*placement, 0.)) - Vector(stock["ctl"][side]["elbow"]))})


def reseat_hands(job, data, clip, stock_row, rows, weights):
    """Seat action-specific contacts on the measured target parts before IK/contact fitting."""
    mapping = job["gripMap"]
    if (mapping["gear"], mapping["candidate"]) != (job["gear"], job["candidate"]):
        raise ValueError("grip map and animation do not match")
    home = gun_frame(stock_row)
    solids = {name: (i, tree) for name, i, tree, *_ in data["gun_solids"]}
    seats, receipt = {}, {}
    for name, entry in mapping["profiles"].items():
        part = entry["part"]
        if part not in solids:
            raise ValueError(f"grip map uses an unmeasured part {part}")
        index, solid = solids[part]
        rest = Matrix(np.asarray(stock_row["items"][index]).reshape(4, 4))
        local = rest.inverted() @ home
        face = Vector(entry["outward"]).normalized()
        along = Vector(entry["fingersToward"])
        along = (along - along.dot(face) * face).normalized()
        if min(face.length, along.length) < .99:
            raise ValueError(f"invalid palm axes for {name}")
        normal = local.to_3x3() @ face
        probe = local @ Vector(entry["probe"])
        hit, _, _, _ = solid.ray_cast(probe + .04 * normal, -normal, .07)
        if hit is None:
            hit, _, _, distance = solid.find_nearest(probe)
            if distance is None or distance > .022:
                raise ValueError(f"palm probe missed {part} for {name}")
        point = local.inverted() @ hit
        turn = Matrix((-along, face, (-along).cross(face))).transposed().to_quaternion()
        at = point + face * entry["gap"] - along * entry.get("wristToPalm", .073)
        seats[name] = (index, local, at, turn, entry.get("fingerWeight", 1.), entry.get("curlScale", 1.))
        receipt[name] = {"part": part, "surfaceGun": list(point), "wristGun": list(at), "palmOutwardGun": list(face)}

    visibility_path = Path(job["out"]) / "source-readings.json"
    guard_sides = mapping.get("elbowGuard", [])
    visibility = json.loads(visibility_path.read_text(encoding="utf-8"))["visibility"] if guard_sides else []
    goals = {side: np.zeros((len(rows), 3)) for side in guard_sides}
    for i, row in enumerate(rows[1:-1], 1):
        world = gun_frame(row)
        for side, phases in mapping["tracks"].items():
            weight = float(weights[i, tuple(SIDES).index(side)])
            if weight == 0.:
                continue
            original = row["ctl"][side]
            at, turn = Vector(original["at"]), quat(original["rot"])
            elbow = Vector(original["elbow"])
            key = clip[side][i]
            fingers = key.get("fingers")
            fraction = fingers.get("weight", 1.) if fingers else 0.
            curl = 1.
            touched = False
            for phase in phases:
                a, b, c, d = phase["frames"]
                if not a < i < d:
                    continue
                on = smoothstep((i - a) / max(1, b - a))
                off = smoothstep((d - i) / max(1, d - c))
                alpha = on * off * weight
                name = phase["profile"]
                if name == "stock":
                    hold = stock_row["ctl"]["rig"][side]
                    target, rotation = world @ Vector(hold["at"]), world.to_quaternion() @ quat(hold["rot"])
                    share, bend = 0., 1.
                else:
                    index, local, sit, axes, share, bend = seats[name]
                    moved = Matrix(np.asarray(row["items"][index]).reshape(4, 4)) @ local
                    target, rotation = moved @ sit, moved.to_quaternion() @ axes
                at = at.lerp(target, alpha)
                # The released hand can route around the receiver before closing on a new part.
                for field, pulse in (("approach", 4 * on * (1 - on) * off),
                                     ("depart", 4 * off * (1 - off) * on)):
                    if pulse and field in phase:
                        at += (world.to_quaternion() @ Vector(phase[field])) * (pulse * weight)
                turn = turn.slerp(rotation, alpha)
                elbow += alpha * Vector(phase.get("elbowOffset", (0, 0, 0)))
                fraction = (1 - alpha) * fraction + alpha * share
                curl = (1 - alpha) * curl + alpha * bend
                touched |= alpha > 0.
            if touched:
                placement = clip.get("placementXY")
                shift = placement[i]["xy"] if placement else (0., 0.)
                hold_hand_key(key, side, stock_row, world, at, turn, elbow, shift)
                if fingers:
                    fingers["weight"] = fraction
                    if curl != 1.:
                        for digit, values in fingers.items():
                            if digit in DIGITS.values():
                                fingers[digit] = [curl * value for value in values]
                if side in goals and not visibility[i][2 if side == "off" else 3]:
                    goal = tucked_goal(row, side, at, elbow)
                    old = elbow - Vector(row["bones"][SIDES[side][0] + "UpperArm"][3:12:4])
                    new = goal - Vector(row["bones"][SIDES[side][0] + "UpperArm"][3:12:4])
                    if goal != elbow and old.length > .01:
                        goals[side][i] = new.normalized() * old.length - old
    for side, deltas in goals.items():
        eased = envelope(deltas) * weights[:, tuple(SIDES).index(side), None]
        for i, delta in enumerate(eased):
            if np.any(delta) and "elbow" in clip[side][i]:
                clip[side][i]["elbow"] = list(Vector(clip[side][i]["elbow"]) + Vector(delta))
    return receipt


def posed_hand_meshes(data, row):
    return {name: data["arm_verts"](skin, row["bones"])[:, (0, 2, 1)]
            for skin in data["arm_skins"] for name in [skin[0]] if name in ("Left_Glove", "Right_Robot_Hand")}


def hand_components(data):
    if "_closedHands" in data:
        return data["_closedHands"]
    components = {}
    for skin in data["arm_skins"]:
        name, _, _, _, verts, _, _, tris = skin
        if name not in ("Left_Glove", "Right_Robot_Hand"):
            continue
        positions = verts[:, :3]
        _, welded = np.unique(np.round(positions, 5), axis=0, return_inverse=True)
        roots = np.arange(welded.max() + 1)

        def root(i):
            while roots[i] != i:
                roots[i] = roots[roots[i]]
                i = roots[i]
            return i

        for a, b, c in welded[np.asarray(tris)]:
            u = root(a)
            roots[root(b)] = u
            roots[root(c)] = u
        groups = {}
        for tri in tris:
            groups.setdefault(root(welded[tri[0]]), []).append(tri)
        accepted = []
        for triangles in groups.values():
            if len(triangles) < 6 or not data["closed"](positions, triangles):
                continue
            ids, local = np.unique(np.asarray(triangles), return_inverse=True)
            if len(ids) >= 4:
                accepted.append((ids, local.reshape(-1, 3).tolist()))
        components[name] = accepted
    data["_closedHands"] = components
    return components


def surfaces(data, row, hands):
    result = {side: [] for _, side in SIDES.values()}
    matrices = np.asarray(row["items"]).reshape(-1, 4, 4)
    for part, i, tree, is_closed, lo, hi in data["gun_solids"]:
        if is_closed:
            axes = matrices[i][:3, :3]
            center = axes @ ((lo + hi) / 2) + matrices[i][:3, 3]
            half = np.abs(axes) @ ((hi - lo) / 2)
            solid = (i, part, tree, np.linalg.inv(matrices[i]), lo, hi, "gun", center - half, center + half)
            for name in result:
                result[name].append(solid)
    for name, pieces in hand_components(data).items():
        if name not in hands:
            continue
        against = "right_hand" if name == "Left_Glove" else "left_hand"
        other = hands[name]
        for i, (ids, triangles) in enumerate(pieces):
            vertices = other[ids]
            tree = BVHTree.FromPolygons(vertices.tolist(), triangles, all_triangles=True)
            lo, hi = vertices.min(axis=0), vertices.max(axis=0)
            result[against].append((f"{name}:{i}", name, tree, np.eye(4), lo, hi, "hand", lo, hi))
    return result


def hit_key(side, bone, shape):
    return side, bone, shape[0]


def measure_vertices(vertices, labels, side, solids, stock, inside):
    if not len(vertices):
        return []
    low, high = vertices.min(axis=0), vertices.max(axis=0)
    found = {}
    for shape in solids:
        idx, name, tree, inv, lo, hi, kind, world_lo, world_hi = shape
        if np.any(high < world_lo - 1e-7) or np.any(low > world_hi + 1e-7):
            continue
        local = vertices @ inv[:3, :3].T + inv[:3, 3]
        selected = np.flatnonzero(np.all((local > lo) & (local < hi), axis=1))
        for i in selected:
            bone = labels[i]
            key = hit_key(side, bone, shape)
            point = Vector(local[i])
            near, _, _, dist = tree.find_nearest(point)
            if dist is None or (key in found and dist * 1000 <= found[key]["mm"]) or not inside(tree, point):
                continue
            mm = dist * 1000
            baseline = stock.get(key, 0.)
            normal = inv[:3, :3].T @ np.asarray((near - point).normalized())
            found[key] = {"region": side, "bone": bone, "mesh": idx, "part": name, "target": kind,
                          "mm": mm, "stockMm": baseline, "addedMm": max(0., mm - baseline),
                          "normal": normal.tolist()}
    return list(found.values())


def vertices_by_hand(data, hands):
    result = {}
    for skin in data["arm_skins"]:
        name, names, _, _, _, indices, weights, _ = skin
        if name not in hands:
            continue
        side = "left_hand" if name == "Left_Glove" else "right_hand"
        dominant = indices[weights.argmax(axis=0), np.arange(indices.shape[1])]
        labels = np.asarray([names[i] or "" for i in dominant])
        keep = np.asarray([any(tag in label for tag in (*DIGITS, "Hand")) for label in labels])
        result[side] = (skin, labels, keep)
    return result


def frame_measure(data, row, stock, pairs_only=False):
    hands = posed_hand_meshes(data, row)
    if "_handVertices" not in data:
        data["_handVertices"] = vertices_by_hand(data, hands)
    solids = surfaces(data, row, hands)
    hits = []
    for side, (skin, labels, keep) in data["_handVertices"].items():
        targets = [s for s in solids[side] if not pairs_only or s[6] == "hand"]
        hits.extend(measure_vertices(hands[skin[0]][keep], labels[keep], side, targets, stock, data["inside"]))
    return hits


def stock_measure(data, row):
    base = frame_measure(data, row, {})
    return {(p["region"], p["bone"], p["mesh"]): p["mm"] for p in base}


def native_matrix(row, name):
    return np.asarray(row["bones"][name], dtype=float).reshape(4, 4)


def digit_predictor(data, row, opened, prefix, digit, skin, pick):
    _, names, drawn, binds, verts, indices, weights, _ = skin
    chain = [prefix + digit + str(j) for j in (1, 2, 3, 4)]
    chain = [n for n in chain if n in row["bones"] and n in names]
    if len(chain) < 3:
        return None
    parent = prefix + "Hand"
    wrist = native_matrix(row, parent)
    local = []
    for node in chain:
        a = np.linalg.solve(native_matrix(row, parent), native_matrix(row, node))
        b = np.linalg.solve(native_matrix(opened, parent), native_matrix(opened, node))
        closed_q = Matrix(a[:3, :3].tolist()).to_quaternion()
        open_q = Matrix(b[:3, :3].tolist()).to_quaternion()
        local.append((a, closed_q, open_q))
        parent = node
    influence = np.zeros((len(chain), len(pick), 4))
    fixed = np.zeros((len(pick), 4))
    bind = np.asarray(binds)
    vertices = verts[pick]
    for ids, gains in zip(indices[:, pick], weights[:, pick]):
        for k in np.unique(ids):
            selected = ids == k
            name = names[k]
            part = (vertices[selected] @ bind[k].T) * gains[selected, None]
            if name in chain:
                influence[chain.index(name), selected] += part
            else:
                mat = native_matrix(row, name) if name in row["bones"] else drawn[k]
                fixed[selected] += part @ mat.T

    def positions(amount):
        world = wrist
        transforms = []
        for i, (reference, a, b) in enumerate(local):
            mat = reference.copy()
            if i < 3:
                mat[:3, :3] = np.asarray(a.slerp(b, float(amount[i])).to_matrix())
            world = world @ mat
            transforms.append(world)
        return (fixed + np.einsum("kij,knj->ni", transforms, influence))[:, :3]

    return positions


def maximum(hits):
    return max((p["addedMm"] for p in hits), default=0.)


def open_digit(points, current, evaluate, prior):
    origin = np.zeros(3)
    best = (maximum(evaluate(points(origin))), origin)
    if best[0] <= CONTACT_MM:
        return origin
    prior_amount = np.clip(prior / np.maximum(current, .001), 0., 1.)
    choices = [prior_amount, *np.eye(3), np.ones(3)]
    for candidate in choices:
        if not np.any(candidate):
            continue
        loss = maximum(evaluate(points(candidate)))
        if loss + .07 * candidate.sum() < best[0] + .07 * best[1].sum():
            best = loss, candidate
        if loss <= CONTACT_MM:
            # Stop on the gun surface instead of opening the digit all the way.
            lo, hi = 0., 1.
            for _ in range(5):
                mid = (lo + hi) / 2
                if maximum(evaluate(points(candidate * mid))) > CONTACT_MM:
                    lo = mid
                else:
                    hi = mid
            return candidate * hi
    for i in range(3):
        for value in (.40, .70, 1.):
            candidate = best[1].copy()
            candidate[i] = value
            loss = maximum(evaluate(points(candidate)))
            if loss + .07 * candidate.sum() < best[0] + .07 * best[1].sum():
                best = loss, candidate
    return best[1]


def envelope(correction):
    kernel = np.array([1., 3., 6., 3., 1.]) / 14.
    pad = np.pad(correction, [(2, 2), *[(0, 0)] * (correction.ndim - 1)], mode="constant")
    smooth = sum(weight * pad[i:i + len(correction)] for i, weight in enumerate(kernel))
    # Keep the native return and ramp the last few 60 fps keys in both directions.
    edge = np.minimum(np.arange(len(correction)), np.arange(len(correction))[::-1])
    ease = np.clip(edge / 5, 0., 1.)
    smooth *= (ease * ease * (3 - 2 * ease)).reshape((-1,) + (1,) * (correction.ndim - 1))
    return smooth


def finger_pass(job, data, clip, rows, stock, iteration, weights=None):
    opened = copy.deepcopy(clip)
    for side in SIDES:
        for key in opened[side]:
            fingers = key.get("fingers")
            if fingers:
                for field in DIGITS.values():
                    if field in fingers:
                        fingers[field] = [0., 0., 0.]
    open_rows = replay(job, opened, f"contact-{iteration}-open-probe")
    corrections = np.zeros((len(rows), len(SIDES), len(DIGITS), 3))
    for i in range(1, len(rows) - 1):
        if weights is not None and not weights[i].any():
            continue
        row = rows[i]
        hands = posed_hand_meshes(data, row)
        if "_handVertices" not in data:
            data["_handVertices"] = vertices_by_hand(data, hands)
        targets = surfaces(data, row, hands)
        for s, (side, (prefix, label)) in enumerate(SIDES.items()):
            if weights is not None and weights[i, s] == 0.:
                continue
            shape = clip[side][i].get("fingers")
            if not shape or shape.get("weight", 1.) <= 1e-4:
                continue
            skin, labels, keep = data["_handVertices"][label]
            for j, (digit, field) in enumerate(DIGITS.items()):
                if field not in shape:
                    continue
                original = np.asarray(shape[field])
                if not original.any():
                    continue
                pick = np.flatnonzero(np.char.startswith(labels, prefix + digit) & keep)
                if not len(pick):
                    continue

                def evaluate(points):
                    return measure_vertices(points, labels[pick], label, targets[label], stock, data["inside"])

                if maximum(evaluate(hands[skin[0]][pick])) <= CONTACT_MM:
                    continue
                points = digit_predictor(data, row, open_rows[i], prefix, digit, skin, pick)
                if points is not None:
                    corrections[i, s, j] = original * open_digit(points, original, evaluate, corrections[i - 1, s, j])
        if i % 100 == 0:
            print("contact pass", iteration, "fingers", i, "/", len(rows), flush=True)
    smooth = envelope(corrections)
    if weights is not None:
        smooth *= weights[:, :, None, None]
    for s, side in enumerate(SIDES):
        for i, key in enumerate(clip[side]):
            shape = key.get("fingers")
            if not shape:
                continue
            for j, field in enumerate(DIGITS.values()):
                if field in shape and smooth[i, s, j].max() > 1e-5:
                    shape[field] = np.maximum(0., np.asarray(shape[field]) - smooth[i, s, j]).tolist()
    return smooth


def palm_fit(data, clip, rows, stock, iteration, original_positions, refine=False, limit=PALM_LIMIT, weights=None):
    shifts = np.zeros((len(rows), len(SIDES), 3))
    for i in range(1, len(rows) - 1):
        if weights is not None and not weights[i].any():
            continue
        row = rows[i]
        hands = posed_hand_meshes(data, row)
        targets = surfaces(data, row, hands)
        for j, (side, (_, label)) in enumerate(SIDES.items()):
            if weights is not None and weights[i, j] == 0.:
                continue
            key = clip[side][i]
            if "pos" not in key:
                continue
            skin, labels, keep = data["_handVertices"][label]
            vertices = hands[skin[0]][keep]
            remaining = max(0., limit - np.linalg.norm(np.asarray(key["pos"]) - original_positions[i, j]))
            if remaining < .00025:
                continue

            peer = "left_hand" if label == "right_hand" else "right_hand"
            peer_skin, peer_labels, peer_keep = data["_handVertices"][peer]
            peer_vertices = hands[peer_skin[0]][peer_keep]
            own_volumes = [shape for shape in targets[peer] if shape[6] == "hand"]

            def probe(delta):
                hits = measure_vertices(vertices + delta, labels[keep], label, targets[label], stock, data["inside"])
                # Also test the opposite hand against our moving volume, in its original frame.
                reverse = measure_vertices(peer_vertices - delta, peer_labels[peer_keep], peer,
                                           own_volumes, stock, data["inside"])
                hits.extend({**hit, "normal": [-x for x in hit["normal"]]} for hit in reverse)
                peak = maximum(hits)
                return max(0., peak - CONTACT_MM) + .07 * np.linalg.norm(delta) * 1000., peak, hits

            delta = np.zeros(3)
            score, peak, hits = probe(delta)
            if peak <= (1.25 if refine else CONTACT_MM):
                continue
            prior = shifts[i - 1, j]
            if np.linalg.norm(prior) <= remaining and np.linalg.norm(prior) > .001:
                qscore, qpeak, found = probe(prior)
                if qscore < score:
                    score, peak, hits, delta = qscore, qpeak, found, prior
            for _ in range(4 if refine else 2):
                active = sorted((h for h in hits if h["addedMm"] > CONTACT_MM),
                                key=lambda h: -h["addedMm"])[:5]
                if not active:
                    break
                force = sum(np.asarray(h["normal"]) * h["addedMm"] for h in active)
                best = score
                directions = [np.asarray(active[0]["normal"]), force / max(np.linalg.norm(force), 1e-9)]
                if refine:
                    directions.extend(np.asarray(h["normal"]) for h in active[1:])
                for direction in directions:
                    for step in ((.00060, .0012, .0018) if refine else (.0008, .00145)):
                        move = delta + direction * (active[0]["addedMm"] - .40) * step
                        move *= min(1., remaining / max(1e-9, np.linalg.norm(move)))
                        qscore, qpeak, found = probe(move)
                        if qscore < score:
                            score, peak, hits, delta = qscore, qpeak, found, move
                if best == score:
                    break
            shifts[i, j] = delta
            if j == 0 and np.linalg.norm(delta) > .00001:
                hands[skin[0]] += delta
                targets = surfaces(data, row, hands)
        if i % 100 == 0:
            print("contact pass", iteration, "palms", i, "/", len(rows), flush=True)
    smooth = envelope(shifts)
    if refine:
        # Retain most of a local peak correction and taper its two adjacent samples.
        smooth[1:-1] = .70 * shifts[1:-1] + .30 * smooth[1:-1]
    if weights is not None:
        smooth *= weights[:, :, None]
    for i, row in enumerate(rows):
        for j, side in enumerate(SIDES):
            key = clip[side][i]
            if not np.linalg.norm(smooth[i, j]) or "pos" not in key:
                continue
            basis = quat(row["ctl"][side]["rot"]) @ quat(key["rot"]).inverted()
            moved = Vector(key["pos"]) + basis.inverted() @ Vector(smooth[i, j])
            if limit < PALM_LIMIT:
                center = Vector(original_positions[i, j])
                displacement = moved - center
                if displacement.length > limit:
                    displacement.length = limit
                    moved = center + displacement
            key["pos"] = list(moved)
    return smooth



def sparse_trim(data, clip, rows, stock, samples):
    bad = [i for i, p in enumerate(samples) if max(p["gunMm"], p["handMm"]) > 2.]
    if not bad or len(bad) > 12 or any(i in (0, len(rows) - 1) for i in bad):
        return False
    shifts = np.zeros((len(rows), len(SIDES), 3))
    resolved = set()
    for i in sorted(bad, key=lambda frame: -max(samples[frame]["gunMm"], samples[frame]["handMm"])):
        if i in resolved:
            continue
        row = rows[i]
        hits = frame_measure(data, row, stock)
        worst = max(hits, key=lambda h: h["addedMm"])
        hands = posed_hand_meshes(data, row)
        targets = surfaces(data, row, hands)
        j, side = next((j, s) for j, s in enumerate(SIDES) if SIDES[s][1] == worst["region"])
        label = worst["region"]
        if "pos" not in clip[side][i]:
            continue
        skin, names, keep = data["_handVertices"][label]
        normal = np.asarray(worst["normal"])
        directions = [normal]
        # Use the outward hemisphere of the contact normal; more than one face
        # can constrain the same wrist. Recheck the lead-in and release together.
        for x in (-1, 0, 1):
            for y in (-1, 0, 1):
                for z in (-1, 0, 1):
                    a = np.asarray((x, y, z), dtype=float)
                    length = np.linalg.norm(a)
                    if length and np.dot(a / length, normal) > .08:
                        directions.append(a / length)
        radius = 8
        wedge = []
        for k in range(max(1, i - radius), min(len(rows) - 1, i + radius + 1)):
            pose_hands = posed_hand_meshes(data, rows[k])
            body = pose_hands[skin[0]][keep]
            geometry = surfaces(data, rows[k], pose_hands)[label]
            t = 1 - abs(k - i) / (radius + 1)
            wedge.append((k, body, geometry, t * t * (3 - 2 * t)))
        seen = [k for k, _, _, _ in wedge]
        initial = max(max(samples[k]["gunMm"], samples[k]["handMm"]) for k in seen)
        best = (initial, np.zeros(3))
        for distance in (.002, .004, .006, .010, .014, .019, .024):
            for direction in directions:
                delta = direction * distance
                peak = 0.
                for k, body, geometry, alpha in wedge:
                    values = measure_vertices(body + alpha * delta, names[keep], label, geometry, stock, data["inside"])
                    peak = max(peak, maximum(values))
                    if peak > best[0]:
                        break
                if peak < best[0]:
                    best = (peak, delta)
                if peak <= 1.22:
                    break
            if best[0] <= 1.22:
                break
        if best[0] > 1.95 or np.linalg.norm(best[1]) > .003:
            # A thin part may admit a much shorter escape along the next face.
            # Search from the short end and include both sides of the local surface.
            # A candidate is retained only if the whole eased interval is clear.
            along = np.cross(normal, (1., 0., 0.))
            if np.linalg.norm(along) < .1:
                along = np.cross(normal, (0., 1., 0.))
            along /= np.linalg.norm(along)
            across = np.cross(normal, along)
            tangent = [np.cos(theta) * along + np.sin(theta) * across
                       for theta in np.linspace(0., 2 * np.pi, 32, endpoint=False)]
            dense = [x * normal + np.sqrt(1 - x * x) * v
                     for x in np.linspace(-1., 1., 15) for v in tangent]
            center = next((a for a in wedge if a[0] == i))
            for distance in (.001, .002, .003, .004, .005, .006, .008, .010, .013, .016):
                if best[0] < 1.95 and distance >= np.linalg.norm(best[1]):
                    break
                accepted = False
                for direction in dense:
                    delta = direction * distance
                    _, body, geometry, _ = center
                    peak = maximum(measure_vertices(body + delta, names[keep], label, geometry, stock, data["inside"]))
                    if peak >= 1.95:
                        continue
                    for k, body, geometry, alpha in wedge:
                        if k == i:
                            continue
                        peak = max(peak, maximum(measure_vertices(body + alpha * delta, names[keep], label,
                                                                 geometry, stock, data["inside"])))
                        if peak >= 1.95:
                            break
                    if peak < 1.95:
                        if not accepted or peak < best[0]:
                            best = (peak, delta)
                        accepted = True
                if accepted:
                    break
        if not np.any(best[1]):
            continue
        for k, _, _, alpha in wedge:
            shifts[k, j] += best[1] * alpha
            if best[0] < 1.95:
                resolved.add(k)
    for i, row in enumerate(rows[1:-1], 1):
        for j, side in enumerate(SIDES):
            key = clip[side][i]
            if np.any(shifts[i, j]) and "pos" in key:
                basis = quat(row["ctl"][side]["rot"]) @ quat(key["rot"]).inverted()
                key["pos"] = list(Vector(key["pos"]) + basis.inverted() @ Vector(shifts[i, j]))
    return bool(np.any(shifts))



def solve(job, data, clip, stock_row, before):
    original = copy.deepcopy(clip)
    if any(len(clip[track]) != len(before) for track in SIDES):
        raise ValueError("contact fitting needs both sampled hand tracks at 60 fps")
    stock = stock_measure(data, stock_row)
    seats = None
    weights = None
    rows = before
    if job.get("gripMap"):
        weights = correction_weights(job["gripMap"], len(rows))
        seats = reseat_hands(job, data, clip, stock_row, rows, weights)
        rows = replay(job, clip, "contact-reseated")
    original_positions = np.array([[clip[side][i].get("pos", [0, 0, 0]) for side in SIDES]
                                   for i in range(len(before))], dtype=float)
    if job.get("contactSeed"):
        seeded = json.loads(Path(job["contactSeed"]).read_text(encoding="utf-8-sig"))
        if {k: v for k, v in seeded.items() if k not in SIDES} != {k: v for k, v in original.items() if k not in SIDES}:
            raise ValueError("contact seed changed a non-hand track")
        clip = seeded
        rows = replay(job, clip, "contact-seed")
    if job.get("supportShift"):
        guide = job["supportShift"]
        lo, hi = guide["interval"]
        fade = float(guide["fade"])
        for i, row in enumerate(rows[1:-1], 1):
            weight = np.clip(min((row["time"] - lo) / fade, (hi - row["time"]) / fade), 0, 1)
            if not weight:
                continue
            side = guide["hand"]
            key = clip[side][i]
            q = quat(row["ctl"][side]["rot"]) @ quat(key["rot"]).inverted()
            delta = Vector(guide["delta"]) * (weight * weight * (3 - 2 * weight))
            key["pos"] = list(Vector(key["pos"]) + q.inverted() @ delta)
        rows = replay(job, clip, "contact-support")

    def readings(rows):
        record = []
        for i, row in enumerate(rows):
            hits = frame_measure(data, row, stock)
            record.append({"frame": i, "gunMm": maximum(p for p in hits if p["target"] == "gun"),
                           "handMm": maximum(p for p in hits if p["target"] == "hand")})
        return record

    def merit(samples):
        distances = np.asarray([[x["gunMm"], x["handMm"]] for x in samples])
        excess = np.maximum(0., distances - 2.)
        return float(np.max(excess) + .24 * np.mean(excess) + 8. * np.mean(excess > 0.))

    baseline = readings(before)
    best_clip, best_rows, best_metrics = copy.deepcopy(clip), rows, baseline if rows is before else readings(rows)
    progress = [{"pass": 0, "gunPeakMm": max(p["gunMm"] for p in baseline),
                 "handPeakMm": max(p["handMm"] for p in baseline)}]
    limit = .006 if seats is not None else PALM_LIMIT
    if seats is not None:
        progress.append({"pass": "reseated", "gunPeakMm": max(p["gunMm"] for p in best_metrics),
                         "handPeakMm": max(p["handMm"] for p in best_metrics)})
    for iteration in range(1, job.get("contactPasses", 3) + 1):
        print("contact before pass", iteration, "merit", merit(best_metrics), flush=True)
        if not job.get("residualPolish"):
            finger_pass(job, data, clip, rows, stock, iteration, weights)
            rows = replay(job, clip, f"contact-{iteration}-fingers")
        palm_fit(data, clip, rows, stock, iteration, original_positions, refine=job.get("residualPolish", False),
                 limit=limit, weights=weights)
        rows = replay(job, clip, f"contact-{iteration}-palms")
        found = readings(rows)
        stage = {"pass": iteration, "gunPeakMm": max(p["gunMm"] for p in found),
                 "handPeakMm": max(p["handMm"] for p in found),
                 "over2Frames": sum(max(p["gunMm"], p["handMm"]) > 2 for p in found)}
        progress.append(stage)
        print(stage, flush=True)
        if merit(found) < merit(best_metrics):
            best_clip, best_rows, best_metrics = copy.deepcopy(clip), rows, found
        elif iteration > 1:
            clip, rows = copy.deepcopy(best_clip), best_rows
        if not stage["over2Frames"]:
            break
    residual_count = sum(max(p["gunMm"], p["handMm"]) > 2 for p in best_metrics)
    if seats is None and job.get("contactPasses", 3) and 0 < residual_count <= 12 and not job.get("residualPolish"):
        trimmed = copy.deepcopy(best_clip)
        palm_fit(data, trimmed, best_rows, stock, "polish", original_positions, refine=True)
        sampled = replay(job, trimmed, "contact-palm-polish")
        result = readings(sampled)
        event = {"pass": "palm-polish", "gunPeakMm": max(p["gunMm"] for p in result),
                 "handPeakMm": max(p["handMm"] for p in result),
                 "over2Frames": sum(max(p["gunMm"], p["handMm"]) > 2 for p in result)}
        progress.append(event)
        print(event, flush=True)
        if merit(result) < merit(best_metrics):
            best_clip, best_rows, best_metrics = trimmed, sampled, result
    if seats is None and job.get("contactPasses", 3):
        for iteration in range(2):
            trimmed = copy.deepcopy(best_clip)
            if not sparse_trim(data, trimmed, best_rows, stock, best_metrics):
                break
            sampled = replay(job, trimmed, f"contact-residual-{iteration + 1}")
            result = readings(sampled)
            event = {"pass": f"residual-{iteration + 1}", "gunPeakMm": max(p["gunMm"] for p in result),
                     "handPeakMm": max(p["handMm"] for p in result),
                     "over2Frames": sum(max(p["gunMm"], p["handMm"]) > 2 for p in result)}
            progress.append(event)
            print(event, flush=True)
            if merit(result) >= merit(best_metrics):
                break
            best_clip, best_rows, best_metrics = trimmed, sampled, result
            if not event["over2Frames"]:
                break
    change = []
    for i, (a, b) in enumerate(zip(before, best_rows)):
        size, amount, palm, turn = {}, {}, {}, {}
        for side, (prefix, _) in SIDES.items():
            old, new = original[side][i], best_clip[side][i]
            aa, bb = old.get("fingers", {}), new.get("fingers", {})
            amount[side] = max((max(abs(x - y) for x, y in zip(aa[d], bb[d]))
                                for d in DIGITS.values() if d in aa and d in bb), default=0.)
            palm[side] = float(1000 * np.linalg.norm(np.asarray(a["ctl"][side]["at"]) - b["ctl"][side]["at"]))
            nodes = [n for n in a["bones"] if n.startswith(prefix) and any(x in n for x in (*DIGITS, "Hand"))]
            size[side] = max((float(np.linalg.norm(native_matrix(a, n)[:3, 3] - native_matrix(b, n)[:3, 3]) * 1000)
                              for n in nodes), default=0.)
            angles = []
            for digit in DIGITS:
                parent = prefix + "Hand"
                for j in (1, 2, 3):
                    name = prefix + digit + str(j)
                    if name not in a["bones"]:
                        break
                    v = np.linalg.solve(native_matrix(a, parent), native_matrix(a, name))
                    w = np.linalg.solve(native_matrix(b, parent), native_matrix(b, name))
                    qa = Matrix(v[:3, :3].tolist()).to_quaternion()
                    qb = Matrix(w[:3, :3].tolist()).to_quaternion()
                    angles.append(float(np.degrees(2 * np.arccos(np.clip(abs(qa.dot(qb)), 0., 1.)))))
                    parent = name
            turn[side] = max(angles, default=0.)
        if any(original[side][i] != best_clip[side][i] for side in SIDES):
            change.append({"frame": i, "wristMm": palm, "maxBoneMm": size, "maxCurlReduction": amount,
                           "maxJointDegrees": turn, "before": baseline[i], "after": best_metrics[i]})
    assert {k: v for k, v in original.items() if k not in SIDES} == {k: v for k, v in best_clip.items() if k not in SIDES}
    assert all(original[k][0] == best_clip[k][0] and original[k][-1] == best_clip[k][-1] for k in SIDES)
    result = {"passes": progress, "changedFrames": change, "before": baseline, "after": best_metrics,
              "closedHandComponents": {k: len(v) for k, v in hand_components(data).items()}}
    if seats is not None:
        result["seats"] = seats
    return best_clip, result



def audit_grip_contacts(data, rows, requirements):
    """Measure authored contact intervals against the replayed, skinned hand and its intended part.

    A requirement names an id, Right/Left side, inclusive seconds in span, probe
    (palm or a digit), mesh indices from the capture, and a positive limitMm.
    Surface distance is reduced at the 12th percentile of the selected pad.
    A segment probe instead names two bones and an anchor in one mesh's space
    (for example a point inside a trigger guard). It measures segment-to-anchor
    distance. Free hand intervals have no requirement. Missing evidence fails
    the requirement. The caller can run the separate visible penetration audit.
    """
    if not rows or not requirements:
        raise ValueError("grip audit requires replay rows and authored contacts")

    hands = {}
    trees = {}
    for skin in data["arm_skins"]:
        side = {"Right_Robot_Hand": "Right", "Left_Glove": "Left"}.get(skin[0])
        if side:
            _, names, _, _, _, indices, weights, _ = skin
            dominant = indices[weights.argmax(axis=0), np.arange(indices.shape[1])]
            hands[side] = skin, np.array([names[i] or "" for i in dominant])

    def joint(row, name):
        return np.asarray(row["bones"][name][3:12:4], dtype=float)

    def unit(v):
        length = np.linalg.norm(v)
        if length <= 1e-8:
            raise ValueError("degenerate palm")
        return v / length

    def pad(row, side, probe, skin_points):
        points, labels = skin_points
        if probe != "palm":
            ids = np.flatnonzero(np.isin(labels, [f"{side}{probe}{j}" for j in (2, 3, 4)]))
        else:
            origin = joint(row, side + "Hand")
            knuckles = np.array([joint(row, side + d + "1") for d in ("Index", "Middle", "Ring", "Pinky")])
            direction = unit(knuckles[1] - origin)
            across = knuckles[0] - knuckles[-1]
            across = unit(across - direction * across.dot(direction))
            facing = np.cross(direction, across) * (-1 if side == "Left" else 1)
            length = np.linalg.norm(knuckles[1] - origin)
            along = (points - origin) @ direction
            center = (origin + knuckles.mean(axis=0)) / 2
            ids = np.flatnonzero((labels == side + "Hand") & (along > .25 * length) &
                                 (along < .76 * length) & (abs((points - center) @ across) < .024))
            count = max(6, min(72, len(ids) // 4))
            ids = ids[np.argsort(points[ids] @ facing)[-count:]]
        if len(ids) < 3:
            raise ValueError(f"{side} {probe} pad missing")
        return points[ids[::max(1, len(ids) // 180)]]

    def mesh_tree(i):
        if i not in trees:
            vertices, _, faces = data["gun_parts"][i]
            trees[i] = BVHTree.FromPolygons(vertices[:, :3].tolist(), faces, all_triangles=True)
        return trees[i]

    def distance(row, requirement, pad_cache):
        targets = requirement["meshes"]
        if not targets or any(i not in data["gun_parts"] for i in targets):
            raise ValueError("required part mesh missing")
        matrices = [np.asarray(row["items"][i]).reshape(4, 4) for i in targets]
        if "anchor" in requirement:
            if len(matrices) != 1 or len(requirement["segment"]) != 2:
                raise ValueError("segment contact requires one target and two bones")
            a, b = (joint(row, name) for name in requirement["segment"])
            point = (matrices[0] @ np.r_[requirement["anchor"], 1.])[:3]
            edge = b - a
            u = np.clip((point - a).dot(edge) / max(1e-12, edge.dot(edge)), 0., 1.)
            return 1000 * float(np.linalg.norm(point - (a + u * edge)))
        side, probe = requirement["side"], requirement["probe"]
        if side not in pad_cache:
            skin, labels = hands[side]
            pad_cache[side] = data["arm_verts"](skin, row["bones"])[:, [0, 2, 1]], labels
        points = pad(row, side, probe, pad_cache[side])
        distances = []
        for i, matrix in zip(targets, matrices, strict=True):
            inverse = np.linalg.inv(matrix)
            local = points @ inverse[:3, :3].T + inverse[:3, 3]
            tree = mesh_tree(i)
            gaps = [tree.find_nearest(Vector(point))[3] for point in local]
            distances.append([np.inf if gap is None else gap for gap in gaps])
        return 1000 * float(np.quantile(np.min(distances, axis=0), .12))

    findings = []
    measurements = {req["id"]: [] for req in requirements}
    if len(measurements) != len(requirements):
        raise ValueError("grip contact ids must be distinct")
    for frame, row in enumerate(rows):
        pad_cache = {}
        for req in requirements:
            time, limit = row["time"], req["limitMm"]
            start, end = req["span"]
            if not (0 <= start <= end and 0 < limit < math.inf):
                raise ValueError(f"invalid contact interval or threshold for {req['id']}")
            if not start - 1e-6 <= time <= end + 1e-6:
                continue
            entry = {"frame": frame, "time": time, "contact": req["id"], "limitMm": limit}
            try:
                mm = distance(row, req, pad_cache)
                if not math.isfinite(mm):
                    raise ValueError("contact distance is not finite")
                entry["mm"] = mm
                if mm > limit:
                    findings.append(entry)
            except (KeyError, IndexError, ValueError, np.linalg.LinAlgError) as error:
                entry["missing"] = str(error)
                findings.append(entry)
            measurements[req["id"]].append(entry)
    for req in requirements:
        if not measurements[req["id"]]:
            findings.append({"contact": req["id"], "missing": "contact interval has no replay samples"})
    return {"status": "fail" if findings else "pass", "requirements": requirements,
            "measurements": measurements, "failures": findings}

