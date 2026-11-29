"""Readouts for many clips: check, passthru, gripcheck, ergo summary, speed jumps. One text file per clip under --out.
usage: audit_all.py --out DIR [--dir Core/inspect] id id ...   (ids may be glob patterns)"""
import sys, subprocess, argparse, glob, json
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
TOOLS = Path(__file__).resolve().parents[1]
WT = TOOLS.parents[2]
PY = sys.executable
ap = argparse.ArgumentParser(); ap.add_argument("ids", nargs="+"); ap.add_argument("--out", required=True)
ap.add_argument("--dir", default=str(TOOLS.parent / "Core/inspect")); ap.add_argument("--jobs", type=int, default=4)
a = ap.parse_args()
ids = sorted({Path(p).stem for pat in a.ids for p in glob.glob(str(Path(a.dir) / f"{pat}.json"))})
out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402

def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=WT)
    return [l for l in (r.stdout + r.stderr).splitlines() if not l.startswith("inspect trace") and "beyond the arm" not in l]

def one(i):
    p = Path(a.dir) / f"{i}.json"
    clip = json.loads(p.read_text(encoding="utf-8"))
    gears = clip.get("gear") or []
    g = gears[0] if gears else im.gear_of(clip, i)
    lines = [f"# {i} gear {g} ({len(gears)} gears)"]
    lines += [l for l in run([PY, str(TOOLS / "inspect_motion.py"), "check", str(p), "--gear", str(g)]) if "reads as" in l or "rror" in l or "not" in l][:3]
    lines += ["## passthru"] + run([PY, str(TOOLS / "checks/passthru.py"), str(p)])
    lines += ["## gripcheck"] + run([PY, str(TOOLS / "checks/gripcheck.py"), "--dir", a.dir, "--only", i])
    lines += ["## ergo"] + run([PY, str(TOOLS / "inspect_motion.py"), "ergo", str(p)])[-1:]
    j = WT / "artifacts/inspect-trace" / i / f"motion-{g}.jsonl"
    if j.exists():
        lines += ["## speed"] + run([PY, str(Path(__file__).parent / "phys.py"), str(j), "--jump", "0.3"])
    (out / f"{i}.txt").write_text("\n".join(lines), encoding="utf-8")
    return i

with ThreadPoolExecutor(a.jobs) as ex:
    for i in ex.map(one, ids):
        print("done", i, flush=True)
