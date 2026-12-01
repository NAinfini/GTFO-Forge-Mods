using System;
using System.Collections.Generic;

namespace ForgeVisual;

/// <summary>
/// The toon outline's push direction for a mesh (ForgeToon.hlsl <c>ToonOutlineNormal</c>): the outline is the back faces pushed out along a
/// normal, and where the mesh's own normals part (a hard edge, a UV seam, two parts that meet) the two sides push apart and the line breaks.
/// <see cref="Smooth"/> welds the vertices by position and gives each the average of the normals there; <see cref="Encode"/> stores that in the
/// vertex's tangent frame, octahedral in two numbers (the mesh's second UV set), so it follows the bones as the normal and tangent do; a vertex
/// whose code is (0, 0) pushes along its own normal, which is also what a mesh without the set reads. Pure; ImportedModels runs it once per
/// skinned model when it builds the mesh.
/// </summary>
public static class OutlineNormals
{
    // A normal facing more than 120 degrees away from the vertex's own is the reversed back copy of a double-sided surface (or the far side of a
    // paper-thin part): averaged in, it would cancel the front and the hull would not push out at all, so it is left out.
    private const float Opposite = -0.5f;

    // Two normals this close (under about 0.8 degrees apart) are one: a UV seam splits a face's corner into vertices with the same normal, and
    // counting each copy would pull the average toward that face.
    private const float Same = 0.9999f;

    /// <summary>Each vertex's welded normal (xyz per vertex, unit length): the distinct normals of every vertex at the same position (within
    /// a millionth of the mesh's largest extent) that face less than 120 degrees from its own, averaged; its own normal when nothing else is
    /// there or the average cancels.</summary>
    public static float[] Smooth(float[] positions, float[] normals)
    {
        var count = positions.Length / 3;
        var smooth = new float[count * 3];
        if (count == 0) return smooth;
        float min = float.MaxValue, max = float.MinValue;
        foreach (var p in positions) { if (p < min) min = p; if (p > max) max = p; }
        var cell = Math.Max((max - min) * 1e-6f, 1e-7f);

        var groups = new Dictionary<(long, long, long), List<int>>();
        for (var v = 0; v < count; v++)
        {
            var key = ((long)Math.Round(positions[v * 3] / cell), (long)Math.Round(positions[v * 3 + 1] / cell), (long)Math.Round(positions[v * 3 + 2] / cell));
            if (!groups.TryGetValue(key, out var group)) groups[key] = group = new List<int>(2);
            group.Add(v);
        }

        var distinct = new List<int>();
        foreach (var group in groups.Values)
        {
            // The group's distinct normals once, then each vertex sums those that face its own way.
            distinct.Clear();
            foreach (var v in group)
            {
                var seen = false;
                foreach (var d in distinct) if (Dot(normals, v, d) > Same) { seen = true; break; }
                if (!seen) distinct.Add(v);
            }
            foreach (var v in group)
            {
                float x = 0f, y = 0f, z = 0f;
                foreach (var d in distinct)
                {
                    if (Dot(normals, v, d) <= Opposite) continue;
                    var l = Length(normals, d);
                    x += normals[d * 3] / l; y += normals[d * 3 + 1] / l; z += normals[d * 3 + 2] / l;
                }
                var length = MathF.Sqrt(x * x + y * y + z * z);
                if (length < 1e-4f) { var own = Length(normals, v); (x, y, z, length) = (normals[v * 3] / own, normals[v * 3 + 1] / own, normals[v * 3 + 2] / own, 1f); }
                smooth[v * 3] = x / length; smooth[v * 3 + 1] = y / length; smooth[v * 3 + 2] = z / length;
            }
        }
        return smooth;
    }

    /// <summary>The welded normals <paramref name="smooth"/> (xyz per vertex) in each vertex's tangent frame, octahedral in [-1, 1]² (two numbers
    /// per vertex, the mesh's second UV set): x along the tangent (xyzw per vertex), y along the bitangent cross(normal, tangent) * w, z along
    /// <paramref name="normals"/>, as Unity's shaders build the frame. A vertex whose welded normal is its own encodes to (0, 0).</summary>
    public static float[] Encode(float[] normals, float[] tangents, float[] smooth)
    {
        var count = normals.Length / 3;
        var codes = new float[count * 2];
        for (var v = 0; v < count; v++)
        {
            float nx = normals[v * 3], ny = normals[v * 3 + 1], nz = normals[v * 3 + 2];
            var nl = MathF.Sqrt(nx * nx + ny * ny + nz * nz);
            nx /= nl; ny /= nl; nz /= nl;
            float tx = tangents[v * 4], ty = tangents[v * 4 + 1], tz = tangents[v * 4 + 2], w = tangents[v * 4 + 3] < 0f ? -1f : 1f;
            // The tangent made square to the normal (Unity's is already; a degenerate one falls back to any square axis).
            var tn = tx * nx + ty * ny + tz * nz;
            tx -= nx * tn; ty -= ny * tn; tz -= nz * tn;
            var tl = MathF.Sqrt(tx * tx + ty * ty + tz * tz);
            if (tl < 1e-6f) { (tx, ty, tz) = MathF.Abs(nx) < 0.9f ? (0f, -nz, ny) : (nz, 0f, -nx); tl = MathF.Sqrt(tx * tx + ty * ty + tz * tz); }
            tx /= tl; ty /= tl; tz /= tl;
            float bx = (ny * tz - nz * ty) * w, by = (nz * tx - nx * tz) * w, bz = (nx * ty - ny * tx) * w;
            float sx = smooth[v * 3], sy = smooth[v * 3 + 1], sz = smooth[v * 3 + 2];
            (codes[v * 2], codes[v * 2 + 1]) = Octahedral(sx * tx + sy * ty + sz * tz, sx * bx + sy * by + sz * bz, sx * nx + sy * ny + sz * nz);
        }
        return codes;
    }

    /// <summary>A unit vector as two numbers in [-1, 1]²: (0, 0, 1) is (0, 0).</summary>
    public static (float X, float Y) Octahedral(float x, float y, float z)
    {
        var sum = MathF.Abs(x) + MathF.Abs(y) + MathF.Abs(z);
        x /= sum; y /= sum; z /= sum;
        return z >= 0f ? (x, y) : ((1f - MathF.Abs(y)) * (x >= 0f ? 1f : -1f), (1f - MathF.Abs(x)) * (y >= 0f ? 1f : -1f));
    }

    /// <summary>The inverse of <see cref="Octahedral"/>, as ToonOutlineNormal decodes it.</summary>
    public static (float X, float Y, float Z) FromOctahedral(float u, float v)
    {
        float x = u, y = v, z = 1f - MathF.Abs(u) - MathF.Abs(v);
        var fold = Math.Clamp(-z, 0f, 1f);
        x += x >= 0f ? -fold : fold;
        y += y >= 0f ? -fold : fold;
        var l = MathF.Sqrt(x * x + y * y + z * z);
        return (x / l, y / l, z / l);
    }

    private static float Length(float[] n, int a) => MathF.Sqrt(n[a * 3] * n[a * 3] + n[a * 3 + 1] * n[a * 3 + 1] + n[a * 3 + 2] * n[a * 3 + 2]);

    private static float Dot(float[] n, int a, int b) =>
        (n[a * 3] * n[b * 3] + n[a * 3 + 1] * n[b * 3 + 1] + n[a * 3 + 2] * n[b * 3 + 2]) / (Length(n, a) * Length(n, b));
}
