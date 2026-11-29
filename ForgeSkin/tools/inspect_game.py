"""In-game steps of authoring an inspect motion, on a running development session (tools/README.md "In game", tools/GUIDE.md).

The session is one run-drive-session.py start (Mods/ForgeDevelopment/tools): it holds the machine's game lock while the game runs.
These commands work inside that lock: they read its token from the lock file (the default artifacts/work/game-lock.txt of the main
checkout, or FORGE_GAME_LOCK) and go on only while the process that took it still runs. Join only the lock of a session you started.

    python inspect_game.py pack --source <pack.forgeskin> --clips <clip.json | folder> ... --out <pack.forgeskin>
        A pack: the source pack with each clip replacing (or adding) its inspect/<name>.json. Offline; no lock needed.
    python inspect_game.py reload --session <session.forge> --pack <pack.forgeskin> [--motion M]
        Writes the pack into the profile's ForgeSkin/skins under the lock, waits for the plugin's hot reload, prints every
        skin-inspect log line the reload wrote and, with --motion, the key times the game now plays (Keys).
    python inspect_game.py shot --session S --motion M --times 1.2,2.5 --out <folder>
        Holds the motion at each time and saves the game's screenshot as <folder>/t<seconds>.png (inspect_trace.py --shots reads them).
    python inspect_game.py rec --session S --motion M --out <folder> [--seconds 10] [--keep-shots]
        A DevRecord take of the motion (frames.jsonl; the screenshots are deleted unless kept), then the wrists per row.
    python inspect_game.py play --session S M1 M2 ... [--repeat 1] [--gap 1.0]
        Plays the motions one after another to their ends (each motion's length is asked of the game) for someone to watch.
    python inspect_game.py tour --session S [--only G ...] [--motions M ...] [--melee-gear G ...] [--all-melee] [--from G|M]
                                [--gap 1.5] [--pause] [--repeat 1] [--list]
        Every gun, one after another, and one melee weapon of each melee kind (knife, hammer, spear, bat: the lowest gear id of the
        kind, or the ones --melee-gear names; --all-melee plays every one), then the tools: puts it in the hands (the gear the game
        offers for its slot, equipped and wielded through ForgeDevelopment's WeaponFireProbe), plays each of its motions to the end,
        checks in the log that the game played that motion on that gear, and at the end puts the slots back as they were.
        --motions M ...: only these motions (clip names such as rifle-look-5); the tour finds their weapons and plays only them,
        melee ones included. --list prints what would be played and exits (no session, no game).
    python inspect_game.py hold|release|keys|log --session S [--motion M --time T] [--tail 80]

Names of clips are pack entry names without ".json". Each list option takes words separated by spaces (no quoting needed).
"""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile

TOOLS = Path(__file__).resolve().parent
CHECKOUT = TOOLS.parents[2]
DEV_TOOLS = CHECKOUT / "Mods/ForgeDevelopment/tools"
sys.path.insert(0, str(DEV_TOOLS))
import drive_session  # noqa: E402  (also puts Tools/Game on the path)
import game_process  # noqa: E402

INSPECT = "static:ForgeSkin.Plugin.Inspect"


def fail(text):
    sys.exit("inspect game: " + text)


def join_lock():
    """The game lock's token, taken from the lock file, while the process that holds it runs (the session's own driver)."""
    path = game_process.game_lock_path()
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        fail(f"no game lock at {path}: start the session first (run-drive-session.py start holds the lock)")
    pid, token = re.search(r"pid=(\d+)", text), re.search(r"token=(\w+)", text)
    if not pid or not token:
        fail(f"the game lock {path} names no pid and token: {text!r}")
    alive = subprocess.run(["tasklist", "/FI", f"PID eq {pid.group(1)}", "/NH"], capture_output=True, text=True).stdout if os.name == "nt" else ""
    if os.name == "nt" and pid.group(1) not in alive:
        fail(f"the game lock's process {pid.group(1)} is not running: {text}")
    os.environ["FORGE_GAME_LOCK_TOKEN"] = token.group(1)


def drive(session, *args, check=True):
    """One drive_cli.py call on the session; returns its last JSON line."""
    done = subprocess.run([sys.executable, "-B", str(DEV_TOOLS / "drive_cli.py"), "--session", str(session), *map(str, args)],
                          capture_output=True, text=True, encoding="utf-8", errors="replace")
    lines = [line for line in done.stdout.splitlines() if line.strip().startswith("{")]
    if done.returncode != 0 and check:
        fail(f"drive_cli {' '.join(map(str, args))}: {(done.stderr.strip() or done.stdout.strip())[-1500:]}")
    return json.loads(lines[-1]) if lines else {}


def call(session, method, *args, target=INSPECT):
    """A static entry of ForgeSkin.Plugin.Inspect (or `target`); its arguments are JSON values (a motion name is sent as a JSON string)."""
    return drive(session, "call", target, method, *[json.dumps(a) for a in args]).get("result")


def log_file(session):
    return Path(drive_session.document(session)["bepinexRoot"]) / "LogOutput.log"


def cmd_pack(a):
    out = Path(a.out).resolve()
    clips = {}
    for name in a.clips:
        p = Path(name)
        for f in (sorted(p.glob("*.json")) if p.is_dir() else [p]):
            clips["inspect/" + f.name] = f
    if not clips:
        fail("no clip given")
    replaced, kept = [], 0
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        built = Path(tmp) / out.name
        with zipfile.ZipFile(a.source) as src, zipfile.ZipFile(built, "w", zipfile.ZIP_DEFLATED) as dst:
            for item in src.infolist():
                if item.filename in clips:
                    dst.writestr(item.filename, clips.pop(item.filename).read_bytes())
                    replaced.append(item.filename)
                else:
                    dst.writestr(item, src.read(item.filename))
                    kept += 1
            for entry, f in clips.items():
                dst.writestr(entry, f.read_bytes())
        shutil.move(built, out)
    print(f"{out}: replaced {replaced}, added {sorted(clips)}, kept {kept} other entries")


def cmd_reload(a):
    join_lock()
    pack = Path(a.pack).resolve()
    skins = Path(drive_session.document(a.session)["bepinexRoot"]) / "ForgeSkin/skins"
    log = log_file(a.session)
    start = log.stat().st_size if log.exists() else 0
    name = getattr(a, "as_name", None) or pack.name   # (the file name it takes in skins/)
    staged = skins / (name + ".part")
    shutil.copyfile(pack, staged)
    game_process.replace_file(staged, skins / name)  # (refused outside the game lock)
    # A Hold of the same motion keeps the clip it started with: let go so the reloaded clip is the one played next.
    call(a.session, "Release")
    deadline, text = time.monotonic() + a.wait, ""
    while time.monotonic() < deadline:
        time.sleep(0.5)
        with log.open("rb") as f:
            f.seek(start)
            text = f.read().decode("utf-8", "replace")
        if "reloading skins" in text:
            time.sleep(1.5)  # the scan reads the packs after that line
            with log.open("rb") as f:
                f.seek(start)
                text = f.read().decode("utf-8", "replace")
            break
    else:
        # (That line is info level and the profile may not log it: whether the game plays the new clip is read with Keys.)
        print(f"no 'reloading skins' in the log within {a.wait:g} s (info lines may be off); check the clip with Keys")
    said = [line for line in text.splitlines() if "skin-inspect" in line or "inspect:" in line]
    print(f"{pack.name} -> {skins / name}; the reload logged {len(said)} inspect line(s)" + "".join("\n  " + s for s in said))
    if any("skin-inspect-failed" in s for s in said):
        print("A motion that failed to load is not played: the one loaded before it keeps playing. Fix it and reload.")
    if a.motion:
        call(a.session, "Hold", a.motion, 0.0)
        time.sleep(0.5)
        print(call(a.session, "Keys"))
        call(a.session, "Release")


def cmd_shot(a):
    join_lock()
    out = Path(a.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    call(a.session, "Release")
    time.sleep(0.8)
    for t in [float(x) for x in a.times.split(",")]:
        said = call(a.session, "Hold", a.motion, t)
        if str(said).startswith("refused"):
            fail(str(said))
        time.sleep(a.settle)
        shot = drive(a.session, "screenshot").get("screenshot")
        if not shot:
            print(f"t={t:g}: no screenshot")
            continue
        target = out / f"t{t:07.3f}.png"
        if target.exists():
            print(f"t={t:g}: {target.name} is replaced (use another --out to keep both)")
        shutil.move(shot, target)
        print(target)
    call(a.session, "Release")


def cmd_rec(a):
    join_lock()
    out = Path(a.out).resolve()
    if out.exists() and any(out.iterdir()):
        fail(f"{out} is not empty: a take writes into an empty folder")
    out.mkdir(parents=True, exist_ok=True)
    call(a.session, "Release")
    time.sleep(0.8)
    print(call(a.session, "DevRecord", a.motion, str(out)))
    time.sleep(a.seconds + 2)
    if not a.keep_shots:
        for png in out.glob("*.png"):
            png.unlink()
    frames = out / "frames.jsonl"
    if not frames.exists():
        fail(f"the take wrote no {frames}")
    import inspect_motion
    print("\n".join(inspect_motion.ergonomics(inspect_motion.load_rows(frames))))


def seconds_of(session, motion):
    call(session, "Hold", motion, 0.0)
    time.sleep(0.4)
    keys = str(call(session, "Keys"))
    call(session, "Release")
    found = re.search(r"seconds ([\d.]+)", keys)
    if not found:
        fail(f"the game does not play {motion}: {keys}")
    return float(found.group(1))


def cmd_play(a):
    join_lock()
    lengths = {m: seconds_of(a.session, m) for m in a.motions}
    for _ in range(a.repeat):
        for m in a.motions:
            print(f"{m} ({lengths[m]:.1f} s): {call(a.session, 'DevPlay', m)}", flush=True)
            time.sleep(lengths[m] + a.gap)


PROBE = "static:ForgeDevelopment.Native.WeaponFireProbe"
CORE = TOOLS.parent / "Core"


def probe(session, method, *args):
    return str(call(session, method, *args, target=PROBE))


def fields(text):
    """`a=1; b=two` -> {"a": "1", "b": "two"}."""
    return dict(part.split("=", 1) for part in (p.strip() for p in text.split(";")) if "=" in part)


def tour_weapons():
    """[(gear, kind, [motion, ...])] in the inspect table's kind order, every gear a clip names; and the clips that name no gear."""
    kinds = json.loads((CORE / "inspect-table.json").read_text(encoding="utf-8"))["kinds"]
    motions, loose = {}, []
    for f in sorted((CORE / "inspect").glob("*.json")):
        gears = json.loads(f.read_text(encoding="utf-8")).get("gear")
        if not gears:
            loose.append(f.stem)
        for g in gears or []:
            motions.setdefault(int(g), []).append(f.stem)
    order = [(g, kind) for kind, gs in kinds.items() for g in gs]
    order += [(g, "item") for g in sorted(motions) if g not in {g for g, _ in order}]
    return [(g, kind, motions[g]) for g, kind in order if g in motions], loose


MELEE = ("knife", "hammer", "spear", "bat")


def tour_plan(a):
    """The tour as [(gear, kind, [motion, ...])] after --motions, the one-melee-weapon-per-kind rule and --only; and the clips that name no gear."""
    weapons, loose = tour_weapons()
    if a.melee_gear:
        melee = {g for g, k, _ in weapons if k in MELEE}
        if bad := sorted({int(g) for g in a.melee_gear} - melee):
            fail(f"--melee-gear {bad}: not a melee weapon with inspect clips")
    if a.motions:
        known = {m for _, _, ms in weapons for m in ms}
        if unknown := [m for m in a.motions if m not in known]:
            fail(f"no inspect clip named {unknown} names a weapon")
        weapons = [(g, k, [m for m in ms if m in a.motions]) for g, k, ms in weapons]
        weapons = [w for w in weapons if w[2]]
    elif not a.all_melee:
        pick = {int(g) for g in a.melee_gear or []}
        kinds_picked = {k for g, k, _ in weapons if g in pick}
        lowest = {k: min(g for g, kk, _ in weapons if kk == k) for k in MELEE if any(kk == k for _, kk, _ in weapons)}
        weapons = [w for w in weapons if w[1] not in MELEE or w[0] in pick or (w[1] not in kinds_picked and w[0] == lowest[w[1]])]
    if a.only:
        wanted = {int(g) for g in a.only}
        unknown = wanted - {g for g, _, _ in weapons}
        if unknown:
            fail(f"gear {sorted(unknown)} is not in this tour (no inspect clip names it, or it is a melee weapon the one-per-kind rule left out: name it with --melee-gear)")
        weapons = [w for w in weapons if w[0] in wanted]
    return weapons, loose


def zh_names():
    naming = json.loads((TOOLS.parent / "Backend/naming.json").read_text(encoding="utf-8"))["weapons"]
    return {name: v.get("nameZh") for name, v in naming.items()}


def poll(what, seconds, step=0.5):
    """`what()` until it answers something true, or None after `seconds`."""
    deadline = time.monotonic() + seconds
    while True:
        got = what()
        if got or time.monotonic() >= deadline:
            return got
        time.sleep(step)


def take_gear(session, gear):
    """Equips and wields offline gear `gear`; (slot, public name) or (None, why it cannot)."""
    said = poll(lambda: (lambda r: r if "status=Loading" not in r else None)(probe(session, "EquipOffered", str(gear))), 20, 1.0)
    if not said:
        return None, "its gear assets were still loading after 20 s"
    got = fields(said)
    if got.get("slot") == "none" or got.get("status") != "Ready":
        return None, said
    slot = got["slot"]
    if not poll(lambda: fields(probe(session, "Loadout")).get(slot) == str(gear), 10):
        return None, f"equipped ({said}) but the {slot} slot does not hold it after 10 s: {probe(session, 'Loadout')}"
    probe(session, "Wield", slot)
    if not poll(lambda: fields(probe(session, "WieldTaken", slot)).get("taken") == "true", 10):
        return None, "the game did not take the wield: " + probe(session, "WieldTaken", slot)
    return slot, got.get("name", "")


def play_checked(session, log, motion, gear):
    """DevPlay `motion` once it can start; (seconds, None) or (None, why it did not play). The start line in the log must name `gear`."""
    for _ in range(6):   # (a press waits only half a second for free hands: the wield's own animation can still be on)
        start = log.stat().st_size if log.exists() else 0
        said = str(call(session, "DevPlay", motion))
        if said.startswith("refused"):
            return None, said
        keys = poll(lambda: (lambda k: k if k.startswith(f"inspect keys: {motion} ") else None)(str(call(session, "Keys"))), 1.5, 0.25)
        if keys:
            with log.open("rb") as f:
                f.seek(start)
                text = f.read().decode("utf-8", "replace")
            line = next((s for s in text.splitlines() if re.search(rf"\binspect .*\(gear \d+, [^)]*\): {re.escape(motion)},", s)), None)
            if line is None:
                print(f"    log: no start line for {motion} after this DevPlay (log {log})")
            elif f"(gear {gear}," not in line:
                return None, "the game played it on another gear: " + line.strip()
            return float(re.search(r"seconds ([\d.]+)", keys).group(1)), None
        last = str(call(session, "Keys"))
        if "cannot play on" in last:
            return None, last
        time.sleep(1.0)
    return None, "it never started: " + last


def cmd_tour(a):
    weapons, loose = tour_plan(a)
    for name in loose:
        print(f"跳过 {name}：这个动作不属于哪把武器（表里没登记的物品默认播它），巡检只按武器播")
    first = 0
    if a.start:
        at = next(((i, w[2].index(a.start)) for i, w in enumerate(weapons) if a.start in w[2]), None) \
            or next(((i, 0) for i, w in enumerate(weapons) if a.start.isdigit() and w[0] == int(a.start)), None)
        if at is None:
            fail(f"--from {a.start}: no weapon or motion of that name in this tour")
        weapons, first = weapons[at[0]:], at[1]
    if a.list:
        for n, (gear, kind, motions) in enumerate(weapons, 1):
            print(f"{n}/{len(weapons)} gear {gear} ({kind}): " + ", ".join(motions[first if n == 1 else 0:]))
        print(f"{len(weapons)} weapons, {sum(len(m) for _, _, m in weapons) - first} motions")
        return
    join_lock()
    # (The start line of a motion is written to the author log, forgeskin.log, which Development turns on as it does DevPlay.)
    zh, log = zh_names(), Path(drive_session.document(a.session)["bepinexRoot"]) / "ForgeSkin/forgeskin.log"
    before = fields(probe(a.session, "Loadout"))
    print("开始时的装备：" + "; ".join(f"{k}={v}" for k, v in before.items()))
    skipped, total = [], len(weapons)
    try:
        for n, (gear, kind, motions) in enumerate(weapons, 1):
            call(a.session, "Release")
            slot, name = take_gear(a.session, gear)
            if slot is None:
                skipped.append(f"gear {gear}（{kind}）：{name}")
                print(f"跳过 第 {n}/{total} 把：gear {gear}（{kind}）拿不到：{name}", flush=True)
                continue
            title = f"{zh.get(name) or name}（{gear}）"
            print(f"第 {n}/{total} 把：{title}，{name}，{slot}，{len(motions)} 个动作", flush=True)
            time.sleep(a.settle)
            for i, motion in enumerate(motions[first:], first + 1):
                for r in range(a.repeat):
                    again = f"（第 {r + 1}/{a.repeat} 遍）" if a.repeat > 1 else ""
                    print(f"第 {n}/{total} 把：{title} — {motion} {i}/{len(motions)}{again}", flush=True)
                    seconds, why = play_checked(a.session, log, motion, gear)
                    if why:
                        skipped.append(f"{motion}（gear {gear}）：{why}")
                        print(f"    没播：{why}", flush=True)
                        break
                    loop = json.loads((CORE / "inspect" / f"{motion}.json").read_text(encoding="utf-8")).get("loop")
                    # A looping motion never ends by itself: it is let go after two more turns of its loop.
                    time.sleep(seconds + (2 * (loop[1] - loop[0]) if loop else 0) + a.gap)
                    call(a.session, "Release")
                    if a.pause:
                        input("    回车播下一个…")
            first = 0
    finally:
        call(a.session, "Release")
        now = fields(probe(a.session, "Loadout"))
        for slot, gear in before.items():
            if gear != "0" and now.get(slot) != gear:
                print(f"放回 {slot}：gear {gear}：{probe(a.session, 'EquipOffered', gear)}")
        if skipped:
            print(f"没播的 {len(skipped)} 项：" + "".join("\n  " + s for s in skipped))


def cmd_simple(a):
    join_lock()
    if a.mode == "hold":
        print(call(a.session, "Hold", a.motion, a.time))
    elif a.mode == "release":
        print(call(a.session, "Release"))
    elif a.mode == "keys":
        print(call(a.session, "Keys"))
    else:
        lines = log_file(a.session).read_text(encoding="utf-8", errors="replace").splitlines()
        print("\n".join(line for line in lines[-a.tail:] if "inspect" in line.lower() or "skin" in line.lower()))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="mode", required=True)
    p = sub.add_parser("pack")
    p.add_argument("--source", required=True)
    p.add_argument("--clips", required=True, nargs="+")
    p.add_argument("--out", required=True)
    p.set_defaults(run=cmd_pack)

    def session(name, run, required=True):
        q = sub.add_parser(name)
        q.add_argument("--session", required=required, type=Path)
        q.set_defaults(run=run)
        return q
    p = session("reload", cmd_reload)
    p.add_argument("--pack", required=True)
    p.add_argument("--motion")
    p.add_argument("--wait", type=float, default=20)
    p = session("shot", cmd_shot)
    p.add_argument("--motion", required=True)
    p.add_argument("--times", required=True, help="seconds, comma separated")
    p.add_argument("--out", required=True)
    p.add_argument("--settle", type=float, default=0.6, help="seconds to wait after each Hold before the screenshot")
    p = session("rec", cmd_rec)
    p.add_argument("--motion", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--seconds", type=float, default=10)
    p.add_argument("--keep-shots", action="store_true")
    p = session("play", cmd_play)
    p.add_argument("motions", nargs="+")
    p.add_argument("--repeat", type=int, default=1)
    p.add_argument("--gap", type=float, default=1.0)
    p = session("tour", cmd_tour, required=False)
    p.add_argument("--only", nargs="+", help="gear ids: only these weapons")
    p.add_argument("--motions", nargs="+", help="clip names: only these motions, on the weapons they name")
    p.add_argument("--melee-gear", nargs="+", help="gear ids: the melee weapon to play for its kind, in place of the kind's lowest gear id")
    p.add_argument("--all-melee", action="store_true", help="every melee weapon, not one per kind")
    p.add_argument("--list", action="store_true", help="print the tour (weapons and motions) and exit; needs no session")
    p.add_argument("--from", dest="start", help="a gear id or a motion name to start at")
    p.add_argument("--gap", type=float, default=1.5, help="seconds between motions")
    p.add_argument("--pause", action="store_true", help="wait for Enter after each motion")
    p.add_argument("--repeat", type=int, default=1, help="plays of each motion")
    p.add_argument("--settle", type=float, default=1.0, help="seconds after a weapon is wielded before its first motion")
    p = session("hold", cmd_simple)
    p.add_argument("--motion", required=True)
    p.add_argument("--time", type=float, required=True)
    session("release", cmd_simple)
    session("keys", cmd_simple)
    p = session("log", cmd_simple)
    p.add_argument("--tail", type=int, default=200)
    a = ap.parse_args()
    if a.mode == "tour" and not a.list and not a.session:
        ap.error("tour needs --session unless --list")
    a.run(a)


if __name__ == "__main__":
    main()
