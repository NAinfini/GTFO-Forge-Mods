"""What the layer scripts share: the action table's project, its layer module and frame_at (the adapter's own frames_of, so
builds bend the approach and leave segments and carry elbows exactly as the action table does). The action table is local:
FORGE_MOTION_TABLE and FORGE_MOTION_TABLE_PROJECT (inspect_motion.motion_table)."""
import json, os, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inspect_motion as im  # noqa: E402

L, gtfo, PROJECT = im.motion_table()
WT = im.CHECKOUT
LAY = im.WORK / "inspect-layer"

# MAG_STAGE=1: the layer scripts chain on a staged layer (artifacts/work/inspect-layer/<m>/layer.json) instead of the saved one,
# so several steps can be built and looked at before anything is written; a --write run then writes Core and saves the staged layer.
_base_of = L.base_of


def _staged(m):
    return LAY / m / "layer.json"


def _base_of_staged(project, m, mf):
    base, layer, base_bytes = _base_of(project, m, mf)
    st = _staged(m)
    if st.exists():
        s = json.loads(st.read_text(encoding="utf-8"))
        layer["entries"], layer["derived"] = s["entries"], s.get("derived", [])
    return base, layer, base_bytes


if os.environ.get("MAG_STAGE"):
    L.base_of = _base_of_staged


def motion_file(m):
    return im.CORE_INSPECT / f"{m}.json"


def frame_at(m):
    mf = motion_file(m)
    gear = json.loads(mf.read_text(encoding="utf-8"))["gear"][0]
    return gtfo.frames_of(WT, gear, mf, PROJECT.resolve() / "缓存" / str(gear))


def align(m, base, layer, fa, entries, log=print, fit=True):
    """The action table's own fitting of hand entries onto this motion (gtfo.rebuild's loop): build, pose the arms offline at the
    entries' times, read where the palm (palmInHand) really is in the part and move each entry's hand key by the difference to its
    grip, up to three times. A hand key copied from another gun is a key for that gun's part; only its grip carries over."""
    import numpy as np
    mf = motion_file(m)
    gear = json.loads(mf.read_text(encoding="utf-8"))["gear"][0]
    trace = gtfo.trace_module(WT)
    root = trace.source_root()
    gun, rig = trace.gun_files(root, int(gear))
    arms = root / "forge-skin/inspect-rigs/arms-pose.json"
    work = LAY / "align"
    work.mkdir(parents=True, exist_ok=True)
    tmp = work / f"{m}-maglane.json"
    times = sorted({round(e["time"], 4) for e in entries})
    for attempt in range(4):
        built = L.build(base, layer["entries"] + layer.get("derived", []), lambda s: None, fa)
        tmp.write_text(json.dumps(built, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        out = work / f"{m}-maglane.jsonl"
        trace.backend("--trace-inspect", tmp, gun, rig, arms, out, "--times", ",".join(f"{t:g}" for t in times), "--base")
        rows = {round(json.loads(x)["time"], 4): json.loads(x) for x in out.read_text(encoding="utf-8").splitlines() if x.strip()}
        worst = (0.0, 0.0)
        for e in entries:
            row = rows.get(round(e["time"], 4)) or min(rows.values(), key=lambda r: abs(r["time"] - e["time"]))
            Fa = gtfo.line_frame(built, row, e["in"])
            P = np.array(e.get("palmInHand") or e["palm"])
            Ga = np.linalg.inv(Fa) @ L.rigid(np.array(row["bones"][gtfo.SIDE[e["hand"]] + "Hand"]).reshape(4, 4)) @ P
            G = L.pose4(e["grip"]["pos"], e["grip"]["rot"])
            mm, deg = float(np.linalg.norm(Ga[:3, 3] - G[:3, 3]) * 1000), L.angle(Ga, G)
            worst = (max(worst[0], mm), max(worst[1], deg))
            if not fit:
                log(m, f"{e['hand']} {e['time']} palm off its grip by {mm:.1f} mm, {deg:.1f} deg")
            elif attempt < 3 and (mm > 0.1 or deg > 0.05):
                Gn = G @ np.linalg.inv(Ga) @ L.pose4(e["pos"], e["rot"])
                q = np.array(L.quat(Gn[:3, :3]))
                e["pos"] = [round(float(x), 6) for x in Gn[:3, 3]]
                e["rot"] = [round(float(x), 7) for x in (q if q @ np.array(e["rot"]) >= 0 else -q)]
        log(m, f"align {attempt}: palm off its grip by up to {worst[0]:.1f} mm, {worst[1]:.1f} deg")
        if not fit or (worst[0] < 0.5 and worst[1] < 0.2):
            break
    tmp.unlink(missing_ok=True)


def seen(m):
    mf = motion_file(m)
    return (L.sha(mf.read_bytes()), [L.sha(f.read_bytes()) if f.exists() else None for f in L.layer_files(PROJECT, m)])


def finish(m, base, base_bytes, layer, fa, write, log=print):
    """Build onto the base into artifacts/work/inspect-layer/<m>/<m>.json; with write, write Core and save the layer when the motion and
    its layer are still what `write` was read against (write is that seen() tuple, or False)."""
    built = L.build(base, layer["entries"], lambda s: log(m, "layer:", s), fa)
    data = json.dumps(built, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    out = LAY / m / f"{m}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(data)
    log("built", out, L.sha(data))
    if os.environ.get("MAG_STAGE"):
        _staged(m).write_text(json.dumps({"entries": layer["entries"], "derived": layer.get("derived", [])}, ensure_ascii=False), encoding="utf-8")
    if write:
        if seen(m) != write:
            log(m, "changed meanwhile: not written")
            return built
        motion_file(m).write_bytes(data)
        L.save(PROJECT, m, base_bytes, layer, data)
        log("wrote", motion_file(m), "builtHash", L.sha(data))
    return built
