using System.Numerics;
using AssetsTools.NET;
using AssetsTools.NET.Extra;
using AssetsTools.NET.Texture;

namespace ForgeSkin.Backend;

// A prefab's transform tree with renderers, read from the game. Local TRS in Unity space.
public sealed class Node
{
    public string Name = "";
    public Vector3 Position;
    public Quaternion Rotation = Quaternion.Identity;
    public Vector3 Scale = Vector3.One;
    public List<Node> Children = new();
    public Node? Parent;
    public MeshRef? Mesh;
    public List<MaterialRef> Materials = new();
    public bool Active = true;
    public string? Part; // catalog part id on part roots
    public string? Point; // which of the gear's hold points this node is (Assembly.Points), or "light" (Unity.LightPoint), else null
    public bool Skinned; // its renderer is a SkinnedMeshRenderer (a part layout cannot swap its model: the plugin swaps MeshFilters)
    public long TransformId; // its Transform's path id in its file (references from the prefab's scripts name it)
    public long[]? LightAlign; // on a GearPartFlashlight's object: the path ids its m_lightAlign may be (Unity.LightPoint picks)

    public void ResetRoot(string part)
    {
        Position = Vector3.Zero;
        Rotation = Quaternion.Identity;
        Scale = Vector3.One;
        Part = part;
    }

    public void Attach(Node parent)
    {
        Parent = parent;
        parent.Children.Add(this);
    }

    public Matrix4x4 Local => Matrix4x4.CreateScale(Scale) * Matrix4x4.CreateFromQuaternion(Rotation) * Matrix4x4.CreateTranslation(Position);
    public Matrix4x4 World => Parent == null ? Local : Local * Parent.World;

    public IEnumerable<Node> All() => Children.SelectMany(c => c.All()).Prepend(this);
    public Node? Find(string name) => All().FirstOrDefault(n => n.Name == name);
}

public sealed record MeshRef(AssetsFileInstance File, long PathId, string Name);
public sealed record MaterialRef(AssetsFileInstance File, long PathId, string Name);

public sealed class MeshData
{
    public string Name = "";
    public Vector3[] Positions = [];
    public Vector3[]? Normals;
    public Vector4[]? Tangents;
    public Vector2[]? Uv0;
    public Vector4[]? Colors; // vertex colours; GTFO/BlendHS reads its layer masks from them
    public List<int[]> SubMeshes = new(); // triangle indices per submesh, absolute vertex indices
    // A skinned mesh: per vertex four bone weights and four indices into the renderer's bones, and per bone the matrix from mesh space
    // into that bone's space at bind (as System.Numerics takes it: Vector3.Transform(vertex, BindPoses[bone])).
    public float[]? BoneWeights;
    public int[]? BoneIndices;
    public Matrix4x4[]? BindPoses;
}

public sealed class MaterialData
{
    public string Name = "";
    public string Shader = "";
    public HashSet<string> Hdr = new(); // its shader's [HDR] colour properties (ForgeVisual.ColourSpace)
    public HashSet<string> BlackTextures = new(); // its shader's texture properties that default to black (a slot the material leaves empty reads black)
    public Dictionary<string, TexRef> Textures = new();
    public Dictionary<string, float> Floats = new();
    public Dictionary<string, float[]> Colors = new();
    public List<string> Keywords = new();
    public int RenderQueue = -1; // m_CustomRenderQueue; -1 = the shader's own queue
    public int? ShaderQueue; // the shader's own queue (its first subshader's "Queue" tag), null when it sets none
    public (int Src, int Dst)? Blend; // the colour blend of the shader's first drawing pass (UnityEngine.Rendering.BlendMode), the material's value where the shader names a property
}

public sealed record TexRef(AssetsFileInstance File, long PathId, float[] Scale, float[] Offset);

public static class Unity
{
    public static Node LoadPrefab(GameAssets g, GameAssets.AssetRef prefab)
    {
        var root = LoadGameObject(g, g.Load(prefab.File), prefab.PathId, null);
        LightPoint(root);
        return root;
    }

    // The flashlight's light: the game moves the player's light to the node GearPartFlashlight.m_lightAlign names, every frame. The
    // script's fields are read by hand (no type tree): m_lightAlign is the first serialized PPtr, after the m_emitterMeshes array
    // when that is serialized, so both places are tried and the one that names a Transform of this prefab wins. When neither does,
    // the node named Spot (where the game's flashlights keep it) is taken and that is logged.
    static void LightPoint(Node root)
    {
        foreach (var owner in root.All().Where(n => n.LightAlign != null).ToList())
        {
            var light = owner.LightAlign!.Select(id => root.All().FirstOrDefault(n => n.TransformId == id)).FirstOrDefault(n => n != null);
            if (light == null)
            {
                light = root.Find("Spot");
                Log.Write($"flashlight {root.Name}: m_lightAlign of {owner.Name} names no transform of the prefab; " + (light != null ? "took the node named Spot" : "no node named Spot either, so no light point"));
            }
            if (light != null) light.Point = "light";
        }
    }

    static Node LoadGameObject(GameAssets g, AssetsFileInstance file, long pathId, Node? parent)
    {
        var go = g.Field(file, pathId);
        var node = new Node { Name = go["m_Name"].AsString, Parent = parent, Active = go["m_IsActive"].AsBool };
        foreach (var comp in go["m_Component.Array"].Children)
        {
            var at = g.Resolve(file, comp["component"]);
            var info = GameAssets.Info(at.File, at.PathId);
            switch ((AssetClassID)info.TypeId)
            {
                case AssetClassID.Transform:
                    var t = g.Field(at);
                    node.Position = V3(t["m_LocalPosition"]);
                    node.Rotation = new Quaternion(t["m_LocalRotation.x"].AsFloat, t["m_LocalRotation.y"].AsFloat, t["m_LocalRotation.z"].AsFloat, t["m_LocalRotation.w"].AsFloat);
                    node.Scale = V3(t["m_LocalScale"]);
                    node.TransformId = at.PathId;
                    foreach (var child in t["m_Children.Array"].Children)
                    {
                        var ct = g.Resolve(at.File, child);
                        var cgo = g.Resolve(ct.File, g.Field(ct)["m_GameObject"]);
                        node.Children.Add(LoadGameObject(g, cgo.File, cgo.PathId, node));
                    }
                    break;
                case AssetClassID.MeshFilter:
                    node.Mesh ??= MeshRefOf(g, at.File, g.Field(at)["m_Mesh"]);
                    break;
                case AssetClassID.SkinnedMeshRenderer:
                    var smr = g.Field(at);
                    node.Mesh = MeshRefOf(g, at.File, smr["m_Mesh"]);
                    node.Materials = MaterialsOf(g, at.File, smr);
                    node.Skinned = true;
                    break;
                case AssetClassID.MonoBehaviour:
                    if (g.ScriptName(at.File, g.Field(at)) == "GearPartFlashlight") node.LightAlign = LightAlignIds(at.File, info);
                    break;
                case AssetClassID.MeshRenderer:
                    var mr = g.Field(at);
                    if (mr["m_Enabled"].AsBool) node.Materials = MaterialsOf(g, at.File, mr);
                    break;
            }
        }
        return node;
    }

    // Where m_lightAlign may sit after the script header: first, or after a PPtr array (count, then 12 bytes each). A reference to
    // another file cannot be a node of the prefab and is left out.
    static long[] LightAlignIds(AssetsFileInstance file, AssetFileInfo info)
    {
        var r = GameAssets.MonoReader(file, info);
        long start = r.Position, end = info.GetAbsoluteByteOffset(file.file) + info.ByteSize;
        var ids = new List<long>();
        void PPtrAt(long at)
        {
            if (at + 12 > end) return;
            r.Position = at;
            int fileId = r.ReadInt32();
            long pathId = r.ReadInt64();
            if (fileId == 0 && pathId != 0) ids.Add(pathId);
        }
        PPtrAt(start);
        r.Position = start;
        if (start + 4 <= end && r.ReadInt32() is var count and >= 0 && start + 4 + count * 12L <= end) PPtrAt(start + 4 + count * 12L);
        return ids.ToArray();
    }

    static MeshRef? MeshRefOf(GameAssets g, AssetsFileInstance file, AssetTypeValueField pptr)
    {
        var at = g.Resolve(file, pptr);
        return at.PathId == 0 ? null : new MeshRef(at.File, at.PathId, g.Field(at)["m_Name"].AsString);
    }

    static List<MaterialRef> MaterialsOf(GameAssets g, AssetsFileInstance file, AssetTypeValueField renderer) =>
        renderer["m_Materials.Array"].Children.Select(m => g.Resolve(file, m))
            .Select(at => at.PathId == 0 ? new MaterialRef(at.File, 0, "") : new MaterialRef(at.File, at.PathId, g.Field(at)["m_Name"].AsString))
            .ToList();

    static Vector3 V3(AssetTypeValueField f) => new(f["x"].AsFloat, f["y"].AsFloat, f["z"].AsFloat);

    public static MaterialData ReadMaterial(GameAssets g, MaterialRef m)
    {
        var f = g.Field(m.File, m.PathId);
        var data = new MaterialData { Name = f["m_Name"].AsString };
        var shader = g.Resolve(m.File, f["m_Shader"]);
        if (shader.PathId != 0) (data.Shader, data.Hdr, data.BlackTextures) = (g.Field(shader)["m_ParsedForm.m_Name"].AsString, HdrColours(g.Field(shader)), BlackTextures(g.Field(shader)));
        data.RenderQueue = f["m_CustomRenderQueue"].AsInt;
        data.Keywords = f["m_ShaderKeywords"].AsString.Split(' ', StringSplitOptions.RemoveEmptyEntries).ToList();
        var props = f["m_SavedProperties"];
        foreach (var e in props["m_TexEnvs.Array"].Children)
        {
            var tex = g.Resolve(m.File, e["second.m_Texture"]);
            if (tex.PathId == 0) continue;
            data.Textures[e["first"].AsString] = new TexRef(tex.File, tex.PathId,
                [e["second.m_Scale.x"].AsFloat, e["second.m_Scale.y"].AsFloat], [e["second.m_Offset.x"].AsFloat, e["second.m_Offset.y"].AsFloat]);
        }
        foreach (var e in props["m_Floats.Array"].Children) data.Floats[e["first"].AsString] = e["second"].AsFloat;
        foreach (var e in props["m_Colors.Array"].Children)
            data.Colors[e["first"].AsString] = [e["second.r"].AsFloat, e["second.g"].AsFloat, e["second.b"].AsFloat, e["second.a"].AsFloat];
        if (shader.PathId != 0) ShaderState(g.Field(shader), data);
        return data;
    }

    static readonly Dictionary<string, int> Queues = new() { ["Background"] = 1000, ["Geometry"] = 2000, ["AlphaTest"] = 2450, ["Transparent"] = 3000, ["Overlay"] = 4000 };

    // How the shader itself draws, for a material that leaves it to the shader (no keyword, _Mode or custom queue says so): the
    // "Queue" tag of its first subshader ("Transparent+1" is 3001) and the blend of that subshader's first pass that draws colour
    // (a shader's own pass, not a shadow caster or meta pass) into its first target (the colour, or a deferred decal's albedo),
    // each factor the material's float where the shader names a property (GTFO/MeshDecal: _SrcBlend0, _DstBlend0).
    static void ShaderState(AssetTypeValueField shader, MaterialData d)
    {
        static string? Tag(AssetTypeValueField tags, string key) => tags["tags.Array"].Children.FirstOrDefault(t => t["first"].AsString == key)?["second"].AsString;
        var sub = shader["m_ParsedForm.m_SubShaders.Array"].Children.FirstOrDefault();
        if (sub == null) return;
        if (Tag(sub["m_Tags"], "Queue") is { } q)
        {
            var at = q.IndexOfAny(['+', '-']);
            int offset = 0;
            if (Queues.TryGetValue(at < 0 ? q : q[..at], out var b) && (at < 0 || int.TryParse(q[at..], out offset)))
                d.ShaderQueue = b + offset;
            else Log.Write($"material {d.Name}: shader queue tag \"{q}\" not understood, taken as the shader's default");
        }
        var pass = sub["m_Passes.Array"].Children.FirstOrDefault(p => p["m_Type"].AsInt == 0 && Tag(p["m_State.m_Tags"], "LightMode") is not ("ShadowCaster" or "Meta"));
        if (pass == null) return;
        int Factor(AssetTypeValueField v) => (int)(v["name"].AsString is { Length: > 0 } n && d.Floats.TryGetValue(n, out var f) ? f : v["val"].AsFloat);
        d.Blend = (Factor(pass["m_State.rtBlend0.srcBlend"]), Factor(pass["m_State.rtBlend0.destBlend"]));
    }

    // The colour properties a shader marks [HDR], which Unity passes to it as they are set (ForgeVisual.ColourSpace).
    public static HashSet<string> HdrColours(AssetTypeValueField shader) =>
        shader["m_ParsedForm.m_PropInfo.m_Props.Array"].Children.Where(p => (p["m_Flags"].AsUInt & 16) != 0).Select(p => p["m_Name"].AsString).ToHashSet();

    static HashSet<string> BlackTextures(AssetTypeValueField shader) =>
        shader["m_ParsedForm.m_PropInfo.m_Props.Array"].Children.Where(p => p["m_DefTexture.m_DefaultName"].AsString == "black").Select(p => p["m_Name"].AsString).ToHashSet();

    // Decoded RGBA8, top row first.
    public static (int Width, int Height, byte[] Rgba, string Name) ReadTexture(GameAssets g, TexRef t) => DecodeTexture(LoadTexture(g, t));

    // The texture's header and encoded pixels: reads the game files, so it needs the game reader.
    public static (TextureFile Tex, byte[] Pixels) LoadTexture(GameAssets g, TexRef t)
    {
        var tex = TextureFile.ReadTextureFile(g.Field(t.File, t.PathId));
        return (tex, tex.FillPictureData(g.StreamRoot(t.File)));
    }

    // Decoding is pure CPU work on the loaded bytes and may run on any thread.
    public static (int Width, int Height, byte[] Rgba, string Name) DecodeTexture((TextureFile Tex, byte[] Pixels) loaded)
    {
        var (tex, pixels) = loaded;
        var raw = tex.DecodeTextureRaw(pixels, false);
        int w = tex.m_Width, h = tex.m_Height, row = w * 4;
        var rgba = new byte[row * h];
        for (int y = 0; y < h; y++) Buffer.BlockCopy(raw, (h - 1 - y) * row, rgba, y * row, row);
        return (w, h, rgba, tex.m_Name);
    }

    // Unity 2019.4 Mesh: vertex channels across up to 4 streams (each stream 16-byte aligned), 16/32-bit index buffer.
    public static MeshData ReadMesh(GameAssets g, MeshRef m) => ReadMesh(g.Field(m.File, m.PathId), (name, offset, size) =>
    {
        using var fs = File.OpenRead(Path.Combine(g.DataDir, name));
        fs.Position = offset;
        var data = new byte[size];
        fs.ReadExactly(data);
        return data;
    });

    // `stream` reads vertex data kept outside the object: the stream file's name (no folder), offset and size.
    public static MeshData ReadMesh(AssetTypeValueField f, Func<string, long, int, byte[]> stream)
    {
        var mesh = new MeshData { Name = f["m_Name"].AsString };
        var vd = f["m_VertexData"];
        int count = (int)vd["m_VertexCount"].AsUInt;
        byte[] data = vd["m_DataSize"].AsByteArray;
        var streamed = f["m_StreamData"];
        if (data.Length == 0 && streamed["size"].AsUInt > 0)
            data = stream(Path.GetFileName(streamed["path"].AsString), (long)streamed["offset"].AsULong, (int)streamed["size"].AsUInt);
        if (f["m_CompressedMesh.m_Vertices.m_NumItems"].AsUInt > 0)
            throw new BackendException("bad-mesh", $"{mesh.Name}: compressed meshes are not supported");

        var channels = vd["m_Channels.Array"].Children
            .Select(c => (Stream: c["stream"].AsByte, Offset: c["offset"].AsByte, Format: c["format"].AsByte, Dim: c["dimension"].AsByte & 0xF))
            .ToArray();
        int streams = channels.Where(c => c.Dim > 0).Select(c => c.Stream + 1).DefaultIfEmpty(0).Max();
        var stride = new int[streams];
        var start = new int[streams];
        foreach (var c in channels.Where(c => c.Dim > 0))
            stride[c.Stream] = Math.Max(stride[c.Stream], c.Offset + FormatSize(c.Format) * c.Dim);
        for (int s = 0, pos = 0; s < streams; s++)
        {
            start[s] = pos;
            pos += stride[s] * count;
            pos = (pos + 15) & ~15;
        }

        float[]? Channel(int index, out int dim)
        {
            dim = 0;
            if (index >= channels.Length || channels[index].Dim == 0) return null;
            var c = channels[index];
            dim = c.Dim;
            var result = new float[count * dim];
            int size = FormatSize(c.Format);
            for (int v = 0; v < count; v++)
                for (int d = 0; d < dim; d++)
                    result[v * dim + d] = ReadComponent(data, start[c.Stream] + v * stride[c.Stream] + c.Offset + d * size, c.Format);
            return result;
        }

        var pos3 = Channel(0, out int pd)!;
        mesh.Positions = Enumerable.Range(0, count).Select(i => new Vector3(pos3[i * pd], pos3[i * pd + 1], pos3[i * pd + 2])).ToArray();
        if (Channel(1, out int nd) is { } n) mesh.Normals = Enumerable.Range(0, count).Select(i => new Vector3(n[i * nd], n[i * nd + 1], n[i * nd + 2])).ToArray();
        if (Channel(2, out int td) is { } t && td == 4) mesh.Tangents = Enumerable.Range(0, count).Select(i => new Vector4(t[i * 4], t[i * 4 + 1], t[i * 4 + 2], t[i * 4 + 3])).ToArray();
        if (Channel(3, out int cd) is { } col && cd == 4) mesh.Colors = Enumerable.Range(0, count).Select(i => new Vector4(col[i * 4], col[i * 4 + 1], col[i * 4 + 2], col[i * 4 + 3])).ToArray();
        if (Channel(4, out int ud) is { } u) mesh.Uv0 = Enumerable.Range(0, count).Select(i => new Vector2(u[i * ud], u[i * ud + 1])).ToArray();
        if (Channel(12, out int wd) is { } weights && Channel(13, out int id) is { } bones && wd == 4 && id == 4)
        {
            mesh.BoneWeights = weights;
            mesh.BoneIndices = Array.ConvertAll(bones, b => (int)b);
            // Unity writes column vectors (e<row><column>); System.Numerics takes row vectors, so the matrix is transposed.
            mesh.BindPoses = f["m_BindPose.Array"].Children.Select(b => new Matrix4x4(
                b["e00"].AsFloat, b["e10"].AsFloat, b["e20"].AsFloat, b["e30"].AsFloat, b["e01"].AsFloat, b["e11"].AsFloat, b["e21"].AsFloat, b["e31"].AsFloat,
                b["e02"].AsFloat, b["e12"].AsFloat, b["e22"].AsFloat, b["e32"].AsFloat, b["e03"].AsFloat, b["e13"].AsFloat, b["e23"].AsFloat, b["e33"].AsFloat)).ToArray();
        }

        bool wide = f["m_IndexFormat"].AsInt == 1;
        var ib = f["m_IndexBuffer.Array"].AsByteArray;
        foreach (var sm in f["m_SubMeshes.Array"].Children)
        {
            if (sm["topology"].AsInt != 0) continue; // triangles only
            int first = (int)sm["firstByte"].AsUInt / (wide ? 4 : 2), n2 = (int)sm["indexCount"].AsUInt, baseVertex = (int)sm["baseVertex"].AsUInt;
            var idx = new int[n2];
            for (int i = 0; i < n2; i++)
                idx[i] = baseVertex + (wide ? (int)BitConverter.ToUInt32(ib, (first + i) * 4) : BitConverter.ToUInt16(ib, (first + i) * 2));
            mesh.SubMeshes.Add(idx);
        }
        return mesh;
    }

    /// <summary>
    /// The mesh a Unity AssetBundle gives for AssetBundle.LoadAsset&lt;Mesh&gt;(`asset`) (a Skins mesh target): the first Mesh among the
    /// bundle's entries whose path is `asset`, or whose file name is `asset` with or without its extension, ignoring case. Null when
    /// the bundle has none; a file that is not a bundle throws.
    /// </summary>
    public static MeshData? ReadBundleMesh(string bundlePath, string asset)
    {
        var am = new AssetsManager();
        try
        {
            var bundle = am.LoadBundleFile(bundlePath, true);
            var dirs = bundle.file.BlockAndDirInfo.DirectoryInfos;
            byte[] Stream(string name, long offset, int size)
            {
                var dir = dirs.FirstOrDefault(d => d.Name.Equals(name, StringComparison.OrdinalIgnoreCase))
                    ?? throw new BackendException("bad-mesh", $"{Path.GetFileName(bundlePath)}: vertex data {name} is not in the bundle");
                var r = bundle.file.DataReader;
                r.Position = dir.Offset + offset;
                return r.ReadBytes(size);
            }
            bool Named(string path)
            {
                var file = path.Replace('\\', '/');
                file = file[(file.LastIndexOf('/') + 1)..];
                return asset.Equals(path, StringComparison.OrdinalIgnoreCase) || asset.Equals(file, StringComparison.OrdinalIgnoreCase)
                    || asset.Equals(Path.GetFileNameWithoutExtension(file), StringComparison.OrdinalIgnoreCase);
            }
            for (int i = 0; i < dirs.Count; i++)
            {
                if (!bundle.file.IsAssetsFile(i)) continue;
                var inst = am.LoadAssetsFileFromBundle(bundle, i, false);
                if (!inst.file.Metadata.TypeTreeEnabled)
                {
                    var version = inst.file.Metadata.UnityVersion;
                    GameAssets.UseClassDatabase(am, version is { Length: > 0 } && !version.StartsWith("0.") ? version : bundle.file.Header.EngineVersion);
                }
                foreach (var info in inst.file.GetAssetsOfType(AssetClassID.AssetBundle))
                    foreach (var entry in am.GetBaseField(inst, info)["m_Container.Array"].Children)
                    {
                        if (!Named(entry["first"].AsString) || entry["second.asset.m_FileID"].AsInt != 0) continue;
                        var target = inst.file.GetAssetInfo(entry["second.asset.m_PathID"].AsLong);
                        if (target == null) continue;
                        var field = am.GetBaseField(inst, target);
                        if (field.TypeName == "Mesh") return ReadMesh(field, Stream);
                    }
            }
            return null;
        }
        finally
        {
            am.UnloadAll(true);
        }
    }

    // Unity 2019 VertexFormat.
    static int FormatSize(int format) => format switch
    {
        0 or 10 or 11 => 4,
        1 or 4 or 5 or 8 or 9 => 2,
        _ => 1,
    };

    static float ReadComponent(byte[] d, int at, int format) => format switch
    {
        0 => BitConverter.ToSingle(d, at),
        1 => (float)BitConverter.ToHalf(d, at),
        2 => d[at] / 255f,
        3 => Math.Max((sbyte)d[at] / 127f, -1f),
        4 => BitConverter.ToUInt16(d, at) / 65535f,
        5 => Math.Max(BitConverter.ToInt16(d, at) / 32767f, -1f),
        6 => d[at],
        7 => (sbyte)d[at],
        8 => BitConverter.ToUInt16(d, at),
        9 => BitConverter.ToInt16(d, at),
        10 => BitConverter.ToUInt32(d, at),
        _ => BitConverter.ToInt32(d, at),
    };
}
