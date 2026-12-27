using System.Numerics;
using System.Text;
using System.Text.Json.Nodes;

namespace ForgeDesktop.Backend;

// Minimal glTF 2.0 binary writer. Unity -> glTF negates Z, flips triangle winding and V.
public sealed class GlbWriter
{
    readonly MemoryStream _bin = new();
    readonly JsonArray _views = new(), _accessors = new(), _meshes = new(), _materials = new(), _nodes = new();
    readonly Dictionary<string, int> _materialIndex = new();
    readonly HashSet<string> _names = new();
    readonly string _generator;

    public GlbWriter(string generator = "ForgeDesktop") => _generator = generator;

    int View(byte[] data, int? target)
    {
        while (_bin.Length % 4 != 0) _bin.WriteByte(0);
        var view = new JsonObject { ["buffer"] = 0, ["byteOffset"] = _bin.Length, ["byteLength"] = data.Length };
        if (target != null) view["target"] = target;
        _bin.Write(data);
        _views.Add(view);
        return _views.Count - 1;
    }

    int Accessor(float[] data, int components, string type, bool minMax = false)
    {
        var bytes = new byte[data.Length * 4];
        Buffer.BlockCopy(data, 0, bytes, 0, bytes.Length);
        var acc = new JsonObject { ["bufferView"] = View(bytes, 34962), ["componentType"] = 5126, ["count"] = data.Length / components, ["type"] = type };
        if (minMax)
        {
            var min = new JsonArray(); var max = new JsonArray();
            for (int c = 0; c < components; c++)
            {
                float lo = float.MaxValue, hi = float.MinValue;
                for (int i = c; i < data.Length; i += components) { lo = Math.Min(lo, data[i]); hi = Math.Max(hi, data[i]); }
                min.Add(lo); max.Add(hi);
            }
            acc["min"] = min; acc["max"] = max;
        }
        _accessors.Add(acc);
        return _accessors.Count - 1;
    }

    int Indices(int[] idx)
    {
        var bytes = new byte[idx.Length * 4];
        Buffer.BlockCopy(idx, 0, bytes, 0, bytes.Length);
        _accessors.Add(new JsonObject { ["bufferView"] = View(bytes, 34963), ["componentType"] = 5125, ["count"] = idx.Length, ["type"] = "SCALAR" });
        return _accessors.Count - 1;
    }

    int Material(string name)
    {
        if (_materialIndex.TryGetValue(name, out var i)) return i;
        _materials.Add(new JsonObject { ["name"] = name, ["pbrMetallicRoughness"] = new JsonObject { ["metallicFactor"] = 0.0, ["roughnessFactor"] = 0.6 } });
        return _materialIndex[name] = _materials.Count - 1;
    }

    public int Mesh(MeshData m, IReadOnlyList<string> materials)
    {
        var attrs = new JsonObject { ["POSITION"] = Accessor(m.Positions.SelectMany(p => new[] { p.X, p.Y, -p.Z }).ToArray(), 3, "VEC3", true) };
        if (m.Normals != null) attrs["NORMAL"] = Accessor(m.Normals.SelectMany(p => Normalize(new Vector3(p.X, p.Y, -p.Z))).ToArray(), 3, "VEC3");
        if (m.Tangents != null) attrs["TANGENT"] = Accessor(m.Tangents.SelectMany(t => Normalize(new Vector3(t.X, t.Y, -t.Z)).Append(t.W < 0 ? 1f : -1f)).ToArray(), 4, "VEC4");
        if (m.Uv0 != null) attrs["TEXCOORD_0"] = Accessor(m.Uv0.SelectMany(u => new[] { u.X, 1 - u.Y }).ToArray(), 2, "VEC2");
        var prims = new JsonArray();
        for (int s = 0; s < m.SubMeshes.Count; s++)
        {
            var idx = (int[])m.SubMeshes[s].Clone();
            for (int i = 0; i + 2 < idx.Length; i += 3) (idx[i + 1], idx[i + 2]) = (idx[i + 2], idx[i + 1]);
            var prim = new JsonObject { ["attributes"] = attrs.DeepClone(), ["indices"] = Indices(idx) };
            if (s < materials.Count && materials[s] != "") prim["material"] = Material(materials[s]);
            prims.Add(prim);
        }
        _meshes.Add(new JsonObject { ["name"] = m.Name, ["primitives"] = prims });
        return _meshes.Count - 1;
    }

    static float[] Normalize(Vector3 v)
    {
        v = v.LengthSquared() > 0 ? Vector3.Normalize(v) : Vector3.UnitY;
        return [v.X, v.Y, v.Z];
    }

    public int Node(string name, Vector3 pos, Quaternion rot, Vector3 scale, int? mesh, List<int> children, JsonObject? extras = null)
    {
        var unique = name;
        for (int k = 2; !_names.Add(unique); k++) unique = $"{name} ({k})";
        var node = new JsonObject
        {
            ["name"] = unique,
            ["translation"] = new JsonArray(pos.X, pos.Y, -pos.Z),
            ["rotation"] = new JsonArray(-rot.X, -rot.Y, rot.Z, rot.W),
            ["scale"] = new JsonArray(scale.X, scale.Y, scale.Z),
        };
        if (mesh != null) node["mesh"] = mesh;
        if (children.Count > 0) node["children"] = new JsonArray(children.Select(c => (JsonNode)c).ToArray());
        if (extras != null) node["extras"] = extras;
        _nodes.Add(node);
        return _nodes.Count - 1;
    }

    public string NodeName(int index) => (string)_nodes[index]!["name"]!;

    public void Save(string path, int root)
    {
        var json = new JsonObject
        {
            ["asset"] = new JsonObject { ["version"] = "2.0", ["generator"] = _generator },
            ["scene"] = 0,
            ["scenes"] = new JsonArray(new JsonObject { ["nodes"] = new JsonArray(root) }),
            ["nodes"] = _nodes,
            ["meshes"] = _meshes,
            ["materials"] = _materials,
            ["accessors"] = _accessors,
            ["bufferViews"] = _views,
            ["buffers"] = new JsonArray(new JsonObject { ["byteLength"] = _bin.Length }),
        };
        if (_materials.Count == 0) json.Remove("materials");
        if (_meshes.Count == 0) { json.Remove("meshes"); json.Remove("accessors"); json.Remove("bufferViews"); json.Remove("buffers"); }
        var text = Encoding.UTF8.GetBytes(json.ToJsonString());
        int jsonLen = (text.Length + 3) & ~3, binLen = (int)((_bin.Length + 3) & ~3);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        using var f = File.Create(path);
        using var w = new BinaryWriter(f);
        w.Write(0x46546C67u); w.Write(2u); w.Write((uint)(12 + 8 + jsonLen + (binLen > 0 ? 8 + binLen : 0)));
        w.Write((uint)jsonLen); w.Write(0x4E4F534Au); w.Write(text); for (int i = text.Length; i < jsonLen; i++) w.Write((byte)' ');
        if (binLen > 0)
        {
            w.Write((uint)binLen); w.Write(0x004E4942u); w.Write(_bin.ToArray()); for (long i = _bin.Length; i < binLen; i++) w.Write((byte)0);
        }
    }
}
