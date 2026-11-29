"""Game screenshots for several fixers through one running session, one request at a time (tools/GUIDE.md section 2.5).

    python shot_queue.py --session <session.forge> [--queue DIR]

Holds the session (inspect_game.py's lock join) and watches DIR (default artifacts/work/shotq of this checkout). A request is
<id>.json: {"pack": "<abs path of an inspect-dev.forgeskin>", "gear": 39, "motion": "heavy-round-39", "times": [3.1, 3.42],
"crop": false, "out": "<abs folder>"}. Lanes (the id's prefix before its first "-") take turns, each lane's requests in the
order they arrived, never two at once (an ordinary request is for a few frames; a batch goes through a lease): the pack is hot-loaded
(inspect_game.py reload) as skins/inspect-dev.forgeskin whatever its own file name (two packs side by side share motion ids), the
game is checked to play that pack's clip (Keys must give the clip's length and key times, and the log no id collision), the gear
is put in the hands, the view turned south (the north wall's config signs stay out of the picture) and the shots taken
(inspect_game.py shot: <out>/t<seconds>.png; with crop also <out>/c<seconds>.jpg, the hands-and-gun part). Then <id>.done, or
<id>.failed with the reason (also printed once).

A request {"lease": <seconds>} instead holds the game for one fixer tuning key poses (see lease(): steps go into
lease-<id>/, each reloads only a changed pack and leaves the motion frozen at its last time); the queue waits until it ends.
"""
import argparse
import json
import re
import sys
import time
import zipfile
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_game as ig  # noqa: E402

CROP = (0, 300, 2900, 2160)   # (on a 3840 x 2160 shot: the hands and the gun, the HUD's right column left out)


def crop(shot, out, box=CROP):
    """The shot's hands-and-gun part to `out`, the box scaled to the shot's own size (the display may fall back to a lower mode)."""
    from PIL import Image
    im = Image.open(shot).convert("RGB")
    k = im.width / 3840
    im.crop(tuple(round(v * k) for v in box)).save(out, quality=90)


def plays_clip(session, motion, clip, call=None, settle=0.5):
    """None when the game plays `clip` as `motion` (its length and every track's key times), else why not. `call(method, *args)`
    reaches the plugin (default: one drive_cli call each)."""
    call = call or (lambda method, *args: ig.call(session, method, *args))
    call("Hold", motion, 0.0)
    time.sleep(settle)
    keys = str(call("Keys"))
    call("Release")
    if not keys.startswith(f"inspect keys: {motion} "):
        return f"the game does not play {motion}: {keys[:200]}"
    end = max(k["t"] for track in ("gun", "grip", "off") for k in clip.get(track, [])) if any(clip.get(t) for t in ("gun", "grip", "off")) else None
    secs = re.search(r" seconds (\S+) ", keys)
    if end is not None and (not secs or abs(float(secs.group(1)) - end) > 0.0015):
        return f"the game plays another {motion} (its length is not {end:.3f} s): {keys[:200]}"
    got = re.search(r" gun (.*) grip (.*) off (.*)$", keys)
    if not got:
        return f"Keys has no track times: {keys[:200]}"
    for track, played in zip(("gun", "grip", "off"), got.groups()):
        want = [k["t"] for k in clip.get(track, [])]
        played = [float(x) for x in played.split()]
        if len(played) != len(want):
            return f"the game plays another {motion} (its {track} track has {len(played)} keys, the pack's {len(want)})"
        bad = next((i for i, (p, w) in enumerate(zip(played, want)) if abs(p - w) > 0.0015), None)
        if bad is not None:
            return f"the game plays another {motion} (its {track} key {bad} is at {played[bad]:.3f} s, the pack's at {want[bad]:.4f} s)"
    return None


INSTALLED = "inspect-dev.forgeskin"   # (every request's pack goes in under this one name: two packs side by side share motion ids)


def clear_strays(session, queue):
    """Delete from skins/ the packs this queue once put there under their own file names (the pack names of its requests other than
    INSTALLED); nothing else there is touched."""
    skins = Path(ig.drive_session.document(session)["bepinexRoot"]) / "ForgeSkin/skins"
    names = set()
    for f in queue.glob("*.json"):
        try:
            names.add(Path(json.loads(f.read_text(encoding="utf-8"))["pack"]).name)
        except (ValueError, KeyError, OSError):
            pass
    for name in sorted(names - {INSTALLED}):
        if (skins / name).exists():
            (skins / name).unlink()
            print(f"removed {skins / name} (put there by this queue under its own name)", flush=True)


def collisions(session, start):
    """The log's motion-id collisions since byte `start` (skin-inspect-failed '... is not played: that id is ...')."""
    log = ig.log_file(session)
    with log.open("rb") as f:
        f.seek(start)
        text = f.read().decode("utf-8", "replace")
    return [line for line in text.splitlines() if "skin-inspect-failed" in line and "that id is" in line]


def run(session, req, queue, crop_box=CROP):
    pack, motion, out = Path(req["pack"]), req["motion"], Path(req["out"])
    with zipfile.ZipFile(pack) as z:
        clip = json.loads(z.read(f"inspect/{motion}.json"))
    clear_strays(session, queue)
    log = ig.log_file(session)
    start = log.stat().st_size if log.exists() else 0
    ig.cmd_reload(SimpleNamespace(session=session, pack=str(pack), as_name=INSTALLED, motion=None, wait=3))
    slot, name = ig.take_gear(session, int(req["gear"]))   # (first: Hold plays the held gear's motion, not another gear's)
    if slot is None:
        raise RuntimeError(f"gear {req['gear']}: {name}")
    time.sleep(1.5)
    why = "not checked"
    for _ in range(10):   # (the reload is the plugin's own file watch: give it up to 20 s more to play the pack's clip)
        if not (why := plays_clip(session, motion, clip)):
            break
        time.sleep(2.0)
    if why:
        raise RuntimeError(why)
    if clash := collisions(session, start):
        raise RuntimeError(f"motion ids collide after the reload: {clash[0]}")
    ig.drive(session, "look", "0.95", "1.6", "-60", check=False)
    time.sleep(0.3)
    times = ",".join(f"{float(t):g}" for t in req["times"])
    ig.cmd_shot(SimpleNamespace(session=session, motion=motion, times=times, out=str(out), settle=0.6))
    if req.get("crop"):
        for t in req["times"]:
            shot = out / f"t{float(t):07.3f}.png"
            if shot.exists():
                crop(shot, out / f"c{float(t):07.3f}.jpg", crop_box)


LEASE_MAX, LEASE_IDLE = 600, 120   # (a lease holds the game at most 10 min, and gives it back after 2 min with no step)


class Live:
    """One drive client for a lease step: its calls and screenshots go through it, not through a drive_cli process each."""

    def __init__(self, session, work):
        work = ig.drive_session.output_root(work)
        work.mkdir(parents=True, exist_ok=True)
        self.client, _ = ig.drive_session.from_session(session, work)

    def call(self, method, *args, target=ig.INSPECT):
        self.client.deadline = time.monotonic() + 30
        return self.client.call(target, method, list(args))

    def shot(self, target):
        """The game's own screenshot (as drive_cli screenshot) moved to `target`."""
        tmp = target.with_suffix(".part.png")
        tmp.unlink(missing_ok=True)
        self.call("Capture", str(tmp), target="static:ForgeDevelopment.Native.Screenshot")
        last = -1
        for _ in range(100):
            time.sleep(0.1)
            size = tmp.stat().st_size if tmp.exists() else 0
            if size and size == last:
                tmp.replace(target)
                return
            last = size
        raise RuntimeError(f"the game wrote no screenshot {tmp}")

    def close(self):
        self.client.close()


def lease(session, req_file, req, queue):
    """A tuning lease (tools/GUIDE.md section 2.0): one fixer holds the game for up to `lease` seconds (at most LEASE_MAX) and sends
    steps into <queue>/lease-<id>/ as <n>.json: {"pack": optional, "motion", "gear": optional, "times", "out", "crop": optional}.
    A step reloads the pack only when its bytes changed since the last step's, takes the gear only when it changed, and leaves the
    motion frozen at its last time; <n>.done (the seconds each part took) or <n>.failed. An `end` file there, the lease's time or
    LEASE_IDLE seconds without a step give the game back to the queue."""
    folder = queue / f"lease-{req_file.stem}"
    folder.mkdir(exist_ok=True)
    until = time.monotonic() + min(float(req["lease"]), LEASE_MAX)
    last_step, loaded, gear = time.monotonic(), None, None
    clear_strays(session, queue)
    ig.drive(session, "look", "0.95", "1.6", "-60", check=False)   # (as run: the view turned south)
    req_file.with_suffix(".leased").write_text(str(folder), encoding="utf-8")
    print(f"{req_file.stem}: leased, steps in {folder}", flush=True)
    try:
        while time.monotonic() < until and time.monotonic() - last_step < LEASE_IDLE and not (folder / "end").exists():
            steps = sorted((p for p in folder.glob("*.json") if not p.with_suffix(".done").exists() and not p.with_suffix(".failed").exists()),
                           key=lambda p: p.stat().st_mtime)
            if not steps:
                time.sleep(0.2)
                continue
            step, last_step = steps[0], time.monotonic()
            took = {}
            try:
                s = json.loads(step.read_text(encoding="utf-8"))
                motion, out = s["motion"], Path(s["out"])
                out.mkdir(parents=True, exist_ok=True)
                t0 = time.monotonic()
                if s.get("gear") is not None and int(s["gear"]) != gear:
                    slot, name = ig.take_gear(session, int(s["gear"]))
                    if slot is None:
                        raise RuntimeError(f"gear {s['gear']}: {name}")
                    gear = int(s["gear"])
                    time.sleep(1.0)
                took["gear"] = round(time.monotonic() - t0, 2)
                live = Live(session, ig.CHECKOUT / "artifacts/work/drivesession/shotq-lease")
                try:
                    t0 = time.monotonic()
                    if s.get("pack") and (data := Path(s["pack"]).read_bytes()) != loaded:
                        with zipfile.ZipFile(s["pack"]) as z:
                            clip = json.loads(z.read(f"inspect/{motion}.json"))
                        log = ig.log_file(session)
                        start = log.stat().st_size if log.exists() else 0
                        skins = Path(ig.drive_session.document(session)["bepinexRoot"]) / "ForgeSkin/skins"
                        staged = skins / (INSTALLED + ".part")
                        staged.write_bytes(data)
                        ig.game_process.replace_file(staged, skins / INSTALLED)
                        live.call("Release")
                        why = "not checked"
                        for _ in range(80):   # (the plugin's own file watch: polled every 0.25 s for up to 20 s)
                            if not (why := plays_clip(session, motion, clip, live.call, settle=0.05)):
                                break
                            time.sleep(0.25)
                        if why:
                            raise RuntimeError(why)
                        if clash := collisions(session, start):
                            raise RuntimeError(f"motion ids collide after the reload: {clash[0]}")
                        loaded = data
                    took["reload"] = round(time.monotonic() - t0, 2)
                    t0 = time.monotonic()
                    for t in s["times"]:
                        said = str(live.call("Hold", motion, float(t)))
                        if said.startswith("refused"):
                            raise RuntimeError(said)
                        time.sleep(float(s.get("settle", 0.35)) + (0.5 if "starting" in said else 0.0))   # (a start sets the motion up first)
                        shot = out / f"t{float(t):07.3f}.png"
                        live.shot(shot)
                        if s.get("crop"):
                            crop(shot, out / f"c{float(t):07.3f}.jpg")
                    took["shots"] = round(time.monotonic() - t0, 2)
                finally:
                    live.close()
                step.with_suffix(".done").write_text(json.dumps({"out": str(out), "seconds": took}), encoding="utf-8")
                print(f"{req_file.stem}/{step.stem}: done {took}", flush=True)
            except (Exception, SystemExit) as e:
                step.with_suffix(".failed").write_text(f"{type(e).__name__}: {e}", encoding="utf-8")
                print(f"{req_file.stem}/{step.stem}: failed: {type(e).__name__}: {e}", flush=True)
    finally:
        try:
            ig.call(session, "Release")
        except (Exception, SystemExit):
            pass
    print(f"{req_file.stem}: lease ended", flush=True)


def client(argv):
    """The fixer's side of a lease (tools/GUIDE.md section 2.0), each waiting for its answer:
        shot_queue.py lease <id> [--seconds 600]           ask for the game; returns once it is held (prints the step folder)
        shot_queue.py step <id> --motion M --times T,... --out DIR [--pack P] [--gear G] [--crop]   one step; prints its timings
        shot_queue.py end <id>                             give the game back"""
    ap = argparse.ArgumentParser()
    ap.add_argument("verb", choices=["lease", "step", "end"])
    ap.add_argument("id")
    ap.add_argument("--queue", type=Path, default=ig.CHECKOUT / "artifacts/work/shotq")
    ap.add_argument("--seconds", type=float, default=LEASE_MAX)
    ap.add_argument("--motion"), ap.add_argument("--times"), ap.add_argument("--out"), ap.add_argument("--pack"), ap.add_argument("--gear", type=int)
    ap.add_argument("--crop", action="store_true")
    a = ap.parse_args(argv)
    folder = a.queue / f"lease-{a.id}"
    if a.verb == "lease":
        req = a.queue / f"{a.id}.json"
        req.write_text(json.dumps({"lease": a.seconds}), encoding="utf-8")
        while not req.with_suffix(".leased").exists():
            if req.with_suffix(".failed").exists():
                sys.exit(req.with_suffix(".failed").read_text(encoding="utf-8"))
            time.sleep(0.5)
        print(f"leased: {folder}")
    elif a.verb == "end":
        (folder / "end").write_text("", encoding="utf-8")
        print("lease ended")
    else:
        n = 1 + max((int(p.stem) for p in folder.glob("*.json") if p.stem.isdigit()), default=0)
        step = folder / f"{n}.json"
        body = {"motion": a.motion, "times": [float(x) for x in a.times.split(",")], "out": str(Path(a.out).resolve()), "crop": a.crop}
        if a.pack:
            body["pack"] = str(Path(a.pack).resolve())
        if a.gear is not None:
            body["gear"] = a.gear
        step.write_text(json.dumps(body), encoding="utf-8")
        t0 = time.monotonic()
        while not (step.with_suffix(".done").exists() or step.with_suffix(".failed").exists()):
            if (a.queue / f"{a.id}.done").exists():
                sys.exit("the lease has ended (its time, LEASE_IDLE without a step, or end): ask for a new one")
            time.sleep(0.1)
        if step.with_suffix(".failed").exists():
            sys.exit(step.with_suffix(".failed").read_text(encoding="utf-8"))
        print(f"{step.with_suffix('.done').read_text(encoding='utf-8')} round trip {time.monotonic() - t0:.1f} s")


def main():
    if len(sys.argv) > 1 and sys.argv[1] in ("lease", "step", "end"):
        return client(sys.argv[1:])
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--session", required=True, type=Path)
    ap.add_argument("--queue", type=Path, default=ig.CHECKOUT / "artifacts/work/shotq")
    a = ap.parse_args()
    a.queue.mkdir(parents=True, exist_ok=True)
    ig.join_lock()
    print(f"shot queue on {a.queue}, session {a.session}", flush=True)
    last_lane = ""
    while True:
        waiting = sorted((p for p in a.queue.glob("*.json")
                          if not p.with_suffix(".done").exists() and not p.with_suffix(".failed").exists()),
                         key=lambda p: p.stat().st_mtime)
        if not waiting:
            time.sleep(1.0)
            continue
        # Lanes take turns (the request id's prefix before its first "-"; a lease is one turn); within a lane, arrival order.
        lanes = sorted({p.stem.split("-")[0] for p in waiting})
        lane = next((x for x in lanes if x > last_lane), lanes[0])
        req_file = next(p for p in waiting if p.stem.split("-")[0] == lane)
        last_lane = lane
        try:
            req = json.loads(req_file.read_text(encoding="utf-8"))
            if "lease" in req:
                lease(a.session, req_file, req, a.queue)
                req_file.with_suffix(".done").write_text(str(a.queue / f"lease-{req_file.stem}"), encoding="utf-8")
                continue
            print(f"{req_file.stem}: {req['motion']} on gear {req['gear']} at {req['times']}", flush=True)
            try:
                run(a.session, req, a.queue)
            except SystemExit as e:   # (the session recorder asks for a second try while it rolls to a new session)
                if "run the command again" not in str(e):
                    raise
                print(f"{req_file.stem}: the session asked for a second try: {e}", flush=True)
                time.sleep(3.0)
                run(a.session, req, a.queue)
            req_file.with_suffix(".done").write_text(str(Path(req["out"])), encoding="utf-8")
            print(f"{req_file.stem}: done -> {req['out']}", flush=True)
        except (Exception, SystemExit) as e:   # (inspect_game's steps end with SystemExit on a refusal)
            why = f"{type(e).__name__}: {e}"
            req_file.with_suffix(".failed").write_text(why, encoding="utf-8")
            print(f"{req_file.stem}: failed: {why}", flush=True)
            try:
                ig.call(a.session, "Release")
            except (Exception, SystemExit):
                pass


if __name__ == "__main__":
    main()
