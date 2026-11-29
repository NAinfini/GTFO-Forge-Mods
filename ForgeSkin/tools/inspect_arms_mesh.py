# The first-person arms' skinned meshes for the offline render of a weapon-inspect frame (inspect_render.py), read from the game's
# own files with UnityPy (an offline reader; nothing is launched or changed). Viewing tool, not a gate.
#
#   python -I Mods/ForgeSkin/tools/inspect_arms_mesh.py <GTFO_Data> <UnityPy dir> <mask.json> <out arms.json>
#
# mask.json is what Inspect.DevMask wrote beside its mask: it names each arm mesh the game drew, with its bone count. Each is looked
# up by name (and bone count) in resources.assets and the sharedassets files, and written as Unity mesh-space vertices, triangles and
# per vertex up to four bone indices and weights, with the mesh's bind poses (row by row).
import json
import sys
from pathlib import Path

data, unitypy, mask_file, out_file = Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3]), Path(sys.argv[4])
sys.path.insert(0, unitypy)
import UnityPy  # noqa: E402
from UnityPy.helpers.MeshHelper import MeshHandler  # noqa: E402

wanted = {(a["mesh"], len(a["bones"])) for a in json.loads(mask_file.read_text(encoding="utf-8"))["arms"]}
found = {}
for path in [data / "resources.assets"] + sorted(data.glob("sharedassets*.assets")):
    if len(found) == len(wanted):
        break
    env = UnityPy.load(str(path))
    for obj in env.objects:
        if obj.type.name != "Mesh":
            continue
        mesh = obj.read()
        key = (mesh.m_Name, len(mesh.m_BindPose or []))
        if key not in wanted or key in found:
            continue
        handler = MeshHandler(mesh)
        handler.process()
        weights = handler.m_BoneWeights
        if weights is None and handler.m_BoneIndices and all(len(i) == 1 for i in handler.m_BoneIndices):
            weights = [(1.0,)] * len(handler.m_BoneIndices)
        found[key] = {"mesh": mesh.m_Name, "file": path.name, "vertices": [list(v) for v in handler.m_Vertices],
                      "triangles": [list(t) for sub in handler.get_triangles() for t in sub],
                      "boneIndices": [list(i) for i in handler.m_BoneIndices], "boneWeights": [list(w) for w in weights],
                      "bindposes": [[getattr(b, f"e{i}{j}") for i in range(4) for j in range(4)] for b in mesh.m_BindPose]}
        print("found", mesh.m_Name, "in", path.name, len(handler.m_Vertices), "vertices", flush=True)
missing = sorted(f"{m} ({b} bones)" for m, b in wanted - set(found))
out_file.write_text(json.dumps({"meshes": list(found.values()), "missing": missing}), encoding="utf-8")
print("arms:", len(found), "meshes written to", out_file, "missing", missing)
