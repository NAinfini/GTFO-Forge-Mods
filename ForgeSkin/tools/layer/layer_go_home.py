"""edit/go_home.py on a clip under the owner's layer, through local view entries: the off hand goes on one eased path from where
it lets go (--from) to its next grip (--to), fingers relaxing on the way, and the path's keys in [a, b] become local entries
("in": "view") replacing this hand's view entries there. Only for a span the owner has opened to new entries; --by says so.
python layer_go_home.py <motion> <a> <b> --from T0 --to T1 [--dip x,y,z] [--no-avoid] --by TEXT [--write]
--relax-only adds no entries: the base keys' fingers between --from and --to relax (values only; a and b are not used).
Builds into artifacts/work/inspect-layer/<motion>/<motion>.json; --write writes Core and saves the layer."""
import argparse, copy, json, sys
from pathlib import Path
from lay_common import L, PROJECT, frame_at, finish, motion_file, seen, im

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "edit"))
import go_home, elbow_out  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("motion"); ap.add_argument("a", type=float); ap.add_argument("b", type=float)
ap.add_argument("--from", dest="t0", type=float, required=True); ap.add_argument("--to", dest="t1", type=float, required=True)
ap.add_argument("--dip", default="0,0,0"); ap.add_argument("--no-avoid", dest="avoid", action="store_false")
ap.add_argument("--by"); ap.add_argument("--write", action="store_true")
ap.add_argument("--keys", help="a built clip (this script's output, edited further, e.g. by edit/clear_fingers.py --out) whose off keys in [a, b] become the entries instead of a new path")
ap.add_argument("--relax-only", action="store_true", help="no entries: only the base keys' fingers between --from and --to relax (values only)")
o = ap.parse_args()
m, hand = o.motion, "off"
s0 = seen(m)
base, layer, base_bytes = L.base_of(PROJECT, m, motion_file(m))
fa = frame_at(m)
if o.relax_only:
    print(m, "| fingers relaxed on", go_home.relax(base[hand], o.t0, o.t1), "base keys between", o.t0, "and", o.t1, flush=True)
    finish(m, base, json.dumps(base, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), layer, fa, s0 if o.write else False)
    sys.exit()
if not o.by:
    sys.exit("--by: say who opened this span to new entries")
gear = json.loads(motion_file(m).read_text(encoding="utf-8"))["gear"][0]
clip = L.build(base, layer["entries"], lambda s: None, fa)
work = im.WORK / "inspect-layer" / m / "go-home"
work.mkdir(parents=True, exist_ok=True)
if o.keys:
    clip, said = json.loads(Path(o.keys).read_text(encoding="utf-8")), f"keys from {o.keys}"
else:
    said = go_home.go_home(clip, gear, o.t0, o.t1, [float(v) for v in o.dip.split(",")], work, o.avoid)
    elbow_out.outward(clip, gear, work)
layer["entries"] = [e for e in layer["entries"] if not (e.get("hand") == hand and e.get("in") == "view" and o.a - 1e-4 <= e["time"] <= o.b + 1e-4)]
n = 0
for k in clip[hand]:
    if o.a - 1e-4 <= k["t"] <= o.b + 1e-4:
        e = {"time": round(k["t"], 4), "hand": hand, "in": "view", "pos": [float(x) for x in k["pos"]], "rot": [float(x) for x in k["rot"]], "by": o.by}
        if "elbow" in k:
            e["elbow"] = [float(x) for x in k["elbow"]]
        if k.get("fingers"):
            e["fingers"] = copy.deepcopy(k["fingers"])
        L.put(layer, e)
        n += 1
print(m, "|", said, "|", n, "entries in", o.a, "-", o.b, flush=True)
finish(m, base, base_bytes, layer, fa, s0 if o.write else False)
