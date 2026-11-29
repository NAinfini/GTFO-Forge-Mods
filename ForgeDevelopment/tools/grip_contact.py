"""How far each finger segment's skin is from what the hand holds, from GripContactCapture files.

    grip_contact.py <capture.json> [<capture.json> ...] [--json <out.json>]

Per finger segment (the game's first-person finger bones, LeftIndex1 and so on; a worn model's bones are counted on the game bone they
hang on, a third-person model's by its own bone names through --map): the signed distance from the held item's surface of the segment's
nearest vertex (positive: a gap, negative: that deep inside), for the game's own arms and for the worn model. Held meshes the game
cannot read are measured from --meshes (their geometry from elsewhere, placed where the game drew them); the others are listed. Needs numpy."""
import argparse
import json
import sys
from pathlib import Path

import numpy as np

FINGERS = ("Thumb", "Index", "Middle", "Ring", "Pinky")


def closest(points, a, b, c):
    """Per point, the closest point on each triangle (Ericson's method, vectorised over triangles); returns distances (P, T) and the closest points."""
    ab, ac = b - a, c - a
    out = np.empty((len(points), len(a), 3))
    for i, p in enumerate(points):
        ap = p - a
        d1, d2 = np.einsum("ij,ij->i", ab, ap), np.einsum("ij,ij->i", ac, ap)
        bp = p - b
        d3, d4 = np.einsum("ij,ij->i", ab, bp), np.einsum("ij,ij->i", ac, bp)
        cp = p - c
        d5, d6 = np.einsum("ij,ij->i", ab, cp), np.einsum("ij,ij->i", ac, cp)
        va = d3 * d6 - d5 * d4
        vb = d5 * d2 - d1 * d6
        vc = d1 * d4 - d3 * d2
        denom = va + vb + vc
        denom[denom == 0] = 1e-30
        v = vb / denom
        w = vc / denom
        q = a + ab * v[:, None] + ac * w[:, None]
        # Regions outside the face.
        m = (d1 <= 0) & (d2 <= 0); q[m] = a[m]
        m = (d3 >= 0) & (d4 <= d3); q[m] = b[m]
        m = (d6 >= 0) & (d5 <= d6); q[m] = c[m]
        m = (vc <= 0) & (d1 >= 0) & (d3 <= 0)
        t = d1 / np.where(d1 - d3 == 0, 1e-30, d1 - d3); q[m] = (a + ab * t[:, None])[m]
        m = (vb <= 0) & (d2 >= 0) & (d6 <= 0)
        t = d2 / np.where(d2 - d6 == 0, 1e-30, d2 - d6); q[m] = (a + ac * t[:, None])[m]
        m = (va <= 0) & ((d4 - d3) >= 0) & ((d5 - d6) >= 0)
        t = (d4 - d3) / np.where((d4 - d3) + (d5 - d6) == 0, 1e-30, (d4 - d3) + (d5 - d6)); q[m] = (b + (c - b) * t[:, None])[m]
        out[i] = q
    return out


def signed(points, tris):
    """Each point's signed distance to the triangle soup: the nearest triangle's distance, negative when the point is behind its face."""
    a, b, c = tris[:, 0], tris[:, 1], tris[:, 2]
    n = np.cross(b - a, c - a)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    result = np.empty(len(points))
    for start in range(0, len(points), 64):
        chunk = points[start:start + 64]
        q = closest(chunk, a, b, c)
        d = np.linalg.norm(chunk[:, None, :] - q, axis=2)
        k = d.argmin(1)
        side = np.einsum("ij,ij->i", chunk - q[np.arange(len(chunk)), k], n[k])
        result[start:start + 64] = np.where(side < 0, -d[np.arange(len(chunk)), k], d[np.arange(len(chunk)), k])
    return result


def placed(m, geometry):
    """An unreadable held mesh's triangles in world space from `geometry` ({mesh name: {vertices, triangles}} in the mesh's own space,
    possibly mirrored in x and z as glb exports are): the mirror whose box matches the game's own box of the mesh."""
    g = geometry.get(m.get("mesh"))
    if g is None or "toWorld" not in m:
        return None
    v = np.array(g["vertices"], float).reshape(-1, 3)
    lo, hi = np.array(m["lo"]), np.array(m["hi"])
    v = min((v * np.array([sx, 1, sz]) for sx in (1, -1) for sz in (1, -1)),
            key=lambda p: np.abs(p.min(0) - lo).max() + np.abs(p.max(0) - hi).max())
    to = np.array(m["toWorld"], float).reshape(3, 4)
    return (v @ to[:, :3].T + to[:, 3])[np.array(g["triangles"], int).reshape(-1, 3)]


def held_triangles(capture, geometry=None):
    tris, unread = [], []
    for m in capture.get("held", []):
        if "vertices" not in m or "triangles" not in m:
            t = placed(m, geometry or {})
            if t is None:
                unread.append(m.get("name"))
            else:
                tris.append(t)
            continue
        v = np.array(m["vertices"], float).reshape(-1, 3)
        t = np.array(m["triangles"], int).reshape(-1, 3)
        tris.append(v[t])
    return (np.concatenate(tris) if tris else np.zeros((0, 3, 3))), unread


def segments(mesh, own_names=None):
    """Per game finger bone name, the vertices of `mesh` skinned most to it (a worn model's bone through its parent)."""
    if "vertices" not in mesh or not mesh.get("bone"):
        return {}
    v = np.array(mesh["vertices"], float).reshape(-1, 3)
    bone = np.array(mesh["bone"], int)
    out = {}
    for i, (name, parent) in enumerate(mesh["bones"]):
        key = own_names.get(name) if own_names else (name if is_finger(name) else parent if is_finger(parent) else None)
        if key is None:
            continue
        sel = v[bone == i]
        if len(sel):
            out[key] = np.concatenate([out[key], sel]) if key in out else sel
    return out


def is_finger(name):
    return any(name.startswith(side + f) and name[len(side + f):] in ("1", "2", "3") for side in ("Left", "Right") for f in FINGERS)


def near(points, tris, reach=0.06):
    lo, hi = points.min(0) - reach, points.max(0) + reach
    keep = np.all((tris.min(1) <= hi) & (tris.max(1) >= lo), axis=1)
    return tris[keep]


def measure(capture, own_names=None, geometry=None):
    tris, unread = held_triangles(capture, geometry)
    rows = {}
    groups = {"game": capture.get("game", []), "wear": capture.get("wear", [])} if capture.get("view") == "first" else {"worn": capture.get("worn", [])}
    for label, meshes in groups.items():
        for mesh in meshes:
            for seg, pts in segments(mesh, own_names if label == "worn" else None).items():
                t = near(pts, tris)
                if len(t) == 0:
                    continue
                d = signed(pts, t)
                row = rows.setdefault(seg, {})
                best = float(d.min())
                if label not in row or abs(best) < abs(row[label]["min"]):
                    row[label] = {"min": best, "inside": int((d < 0).sum()), "vertices": int(len(d)), "mesh": mesh.get("name")}
    return rows, unread


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("captures", nargs="+", type=Path)
    parser.add_argument("--map", type=Path, help="third person: JSON {model bone name: game-style finger name, e.g. LeftIndex2}")
    parser.add_argument("--meshes", type=Path, help="JSON {mesh name: {vertices, triangles}} in the mesh's own space, for held meshes the game cannot read")
    parser.add_argument("--json", type=Path)
    args = parser.parse_args()
    own = json.loads(args.map.read_text(encoding="utf-8")) if args.map else None
    geometry = json.loads(args.meshes.read_text(encoding="utf-8")) if args.meshes else None
    report = {}
    for path in args.captures:
        capture = json.loads(path.read_text(encoding="utf-8"))
        rows, unread = measure(capture, own, geometry)
        report[str(path)] = {"rows": rows, "unreadHeld": unread}
        print(f"== {path.name} ({capture.get('view')}), held meshes not readable: {', '.join(map(str, unread)) or 'none'}")
        for seg in sorted(rows, key=lambda s: (s[:4], FINGERS.index(next(f for f in FINGERS if f in s)), s[-1])):
            cells = "  ".join(f"{k} {v['min'] * 1000:6.1f} mm ({v['inside']}/{v['vertices']} in)" for k, v in sorted(rows[seg].items()))
            print(f"  {seg:14s} {cells}")
    if args.json:
        args.json.write_text(json.dumps(report, indent=1), encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main())
