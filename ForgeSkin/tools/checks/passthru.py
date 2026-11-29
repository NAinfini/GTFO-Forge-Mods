"""Hands passing through the gun or a part on their way between holds (the owner's rule: holding or pinching a thing may clip it;
moving through another thing may not). A hand is on its way where its wrist moves over MOVING m/s in the gun's frame (riding the
gun is holding it); there only meshes it does not hold as a part written in its frame count, and within NEAR s of either end of
the stretch not the ones it holds just before or just after it (a mesh box is coarse: a drum's box reaches the handguard). A point
of the hand (the wrist and each finger joint) is in a mesh when it lies deeper than DEPTH inside that mesh's bounds (gun read
back lo/hi, the mesh's own space, carried by its matrix in the frame), so a hollow mesh (a drum, a handguard) is caught by its
box, not its surface.

    python Mods/ForgeSkin/tools/checks/passthru.py <clip.json | id>... [--gear N] [--dir DIR] [--json out.json] [--jobs 6]

Prints per event: hand, from-to seconds, mesh, deepest mm. Exits 1 when any event or error is found. An id is a file in --dir
(default Mods/ForgeSkin/Core/inspect); a path to a clip is used as it is (a clip in artifacts is checked before it is copied in)."""
import argparse
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

TOOLS = Path(__file__).resolve().parents[1]
WT = TOOLS.parents[2]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402

# NEAR: s at each end of the way where what it lets go of or takes hold of is its own; MOVING: m/s of the wrist in the gun's frame
# above which the hand is on its way
DEPTH, MOVING, NEAR = 0.01, 0.15, 0.12
POINTS = ["Hand", "Index2", "Index3", "Index4", "Middle2", "Middle3", "Middle4", "Ring2", "Ring3", "Ring4", "Pinky2", "Pinky3",
          "Pinky4", "Thumb2", "Thumb3", "Thumb4"]


def m4(a):
    return np.array(a, float).reshape(4, 4) if len(a) == 16 else np.vstack([np.array(a, float).reshape(3, 4), [0, 0, 0, 1]])


def held(clip, hand, t):
    """Names of the parts written in that hand's frame at time t."""
    out = set()
    for name, keys in (clip.get("move") or {}).items():
        for a, b in zip(keys, keys[1:]):
            if a["t"] <= t <= b["t"] and (a.get("in") == hand or b.get("in") == hand):
                out.add(name)
    return out


def part_meshes(clip, gun, names):
    """Indexes of the meshes under the nodes the named parts are found by (and under them, by the read back's 'under' chain)."""
    nodes = set()
    for n in names:
        for node in (clip.get("parts") or {}).get(n, {}).get("nodes", []):
            nodes.add({"@mag": "a_Mag", "@sight": "Sight", "@round": "Cartridge"}.get(node, node))
    if not nodes:
        return set()
    return {i for i, m in enumerate(gun["meshes"])
            if any(n in (m.get("under") or "") or n in (m.get("mesh") or "") for n in nodes)
            or (m.get("under") or "").startswith("Mag") and "a_Mag" in nodes}


def check(path, gear=None):
    """The events of a clip file: [{"hand", "from", "to", "mesh", "mm"}], or {"error": ...}."""
    path = Path(path)
    clip = json.loads(path.read_text(encoding="utf-8"))
    gear = gear or im.gear_of(clip, path.stem)
    try:
        rows, gunfile = im._posed(str(path), gear)
    except BaseException as e:  # noqa: BLE001
        return {"error": str(e)[:200]}
    gun = json.loads(Path(gunfile).read_text(encoding="utf-8"))
    lo = [np.array(mm["lo"]) for mm in gun["meshes"]]
    hi = [np.array(mm["hi"]) for mm in gun["meshes"]]
    found = []
    t_all = np.array([im.row_time(r) for r in rows])

    def depths(r, side, skip=()):
        pts = [im._bone_at(r["bones"][side + p]) for p in POINTS if side + p in r["bones"]]
        out = {}
        for i, item in enumerate(r["items"]):
            if i in skip or i >= len(lo) or np.any(hi[i] - lo[i] < 0.004):
                continue
            to_box = np.linalg.inv(m4(item))  # view -> the mesh's own space, where the read back's lo/hi box is
            d = max(float(min(((to_box @ np.r_[p, 1.0])[:3] - lo[i]).min(), (hi[i] - (to_box @ np.r_[p, 1.0])[:3]).min())) for p in pts)
            if d > 0:
                out[i] = d
        return out

    gq = [np.linalg.inv(m4(r["items"][0])) for r in rows]  # view -> one mesh's space: the gun's frame up to a fixed transform
    for hand, side in (("off", "Left"), ("grip", "Right")):
        w = np.array([(g @ np.r_[im._bone_at(r["bones"][side + "Hand"]), 1.0])[:3] for g, r in zip(gq, rows)])
        sp = np.r_[0.0, np.linalg.norm(np.diff(w, axis=0), axis=1) / np.maximum(np.diff(t_all), 1e-6)]
        moving = np.convolve(sp > MOVING, np.ones(5) / 5, "same") > 0.5
        i = 0
        while i < len(rows):
            if not moving[i]:
                i += 1
                continue
            j = i
            while j + 1 < len(rows) and moving[j + 1]:
                j += 1
            # what it holds just before and just after the stretch (and the parts written in that hand) is its own
            own = set(depths(rows[max(i - 1, 0)], side)) | set(depths(rows[min(j + 1, len(rows) - 1)], side))
            for k in range(i, j + 1):
                skip = (own if min(t_all[k] - t_all[i], t_all[j] - t_all[k]) < NEAR else set()) | part_meshes(clip, gun, held(clip, hand, t_all[k]))
                for m, d in depths(rows[k], side, skip).items():
                    if d > DEPTH:
                        found.append((hand, round(float(t_all[k]), 3), gun["meshes"][m]["mesh"], round(d * 1000, 1)))
            i = j + 1
    found.sort(key=lambda f: (f[0], f[2], f[1]))
    events = []
    for f in found:
        if events and events[-1]["hand"] == f[0] and events[-1]["mesh"] == f[2] and f[1] - events[-1]["to"] <= 0.05:
            events[-1]["to"] = f[1]
            events[-1]["mm"] = max(events[-1]["mm"], f[3])
        else:
            events.append({"hand": f[0], "from": f[1], "to": f[1], "mesh": f[2], "mm": f[3]})
    return {"events": events}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("clips", nargs="+")
    ap.add_argument("--gear", type=int)
    ap.add_argument("--dir", default=str(TOOLS.parent / "Core/inspect"))
    ap.add_argument("--json")
    ap.add_argument("--jobs", type=int, default=6)
    a = ap.parse_args(argv)
    paths = [Path(c) if c.endswith(".json") else Path(a.dir) / f"{c}.json" for c in a.clips]
    with ThreadPoolExecutor(a.jobs) as ex:
        res = dict(zip((p.stem for p in paths), ex.map(lambda p: check(p, a.gear), paths)))
    bad = 0
    for stem, r in res.items():
        for e in r.get("events", []):
            bad += 1
            print(f"{stem}\t{e['hand']}\t{e['from']:.3f}-{e['to']:.3f} s\t{e['mesh']}\t{e['mm']} mm")
        if "error" in r:
            bad += 1
            print(f"{stem}\terror: {r['error']}")
    print(f"# {len(res)} clips, {bad} events", file=sys.stderr)
    if a.json:
        Path(a.json).write_text(json.dumps(res, indent=1), encoding="utf-8")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
