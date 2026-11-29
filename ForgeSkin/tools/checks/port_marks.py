"""Where a round goes into a gun: python port_marks.py <gear> ... [--extra-file marks.json] [--out DIR]

Draws each gun's model (laid in the gun's space by the same loading code inspect_render.py runs) with marks: Front_SE and the
gun's eject and shell nodes, the gun's outer surface straight out from Front_SE on the left and the right (a ray from outside),
and any point of --extra-file ({"<gear>": {"<name>": [x, y, z]}}, gun space; held_parts.py prints a round's base at release
there). Views: the whole gun from the left and the right, and close views around Front_SE from the left, right, top, below and
two three-quarter angles. Writes <out>/gear-<gear>.png (labelled) and <out>/g<gear>/surface.json (each side's surface point,
its normal and its distance from Front_SE). Default <out>: artifacts/work/ports. Needs Blender (FORGE_BLENDER) and Pillow.
The picture decides where the real opening is; the marks are only where the nodes and the faces are."""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

try:
    import bpy  # noqa: F401  (inside Blender: the render half below)
    IN_BLENDER = True
except ImportError:
    IN_BLENDER = False

TOOLS = Path(__file__).resolve().parents[1]

if not IN_BLENDER:
    sys.path.insert(0, str(TOOLS))
    import inspect_motion as im  # noqa: E402
    import inspect_trace as it  # noqa: E402
    from PIL import Image, ImageDraw, ImageFont
    im.usage(__doc__, 1)
    args = sys.argv[1:]
    def opt(name):
        return args[args.index(name) + 1] if name in args else None
    extra = json.load(open(opt("--extra-file"), encoding="utf-8-sig")) if opt("--extra-file") else {}
    out = Path(opt("--out") or it.CHECKOUT / "artifacts/work/ports").resolve()
    gears = [int(a) for i, a in enumerate(args) if a.isdigit() and (i == 0 or args[i - 1] not in ("--extra-file", "--out"))]
    root = it.source_root()
    font = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", 22)
    for gear in gears:
        gun, _ = it.gun_files(root, gear)
        rb = json.load(open(gun, encoding="utf-8"))
        marks = {n["name"]: n["at"] for n in rb["nodes"] if re.search(r"Front_SE|Eject|Edject|^a_Shell|LoadingPort", n["name"], re.I)}
        marks.update(extra.get(str(gear), {}))
        d = out / f"g{gear}"
        d.mkdir(parents=True, exist_ok=True)
        (d / "marks-in.json").write_text(json.dumps(marks), encoding="utf-8")
        r = subprocess.run([it.blender(), "-b", "--factory-startup", "--python", __file__, "--", gun, str(root / "game-models/GearParts"),
                            str(root / "forge-skin/inspect-rigs/arms-pose.json"), str(d), str(d / "marks-in.json"), "1200"],
                           capture_output=True, text=True, encoding="utf-8", errors="replace", **it.NO_WINDOW)
        if r.returncode or not (d / "marks.json").exists():
            print(gear, "the render failed:", (r.stdout + r.stderr)[-1500:])
            continue
        pix = json.load(open(d / "marks.json", encoding="utf-8"))
        tiles = []
        for view in ("left", "left-close", "quarter-close", "top-close", "right", "right-close", "quarter-right-close", "bottom-close"):
            pic = Image.open(d / f"{view}.png").convert("RGB")
            dr = ImageDraw.Draw(pic)
            for k, (name, (x, y)) in enumerate(pix[view].items()):
                col = (230, 110, 0) if "release" in name else (220, 0, 0) if name.startswith("Front_SE") else (0, 140, 0) if name.startswith("*") else (0, 80, 230)
                dr.line([(x, y), (x + 40, y - 30 - 26 * k)], fill=col, width=2)
                dr.text((x + 44, y - 44 - 26 * k), name.lstrip("*"), font=font, fill=col)
            dr.text((10, 10), f"gear {gear} {view}", font=font, fill=(0, 0, 0))
            tiles.append(pic)
        w, h = tiles[0].size
        sheet = Image.new("RGB", (w * 4, h * 2), "white")
        for i, pic in enumerate(tiles):
            sheet.paste(pic, ((i % 4) * w, (i // 4) * h))
        sheet = sheet.resize((sheet.width * 2 // 3, sheet.height * 2 // 3))
        sheet.save(out / f"gear-{gear}.png")
        print(gear, out / f"gear-{gear}.png", json.load(open(d / "surface.json", encoding="utf-8")))
    sys.exit(0)

# ---- inside Blender ----
import bpy  # noqa: E402
from bpy_extras.object_utils import world_to_camera_view  # noqa: E402
from mathutils import Vector  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

a = sys.argv[sys.argv.index("--") + 1:]
gun_file, parts_dir, pose_file, out_dir, marks_file = a[:5]
size = int(a[5]) if len(a) > 5 else 1200
empty = os.path.join(out_dir, "empty.jsonl")
open(empty, "w").close()
# The gun's meshes as inspect_render.py lays them: its loading part (everything before it starts posing frames) is run here.
render_src = str(TOOLS / "inspect_render.py")
text = open(render_src, encoding="utf-8").read()
sys.argv = ["blender", "--", gun_file, parts_dir, pose_file, pose_file, empty, out_dir, "10", "10"]
loaded = {"__name__": "inspect_render_loading"}
exec(compile(text[:text.index("AWAY = ")], render_src, "exec"), loaded)
os.remove(empty)

verts, faces = [], []
for index, (points, base, tris) in loaded["gun_parts"].items():
    off = len(verts)
    verts += [(p[0], p[2], p[1]) for p in points]  # (Unity x, y, z -> Blender x, z, y)
    faces += [tuple(off + i for i in f) for f in tris]
me = bpy.data.meshes.new("gun")
me.from_pydata(verts, [], faces)
me.update()
bpy.context.scene.collection.objects.link(bpy.data.objects.new("gun", me))
marks = json.load(open(marks_file, encoding="utf-8"))
bvh = BVHTree.FromPolygons(verts, faces)
surface = {}
if "Front_SE" in marks:
    se = marks["Front_SE"]
    for side, sx in (("left", -1), ("right", 1)):
        hit, normal, _, _ = bvh.ray_cast(Vector((se[0] + sx * 0.3, se[2], se[1])), Vector((-sx, 0, 0)), 0.6)
        if hit is not None:
            marks[f"*{side} face"] = [hit.x, hit.z, hit.y]
            surface[side] = {"at": [hit.x, hit.z, hit.y], "normal": [normal.x, normal.z, normal.y], "fromSE_mm": abs(hit.x - se[0]) * 1000}
json.dump(surface, open(os.path.join(out_dir, "surface.json"), "w"), indent=1)
for name, p in marks.items():
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.004, location=(p[0], p[2], p[1]))
    s = bpy.context.object
    s.name = name
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (1, 0.45, 0, 1) if "release" in name else (1, 0, 0, 1) if name.startswith("Front_SE") else (0, 0.8, 0, 1) if name.startswith("*") else (0, 0.4, 1, 1)
    s.data.materials.append(mat)
scene = bpy.context.scene
scene.render.engine = "BLENDER_WORKBENCH"
scene.display.shading.light = "STUDIO"
scene.display.shading.color_type = "MATERIAL"
scene.display.shading.xray_alpha = 0.75
scene.render.resolution_x = scene.render.resolution_y = size
world = bpy.data.worlds.new("w")
world.color = (0.85, 0.85, 0.85)
scene.world = world
lo = Vector([min(v[i] for v in verts) for i in range(3)])
hi = Vector([max(v[i] for v in verts) for i in range(3)])
centre, span = (lo + hi) / 2, max(hi - lo) * 1.1
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.type = "ORTHO"
focus = Vector((marks["Front_SE"][0], marks["Front_SE"][2], marks["Front_SE"][1])) if "Front_SE" in marks else centre
views = {"left": ((-1, 0, 0), centre, span, True), "right": ((1, 0, 0), centre, span, True),  # (Blender: x right, y ahead, z up)
         "left-close": ((-1, 0, 0), focus, 0.2, False), "right-close": ((1, 0, 0), focus, 0.2, False),
         "top-close": ((0, 0, 1), focus, 0.2, False), "bottom-close": ((0.0001, 0, -1), focus, 0.2, False),
         "quarter-close": ((-1, -0.5, 0.7), focus, 0.25, False), "quarter-right-close": ((1, -0.5, 0.7), focus, 0.25, False)}
pix = {}
for name, (d, at, scale, xray) in views.items():
    d = Vector(d).normalized()
    cam.data.ortho_scale = scale
    scene.display.shading.show_xray = xray
    cam.location = at + d * span * 2
    cam.rotation_euler = (at - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = os.path.join(out_dir, name + ".png")
    bpy.ops.render.render(write_still=True)
    pix[name] = {m: (lambda v: [v.x * size, (1 - v.y) * size])(world_to_camera_view(scene, cam, bpy.data.objects[m].location)) for m in marks}
json.dump(pix, open(os.path.join(out_dir, "marks.json"), "w"), indent=1)
