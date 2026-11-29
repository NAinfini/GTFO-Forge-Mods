"""Plays a weapon inspect motion offline as the game's item camera draws it, beside a reference (tools/README.md).

    python Mods/ForgeSkin/tools/inspect_trace.py <motion> [--gear N] [--from S] [--to S] [--step S | --times a,b,c | --shots DIR]
        [--video FILE] [--start S] [--mirror] [--width 640] [--out DIR] [--mp4] [--gif] [--view side,top,<yaw>:<pitch>] [--red] [--gap] [--plain]
    python Mods/ForgeSkin/tools/inspect_trace.py hold <gear> [<motion>]
    python Mods/ForgeSkin/tools/inspect_trace.py at <motion> <seconds> [<gear>]
    python Mods/ForgeSkin/tools/inspect_trace.py guns <motion> [<seconds>] [--out DIR] [--width 640] [--view ...] [--red]

<motion> is an id (Mods/ForgeSkin/Core/inspect/<id>.json) or a file. The motion's "ref" names the reference clip ("video", under
FORGE_INSPECT_CLIPS or an absolute path), where in it the motion's time 0 lies ("from", seconds), the gun it is traced on ("gear")
and whether the clip is shown mirrored left to right ("mirror"); --video, --start, --gear and --mirror say otherwise for one run.

Per time it draws the video's frame, the motion played offline on that gun in the item camera's view (the read back's FOV, aspect
and near plane, widened by the motion's itemFovScale and shifted by its placementXY as the plugin does), and the two laid over
each other, side by side in <out>/frames/t<seconds>.png, with sheets of six (<out>/sheet-<n>.png). The times are the motion's own
key times between --from and --to (so the frames are as dense as the keys there), or every --step seconds, or --times. --mp4
draws every 1/30 s between --from and --to instead and writes <out>/<id>.mp4: the video beside the motion as it plays between
its keys, in real time; --gif writes <out>/<id>.gif of the same (15 fps, 480 wide).

--shots DIR compares with the game's own screenshots of the motion held at fixed times (inspect_game.py shot): each t<seconds>.png
in DIR is the reference panel of that time, the third panel draws the offline outline over it, and <out>/shots.txt gives per
picture the shift that best lays the offline picture's edges on the game's (pixels at 960 x 540) and how far the offline outline
lies from the game's nearest edge (median and 90th percentile). A shift within a few pixels is the hold's live sway.

Every run writes <out>/wrists.txt (each wrist against the comfort limits: inspect_motion.LIMITS) and <out>/path.txt (the grip point
and the muzzle on screen and their apparent depth through the item view's widening: inspect_motion.screen_path).

--view adds a panel per view named: the same pose seen from a camera turned about the grip hand, `side` (from the left), `top`
(from above), or `<yaw>:<pitch>` in degrees (90:0 is side, -90:0 the right side, 0:90 top, 0:-90 from below);
`<yaw>:<pitch>:<bone>[:<metres>]` turns it about that arm bone instead, from that far (90:0:LeftThumb4:0.12, a close look at the
off thumb). Along the item camera's own line of sight a finger lying on the gun and one sunk into it look the same; from the side
they do not. A view ending in @off or @grip turns about the middle of that whole arm (shoulder to wrist) from 0.9 m instead;
@off-fore or @grip-fore about the middle of that forearm from 0.55 m (its skin close up).
Without a reference video the --mp4 carries the view panels too. --mark draws red crosses at points of the view the motion starts in.

Every run also measures how deep each finger segment lies in each mesh of the gun and lists what is 3 mm deep or more, per
time: which hand (grip, off), finger and segment (1 from the knuckle to 3 the tip), which mesh, how deep. With --red those segments are drawn red, to find them; without it (the pictures to judge and hand in) the
hands keep their own colour: a red finger says nothing of what the eye would see.
A report only (<out>/clipping.txt): nothing is refused or moved. A mesh that could not be drawn is measured by its bounding box
and marked so. The game's own grip is not free of it either: read the hold's numbers (time 0) as the baseline.

`guns` draws the motion at one time (half its length when none is given) on every gun that plays it, each with its own "per"
entry when the file has one, and lays the pictures out in <out>/guns.png (two across), each labelled with its gear: the way to
see what differs from gun to gun. A gun that lacks a part, or has no read back, is listed instead. --plain (what `guns` runs
each gun with) leaves the reference video's panels out of a trace.

`hold` prints the numbers a trace starts from: the game's hold of that gun as keys would write it, both hands' fingers in that
hold as a key's `fingers` would write them, and (with a motion) each part's pivot. `at` prints everything of the motion at one time as a key of every frame would write it: what to write when a hand or a
part changes the frame it is written in without moving (a magazine from the gun into the hand).

Local inputs (never in Git), under the source root (FORGE_SOURCE_ROOT, else this checkout's Source, else the main checkout's):
forge-skin/inspect-rigs/guns/gun-<gear>-*.json (Inspect.DevGun; rig-<gear>.json beside the guns folder, when there, gives the hold
instead), arms-mesh.json, arms-pose.json (Inspect.DevMask), and game-models/GearParts.
Needs Blender (FORGE_BLENDER, else the newest under Program Files), ffmpeg on PATH, Pillow and the .NET SDK.
"""
import argparse
import glob
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
CHECKOUT = TOOLS.parents[2]
CLIPS = Path(os.environ["FORGE_INSPECT_CLIPS"]) if os.environ.get("FORGE_INSPECT_CLIPS") else None  # the reference clips' folder, local only
NO_WINDOW = {"creationflags": subprocess.CREATE_NO_WINDOW} if sys.platform == "win32" else {}  # child processes open no console window


def fail(text):
    sys.exit("inspect trace: " + text)


def source_root():
    if os.environ.get("FORGE_SOURCE_ROOT"):
        return Path(os.environ["FORGE_SOURCE_ROOT"]).resolve()
    if (CHECKOUT / "Source" / "forge-skin" / "inspect-rigs").is_dir():
        return CHECKOUT / "Source"
    git = CHECKOUT / ".git"
    if git.is_file():  # a worktree: its .git file names the main checkout's .git/worktrees/<name>
        return Path(git.read_text(encoding="utf-8").split("gitdir:", 1)[1].strip()).parents[2] / "Source"
    fail("needs local resources, not run: no Source/forge-skin/inspect-rigs (set FORGE_SOURCE_ROOT)")


def reference_clip(name):
    """A reference clip named by a motion's ref.video: an absolute path, or a name under FORGE_INSPECT_CLIPS."""
    if Path(name).is_absolute():
        return Path(name)
    if CLIPS is None:
        fail(f"the reference clip {name} is a name under FORGE_INSPECT_CLIPS, which is not set (or give --video, or --plain)")
    return CLIPS / name


def blender():
    found = os.environ.get("FORGE_BLENDER") or next(iter(sorted(glob.glob(r"C:\Program Files\Blender Foundation\Blender *\blender.exe"), reverse=True)), None)
    return found or fail("no Blender found (set FORGE_BLENDER)")


def backend(*args):
    """Runs ForgeSkin.Backend, built first when its sources are newer than its DLL."""
    dll = CHECKOUT / "artifacts/dotnet/bin/ForgeSkin.Backend/release_win-x64/ForgeSkin.Backend.dll"
    sources = [p for d in ("Core", "Backend") for p in (TOOLS.parent / d).glob("*.cs")]
    if not dll.exists() or dll.stat().st_mtime < max(p.stat().st_mtime for p in sources):
        built = subprocess.run(["dotnet", "build", str(TOOLS.parent / "Backend/ForgeSkin.Backend.csproj"), "-c", "Release", "--artifacts-path", str(CHECKOUT / "artifacts/dotnet"), "-v", "q", "--nologo"],
                               capture_output=True, text=True, encoding="utf-8", errors="replace", **NO_WINDOW)
        if built.returncode != 0:
            fail("the backend did not build:\n" + "\n".join(line for line in built.stdout.splitlines() if "error" in line)[:3000])
        os.utime(dll)
    done = subprocess.run(["dotnet", str(dll), *map(str, args)], capture_output=True, text=True, encoding="utf-8", errors="replace", **NO_WINDOW)
    if done.returncode != 0:
        fail((done.stderr.strip() or done.stdout.strip())[-3000:])
    return done.stdout.strip()


def gun_files(root, gear):
    guns = glob.glob(str(root / "forge-skin/inspect-rigs/guns" / f"gun-{gear}-*.json"))
    rig = root / "forge-skin/inspect-rigs" / f"rig-{gear}.json"
    if not guns:
        fail(f"needs local resources, not run: no read back of gear {gear} under {root / 'forge-skin/inspect-rigs/guns'} (Inspect.DevGun)")
    # (The hold: the one the gun was read back in when the read back has its finger bones too, one frame of the game for all of
    # it; an older read back takes rig-<gear>.json where there is one.)
    with open(guns[0], encoding="utf-8") as f:
        whole = '"fingers":{"' in f.read(600)
    return guns[0], guns[0] if whole or not rig.exists() else rig


def hold_fingers(gear, hand="off"):
    """The game's fingers of one hand (`grip` or `off`) in its hold of a gun, as a key writes them (the `hold` command's line)."""
    root = source_root()
    gun, rig = gun_files(root, gear)
    text = backend("--inspect-hold", gun, rig, "--arms", root / "forge-skin/inspect-rigs/arms-pose.json")
    for line in str(text).splitlines():
        if line.startswith(f"fingers  {hand}"):
            return json.loads(line.split('"fingers":', 1)[1].split("}   (")[0] + "}")
    fail(f"could not read the game's {hand} fingers of gear {gear}")


def motion_file(name):
    path = Path(name).resolve() if name.endswith(".json") else TOOLS.parent / "Core/inspect" / f"{name}.json"
    return path if path.exists() else fail(f"no motion file {path}")


def readings(contacts, wrists, own):
    """The contact and wrist readings as text lines: `contacts` and `wrists` as inspect_render.py gives them, `own` the wrists of
    the game's hold of that gun."""
    touch = ["# per part a hand holds (a part written in that hand, or one the hand's keys are written on): mm from each fingertip and",
             "# from the palm to that part's surface. Above 0 a gap, below 0 sunk in. The palm is read from its middle less 15 mm."]
    for c in contacts:
        reads = "no mesh of that part is drawn" if c["mm"] is None else "  ".join(f"{k} {v:+.1f}" for k, v in c["mm"].items())
        far = "" if c["mm"] is None else "   <- nothing within 10 mm" if min(c["mm"].values()) > 10 else "   <- fingertips more than 10 mm off: " + ", ".join(k for k, v in c["mm"].items() if v > 10 and k != "palm") if any(v > 10 for k, v in c["mm"].items() if k != "palm") else ""
        touch.append(f"t={c['time']:.3f}  {c['hand']} on {c['part']}{' (bounding box)' if c['box'] else ''}:  {reads}{far}")
    if len(touch) == 2:
        touch.append("(no hand holds a part at the times drawn)")
    import inspect_motion
    limits = ", ".join(f"{k} {v:g}" for k, v in inspect_motion.LIMITS.items())
    touch += ["", "# wrists, degrees: bend is the hand against the forearm; flex its part toward the palm (below 0: extension, toward the back",
              "# of the hand); side its part toward the thumb (radial; below 0: ulnar, toward the little finger). Marked past the comfort",
              f"# limits ({limits}). The game's own hold of this gun (its arms out of the picture, where the game bends them as it likes):",
              "#   " + "   ".join(f"{h} bend {v[0]:.0f} flex {v[1]:+.0f} side {v[2]:+.0f}" for h, v in own.items())]
    for wr in wrists:
        marks = [f"{h} {m}" for h in ("grip", "off") if h in wr for m in inspect_motion.over_limits(wr[h][1], wr[h][2])]
        touch.append(f"t={wr['time']:.3f}  " + "   ".join(f"{h} bend {wr[h][0]:.0f} flex {wr[h][1]:+.0f} side {wr[h][2]:+.0f}" for h in ("grip", "off") if h in wr)
                     + ("   <- " + ", ".join(marks) if marks else ""))
    return touch


def drawn(picture):
    """The pixels of an offline picture that show the gun or the arms: those off the background colour (the corner colour most
    corners share; a corner can hold a sleeve)."""
    import numpy as np
    corners = [picture[2, 2], picture[2, -3], picture[-3, 2], picture[-3, -3]]
    background = min(corners, key=lambda c: sum(np.abs(c - d).sum() for d in corners))
    return np.abs(picture - background).sum(axis=2) > 18


def picture_offset(game, offline, size=(960, 540)):
    """How far an offline picture lies from the game's picture of the same moment, in pixels at `size`: the shift (dx, dy) that
    best lays the offline picture's edges on the game's (cross-correlation of edge strength near the offline gun and arms; + is
    the offline picture moved right and down), and
    the median and 90th percentile distance from the offline outline to the game's nearest strong edge. The offline picture's
    background is its corner colour; the game's background is whatever the level shows, so the outline distance has a floor
    from the level's own edges and the game's textures."""
    import numpy as np
    from PIL import Image
    from scipy import ndimage
    w, h = size
    g = np.asarray(Image.open(game).convert("L").resize(size, Image.Resampling.LANCZOS), float)
    o = np.asarray(Image.open(offline).convert("RGB").resize(size, Image.Resampling.LANCZOS), float)
    mask = drawn(o)
    if not mask.any():
        return None

    def edges(a):
        a = ndimage.gaussian_filter(a, 1.0)
        return np.hypot(ndimage.sobel(a, 1), ndimage.sobel(a, 0))
    near = ndimage.binary_dilation(mask, iterations=40)
    gg, go = edges(g), edges(o.mean(axis=2))
    a, b = (np.where(near, x - x[near].mean(), 0.0) for x in (gg, go))
    cc = np.real(np.fft.ifft2(np.fft.fft2(a) * np.conj(np.fft.fft2(b))))
    dy, dx = np.unravel_index(int(np.argmax(cc)), cc.shape)
    dy, dx = (dy - h if dy > h // 2 else dy), (dx - w if dx > w // 2 else dx)
    far = ndimage.distance_transform_edt(~(gg > np.percentile(gg[near], 80)))[mask ^ ndimage.binary_erosion(mask)]
    return int(dx), int(dy), float(np.median(far)), float(np.percentile(far, 90))


def outline(game, offline):
    """The game's picture with the offline picture's outline drawn red over it (both at the game picture's size)."""
    import numpy as np
    from PIL import Image
    from scipy import ndimage
    g = Image.open(game).convert("RGB")
    o = np.asarray(Image.open(offline).convert("RGB").resize(g.size, Image.Resampling.NEAREST), float)
    mask = drawn(o)
    out = np.asarray(g).copy()
    out[mask ^ ndimage.binary_erosion(mask, iterations=max(1, g.size[0] // 960))] = (255, 30, 30)
    return Image.fromarray(out)


def every_gun(name, rest):
    from PIL import Image, ImageDraw
    """One picture of the motion on every gun that plays it (its "gear", and the guns of its "kinds") at one time."""
    path = motion_file(name)
    motion = json.loads(path.read_text(encoding="utf-8"))
    seconds = float(rest[0]) if rest and not rest[0].startswith("--") else round(motion["gun"][-1]["t"] / 2, 3)
    more = rest[1:] if rest and not rest[0].startswith("--") else rest
    out = Path(more[more.index("--out") + 1]).resolve() if "--out" in more else CHECKOUT / "artifacts/inspect-trace" / f"{path.stem}-guns"
    more = [m for i, m in enumerate(more) if m != "--out" and (i == 0 or more[i - 1] != "--out")]
    kinds = json.loads((TOOLS.parent / "Core/inspect-table.json").read_text(encoding="utf-8"))["kinds"]
    gears = sorted({*motion.get("gear", []), *(g for k in motion.get("kinds", []) for g in kinds.get(k, []))})
    root = source_root()
    shots, notes = [], []
    for gear in gears:
        if not glob.glob(str(root / "forge-skin/inspect-rigs/guns" / f"gun-{gear}-*.json")):
            notes.append(f"gear {gear}: no read back, not drawn")
            continue
        done = subprocess.run([sys.executable, __file__, str(path), "--gear", str(gear), "--times", f"{seconds:g}", "--plain", "--out", str(out / f"g{gear}"), *more],
                              capture_output=True, text=True, encoding="utf-8", errors="replace", **NO_WINDOW)
        shot = out / f"g{gear}" / "frames" / f"t{seconds:07.3f}.png"
        if done.returncode != 0 or not shot.exists():
            notes.append(f"gear {gear}: " + (done.stderr.strip() or done.stdout.strip()).splitlines()[-1])
            continue
        picture = Image.open(shot).convert("RGB")
        label = f"gear {gear}  {Path(glob.glob(str(root / 'forge-skin/inspect-rigs/guns' / f'gun-{gear}-*.json'))[0]).stem.split('-', 2)[2]}" + ("  (per)" if str(gear) in motion.get("per", {}) else "")
        ImageDraw.Draw(picture).rectangle((0, 0, picture.width, 20), fill=(0, 0, 0))
        ImageDraw.Draw(picture).text((8, 5), f"{path.stem}  t={seconds:g}  {label}", fill=(255, 235, 60))
        shots.append(picture)
    if shots:
        across = 1 if shots[0].width > 700 else 2
        sheet = Image.new("RGB", (shots[0].width * across, shots[0].height * -(-len(shots) // across)))
        for i, picture in enumerate(shots):
            sheet.paste(picture, ((i % across) * picture.width, (i // across) * picture.height))
        sheet.save(out / "guns.png")
    print("\n".join(notes + [f"{len(shots)} of {len(gears)} guns at {seconds:g} s -> {out / 'guns.png'}"]))


def add_marks(posed, points):
    """Writes `points` (the view the motion starts in) into every posed line as "marks" in the line's own camera space (the head
    track moves the eye: the line's bones are in the moved eye, ctl.head is that move), for inspect_render.py to draw."""
    import numpy as np
    import inspect_motion as im
    lines = [json.loads(x) for x in Path(posed).read_text(encoding="utf-8").splitlines() if x.strip()]
    for line in lines:
        head = line.get("ctl", {}).get("head") or {"at": [0, 0, 0], "rot": [0, 0, 0, 1]}
        q, at = np.array(head["rot"], float), np.array(head["at"], float)
        line["marks"] = [[float(v) for v in im.qrot(im.qinv(q), np.array(p) - at)] for p in points]
    Path(posed).write_text("".join(json.dumps(x, separators=(",", ":")) + "\n" for x in lines), encoding="utf-8")


def main():
    if len(sys.argv) > 2 and sys.argv[1] == "hold":
        root = source_root()
        gun, rig = gun_files(root, int(sys.argv[2]))
        print(backend("--inspect-hold", gun, rig, *([motion_file(sys.argv[3])] if len(sys.argv) > 3 else []), "--arms", root / "forge-skin/inspect-rigs/arms-pose.json"))
        return
    if len(sys.argv) > 3 and sys.argv[1] == "at":
        path = motion_file(sys.argv[2])
        motion = json.loads(path.read_text(encoding="utf-8"))
        gear = int(sys.argv[4]) if len(sys.argv) > 4 else motion.get("ref", {}).get("gear") or (motion.get("gear") or [None])[0] or fail("which gun? give a gear after the time")
        gun, rig = gun_files(source_root(), gear)
        print(backend("--inspect-at", path, gun, rig, sys.argv[3]))
        return
    if len(sys.argv) > 2 and sys.argv[1] == "guns":
        every_gun(sys.argv[2], sys.argv[3:])
        return
    from PIL import Image, ImageDraw
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("motion")
    ap.add_argument("--gear", type=int)
    ap.add_argument("--from", dest="start_at", type=float, default=0.0)
    ap.add_argument("--to", type=float)
    ap.add_argument("--step", type=float)
    ap.add_argument("--times")
    ap.add_argument("--video")
    ap.add_argument("--start", type=float)
    ap.add_argument("--mirror", action="store_true")
    ap.add_argument("--width", type=int, default=640)
    ap.add_argument("--out")
    ap.add_argument("--mp4", action="store_true")
    ap.add_argument("--gif", action="store_true")
    ap.add_argument("--shots")
    ap.add_argument("--view", default="")
    ap.add_argument("--red", action="store_true")
    ap.add_argument("--plain", action="store_true")
    ap.add_argument("--gap", action="store_true")
    ap.add_argument("--mark", help="points in the view the motion starts in, x,y,z;x,y,z: drawn as small red balls (where a hand was asked to be)")
    a = ap.parse_args()

    path = motion_file(a.motion)
    motion = json.loads(path.read_text(encoding="utf-8"))
    ref = motion.get("ref", {})
    gear = a.gear or ref.get("gear") or (motion.get("gear") or [None])[0] or fail("which gun? give --gear or the motion's ref.gear")
    video = None if a.plain or a.shots else a.video or ref.get("video")
    video = (Path(video).resolve() if a.video and Path(video).exists() else reference_clip(video)) if video else None
    if video is not None and not video.exists():
        fail(f"no reference clip {video}")
    # The game's screenshots by time: t<seconds>.png (inspect_game.py shot names them so).
    shots = {round(float(p.stem[1:]), 4): p for p in sorted(Path(a.shots).glob("t*.png")) if p.stem[1:].replace(".", "", 1).isdigit()} if a.shots else {}
    if a.shots and not shots:
        fail(f"no t<seconds>.png in {a.shots}")
    start = a.start if a.start is not None else ref.get("from", 0.0)
    mirror = a.mirror or bool(ref.get("mirror"))
    tracks = [motion.get("gun", []), motion.get("grip", []), motion.get("off", []), *motion.get("move", {}).values()]
    seconds = motion["gun"][-1]["t"]
    end = min(a.to, seconds) if a.to is not None else seconds
    if a.mp4 or a.gif:
        a.step = 1 / 30
    if shots:
        times = sorted(shots)
    elif a.times:
        times = [float(t) for t in a.times.split(",")]
    elif a.step:
        times = [round(a.start_at + i * a.step, 4) for i in range(int((end - a.start_at) / a.step + 1e-6) + 1)]
    else:
        times = sorted({round(k["t"], 4) for track in tracks for k in track if a.start_at <= k["t"] <= end})
    if not times:
        fail("no time to draw")

    root = source_root()
    gun, rig = gun_files(root, gear)
    out = Path(a.out).resolve() if a.out else CHECKOUT / "artifacts/inspect-trace" / path.stem  # (absolute: Blender resolves a relative path from its own folder)
    work = out / "work"
    shutil.rmtree(work, ignore_errors=True)
    (out / "frames").mkdir(parents=True, exist_ok=True)
    work.mkdir(parents=True)
    # The item camera as the game read it back with this gun (DevGun's "rig"): its aspect, its view (tan of half the vertical FOV).
    lens = json.loads(Path(gun).read_text(encoding="utf-8")).get("rig", {})
    width, height = a.width, round(a.width / lens.get("aspect", 16 / 9))
    # (Rows every 60th of a second are the game's consecutive frames: the roll bones are then aimed on the frame before, as the game
    # aims them. Other rows are aimed on their own pose.)
    fixed = bool(a.step) and abs(a.step - 1 / 60) < 1e-6 and not shots and not a.times
    print(backend("--trace-inspect", path, gun, rig, root / "forge-skin/inspect-rigs/arms-pose.json", work / "posed.jsonl", "--times", ",".join(f"{t:g}" for t in times), *(["--frames"] if fixed else [])), flush=True)
    if a.mark:
        add_marks(work / "posed.jsonl", [[float(x) for x in p.split(",")] for p in a.mark.split(";") if p.strip()])
    render =subprocess.run([blender(), "-b", "--factory-startup", "--python", str(TOOLS / "inspect_render.py"), "--", gun, str(root / "game-models/GearParts"),
                             str(root / "forge-skin/inspect-rigs/arms-mesh.json"), str(root / "forge-skin/inspect-rigs/arms-pose.json"), str(work / "posed.jsonl"), str(work / "ours"), str(width), str(height), a.view, "+".join(["clean"] + ["red"] * a.red + ["gap"] * a.gap)],
                            capture_output=True, text=True, encoding="utf-8", errors="replace", **NO_WINDOW)
    if render.returncode != 0 or not (work / "ours" / f"{len(times) - 1:04d}.png").exists():
        fail("the render failed:\n" + (render.stdout[-2000:] + render.stderr[-2000:]))
    rendered = json.loads((work / "ours/render.json").read_text())
    left_out = rendered["missing"]
    if left_out:
        print("meshes not drawn (no vertices read back and no GearParts glb):", ", ".join(left_out))
    clipping = [f"t={c['time']:.3f}  {c['hand']} {c['finger']} {c['joint']}  in {c['into']}{' (bounding box)' if c['box'] else ''}  {c['mm']:.1f} mm" for c in rendered["clips"]]
    (out / "clipping.txt").write_text("\n".join(clipping) + ("\n" if clipping else ""), encoding="utf-8")
    print(f"fingers 3 mm or deeper in the gun: {len(clipping)} (report only, {out / 'clipping.txt'})" + "".join("\n  " + c for c in clipping[:60]) + ("\n  ..." if len(clipping) > 60 else ""))
    views = [v for v in a.view.split(",") if v]
    # What each hand holds, how far from it, and how each wrist is bent (readings only).
    backend("--trace-inspect", path, gun, rig, root / "forge-skin/inspect-rigs/arms-pose.json", work / "hold.jsonl", "--times", "0")
    own = json.loads((work / "hold.jsonl").read_text(encoding="utf-8").splitlines()[0]).get("wrist", {})
    touch = readings(rendered["contacts"], rendered["wrists"], own)
    (out / "contact.txt").write_text("\n".join(touch) + "\n", encoding="utf-8")
    print("\n".join(touch))
    # Where the gun shows on screen and how far away it looks through the item view's widening.
    import inspect_motion
    read_back = json.loads(Path(gun).read_text(encoding="utf-8"))
    path_lines = inspect_motion.screen_path(inspect_motion.load_rows(work / "posed.jsonl"), lens.get("tanHalf") or json.loads(Path(rig).read_text(encoding="utf-8"))["rig"]["tanHalf"],
                                            max(m["hi"][2] for m in read_back["meshes"]), width / height)
    (out / "path.txt").write_text("\n".join(path_lines) + "\n", encoding="utf-8")
    print(path_lines[-1] + f" ({out / 'path.txt'})")

    rows, offsets = [], []
    for n, t in enumerate(times):
        ours = Image.open(work / "ours" / f"{n:04d}.png").convert("RGB")
        panels = [ours]
        if shots:
            game = shots[t]
            seen = Image.open(game).convert("RGB").resize((width, height), Image.Resampling.LANCZOS)
            panels = [seen, ours, outline(game, work / "ours" / f"{n:04d}.png").resize((width, height), Image.Resampling.LANCZOS)]
            found = picture_offset(game, work / "ours" / f"{n:04d}.png")
            offsets.append(f"t={t:.3f}  {game.name}: " + ("nothing drawn offline" if found is None else
                           "shift ({:+d}, {:+d}) px, outline to the game's edges median {:.1f} px, 90% {:.1f} px".format(*found)))
        elif video is not None:
            shot = work / f"video-{n:04d}.png"
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{start + t:.4f}", "-i", str(video), "-frames:v", "1",
                            "-vf", f"scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2" + (",hflip" if mirror else ""), str(shot)], check=False, **NO_WINDOW)
            # (Past the clip's end ffmpeg writes nothing: that frame's video panel stays black.)
            seen = Image.open(shot).convert("RGB") if shot.exists() else Image.new("RGB", (width, height))
            panels = [seen, ours, Image.blend(seen, ours, 0.5)]
        panels += [Image.open(work / "ours" / f"{n:04d}-v{k}.png").convert("RGB") for k in range(len(views))]
        row = Image.new("RGB", (width * len(panels), height))
        for i, panel in enumerate(panels):
            row.paste(panel, (i * width, 0))
        ImageDraw.Draw(row).text((8, 6), f"{path.stem}  t={t:.3f}" + (f"  video {start + t:.3f}{' mirrored' if mirror else ''}" if video is not None else "")
                                 + ("  game | offline | offline outline on game" if shots else ""), fill=(255, 235, 60))
        if not (a.mp4 or a.gif):
            row.save(out / "frames" / f"t{t:07.3f}.png")
        rows.append(row)
    if offsets:
        (out / "shots.txt").write_text("# (dx, dy): how far the offline picture moves to lie on the game's (right, down); pixels at 960 x 540\n"
                                       + "\n".join(offsets) + "\n", encoding="utf-8")
        print("\n".join(offsets))
    for old in out.glob("sheet-*.png"):
        old.unlink()
    for n in range(0, 0 if a.mp4 or a.gif else len(rows), 6):
        part = rows[n:n + 6]
        sheet = Image.new("RGB", (part[0].width, height * len(part)))
        for i, row in enumerate(part):
            sheet.paste(row, (0, i * height))
        sheet.save(out / f"sheet-{n // 6:02d}.png")
    if a.mp4 or a.gif:
        for n, row in enumerate(rows):
            row.crop((0, 0, width * (min(2, len(panels)) if video is not None else 1 + len(views)), height)).save(work / f"run-{n:05d}.png")
        if a.mp4:
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "30", "-i", str(work / "run-%05d.png"),
                            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", str(out / f"{path.stem}.mp4")], check=True, **NO_WINDOW)
        if a.gif:
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "30", "-i", str(work / "run-%05d.png"), "-vf",
                            "fps=15,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse", str(out / f"{path.stem}.gif")], check=True, **NO_WINDOW)
    shutil.rmtree(work, ignore_errors=True)
    print(f"{len(times)} frames from {times[0]:g} to {times[-1]:g} s on gear {gear} -> {out}")


if __name__ == "__main__":
    main()
