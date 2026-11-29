"""Gun meshes of the ForgeSkin editor's preview cache (glb), by mesh name: positions and triangles in the mesh's own space."""
import json, struct, os, glob
import numpy as np

CACHE = os.path.expandvars(r"%LOCALAPPDATA%\ForgeSkinCache\game")
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def load(path):
    data = open(path, "rb").read()
    n = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20 + n])
    binary = data[20 + n + 8:]

    def acc(i):
        a = doc["accessors"][i]
        v = doc["bufferViews"][a["bufferView"]]
        dt, nc = np.dtype(CT[a["componentType"]]), NC[a["type"]]
        start = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        stride = v.get("byteStride", 0) or dt.itemsize * nc
        raw = np.frombuffer(binary, dtype=np.uint8, count=stride * (a["count"] - 1) + dt.itemsize * nc, offset=start)
        if stride == dt.itemsize * nc:
            return raw.view(dt).reshape(a["count"], nc)
        return np.stack([raw[i * stride:i * stride + dt.itemsize * nc].view(dt) for i in range(a["count"])])

    out = {}
    for mesh in doc.get("meshes", []):
        vs, ts, base = [], [], 0
        for p in mesh["primitives"]:
            v = acc(p["attributes"]["POSITION"]).astype(np.float64)
            t = acc(p["indices"]).astype(np.int64).reshape(-1, 3) if "indices" in p else np.arange(len(v)).reshape(-1, 3)
            vs.append(v); ts.append(t + base); base += len(v)
        out[mesh.get("name", "")] = (np.concatenate(vs), np.concatenate(ts))
    return out, doc


def all_meshes():
    """Every mesh of every cached preview, by name (the first found)."""
    found = {}
    for path in glob.glob(os.path.join(CACHE, "*", "preview", "*", "*.glb")):
        meshes, _ = load(path)
        for name, m in meshes.items():
            found.setdefault(name, m)
    return found


if __name__ == "__main__":
    import sys
    m = all_meshes()
    print(len(m), "meshes")
    dump = json.load(open(sys.argv[1], encoding="utf-8"))
    for mesh in dump["meshes"]:
        name = mesh["mesh"]
        line = [name, "readable" if mesh["readable"] else "-", "glb" if name in m else "MISSING"]
        if name in m:
            v = m[name][0]
            M = np.array(mesh["toGun"]).reshape(3, 4)
            best = None
            for sx in (1, -1):
                for sz in (1, -1):
                    p = v * np.array([sx, 1, sz])
                    g = p @ M[:, :3].T + M[:, 3]
                    err = np.abs(g.min(0) - mesh["lo"]).max() + np.abs(g.max(0) - mesh["hi"]).max()
                    if best is None or err < best[0]: best = (err, sx, sz)
            line += ["flip x,z", best[1], best[2], "box error mm", round(best[0] * 1000, 2)]
            if mesh["readable"]:
                line += ["verts game", len(mesh["vertices"]) // 3, "glb", len(v)]
        print(*line)
