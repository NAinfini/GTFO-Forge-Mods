using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using ForgeVisual;

namespace ForgeCore.Tests;

/// <summary>The drawing-program catalogue (Visual/Data/fx-programs.json) is the one source of the procedural shader's programs: it parses, every
/// program it names has its function in the shared program source, a broken catalogue is refused, and the shipped shader bundle was built
/// from the sources in Git (the build's source hash); and the toon outline's welded normals (<see cref="OutlineChecks"/>).</summary>
internal static class ProceduralChecks
{
    internal static void Run(Action<bool, string> check)
    {
        var visual = Path.Combine(Root(), "Mods", "ForgeCore", "Visual");
        var shaders = Path.Combine(visual, "tools", "shaders");
        var json = File.ReadAllText(Path.Combine(visual, "Data", "fx-programs.json"));
        var programs = File.ReadAllText(Path.Combine(shaders, "ForgeFxPrograms.hlsl"));

        var catalog = ProceduralCatalog.Parse(json);
        check(catalog.Programs.Count > 0 && catalog.Transform.Count == ProceduralCatalog.TransformNames.Length, "procedural: the catalogue parses");
        foreach (var program in catalog.Programs)
            check(Regex.IsMatch(programs, @"float4\s+fx_" + program.Name + @"\s*\(\s*FxIn\s+i\s*\)"), "procedural: program " + program.Name + " has its function in ForgeFxPrograms.hlsl");

        // A deliberately broken catalogue must be refused.
        var first = Regex.Match(json, "\"params\": \\[");
        string Broken(string from, string to) { var at = json.IndexOf(from, StringComparison.Ordinal); return json[..at] + to + json[(at + from.Length)..]; }
        var nine = string.Join(", ", Enumerable.Range(0, 9).Select(i => "{ \"name\": \"p" + i + "\", \"label\": { \"en\": \"a\", \"zh\": \"a\" }, \"unit\": \"x\", \"min\": 0, \"max\": 1, \"step\": 0.1, \"default\": 0 }"));
        foreach (var (label, text) in new[]
                 {
                     ("nine numbers", json[..(first.Index + first.Length)] + nine + "], \"unused\": [" + json[(first.Index + first.Length)..]),
                     ("a default outside its range", Broken("\"default\": 12", "\"default\": 99")),
                     ("a program listed twice", Broken("\"name\": \"scanlines\"", "\"name\": \"flowLines\"")),
                     ("a colour that is no hex", Broken("\"#55E0FFFF\"", "\"cyan\"")),
                     ("another version", Broken("\"version\": \"1.0.0\"", "\"version\": 1")),
                 })
            check(Refused(text), "procedural: a catalogue with " + label + " is refused");

        // The shipped bundle matches its sources (ForgeVisualShaderBuild.cs hashes the shaders, then the toon include, the programs and the
        // catalogue's program names in order: what reaches the shaders, so the catalogue's version, labels and defaults never call for a rebuild).
        var all = new StringBuilder();
        foreach (var name in new[] { "ForgeVisualParticle.shader", "ForgeVisualMarker.shader", "ForgeVisualOutline.shader", "ForgeVisualProcedural.shader",
                     "ForgeVisualToonForward.shader", "ForgeVisualToonDeferred.shader", "ForgeVisualToonOverlay.shader", "ForgeVisualLitCutout.shader", "ForgeToon.hlsl" })
            all.Append(File.ReadAllText(Path.Combine(shaders, name)).Replace("\r\n", "\n"));
        all.Append(programs.Replace("\r\n", "\n")).Append(string.Join("\n", catalog.Programs.Select(p => p.Name)));
        var sha = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(all.ToString()))).ToLowerInvariant();
        var generated = File.ReadAllText(Path.Combine(visual, "Native", "ShaderBundle.Generated.cs"));
        check(generated.Contains("\"" + sha + "\"", StringComparison.Ordinal), "procedural: the shader bundle is built from the sources in Git (rerun build_shaders.ps1)");

        OutlineChecks(check);
    }

    /// <summary>The toon outline's welded normals (OutlineNormals, the core algorithm of the outline hull): on a cube drawn with hard edges (24
    /// vertices, each corner three with the three faces' normals) plus a double-sided quad (front and reversed back copy at the same points),
    /// the vertices at one corner push along one shared diagonal after welding and the tangent-frame code (decoded as the shader does) gives that
    /// back, while the quad's two copies keep their own opposite normals.</summary>
    private static void OutlineChecks(Action<bool, string> check)
    {
        var positions = new List<float>();
        var normals = new List<float>();
        var tangents = new List<float>();
        void Vertex(float px, float py, float pz, float nx, float ny, float nz, float tx, float ty, float tz)
        {
            positions.AddRange(new[] { px, py, pz });
            normals.AddRange(new[] { nx, ny, nz });
            tangents.AddRange(new[] { tx, ty, tz, 1f });
        }
        // Each face: its normal axis and sign, a tangent along another axis, four corners.
        for (var axis = 0; axis < 3; axis++)
            foreach (var sign in new[] { -1f, 1f })
            {
                var t = (axis + 1) % 3;
                var b = (axis + 2) % 3;
                foreach (var (u, v) in new[] { (-1f, -1f), (1f, -1f), (1f, 1f), (-1f, 1f) })
                {
                    var p = new float[3]; var n = new float[3]; var tan = new float[3];
                    p[axis] = sign; p[t] = u; p[b] = v; n[axis] = sign; tan[t] = 1f;
                    Vertex(p[0], p[1], p[2], n[0], n[1], n[2], tan[0], tan[1], tan[2]);
                }
            }
        var quad = positions.Count / 3;
        foreach (var (u, v) in new[] { (-1f, -1f), (1f, -1f), (1f, 1f), (-1f, 1f) }) Vertex(u, v, 5f, 0f, 0f, 1f, 1f, 0f, 0f);
        foreach (var (u, v) in new[] { (-1f, -1f), (1f, -1f), (1f, 1f), (-1f, 1f) }) Vertex(u, v, 5f, 0f, 0f, -1f, 1f, 0f, 0f);
        // A single-sided fin meeting the quad's second corner (1, -1) at a right angle, facing +x.
        Vertex(1f, -1f, 5f, 1f, 0f, 0f, 0f, 1f, 0f);

        var p3 = positions.ToArray();
        var n3 = normals.ToArray();
        var smooth = OutlineNormals.Smooth(p3, n3);
        var codes = OutlineNormals.Encode(n3, tangents.ToArray(), smooth);
        var cornersAgree = true;
        var decodedAgree = true;
        var third = 1f / MathF.Sqrt(3f);
        for (var a = 0; a < quad; a++)
        {
            // The diagonal through this vertex's corner.
            float ex = MathF.Sign(p3[a * 3]) * third, ey = MathF.Sign(p3[a * 3 + 1]) * third, ez = MathF.Sign(p3[a * 3 + 2]) * third;
            cornersAgree &= MathF.Abs(smooth[a * 3] - ex) < 1e-4f && MathF.Abs(smooth[a * 3 + 1] - ey) < 1e-4f && MathF.Abs(smooth[a * 3 + 2] - ez) < 1e-4f;
            // The shader's decode: tangent-frame code back to object space.
            var (x, y, z) = OutlineNormals.FromOctahedral(codes[a * 2], codes[a * 2 + 1]);
            float nx = n3[a * 3], ny = n3[a * 3 + 1], nz = n3[a * 3 + 2];
            float tx = tangents[a * 4], ty = tangents[a * 4 + 1], tz = tangents[a * 4 + 2];
            float bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
            float ox = x * tx + y * bx + z * nx, oy = x * ty + y * by + z * ny, oz = x * tz + y * bz + z * nz;
            decodedAgree &= MathF.Abs(ox - ex) < 1e-3f && MathF.Abs(oy - ey) < 1e-3f && MathF.Abs(oz - ez) < 1e-3f;
        }
        check(cornersAgree, "outline normals: the three vertices at each hard cube corner push along the same diagonal");
        check(decodedAgree, "outline normals: the tangent-frame code decodes, as the shader does, to the welded normal");
        var ownKept = true;
        foreach (var a in new[] { quad, quad + 2, quad + 3, quad + 4, quad + 6, quad + 7 })
            ownKept &= MathF.Abs(smooth[a * 3 + 2] - n3[a * 3 + 2]) < 1e-5f && MathF.Abs(codes[a * 2]) < 1e-5f && MathF.Abs(codes[a * 2 + 1]) < 1e-5f;
        // Where the fin meets it, each copy welds with the fin only, never with its own reversed copy: front (1, 0, 1), back (1, 0, -1).
        var half = 1f / MathF.Sqrt(2f);
        bool At(int a, float x, float z) => MathF.Abs(smooth[a * 3] - x) < 1e-4f && MathF.Abs(smooth[a * 3 + 1]) < 1e-4f && MathF.Abs(smooth[a * 3 + 2] - z) < 1e-4f;
        check(ownKept && At(quad + 1, half, half) && At(quad + 5, half, -half),
            "outline normals: a double-sided surface's front and back copies never weld with each other (own normal, code (0, 0), alone; with the fin, each its own side)");
    }

    private static bool Refused(string json)
    {
        try { ProceduralCatalog.Parse(json); return false; }
        catch (FormatException) { return true; }
    }

    private static string Root()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
            if (Directory.Exists(Path.Combine(d.FullName, "Mods", "ForgeCore", "Visual"))) return d.FullName;
        throw new DirectoryNotFoundException("the repository root above " + AppContext.BaseDirectory);
    }
}
