# Offline render of a weapon-inspect motion as the game's item camera draws it, one picture per posed frame. Run by inspect_trace.py
# (the tracing tool, Mods/ForgeSkin/DEVELOPERS.md "Weapon inspect motions"); nothing in the plugin or a test runs it.
#
#   blender -b --factory-startup --python Mods/ForgeSkin/tools/inspect_render.py -- <gun-<gear>-<name>.json> <GearParts folder>
#       <arms-mesh.json> <arms-pose.json> <posed.jsonl> <out folder> <width> <height> [<views>]
#
# gun-*.json is the plugin's read back of the item (Inspect.DevGun): each mesh by name with its matrix into the item's space and,
# where the game let it be read, its vertices; a mesh without them comes from the GearParts glb that provenance.json names for it
# (meshes with neither are listed and left out). arms-mesh.json (inspect_arms_mesh.py) and arms-pose.json (Inspect.DevMask) are the
# first-person arms' skinned meshes and the bones the game drew them with. posed.jsonl is ForgeSkin.Backend --trace-inspect: per
# line every gun mesh's matrix and every arm bone's in the item camera's space, and the view's half tangent. Writes <out>/<nnnn>.png,
# and per view of <views> (side, top or <yaw>:<pitch> in degrees, comma separated: the same pose seen from a camera turned about the
# grip hand, yaw 90 from the left, pitch 90 from above; with "@off" or "@grip" about the middle of that whole arm) <out>/<nnnn>-v<k>.png.
# A posed line's "marks" (points in the camera's space) are drawn as small red balls.
#
# It also measures, per frame, how deep each finger segment of the arms lies in each mesh of the gun (report only: render.json
# "clips"; with a last argument `red` the segment is drawn red): a segment is the line down its bone with the thickness its skin has, a mesh its triangles
# (a mesh neither read back nor in GearParts: the box the game measured for it, said so). Depths of CLIP metres and more are listed.
#
# Spaces: the game's (Unity, left-handed, y up, z ahead of the camera) are kept throughout and turned into Blender's at the end by
# (x, y, z) -> (x, z, y).
import itertools
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index("--") + 1:]
gun_file, parts_dir, arms_file, pose_file, posed_file, out_dir = args[:6]
width, height = int(args[6]), int(args[7])
views = [v for v in (args[8] if len(args) > 8 else "").split(",") if v]
paint_red = len(args) > 9 and "red" in args[9].split("+")
paint_gap = len(args) > 9 and "gap" in args[9].split("+")  # a fingertip more than GAP from the part its hand holds drawn yellow  # the clipping segments drawn red (the report's pictures); else the skin's own colour
CLIP = 0.003
os.makedirs(out_dir, exist_ok=True)
gun = json.load(open(gun_file, encoding="utf-8"))
drawn = json.load(open(pose_file, encoding="utf-8"))
posed_lines = [json.loads(line) for line in open(posed_file, encoding="utf-8") if line.strip()]
provenance = json.load(open(os.path.join(parts_dir, "provenance.json"), encoding="utf-8"))
glb_of = {m["meshName"]: path for path, part in provenance["parts"].items() for m in part["meshes"]}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
imported = {}


def mesh_points(mesh_name):
    """The mesh's vertices and triangles in Unity's mesh space, from its GearParts glb."""
    path = glb_of.get(mesh_name)
    if path is None:
        return None
    if path not in imported:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(parts_dir, path))
        imported[path] = [o for o in bpy.data.objects if o not in before]
    for o in imported[path]:
        if o.type == "MESH" and (o.data.name == mesh_name or o.name == mesh_name):
            root = o
            while root.parent is not None:
                root = root.parent
            unit = root.scale[0]  # the glb root carries the unit (centimetres: 0.01); the nodes between are the toGun matrix again
            return [Vector(v.co) * unit for v in o.data.vertices], [tuple(p.vertices) for p in o.data.polygons]
    return None


# The glb's mesh axes are not the same turn of Unity's for every mesh (the exporter keeps some meshes' import turn), so each mesh is
# laid into the game's by the signed axis order that puts its bounds, carried by toGun, on the bounds the game measured for it.
AXES = [(p, s) for p in itertools.permutations(range(3)) for s in itertools.product((1, -1), repeat=3)]


def gun_box(points, to_gun):
    lo = [min(v[i] for v in points) for i in range(3)]
    hi = [max(v[i] for v in points) for i in range(3)]
    corners = [to_gun @ Vector((hi[0] if i & 1 else lo[0], hi[1] if i & 2 else lo[1], hi[2] if i & 4 else lo[2])) for i in range(8)]
    return [min(c[i] for c in corners) for i in range(3)], [max(c[i] for c in corners) for i in range(3)]


def laid(points, axes):
    p, s = axes
    return [Vector((s[0] * v[p[0]], s[1] * v[p[1]], s[2] * v[p[2]])) for v in points]


def box_gap(a, b):
    return max(max(abs(x - y) for x, y in zip(a[0], b[0])), max(abs(x - y) for x, y in zip(a[1], b[1])))


missing, loaded, boxes = [], [], []  # (boxes: a mesh with no triangles to draw, by the bounds the game measured in the gun's space)
for index, m in enumerate(gun["meshes"]):
    t = m["toGun"]
    to_gun = Matrix(((t[0], t[1], t[2], t[3]), (t[4], t[5], t[6], t[7]), (t[8], t[9], t[10], t[11]), (0, 0, 0, 1)))
    # A mesh the game let DevGun read is drawn from its own vertices, which DevGun wrote in the gun's space (a GearParts glb of the
    # same name can be another variant). A mesh scaled to nothing (a hidden part) has no way back to its own space and is read from GearParts.
    read = bool(m.get("vertices")) and abs(to_gun.determinant()) > 1e-12
    if read:
        v, tri, to_mesh = m["vertices"], m["triangles"], to_gun.inverted()
        got = ([to_mesh @ Vector(v[i:i + 3]) for i in range(0, len(v), 3)], [tuple(tri[i:i + 3]) for i in range(0, len(tri), 3)])
    else:
        got = mesh_points(m["mesh"])
    if got is None:
        missing.append(m["mesh"] or m["renderer"])
        boxes.append((index, m["mesh"] or m["renderer"], np.array(m["lo"]), np.array(m["hi"])))
        continue
    gaps = {a: box_gap(gun_box(laid(got[0], a), to_gun), (m["lo"], m["hi"])) for a in (AXES[:1] if read else AXES)}
    loaded.append((index, m, to_gun, read, got, gaps))
# The glbs' axis order: one for all of them (their export turned every mesh alike), the one that fits them best together, since a
# mesh whose box is symmetric fits mirrored as well; a mesh it leaves more than 2 mm off takes its own best order.
glb = [g for *_, read, _, g in loaded if not read]
glb_axes = min(AXES, key=lambda a: sum(g[a] for g in glb)) if glb else AXES[0]
gun_parts, faces, count = {}, [], 0  # per mesh drawn: its points in the gun's space (n x 4) and where its vertices start
for index, m, to_gun, read, got, gaps in loaded:
    gap, axes = min((g, a) for a, g in gaps.items())
    if not read and gaps[glb_axes] <= gap + 0.002:
        axes = glb_axes
    points = np.array([(to_gun @ v)[:] + (1.0,) for v in laid(got[0], axes)])
    gun_parts[index] = (points, count, got[1])
    faces += [tuple(count + i for i in f) for f in got[1]]
    count += len(points)
# The copies a look adds (the chambered round: posed.jsonl's "copies", each a mesh of the gun by index with its own matrix).
copy_parts = []
for k, c in enumerate(posed_lines[0].get("copies", []) if posed_lines else []):
    if c["mesh"] not in gun_parts:
        missing.append(f"copy of mesh {c['mesh']}")
        copy_parts.append(None)
        continue
    points, _, tris = gun_parts[c["mesh"]]
    copy_parts.append((points, count))
    faces += [tuple(count + i for i in f) for f in tris]
    count += len(points)
for objs in imported.values():
    for o in objs:
        bpy.data.objects.remove(o, do_unlink=True)

AWAY = np.array([0.0, -1000.0, 0.0])


def to_blender(seen):
    return seen[:, [0, 2, 1]]


def gun_verts(line):
    out = np.zeros((count, 3))
    for index, (points, base, _) in gun_parts.items():
        out[base:base + len(points)] = to_blender((points @ np.array(line["items"][index]).reshape(4, 4).T)[:, :3])
    for k, part in enumerate(copy_parts):
        if part is None:
            continue
        points, base = part
        c = line["copies"][k]
        out[base:base + len(points)] = to_blender((points @ np.array(c["matrix"]).reshape(4, 4).T)[:, :3]) if c["shown"] else AWAY
    return out


# The first-person arms: each vertex skinned by the bones as posed (a bone the poser does not move, as the game drew it).
arm_meshes = {m["mesh"]: m for m in json.load(open(arms_file, encoding="utf-8"))["meshes"]}
view_np = np.array(drawn["view"]).reshape(4, 4)
flip = np.diag([1.0, 1.0, -1.0, 1.0])  # the camera's view matrix looks down -z; the item camera's space has z ahead
arm_skins = []
for arm in drawn.get("arms", []):
    m = arm_meshes.get(arm["mesh"])
    if m is None:
        missing.append(arm["mesh"])
        continue
    binds = [np.array(b["bindpose"] if b and "bindpose" in b else m["bindposes"][i]).reshape(4, 4) for i, b in enumerate(arm["bones"])]
    v = np.c_[np.array(m["vertices"]), np.ones(len(m["vertices"]))]
    idx = np.array([[ix[k] if k < len(ix) else 0 for ix in m["boneIndices"]] for k in range(4)])
    w = np.array([[ws[k] if k < len(ws) else 0.0 for ws in m["boneWeights"]] for k in range(4)])
    as_drawn = [flip @ view_np @ np.array(b["toWorld"]).reshape(4, 4) if b else np.zeros((4, 4)) for b in arm["bones"]]
    arm_skins.append((arm["mesh"], [b["name"] if b else None for b in arm["bones"]], as_drawn, binds, v, idx, w, [tuple(t) for t in m["triangles"]]))



def arm_verts(skin, bones):
    _, names, as_drawn, binds, v, idx, w, _ = skin
    mats = np.array([(np.array(bones[n]).reshape(4, 4) if n in bones else d) @ bind for n, d, bind in zip(names, as_drawn, binds)])
    seen = np.zeros((len(v), 4))
    for k in range(4):
        seen += w[k][:, None] * np.einsum("nij,nj->ni", mats[idx[k]], v)
    return to_blender(seen[:, :3])


# ---- How deep the fingers lie in the gun ----

def closed(points, tris):
    """Whether the mesh encloses a volume: nearly every edge (vertices at one place counted as one) is shared by two triangles.
    Only such a mesh has an inside; a decal, a lens, a sheet is measured as a surface (no deeper than a finger is thick)."""
    place = {}
    ids = [place.setdefault(tuple(np.round(p[:3], 5)), len(place)) for p in points]
    edges = {}
    for f in tris:
        for i in range(3):
            a, b = ids[f[i]], ids[f[(i + 1) % 3]]
            if a != b:
                edges[(min(a, b), max(a, b))] = edges.get((min(a, b), max(a, b)), 0) + 1
    return bool(edges) and sum(1 for n in edges.values() if n == 2) >= 0.97 * len(edges)


RAYS = [Vector(d).normalized() for d in ((1.0, 0.13, 0.07), (-0.11, 1.0, 0.17), (0.09, -0.15, 1.0))]


def inside(tree, p):
    """Whether p lies inside a closed mesh: most of three rays from it cross the surface an odd number of times."""
    odd = 0
    for d in RAYS:
        at, crossings = Vector(p), 0
        while crossings < 64:
            hit = tree.ray_cast(at, d)
            if hit[0] is None:
                break
            crossings += 1
            at = hit[0] + d * 1e-5
        odd += crossings % 2
    return odd >= 2


def solids():
    """Each drawn mesh of the gun for the depth measure: (name, index into a line's items, tree, whether it has an inside, lo, hi)."""
    out = []
    for index, (points, _, tris) in gun_parts.items():
        tri3 = [f for f in tris if len(f) == 3] + [(f[0], f[i], f[i + 1]) for f in tris if len(f) > 3 for i in range(1, len(f) - 1)]
        if not tri3:
            continue
        m = gun["meshes"][index]
        p = points[:, :3]
        out.append((m["mesh"] or m["renderer"], index, BVHTree.FromPolygons([tuple(v) for v in p], tri3), closed(p, tri3), p.min(axis=0), p.max(axis=0)))
    return out


gun_solids = solids()
FINGERS = ("Thumb", "Index", "Middle", "Ring", "Pinky")
FINGER_NAMES = {"Thumb": "thumb", "Index": "index", "Middle": "middle", "Ring": "ring", "Pinky": "little"}


def finger_segments():
    """Per finger bone of the arms: (skin index, bone name, hand, finger, joint, points down the bone in its own space, thickness, its faces)."""
    out = []
    for s, (_, names, _, binds, v, idx, w, tris) in enumerate(arm_skins):
        lead = idx[np.argmax(w, axis=0), np.arange(v.shape[0])]
        heavy = w.max(axis=0) > 0.5
        tri = np.array(tris)
        for side, hand in (("Right", "grip"), ("Left", "off")):
            for finger in FINGERS:
                for joint in (1, 2, 3):
                    name = f"{side}{finger}{joint}"
                    if name not in names:
                        continue
                    b = names.index(name)
                    mine = (lead == b) & heavy
                    if mine.sum() < 8:
                        continue
                    local = (v[mine] @ binds[b].T)[:, :3]
                    child = f"{side}{finger}{joint + 1}"
                    if child in names:
                        end = (binds[b] @ np.linalg.inv(binds[names.index(child)]))[:3, 3]
                    else:  # the tip: down the middle of its skin, as far as the skin goes less its own thickness
                        along = local.mean(axis=0) / np.linalg.norm(local.mean(axis=0))
                        end = along * float((local @ along).max())
                    length = float(np.linalg.norm(end))
                    along = end / length
                    reach = local @ along
                    middle = (reach > 0.2 * length) & (reach < 0.8 * length)
                    radius = float(np.median(np.linalg.norm(local[middle] - np.outer(reach[middle], along), axis=1))) if middle.sum() >= 4 else 0.007
                    stop = length if child in names else max(length - radius, 0.0)
                    points = np.c_[np.outer(np.linspace(0.0, stop, 6), along), np.ones(6)]
                    faces_of = np.nonzero(mine[tri].sum(axis=1) >= 2)[0]
                    out.append((s, name, hand, FINGER_NAMES[finger], joint, points, radius, faces_of))
    return out


segments = finger_segments()


def clips(line):
    """The finger segments lying CLIP or deeper in a mesh of the gun in this frame."""
    found = []
    targets = [(name, np.array(line["items"][index]).reshape(4, 4), tree, sign, lo, hi, False) for name, index, tree, sign, lo, hi in gun_solids]
    targets += [(name, np.array(line["items"][index]).reshape(4, 4), None, False, lo, hi, True) for index, name, lo, hi in boxes]
    for k, part in enumerate(copy_parts):
        c = line["copies"][k] if part is not None else None
        if c is not None and c["shown"]:
            name, _, tree, sign, lo, hi = next(g for g in gun_solids if g[1] == c["mesh"])
            targets.append((name + " (the added round)", np.array(c["matrix"]).reshape(4, 4), tree, sign, lo, hi, False))
    inverse = [np.linalg.inv(t[1]) if abs(np.linalg.det(t[1])) > 1e-12 else None for t in targets]
    for seg in segments:
        s, bone, hand, finger, joint, points, radius, _ = seg
        names, as_drawn = arm_skins[s][1], arm_skins[s][2]
        to_view = np.array(line["bones"][bone]).reshape(4, 4) if bone in line["bones"] else as_drawn[names.index(bone)]
        seen = points @ to_view.T
        for (name, _, tree, sign, lo, hi, box), back in zip(targets, inverse):
            if back is None:
                continue
            local = (seen @ back.T)[:, :3]
            if np.any(local.max(axis=0) < lo - radius) or np.any(local.min(axis=0) > hi + radius):
                continue
            deepest = 0.0
            for p in local:
                if box:
                    d = np.maximum(np.maximum(lo - p, p - hi), 0.0)
                    gap = float(np.linalg.norm(d)) if d.any() else float(np.max(np.maximum(lo - p, p - hi)))
                else:
                    at, _, _, far = tree.find_nearest(Vector(p))
                    if at is None:
                        continue
                    gap = -far if sign and inside(tree, p) else far
                deepest = max(deepest, radius - gap)
            if deepest >= CLIP:
                found.append({"time": line["time"], "hand": hand, "finger": finger, "joint": joint, "into": name, "box": box, "mm": round(deepest * 1000, 1), "bone": bone})
    return found


# ---- How far each fingertip and the palm lie from a part the hand holds ----

PALM = 0.015  # (half a palm's thickness, taken: the palm's reading is from its middle less this)
GAP = 0.010


def contacts(line):
    """Per part a hand holds in this frame (the tracer's "held"): each fingertip's and the palm's distance to that part's surface,
    metres; above zero a gap, below zero sunk in. `box`: a mesh of the part had no triangles and was measured by its bounds."""
    out = []
    for held in line.get("held", []):
        targets = [(np.array(line["items"][index]).reshape(4, 4), tree, sign, lo, hi, False) for _, index, tree, sign, lo, hi in gun_solids if index in held["meshes"]]
        targets += [(np.array(line["items"][index]).reshape(4, 4), None, False, lo, hi, True) for index, _, lo, hi in boxes if index in held["meshes"]]
        for k in held["copies"]:
            c = line["copies"][k]
            if copy_parts[k] is not None and c["shown"]:
                _, _, tree, sign, lo, hi = next(g for g in gun_solids if g[1] == c["mesh"])
                targets.append((np.array(c["matrix"]).reshape(4, 4), tree, sign, lo, hi, False))
        targets = [(np.linalg.inv(t[0]), *t[1:]) for t in targets if abs(np.linalg.det(t[0])) > 1e-12]
        if not targets:
            out.append({"time": line["time"], "hand": held["hand"], "part": held["part"], "box": False, "mm": None, "bones": []})
            continue

        def away(seen):
            """The least distance of the view points `seen` to the part (negative inside a closed mesh)."""
            least = None
            for back, tree, sign, lo, hi, box in targets:
                for p in (np.c_[seen, np.ones(len(seen))] @ back.T)[:, :3]:
                    if box:
                        d = np.maximum(np.maximum(lo - p, p - hi), 0.0)
                        far = float(np.linalg.norm(d)) if d.any() else float(np.max(np.maximum(lo - p, p - hi)))
                    else:
                        at, _, _, far = tree.find_nearest(Vector(p))
                        if at is None:
                            continue
                        far = -far if sign and inside(tree, p) else far
                    least = far if least is None else min(least, far)
            return least

        def bone(name):
            for _, names, as_drawn, *_ in arm_skins:
                if name in names:
                    return np.array(line["bones"][name]).reshape(4, 4) if name in line["bones"] else as_drawn[names.index(name)]
            return None

        reads, wide = {}, []
        for s, name, hand, finger, joint, points, radius, _ in segments:
            if hand != held["hand"] or joint != 3:
                continue
            far = away((points @ bone(name).T)[:, :3])
            if far is not None:
                reads[finger] = round((far - radius) * 1000, 1)
                if far - radius > GAP:
                    wide.append(name)
        side = "Right" if held["hand"] == "grip" else "Left"
        wrist, knuckle = bone(side + "Hand"), bone(side + "Middle1")
        if wrist is not None and knuckle is not None:
            far = away(((wrist[:3, 3] + knuckle[:3, 3]) / 2)[None, :])
            if far is not None:
                reads["palm"] = round((far - PALM) * 1000, 1)
        out.append({"time": line["time"], "hand": held["hand"], "part": held["part"], "box": any(t[5] for t in targets), "mm": reads, "bones": wide})
    return out


def material(name, colour, metallic):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.diffuse_color = (*colour, 1)  # (Workbench draws this one)
    b = mat.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*colour, 1)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = 0.5
    return mat


def add(name, verts, tris, mat):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(p) for p in verts], [], tris)
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    scene.collection.objects.link(obj)
    return obj


def move(o, points):
    o.data.vertices.foreach_set("co", points.reshape(-1))
    o.data.update()


first = posed_lines[0]
gun_obj = add("gun", gun_verts(first), faces, material("gun", (0.33, 0.35, 0.38), 0.6))
# (The sleeves, the right hand and the left glove each in a colour of its own, so the hands read against the gun.)
ARM_COLOURS = {"Robot_JacketArms001": (0.20, 0.15, 0.10), "Right_Robot_Hand": (0.75, 0.50, 0.38), "Left_Glove": (0.70, 0.46, 0.34)}
arm_objs = [add(s[0], arm_verts(s, first["bones"]), s[7], material(s[0], ARM_COLOURS.get(s[0], (0.6, 0.4, 0.3)), 0.0)) for s in arm_skins]
red = material("clipping", (1.0, 0.05, 0.05), 0.0)
yellow = material("gap", (1.0, 0.85, 0.0), 0.0)
for obj in arm_objs:
    obj.data.materials.append(red)
    obj.data.materials.append(yellow)

# The item camera at the view's origin looking along Unity's +z (Blender's +y), up Unity's +y (Blender's +z).
cam_data = bpy.data.cameras.new("item")
cam_data.sensor_fit = "VERTICAL"
cam_data.clip_start = 0.05
cam_data.clip_end = 100.0
cam = bpy.data.objects.new("item", cam_data)
cam.rotation_euler = (math.pi / 2, 0, 0)
scene.collection.objects.link(cam)
scene.camera = cam
scene.render.resolution_x, scene.render.resolution_y = width, height
scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items.keys() else "BLENDER_EEVEE"
world = bpy.data.worlds.new("w")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.08, 0.09, 0.1, 1)
scene.world = world
for name, turn in (("key", (50, 0, 30)), ("fill", (70, 0, -140))):
    light = bpy.data.objects.new(name, bpy.data.lights.new(name, "SUN"))
    light.data.energy = 3.0 if name == "key" else 1.2
    light.rotation_euler = tuple(math.radians(a) for a in turn)
    scene.collection.objects.link(light)

def look_from(view, line):
    """The camera for a view turned about the grip hand: as far from it as the item camera is, looking at it. A view ending in
    "@off" or "@grip" turns about the middle of that whole arm (shoulder to wrist) instead, from 0.9 m, so the shoulder, the
    elbow and the hand are all in the picture; "@off-fore" or "@grip-fore" turns about the middle of that forearm (elbow to
    wrist) from 0.55 m: the forearm's skin close up, to see it wring. "@part" turns about the first held part, from 0.35 m
    ("@part0.15": from 0.15 m). `<yaw>:<pitch>:<bone>[:<metres>]` turns about that bone instead, from that far (a close look at one
    finger)."""
    view, _, arm = view.partition("@")
    part = float(arm[4:] or 0.35) if arm.startswith("part") else None
    arm, _, near = ("part", "", "") if part else arm.partition("-")
    parts = view.split(":")
    side = {"off": "Left", "grip": "Right"}.get(arm)
    at = lambda name: np.array(line["bones"][name]).reshape(4, 4)[:3, 3]
    bone = parts[2] if len(parts) > 2 else None
    if part and line.get("parts"):  # about the first held part: how a hand lies on it
        hand = np.array(line["parts"][0]["at"], float)
    elif side and side + "UpperArm" in line["bones"]:
        hand = (at(side + ("LowerArm" if near == "fore" else "UpperArm")) + at(side + "Hand")) / 2
    elif bone and bone in line["bones"]:
        hand = at(bone)
    else:
        hand = at("RightHand") if "RightHand" in line["bones"] else np.array([0.1, -0.2, 0.4])
    pivot = Vector((hand[0], hand[2], hand[1]))
    yaw, pitch = {"side": (90.0, 0.0), "top": (0.0, 90.0)}.get(view) or (float(parts[0]), float(parts[1]))
    yaw, pitch = math.radians(yaw), math.radians(pitch)
    away = Vector((-math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)))
    cam.location = pivot + away * (part if part else (0.55 if near == "fore" else 0.9) if side else float(parts[3]) if len(parts) > 3 else max(pivot.length, 0.45))
    cam.rotation_euler = (-away).to_track_quat("-Z", "Y").to_euler()


# Marks: points a posed line lists under "marks" (the camera's space, as the bones), drawn as small red crosses in every picture
# (inspect_trace.py --mark: where a hand was asked to be).
MARK = None


def place_marks(line):
    global MARK
    points = line.get("marks") or []
    if points and MARK is None:
        MARK = []
    if MARK is None:
        return
    while len(MARK) < len(points):
        # a cross of three thin bars 10 cm long: it sticks out of the wrist it marks, where a ball would hide in the glove
        verts, faces = [], []
        for ax in range(3):
            half = [0.0015] * 3
            half[ax] = 0.05
            base = len(verts)
            verts += [tuple(half[i] * (1 if (c >> i) & 1 else -1) for i in range(3)) for c in range(8)]
            faces += [tuple(base + v for v in f) for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3))]
        mesh = bpy.data.meshes.new("mark")
        mesh.from_pydata(verts, [], faces)
        ball = bpy.data.objects.new("mark", mesh)
        scene.collection.objects.link(ball)
        mat = bpy.data.materials.new("mark")
        mat.use_nodes = True
        mat.diffuse_color = (1, 0.05, 0.05, 1)
        node = mat.node_tree.nodes["Principled BSDF"]
        node.inputs["Base Color"].default_value = (1, 0.05, 0.05, 1)
        node.inputs["Emission Color" if "Emission Color" in node.inputs else "Emission"].default_value = (1, 0.05, 0.05, 1)
        node.inputs["Emission Strength"].default_value = 4.0
        ball.data.materials.append(mat)
        MARK.append(ball)
    for k, ball in enumerate(MARK):
        ball.hide_render = k >= len(points)
        if k < len(points):
            ball.location = (points[k][0], points[k][2], points[k][1])


def item_projection(points, line, pixels_w, pixels_h):
    matrix = line.get("fpsGpuProjection")
    if matrix is None:
        return points
    # The trace has already added the authored displacement to every vertex, including the skin.
    # Undo it before applying the captured shader matrix, which includes that same displacement.
    view = points - np.asarray(line["placement"])[[0, 2, 1]]
    projection = np.reshape(matrix, (4, 4))
    # Convert from Blender's view axes to Unity's GPU view axes.
    clip = np.column_stack((view[:, 0], view[:, 2], -view[:, 1], np.ones(len(view)))) @ projection.T
    w = clip[:, 3]
    safe_w = np.where(np.abs(w) < 1e-8, np.copysign(1e-8, w), w)
    tan = line["viewTanHalf"]
    # With the item camera's perspective matrix, clip W is camera depth after the lens displacement.
    # Put both the arms and held meshes at that depth for occlusion and the Blender near plane.
    depth = w
    return np.column_stack((clip[:, 0] / safe_w * depth * tan * pixels_w / pixels_h, depth,
                            np.sign(projection[1, 1]) * clip[:, 1] / safe_w * depth * tan))


def place_meshes(line, project):
    def points(verts):
        return item_projection(verts, line, width, height) if project else verts
    move(gun_obj, points(gun_verts(line)))
    for obj, skin in zip(arm_objs, arm_skins):
        move(obj, points(arm_verts(skin, line["bones"])))


def pose(line):
    """The scene as that line of posed.jsonl has it, the item camera on it; returns the line's clipping and contact readings."""
    place_meshes(line, project=True)
    here = clips(line)
    stuck = {c["bone"] for c in here}
    touch = contacts(line)
    apart = {b for c in touch for b in c["bones"]}
    for s, obj in enumerate(arm_objs):
        paint = np.zeros(len(obj.data.polygons), dtype=np.int32)
        for seg in segments:
            if paint_red and seg[0] == s and seg[1] in stuck:
                paint[seg[7]] = 1
            if paint_gap and seg[0] == s and seg[1] in apart:
                paint[seg[7]] = 2
        obj.data.polygons.foreach_set("material_index", paint)
        obj.data.update()
    cam_data.lens = cam_data.sensor_height / (2 * line["viewTanHalf"])
    # (The item camera's near plane: a capture's own, else the one read back with the gun; a gun under it is cut as in game.)
    cam_data.clip_start = line.get("nativeNear", gun.get("rig", {}).get("near", 0.05))
    cam.location, cam.rotation_euler = (0, 0, 0), (math.pi / 2, 0, 0)
    return here, touch


# (Run by Blender as the script: every line drawn. Run by inspect_scene.py under another name: the scene is left standing.)
found, touched = [], []
for n, line in enumerate(posed_lines if __name__ == "__main__" else []):
    here, touch = pose(line)
    place_marks(line)
    found += here
    touched += touch
    scene.render.filepath = os.path.join(out_dir, f"{n:04d}.png")
    bpy.ops.render.render(write_still=True)
    if views and "fpsGpuProjection" in line:
        place_meshes(line, project=False)
    for k, view in enumerate(views):
        look_from(view, line)
        scene.render.filepath = os.path.join(out_dir, f"{n:04d}-v{k}.png")
        bpy.ops.render.render(write_still=True)

if __name__ == "__main__":
    json.dump({"meshes": len(gun["meshes"]), "missing": missing, "vertices": count, "frames": len(posed_lines), "clips": found,
               "contacts": [{k: v for k, v in c.items() if k != "bones"} for c in touched], "wrists": [{"time": line["time"], **line.get("wrist", {})} for line in posed_lines]},
              open(os.path.join(out_dir, "render.json"), "w"), indent=1)
print("inspect render:", out_dir, "frames", len(posed_lines), "missing", missing)
