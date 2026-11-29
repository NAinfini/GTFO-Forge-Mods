using System.Numerics;

namespace ForgeSkin.Backend;

// A part's own mesh, for the trace to measure how far each finger of a hand holding it lies off it (an authoring and review measure;
// the plugin plays a motion as written and reads no mesh): its triangles where they lie at rest, with a tree of boxes over them built
// once, so the surface point nearest a point is found quickly. Signed: a point inside the mesh is negative,
// by the normals of the triangles that share its nearest point; where that point lies on a triangle at a hole's edge (a game mesh is
// not always closed) or those normals barely face the point, by the mesh's winding number about the point instead (inside at a half
// or more).
// A part's mesh (InspectMesh, where it lies in the gun at rest) carried to where it stands now: the mesh at `At`, turned by `Turn`.
public readonly record struct InspectSurface(InspectMesh Mesh, Vector3 At, Quaternion Turn)
{
    // This surface as the frame moves its part (its turn and move in the gun's space), with the gun standing at `gunAt`, `gunTurn`:
    // a point x of the gun at rest goes to gunAt + gunTurn * (partTurn * x + partMove).
    public InspectSurface Moved(Quaternion partTurn, Vector3 partMove, Vector3 gunAt, Quaternion gunTurn)
        => new(Mesh, gunAt + Vector3.Transform(Vector3.Transform(At, partTurn) + partMove, gunTurn), Quaternion.Normalize(gunTurn * partTurn * Turn));

    // How far `point` lies outside the part's mesh (negative inside).
    public float Distance(Vector3 point) => Mesh.Signed(Vector3.Transform(point - At, Quaternion.Inverse(Turn)));
}

public sealed class InspectMesh
{
    const int Leaf = 4;
    readonly Vector3[] _a, _b, _c, _normal;
    // A triangle with an edge no other triangle shares (at a hole), and which way the triangles wind (1 outward, -1 inward).
    readonly bool[] _edge;
    readonly float _winding = 1f;
    // The tree, root first: each node's box, its first child (the second follows it) or -1 for a leaf, a leaf's triangles in _order.
    readonly Vector3[] _lo, _hi;
    readonly int[] _child, _start, _count, _order;
    readonly int[] _stack = new int[128];

    public int Triangles => _a.Length;

    // `vertices` and `triangles` (three corners each) where the mesh lies at rest; a triangle with a corner outside the vertices is refused.
    public InspectMesh(ReadOnlySpan<Vector3> vertices, ReadOnlySpan<int> triangles)
    {
        if (triangles.Length < 3 || triangles.Length % 3 != 0) throw new ArgumentException("A mesh of whole triangles, at least one.", nameof(triangles));
        var count = triangles.Length / 3;
        (_a, _b, _c, _normal, _order) = (new Vector3[count], new Vector3[count], new Vector3[count], new Vector3[count], new int[count]);
        var middle = new Vector3[count];
        for (var t = 0; t < count; t++)
        {
            int i = triangles[t * 3], j = triangles[t * 3 + 1], k = triangles[t * 3 + 2];
            if ((uint)i >= vertices.Length || (uint)j >= vertices.Length || (uint)k >= vertices.Length)
                throw new ArgumentException($"Triangle {t} names a vertex the mesh does not have.", nameof(triangles));
            (_a[t], _b[t], _c[t]) = (vertices[i], vertices[j], vertices[k]);
            var n = Vector3.Cross(_b[t] - _a[t], _c[t] - _a[t]);
            _normal[t] = n.LengthSquared() > 1e-24f ? Vector3.Normalize(n) : Vector3.Zero;
            middle[t] = (_a[t] + _b[t] + _c[t]) / 3f;
            _order[t] = t;
        }
        if (Array.TrueForAll(_normal, n => n == Vector3.Zero)) throw new ArgumentException("A mesh whose triangles all have no area.", nameof(triangles));
        // (Outward by the volume the triangles enclose: a mesh laid in by a mirroring matrix, or wound inside out, has it negative.)
        var volume = 0.0;
        for (var t = 0; t < count; t++) volume += Vector3.Dot(_a[t] - _a[0], Vector3.Cross(_b[t] - _a[0], _c[t] - _a[0]));
        if (volume < 0.0)
        {
            _winding = -1f;
            for (var t = 0; t < count; t++) _normal[t] = -_normal[t];
        }
        // (Edges by their corners' places: a mesh splits a corner where its normals or UVs part, and those halves still meet.)
        var place = new Dictionary<Vector3, int>();
        var corner = new int[count * 3];
        for (var t = 0; t < count; t++)
        {
            corner[t * 3] = Corner(_a[t]);
            corner[t * 3 + 1] = Corner(_b[t]);
            corner[t * 3 + 2] = Corner(_c[t]);
        }
        int Corner(Vector3 at) => place.TryGetValue(at, out var i) ? i : place[at] = place.Count;
        var edges = new Dictionary<long, int>();
        long Edge(int p, int q) => p < q ? ((long)p << 32) | (uint)q : ((long)q << 32) | (uint)p;
        for (var t = 0; t < count; t++)
            for (var e = 0; e < 3; e++)
            {
                var key = Edge(corner[t * 3 + e], corner[t * 3 + (e + 1) % 3]);
                edges[key] = edges.TryGetValue(key, out var n) ? n + 1 : 1;
            }
        _edge = new bool[count];
        for (var t = 0; t < count; t++)
            for (var e = 0; e < 3; e++)
                _edge[t] |= edges[Edge(corner[t * 3 + e], corner[t * 3 + (e + 1) % 3])] == 1;
        var nodes = new List<(Vector3 Lo, Vector3 Hi, int Child, int Start, int Count)>(2 * count / Leaf + 1) { default };
        var keys = new float[count];
        Build(0, 0, count);
        (_lo, _hi, _child, _start, _count) = (new Vector3[nodes.Count], new Vector3[nodes.Count], new int[nodes.Count], new int[nodes.Count], new int[nodes.Count]);
        for (var n = 0; n < nodes.Count; n++) (_lo[n], _hi[n], _child[n], _start[n], _count[n]) = nodes[n];

        void Build(int node, int start, int length)
        {
            Vector3 lo = new(float.MaxValue), hi = new(float.MinValue), mlo = lo, mhi = hi;
            for (var i = start; i < start + length; i++)
            {
                var t = _order[i];
                lo = Vector3.Min(lo, Vector3.Min(_a[t], Vector3.Min(_b[t], _c[t])));
                hi = Vector3.Max(hi, Vector3.Max(_a[t], Vector3.Max(_b[t], _c[t])));
                (mlo, mhi) = (Vector3.Min(mlo, middle[t]), Vector3.Max(mhi, middle[t]));
            }
            var size = mhi - mlo;
            if (length <= Leaf || size.LengthSquared() == 0f) { nodes[node] = (lo, hi, -1, start, length); return; }
            // (Split at the middle triangle along the longest side of the triangles' middles.)
            var axis = size.X >= size.Y && size.X >= size.Z ? 0 : size.Y >= size.Z ? 1 : 2;
            for (var i = start; i < start + length; i++) keys[i] = axis == 0 ? middle[_order[i]].X : axis == 1 ? middle[_order[i]].Y : middle[_order[i]].Z;
            Array.Sort(keys, _order, start, length);
            var child = nodes.Count;
            nodes.Add(default);
            nodes.Add(default);
            nodes[node] = (lo, hi, child, 0, 0);
            Build(child, start, length / 2);
            Build(child + 1, start + length / 2, length - length / 2);
        }
    }

    // How far `point` lies from the surface: positive outside, negative inside (not one thread at a time: the walk's stack is shared).
    public float Signed(Vector3 point)
    {
        var best = float.MaxValue;
        var nearest = -1;
        var top = 0;
        _stack[top++] = 0;
        while (top > 0)
        {
            var node = _stack[--top];
            if (Outside(point, node) >= best) continue;
            if (_child[node] < 0)
            {
                for (var i = _start[node]; i < _start[node] + _count[node]; i++)
                {
                    var t = _order[i];
                    if (_normal[t] == Vector3.Zero) continue; // (a triangle with no area has no side and no nearest point)
                    var d = (point - Closest(point, _a[t], _b[t], _c[t])).LengthSquared();
                    if (d < best) (best, nearest) = (d, t);
                }
                continue;
            }
            int near = _child[node], far = near + 1;
            if (Outside(point, near) > Outside(point, far)) (near, far) = (far, near);
            if (top + 2 > _stack.Length) throw new InvalidOperationException("The mesh's box tree is deeper than its walk allows.");
            _stack[top++] = far;
            _stack[top++] = near;
        }
        // The side: by the normals of every triangle whose nearest point is the same point (an edge or a corner several triangles share;
        // a point as near to faces apart, on a middle line of the mesh, takes the one found).
        var on = Closest(point, _a[nearest], _b[nearest], _c[nearest]);
        var from = point - on;
        var within = best * 1.0001f + 1e-14f;
        var normal = Vector3.Zero;
        top = 0;
        _stack[top++] = 0;
        while (top > 0)
        {
            var node = _stack[--top];
            if (Outside(point, node) > within) continue;
            if (_child[node] < 0)
            {
                for (var i = _start[node]; i < _start[node] + _count[node]; i++)
                {
                    var t = _order[i];
                    if (_normal[t] != Vector3.Zero && (Closest(point, _a[t], _b[t], _c[t]) - on).LengthSquared() <= 1e-12f) normal += _normal[t] * Share(t, on);
                }
                continue;
            }
            _stack[top++] = _child[node];
            _stack[top++] = _child[node] + 1;
        }
        if (normal.LengthSquared() < 1e-12f) normal = _normal[nearest];
        var distance = MathF.Sqrt(best);
        // (At a hole's edge, or where the normals found barely face the point: beside an edge whose other side was not found, a seam
        // whose halves do not meet exactly, the winding number decides.)
        var facing = Vector3.Dot(from, normal);
        if (_edge[nearest] || MathF.Abs(facing) < 0.1f * distance * normal.Length()) return Winding(point) >= 0.5f ? -distance : distance;
        return facing < 0f ? -distance : distance;
    }

    // How much triangle `t`'s normal counts at its point `on` (Baerentzen and Aanaes: at a corner, the angle the triangle has there;
    // on an edge or inside it, alike), so the side a point lies on is right at a sharp corner too.
    float Share(int t, Vector3 on)
    {
        static float Angle(Vector3 at, Vector3 p, Vector3 q)
        {
            Vector3 u = p - at, v = q - at;
            return MathF.Acos(Math.Clamp(Vector3.Dot(u, v) / MathF.Max(u.Length() * v.Length(), 1e-20f), -1f, 1f));
        }
        if ((on - _a[t]).LengthSquared() <= 1e-12f) return Angle(_a[t], _b[t], _c[t]);
        if ((on - _b[t]).LengthSquared() <= 1e-12f) return Angle(_b[t], _c[t], _a[t]);
        if ((on - _c[t]).LengthSquared() <= 1e-12f) return Angle(_c[t], _a[t], _b[t]);
        return 1f;
    }

    // How many times the mesh winds about `point` (1 inside a closed mesh, 0 outside; between them near a hole): the triangles' solid
    // angles seen from it over a whole sphere (Van Oosterom and Strackee).
    float Winding(Vector3 point)
    {
        var sum = 0.0;
        for (var t = 0; t < _a.Length; t++)
        {
            Vector3 a = _a[t] - point, b = _b[t] - point, c = _c[t] - point;
            float la = a.Length(), lb = b.Length(), lc = c.Length();
            var under = la * lb * lc + Vector3.Dot(a, b) * lc + Vector3.Dot(a, c) * lb + Vector3.Dot(b, c) * la;
            sum += 2.0 * Math.Atan2(Vector3.Dot(a, Vector3.Cross(b, c)), under);
        }
        return (float)(sum / (4.0 * Math.PI)) * _winding;
    }

    // The squared distance from `point` to node `node`'s box (0 inside it).
    float Outside(Vector3 point, int node)
    {
        var d = Vector3.Max(Vector3.Max(_lo[node] - point, point - _hi[node]), Vector3.Zero);
        return d.LengthSquared();
    }

    // The point of triangle (a, b, c) nearest `p` (Ericson, Real-Time Collision Detection 5.1.5).
    static Vector3 Closest(Vector3 p, Vector3 a, Vector3 b, Vector3 c)
    {
        Vector3 ab = b - a, ac = c - a, ap = p - a;
        float d1 = Vector3.Dot(ab, ap), d2 = Vector3.Dot(ac, ap);
        if (d1 <= 0f && d2 <= 0f) return a;
        var bp = p - b;
        float d3 = Vector3.Dot(ab, bp), d4 = Vector3.Dot(ac, bp);
        if (d3 >= 0f && d4 <= d3) return b;
        var vc = d1 * d4 - d3 * d2;
        if (vc <= 0f && d1 >= 0f && d3 <= 0f) return a + ab * (d1 / (d1 - d3));
        var cp = p - c;
        float d5 = Vector3.Dot(ab, cp), d6 = Vector3.Dot(ac, cp);
        if (d6 >= 0f && d5 <= d6) return c;
        var vb = d5 * d2 - d1 * d6;
        if (vb <= 0f && d2 >= 0f && d6 <= 0f) return a + ac * (d2 / (d2 - d6));
        var va = d3 * d6 - d5 * d4;
        if (va <= 0f && d4 - d3 >= 0f && d5 - d6 >= 0f) return b + (c - b) * ((d4 - d3) / (d4 - d3 + (d5 - d6)));
        var denominator = 1f / (va + vb + vc);
        return a + ab * (vb * denominator) + ac * (vc * denominator);
    }
}
