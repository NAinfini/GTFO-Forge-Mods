"""A weapon inspect motion in a standing Blender scene: look and measure in seconds, without the full render.

Inside Blender's Python (a background script, or a session's Python console or MCP):

    import sys; sys.path.insert(0, r"<checkout>/Mods/ForgeSkin/tools")
    import inspect_scene
    s = inspect_scene.open("rifle-charge-drum", gear=12)       # an id or a file; the times default to the motion's key times
    s.report()                # every time: fingertips and palm to the part each hand holds (mm), and both wrists (degrees)
    s.report(1.2)             # one time
    s.shot(1.2)               # a Workbench picture from the item camera (no render pass); returns the file's path
    s.shot(1.2, view="side")  # the same from the side ("top", "<yaw>:<pitch>": inspect_trace.py's --view)
    s.reload()                # the motion file was edited: pose it again (the gun and the arms stay loaded)

Editing, the keys as Blender keyframes (the controls and what they key: the comment above `Edit` below):

    e = inspect_scene.edit("rifle-charge-drum", gear=12)   # as open, with a control per track keyed where the file's keys are
    e.key("hand.off", 1.2, pos=[-0.14, -0.2, 0.51], elbow=[-0.35, -0.3, 0.1])   # or move the control and keyframe it yourself
    e.sync(1.2); e.report(1.2); e.shot(1.2)      # the gun and the arms as the controls have the motion now
    e.export()                                   # the motion file written from the keyframes (a path writes elsewhere)
    inspect_scene.compare(a, b)                  # two motion files key by key
    e.shot(1.2, video=True)                      # the picture with the reference clip's frame of that time beside it
    e.take(posed, at=0.4, to=1.2)                # both hands keyed as a posed.jsonl of the game's own clip has them at 0.4 s

What the aids are. The elbow: a hand key's `elbow` (the control `elbow.<hand>`) is the goal the arm bends toward, the same one
the plugin uses, so the wrist reading after `sync` is the game's. A part in a hand: key the part with `frame="off"` or `"grip"`
and it goes with that hand in the written motion; move the hand afterwards and the part's control shows where it was until its
key is set again or the motion is exported and opened. `key` takes what it is not given from the pose at that time.

`open` empties the Blender file it runs in (the scene is built by inspect_render.py, the tracer's own) and poses the gun and the
arms with ForgeSkin.Backend, exactly as inspect_trace.py does; the readings are the ones that tool writes to contact.txt. Every
number is a reading: nothing is fitted or moved. Each agent works in a Blender session of its own.
"""
import json
import math
import os
import runpy
import sys
from pathlib import Path

import bpy

TOOLS = Path(__file__).resolve().parent
if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))
import inspect_trace as trace  # noqa: E402


class Scene:
    def __init__(self, motion, gear, times, work):
        self.path = trace.motion_file(motion)
        written = json.loads(self.path.read_text(encoding="utf-8"))
        self.gear = gear or written.get("ref", {}).get("gear") or (written.get("gear") or [None])[0] or trace.fail("which gun? give gear=")
        self.times = times
        self.root = trace.source_root()
        self.gun, self.rig = trace.gun_files(self.root, self.gear)
        self.work = Path(work) if work else trace.CHECKOUT / "artifacts/inspect-scene" / f"{self.path.stem}-{self.gear}"
        self.work.mkdir(parents=True, exist_ok=True)
        self._trace()
        # (inspect_render.py reads its arguments off the command line; under this name it builds the scene and draws nothing.)
        kept = sys.argv
        sys.argv = ["blender", "--", self.gun, str(self.root / "game-models/GearParts"), str(self.root / "forge-skin/inspect-rigs/arms-mesh.json"),
                    str(self.root / "forge-skin/inspect-rigs/arms-pose.json"), str(self.work / "posed.jsonl"), str(self.work), "960", "540", "", "clean+gap"]
        try:
            self.made = runpy.run_path(str(TOOLS / "inspect_render.py"), run_name="inspect_scene")
        finally:
            sys.argv = kept
        scene = bpy.context.scene
        scene.render.engine = "BLENDER_WORKBENCH"
        scene.display.shading.light = "STUDIO"
        scene.display.shading.color_type = "MATERIAL"
        self.show(self.lines[0]["time"])

    def _trace(self):
        written = json.loads(self.path.read_text(encoding="utf-8"))
        tracks = [written.get("gun", []), written.get("grip", []), written.get("off", []), *written.get("move", {}).values()]
        times = self.times or sorted({round(k["t"], 4) for track in tracks for k in track})
        arms = self.root / "forge-skin/inspect-rigs/arms-pose.json"
        self.said = trace.backend("--trace-inspect", self.path, self.gun, self.rig, arms, self.work / "posed.jsonl", "--times", ",".join(f"{t:g}" for t in times), *(["--base"] if getattr(self, "asWritten", False) else []))
        self.lines = [json.loads(line) for line in (self.work / "posed.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
        trace.backend("--trace-inspect", self.path, self.gun, self.rig, arms, self.work / "hold.jsonl", "--times", "0")
        self.own = json.loads((self.work / "hold.jsonl").read_text(encoding="utf-8").splitlines()[0]).get("wrist", {})

    def reload(self, times=None):
        """Poses the motion file again as it is written now."""
        self.times = times or self.times
        self._trace()
        self.show(self.lines[0]["time"])
        print(self.said)

    def line(self, time):
        return min(self.lines, key=lambda l: abs(l["time"] - time))

    def show(self, time):
        """The scene at the traced time nearest `time`; returns that line's (clipping, contacts)."""
        return self.made["pose"](self.line(time))

    def report(self, time=None):
        """Prints, for one time or every traced time, each fingertip's and the palm's distance to the part its hand holds and
        both wrists' angles (inspect_trace.py's contact.txt)."""
        lines = [self.line(time)] if time is not None else self.lines
        contacts = [c for l in lines for c in self.made["contacts"](l)]
        text = "\n".join(trace.readings(contacts, [{"time": l["time"], **l.get("wrist", {})} for l in lines], self.own))
        print(text)
        return text

    def video(self):
        """The motion's reference clip: (file, seconds into it of the motion's time 0, mirrored), or None."""
        ref = json.loads(self.path.read_text(encoding="utf-8")).get("ref", {})
        clip = ref.get("video") and trace.reference_clip(ref["video"])
        return (clip, ref.get("from", 0.0), bool(ref.get("mirror"))) if clip and clip.exists() else None

    def shot(self, time, path=None, view=None, width=960, video=False):
        """A Workbench picture of the traced time nearest `time` (a part's fingertips more than 10 mm off it yellow). `video`:
        the reference clip's frame of that time to its left (ffmpeg)."""
        line = self.line(time)
        self.made["pose"](line)
        if view:
            self.made["look_from"](view, line)
        scene = bpy.context.scene
        scene.render.resolution_x, scene.render.resolution_y = width, width * 9 // 16
        scene.render.filepath = str(path or self.work / f"t{line['time']:07.3f}{'-' + view.replace(':', '_') if view else ''}.png")
        bpy.ops.render.render(write_still=True)
        if video and self.video():
            import subprocess
            clip, start, mirror = self.video()
            height, both = width * 9 // 16, scene.render.filepath[:-4] + "-video.png"
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{start + line['time']:.4f}", "-i", str(clip), "-i", scene.render.filepath, "-frames:v", "1", "-filter_complex",
                            f"[0:v]scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2{',hflip' if mirror else ''}[v];[v][1:v]hstack", both], check=True, **trace.NO_WINDOW)
            return both
        return scene.render.filepath


# ---- Editing: the motion's keys as Blender keyframes, and back ----
#
# Every track is a control (an empty) keyed where its keys are, in the view the motion started in (so every control can be
# moved and turned freely, whatever frame its key is written in): `gun` (the grip point and the gun's turn), `hand.grip` and
# `hand.off` (the wrist and the palm's frame), `elbow.grip` and `elbow.off` (where the elbow bends toward), `part.<name>` (the
# part's pivot and turn), `head`. Each key also keys the control's own properties: `in` (the frame the key is written in, by
# its number in the control's `frames` list; 0 is the game's own: a key with only "t"), and on a hand `fingers` (the 21 numbers
# of a key's "fingers", its weight, and which fingers it writes), `shape` (1: the key has fingers) and `elbow` (1: the key
# gives the elbow), on a part `show`. Time is 60 frames a second.
#
# A key nobody touched is written back as it was read. A key that was moved, turned or added is written in its frame from
# where the control stands; where that frame stands at that time is asked of ForgeSkin.Backend (the same reading the game
# does), again until the written keys put the controls where they were set. No pose is fitted: every number is the author's.

FPS = 60.0
FRAMES = {"gun": ["own", "view", "hold"], "hand": ["own", "view", "gun"], "part": ["own", "gun", "view", "off", "grip"], "head": ["own", "view"]}
FINGERS = ("thumb", "index", "middle", "ring", "little")
SLOTS = ((0, 1, 2, 15, 16), (3, 4, 5, 17), (6, 7, 8, 18), (9, 10, 11, 19), (12, 13, 14, 20))


def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz)


def qinv(q):
    return (-q[0], -q[1], -q[2], q[3])


def qrot(q, v):
    x, y, z, _ = qmul(qmul(q, (v[0], v[1], v[2], 0.0)), qinv(q))
    return (x, y, z)


def qunit(q):
    n = math.sqrt(sum(c * c for c in q)) or 1.0
    return tuple(c / n for c in q)


def turn_of(rot):
    """A key's "rot": a quaternion [x, y, z, w], or Unity's Euler degrees [x, y, z] (InspectClip.Parse)."""
    if rot is None:
        return (0.0, 0.0, 0.0, 1.0)
    if len(rot) == 4:
        return qunit(tuple(rot))
    x, y, z = (math.radians(a) / 2 for a in rot)
    return qunit(qmul(qmul((0, math.sin(y), 0, math.cos(y)), (math.sin(x), 0, 0, math.cos(x))), (0, 0, math.sin(z), math.cos(z))))


def to_blender(at, rot):
    return (at[0], at[2], at[1]), (rot[3], -rot[0], -rot[2], -rot[1])


def from_blender(loc, quat):
    return (loc[0], loc[2], loc[1]), qunit((-quat[1], -quat[3], -quat[2], quat[0]))


def angle(a, b):
    return math.degrees(2 * math.acos(min(1.0, abs(sum(x * y for x, y in zip(a, b))))))


def fcurves(obj):
    """The control's F-curves by (data path, index), whichever way this Blender keeps an action's curves."""
    action = obj.animation_data.action if obj.animation_data else None
    if action is None:
        return {}
    curves = list(action.fcurves) if hasattr(action, "fcurves") else [c for layer in action.layers for strip in layer.strips for bag in strip.channelbags for c in bag.fcurves]
    return {(c.data_path, c.array_index): c for c in curves}


def shape_of(fingers):
    """A key's "fingers" as the 27 numbers InspectKey.Fingers holds."""
    v = [0.0] * 27
    for f, name in enumerate(FINGERS):
        if name in fingers:
            v[f * 3:f * 3 + 3] = fingers[name]
            v[22 + f] = 1.0
    v[15], v[16] = fingers.get("spread", 0.0), fingers.get("oppose", 0.0)
    v[17:21] = fingers.get("splay", [0.0] * 4)
    v[21] = fingers.get("weight", 1.0)
    return v


def fingers_of(v):
    out = {name: [round(x, 4) for x in v[f * 3:f * 3 + 3]] for f, name in enumerate(FINGERS) if v[22 + f] > 0.5}
    if v[22] > 0.5 and (v[15] or v[16]):
        out.update(spread=round(v[15], 4), oppose=round(v[16], 4))
    if any(abs(x) > 1e-6 for x in v[17:21]):
        out["splay"] = [round(x, 4) for x in v[17:21]]
    if v[21] < 0.99995:
        out["weight"] = round(v[21], 4)
    return out


class Edit(Scene):
    def __init__(self, motion, gear=None, work=None):
        self.asWritten = True
        path = trace.motion_file(motion)
        self.written = json.loads(path.read_text(encoding="utf-8"))
        super().__init__(motion, gear, self._key_times(self.written), work)
        bpy.context.scene.render.fps = int(FPS)
        self.parts = list(self.written.get("parts", {}))
        self.controls = {}
        self._build()

    @staticmethod
    def _tracks(written):
        return {"gun": written.get("gun", []), "grip": written.get("grip", []), "off": written.get("off", []), "head": written.get("head", []),
                **{"move." + p: k for p, k in written.get("move", {}).items()}}

    def _key_times(self, written):
        return sorted({round(k["t"], 4) for keys in self._tracks(written).values() for k in keys}) or [0.0]

    def _control(self, name, kind, frames):
        obj = bpy.data.objects.new(name, None)
        obj.empty_display_type, obj.empty_display_size, obj.rotation_mode = ("SPHERE" if kind == "elbow" else "ARROWS"), 0.03, "QUATERNION"
        bpy.context.scene.collection.objects.link(obj)
        obj["frames"] = ",".join(frames)
        self.controls[name] = obj
        return obj

    def _frame_names(self, track):
        return FRAMES["gun"] if track == "gun" else FRAMES["head"] if track == "head" else FRAMES["part"] if track.startswith("move.") else FRAMES["hand"] + self.parts

    @staticmethod
    def _name(track):
        return {"gun": "gun", "grip": "hand.grip", "off": "hand.off", "head": "head"}.get(track) or "part." + track[5:]

    def _frame_of(self, track, key):
        """The frame a written key is in (InspectClip.Parse's defaults)."""
        if "pos" not in key and "rot" not in key and "in" not in key:
            return "own"
        return key.get("in") or ("gun" if track.startswith("move.") else "view")

    def _world(self, track, line):
        ctl = line["ctl"]
        c = ctl["gun"] if track == "gun" else ctl["head"] if track == "head" else ctl[track] if track in ("grip", "off") else ctl["parts"][self.parts.index(track[5:])]
        return tuple(c["at"]), qunit(tuple(c["rot"]))

    def _build(self):
        """The controls, keyed from the file's keys where the backend says each stands."""
        tracks = self._tracks(self.written)
        for track in ["gun", "grip", "off", "head"] + ["move." + p for p in self.parts]:
            obj = self._control(self._name(track), "track", self._frame_names(track))
            hand = track in ("grip", "off")
            elbow = self._control("elbow." + track, "elbow", []) if hand else None
            kept = {}
            (obj["in"], obj["show"]) = (0, 1)
            if hand:
                (obj["fingers"], obj["shape"], obj["elbow"]) = ([0.0] * 27, 0, 0)
            shown = not (track.startswith("move.") and self.written["parts"][track[5:]].get("nodes") == ["@round"])
            for key in tracks.get(track, []):
                line = self.line(key["t"])
                at, rot = self._world(track, line)
                obj.location, obj.rotation_quaternion = to_blender(at, rot)
                obj["in"] = self._frame_names(track).index(self._frame_of(track, key))
                shown = key.get("show", shown)
                obj["show"] = int(shown)
                if hand:
                    obj["fingers"] = shape_of(key["fingers"]) if "fingers" in key else [0.0] * 27
                    obj["shape"], obj["elbow"] = int("fingers" in key), int("elbow" in key)
                    elbow.location = to_blender(line["ctl"][track]["elbow"], (0, 0, 0, 1))[0]
                    elbow.keyframe_insert("location", frame=key["t"] * FPS)
                self._insert(obj, key["t"], hand)
                kept[f"{key['t']:.4f}"] = {"key": key, "was": self._read(obj, elbow, key["t"] * FPS)}
            obj["keys"] = json.dumps(kept)
        # (The meshes and the camera are posed as the moved eye sees them: under the head they stand in the starting view.)
        for name in ("gun_obj", "cam"):
            self.made[name].parent = self.controls["head"]
        for o in self.made["arm_objs"]:
            o.parent = self.controls["head"]
        self.ready = True
        self.sync(0.0)

    def _insert(self, obj, time, hand):
        frame = time * FPS
        obj.keyframe_insert("location", frame=frame)
        obj.keyframe_insert("rotation_quaternion", frame=frame)
        for prop in ("in", "show") + (("fingers", "shape", "elbow") if hand else ()):
            obj.keyframe_insert(f'["{prop}"]', frame=frame)

    def _read(self, obj, elbow, frame):
        """Everything the control's curves say at `frame`."""
        curves = fcurves(obj)

        def value(path, index=0):
            c = curves.get((path, index))
            return c.evaluate(frame) if c else (obj.path_resolve(path)[index] if path in ("location", "rotation_quaternion", '["fingers"]') else obj.path_resolve(path))
        out = {"loc": [value("location", i) for i in range(3)], "quat": [value("rotation_quaternion", i) for i in range(4)], "in": int(round(value('["in"]'))), "show": int(round(value('["show"]')))}
        if elbow is not None:
            ec = fcurves(elbow)
            out.update(fingers=[value('["fingers"]', i) for i in range(27)], shape=int(round(value('["shape"]'))), elbow=int(round(value('["elbow"]'))),
                       elbowAt=[ec[("location", i)].evaluate(frame) if ("location", i) in ec else elbow.location[i] for i in range(3)])
        return out

    def key(self, control, time, pos=None, rot=None, frame=None, fingers=None, elbow=None, show=None):
        """Keys a control at `time` (seconds). `pos` and `rot` are in the view the motion started in, the game's numbers (x right,
        y up, z ahead; a quaternion [x, y, z, w] or Euler degrees): left out, the control stays where its curves have it. `frame`
        is the frame the key is to be written in ("view", "gun", "hold", a part's name, "off", "grip"; "own" for the game's);
        `fingers` a key's "fingers" object; `elbow` the elbow's place in the view; `show` a part's."""
        obj = self.controls[control]
        hand = control.startswith("hand.")
        el = self.controls.get("elbow." + control[5:]) if hand else None
        now = self._read(obj, el, time * FPS)
        # (Left where it is: where the motion has it at that time, which between keys is not where Blender's curve runs.)
        track = {"gun": "gun", "hand.grip": "grip", "hand.off": "off", "head": "head"}.get(control) or "move." + control[5:]
        at, turn = self._world(track, self.line(time)) if pos is None or rot is None else (None, None)
        obj.location, obj.rotation_quaternion = to_blender(pos if pos is not None else at, turn_of(rot) if rot is not None else turn)
        names = obj["frames"].split(",")
        obj["in"] = names.index(frame) if frame else now["in"] or 1
        obj["show"] = int(show) if show is not None else now["show"]
        if hand:
            obj["fingers"] = shape_of(fingers) if fingers is not None else now["fingers"]
            obj["shape"] = 1 if fingers is not None else now["shape"]
            obj["elbow"] = 1 if elbow is not None else now["elbow"]
            el.location = to_blender(elbow, (0, 0, 0, 1))[0] if elbow is not None else now["elbowAt"]
            el.keyframe_insert("location", frame=time * FPS)
        self._insert(obj, time, hand)

    def _frames_at(self, track, name, ctl):
        """Where the frame `name` of `track` stands (origin, axes) with everything as `ctl` has it."""
        rig = ctl["rig"]
        gun = (tuple(ctl["gun"]["at"]), tuple(ctl["gun"]["rot"]))
        if name == "view":
            return (0.0, 0.0, 0.0), (0.0, 0.0, 0.0, 1.0)
        if name == "hold":
            return tuple(rig["gun"]["at"]), None
        if name in ("off", "grip"):
            return tuple(ctl[name]["at"]), tuple(ctl[name]["rot"])
        if track.startswith("move."):  # "gun": the pivot at rest, carried by the part its node hangs under
            p = self.parts.index(track[5:])
            under = rig["under"][p]
            base, axes, start = (gun[0], gun[1], rig["gripIn"]) if under < 0 else (tuple(ctl["parts"][under]["at"]), tuple(ctl["parts"][under]["rot"]), rig["pivots"][under])
            return tuple(b + d for b, d in zip(base, qrot(axes, [a - s for a, s in zip(rig["pivots"][p], start)]))), axes
        if name == "gun":
            return gun
        part = ctl["parts"][self.parts.index(name)]
        return tuple(part["at"]), tuple(part["rot"])

    def _written(self, force=False):
        """The file's tracks as the controls have them now: (tracks, the edited keys as (track, time, world pose))."""
        tracks, edited = {}, []
        for track in ["gun", "grip", "off", "head"] + ["move." + p for p in self.parts]:
            obj = self.controls[self._name(track)]
            hand = track in ("grip", "off")
            el = self.controls["elbow." + track] if hand else None
            kept = json.loads(obj["keys"])
            curve = fcurves(obj).get(("location", 0))
            keys = []
            for frame in sorted({round(p.co[0], 3) for p in curve.keyframe_points}) if curve else []:
                time = round(frame / FPS, 4)
                now = self._read(obj, el, frame)
                old = kept.get(f"{time:.4f}")
                same = old is not None and all(abs(a - b) < 1e-6 for name in now for a, b in zip(*[v if isinstance(v, list) else [v] for v in (now[name], old["was"][name])]))
                if same and not force:
                    keys.append(old["key"])
                    continue
                names = obj["frames"].split(",")
                key = {"t": time}
                if names[now["in"]] != "own":
                    key["_in"] = names[now["in"]]
                    edited.append((track, key, from_blender(now["loc"], now["quat"]), names[now["in"]]))
                    if hand and now["shape"]:
                        key["fingers"] = fingers_of(now["fingers"])
                    if hand and now["elbow"]:
                        key["elbow"] = [round(c, 5) for c in from_blender(now["elbowAt"], (1, 0, 0, 0))[0]]
                if track.startswith("move.") and (old is None or "show" in old["key"]) and (now["show"] == 0 or (old is not None and "show" in old["key"])):
                    key["show"] = bool(now["show"])
                keys.append(key)
            if keys and not kept and track != "gun":
                # (A track the file did not have: it starts and ends on the game's own, as every track does.)
                end = self.written["gun"][-1]["t"]
                keys = ([] if keys[0]["t"] == 0 else [{"t": 0}]) + keys + ([] if keys[-1]["t"] == end else [{"t": end}])
            tracks[track] = keys
        return tracks, edited

    def _json(self, tracks):
        """The motion file's text with those tracks (the rest of the file as it was read)."""
        def one(key):
            key = {("in" if k == "_in" else k): v for k, v in key.items() if not k.startswith("_") or k == "_in"}
            return "{ " + ", ".join(f"{json.dumps(k)}: {json.dumps(v)}" for k, v in key.items()) + " }"

        def track(keys):
            return "[\n    " + ",\n    ".join(one(k) for k in keys) + "\n  ]"
        parts = []
        for name in ("kinds", "gear", "fov", "ref", "parts", "per"):
            if name in self.written:
                parts.append(f"  {json.dumps(name)}: {json.dumps(self.written[name])}")
        for name in ("gun", "grip", "off", "head"):
            if tracks.get(name):
                parts.append(f'  "{name}": {track(tracks[name])}')
        moves = [(p, tracks["move." + p]) for p in self.parts if tracks.get("move." + p)]
        if moves:
            parts.append('  "move": {\n' + ",\n".join(f"    {json.dumps(p)}: " + track(k).replace("\n", "\n  ") for p, k in moves) + "\n  }")
        for name in ("cues", "loop"):
            if name in self.written:
                parts.append(f"  {json.dumps(name)}: {json.dumps(self.written[name])}")
        return "{\n" + ",\n".join(parts) + "\n}\n"

    def _pose_file(self, tracks, times):
        (self.work / "edit.json").write_text(self._json(tracks), encoding="utf-8")
        arms = self.root / "forge-skin/inspect-rigs/arms-pose.json"
        trace.backend("--trace-inspect", self.work / "edit.json", self.gun, self.rig, arms, self.work / "edit.jsonl", "--times", ",".join(f"{t:g}" for t in times), "--base")
        return [json.loads(line) for line in (self.work / "edit.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]

    def solve(self, force=False):
        """The tracks with every edited key written in its frame, and how far the written keys leave any control from where it
        was set (metres, degrees). `force`: every key is written anew from its control, the untouched ones too."""
        tracks, edited = self._written(force)
        default = {"gun": "view", "grip": "view", "off": "view", "head": "view"}
        # (An edited key not yet written stands in as the game's own; each round writes them all from the frames of the last.)
        times = sorted({e[1]["t"] for e in edited})
        worst = (0.0, 0.0)
        for round_ in range(6 if edited else 0):
            lines = {round(l["time"], 4): l for l in self._pose_file({t: [{a: b for a, b in k.items() if a != "_in" or "pos" in k} for k in keys] for t, keys in tracks.items()}, times)}
            worst = (0.0, 0.0)
            for track, key, (at, rot), name in edited:
                ctl = lines[key["t"]]["ctl"]
                if "pos" in key:
                    seen = self._world(track, lines[key["t"]])
                    worst = (max(worst[0], math.dist(seen[0], at)), max(worst[1], angle(seen[1], rot)))
                if track == "head":
                    pos, turn = at, rot
                elif name == "hold":
                    pos, turn = tuple(a - o for a, o in zip(at, ctl["rig"]["gun"]["at"])), qmul(rot, qinv(tuple(ctl["rig"]["gun"]["rot"])))
                else:
                    origin, axes = self._frames_at(track, name, ctl)
                    pos, turn = qrot(qinv(axes), [a - o for a, o in zip(at, origin)]), qmul(qinv(axes), rot)
                key["pos"], key["rot"] = [round(c, 6) for c in pos], [round(c, 6) for c in qunit(turn)]
                if name == default.get(track, "gun"):
                    key.pop("_in", None)
            if worst[0] < 2e-5 and worst[1] < 0.01 and round_ > 0:
                break
        return tracks, worst

    def export(self, path=None, force=False):
        """Writes the motion file from the controls (to `path`, else over the file that was opened). Prints how far the written
        keys leave the controls from where they were set."""
        tracks, worst = self.solve(force)
        target = Path(path) if path else self.path
        target.write_text(self._json(tracks), encoding="utf-8", newline="\n")
        print(f"inspect scene: wrote {target}; the written keys put the controls within {worst[0] * 1000:.3f} mm and {worst[1]:.3f} degrees of where they were set")
        return str(target)

    def line(self, time):
        """The gun and the arms at `time` as the controls have the motion now (asked of the backend)."""
        if not getattr(self, "ready", False):
            return super().line(time)
        return self._pose_file(self.solve()[0], [time])[0]

    def take(self, posed, at, to, hands=("grip", "off"), fingers=True):
        """Keys the hands at `to` (seconds of the motion) where a posed.jsonl of the game's own clip (inspect-vanilla-extract's
        vanilla_posed.py, made for this gun) has them at its time `at`: the wrist, the palm's frame, the elbow and, with
        `fingers`, every finger as near as a key can say it. A starting point to work on, written in the view."""
        import numpy as np
        theirs = min((json.loads(l) for l in Path(posed).read_text(encoding="utf-8").splitlines() if l.strip()), key=lambda l: abs(l["time"] - at))
        ours = super().line(0.0)

        def bone(line, name):
            m = np.array(line["bones"][name]).reshape(4, 4)
            r = m[:3, :3] / np.linalg.norm(m[:3, :3], axis=0)
            w = math.sqrt(max(0.0, 1 + r[0, 0] + r[1, 1] + r[2, 2])) / 2
            q = (r[2, 1] - r[1, 2], r[0, 2] - r[2, 0], r[1, 0] - r[0, 1])
            if w > 1e-4:
                return tuple(m[:3, 3]), qunit((q[0] / (4 * w), q[1] / (4 * w), q[2] / (4 * w), w))
            i = int(np.argmax(np.diag(r)))
            j, k = (i + 1) % 3, (i + 2) % 3
            s = math.sqrt(max(0.0, 1 + r[i, i] - r[j, j] - r[k, k])) * 2
            v = [0.0, 0.0, 0.0, (r[k, j] - r[j, k]) / s]
            v[i], v[j], v[k] = s / 4, (r[j, i] + r[i, j]) / s, (r[k, i] + r[i, k]) / s
            return tuple(m[:3, 3]), qunit(tuple(v))
        shapes = {}
        if fingers:
            local = {}
            for side in ("Right", "Left"):
                for finger in ("Thumb", "Index", "Middle", "Ring", "Pinky"):
                    for joint in (1, 2, 3):
                        name, above = f"{side}{finger}{joint}", f"{side}{finger}{joint - 1}" if joint > 1 else side + "Hand"
                        local[name] = list(qmul(qinv(bone(theirs, above)[1]), bone(theirs, name)[1]))
            (self.work / "fingers.json").write_text(json.dumps({"fingers": local}), encoding="utf-8")
            shapes = json.loads(trace.backend("--inspect-fingers", self.root / "forge-skin/inspect-rigs/arms-pose.json", self.work / "fingers.json"))
        for hand in hands:
            side = "Right" if hand == "grip" else "Left"
            # (A key's hand turn is the palm's; the bone's is turned from it by what our own posed arms show.)
            palm = qmul(qinv(bone(ours, side + "Hand")[1]), tuple(ours["ctl"][hand]["rot"]))
            wrist, turn = bone(theirs, side + "Hand")
            self.key("hand." + hand, to, pos=list(wrist), rot=list(qmul(turn, palm)), frame="view", elbow=list(bone(theirs, side + "LowerArm")[0]),
                     fingers={k: v for k, v in shapes[hand]["fingers"].items() if k != "splay" or any(v)} if fingers else None)
            if fingers and shapes[hand]["outside"] > 2:
                print(f"inspect scene: the {hand} hand's fingers in that clip lie up to {shapes[hand]['outside']:.1f} degrees outside what a key can say")

    def sync(self, time=None):
        """Poses the gun and the arms at `time` (seconds; else the scene's frame) as the controls have the motion now."""
        time = bpy.context.scene.frame_current_final / FPS if time is None else time
        bpy.context.scene.frame_set(int(time * FPS), subframe=time * FPS - int(time * FPS))
        return self.show(time)

    def report(self, time=None):
        tracks = self.solve()[0]
        lines = self._pose_file(tracks, [time] if time is not None else sorted({k["t"] for keys in tracks.values() for k in keys}))
        text = "\n".join(trace.readings([c for l in lines for c in self.made["contacts"](l)], [{"time": l["time"], **l.get("wrist", {})} for l in lines], self.own))
        print(text)
        return text


def edit(motion, gear=None, work=None):
    return Edit(motion, gear, work)


def compare(a, b):
    """Key by key, how far two motion files lie apart: the worst pos (metres), rot (degrees) and finger number, and what one
    has that the other has not."""
    a, b = (json.loads(Path(p).read_text(encoding="utf-8")) for p in (a, b))
    worst, notes = [0.0, 0.0, 0.0], []
    ta, tb = Edit._tracks(a), Edit._tracks(b)
    for track in sorted(set(ta) | set(tb)):
        ka, kb = ta.get(track, []), tb.get(track, [])
        if [round(k["t"], 4) for k in ka] != [round(k["t"], 4) for k in kb]:
            notes.append(f"{track}: the key times differ")
            continue
        for x, y in zip(ka, kb):
            if (x.get("in"), "pos" in x or "rot" in x, "fingers" in x, "elbow" in x, x.get("show")) != (y.get("in"), "pos" in y or "rot" in y, "fingers" in y, "elbow" in y, y.get("show")):
                notes.append(f"{track} at {x['t']}: not the same kind of key")
                continue
            worst[0] = max(worst[0], math.dist(x.get("pos", [0, 0, 0]), y.get("pos", [0, 0, 0])), math.dist(x.get("elbow", [0, 0, 0]), y.get("elbow", [0, 0, 0])))
            worst[1] = max(worst[1], angle(turn_of(x.get("rot")), turn_of(y.get("rot"))))
            if "fingers" in x:
                worst[2] = max(worst[2], max(abs(p - q) for p, q in zip(shape_of(x["fingers"]), shape_of(y["fingers"]))))
    rest = [n for n in ("kinds", "gear", "fov", "ref", "parts", "per", "cues", "loop") if a.get(n) != b.get(n)]
    print(f"inspect scene: worst pos {worst[0] * 1000:.4f} mm, rot {worst[1]:.4f} degrees, finger {worst[2]:.5f}" + "".join("\n  " + n for n in notes) + (f"\n  differ: {', '.join(rest)}" if rest else ""))
    return worst, notes + rest

def open(motion, gear=None, times=None, work=None):
    return Scene(motion, gear, times, work)


if __name__ == "__main__":
    # blender -b --factory-startup --python inspect_scene.py -- <motion> <gear> [<seconds>,...]: the report and a picture per time.
    args = sys.argv[sys.argv.index("--") + 1:]
    s = open(args[0], int(args[1]), [float(t) for t in args[2].split(",")] if len(args) > 2 else None)
    s.report()
    for l in s.lines:
        print(s.shot(l["time"]))
