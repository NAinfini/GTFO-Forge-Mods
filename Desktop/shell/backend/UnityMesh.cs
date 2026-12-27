using System.Numerics;
using AssetsTools.NET;
using AssetsTools.NET.Extra;

namespace ForgeDesktop.Backend;

public sealed class MeshData
{
    public string Name = "";
    public Vector3[] Positions = [];
    public Vector3[]? Normals;
    public Vector4[]? Tangents;
    public Vector2[]? Uv0;
    public Vector4[]? Colors;
    public List<int[]> SubMeshes = new();
    public float[]? BoneWeights;
    public int[]? BoneIndices;
    public Matrix4x4[]? BindPoses;
}

// Reads Unity 2019.4 Mesh data from serialized assets and AssetBundles.
public static class UnityMesh
{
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
            if (sm["topology"].AsInt != 0) continue;
            int first = (int)sm["firstByte"].AsUInt / (wide ? 4 : 2), n2 = (int)sm["indexCount"].AsUInt, baseVertex = (int)sm["baseVertex"].AsUInt;
            var idx = new int[n2];
            for (int i = 0; i < n2; i++)
                idx[i] = baseVertex + (wide ? (int)BitConverter.ToUInt32(ib, (first + i) * 4) : BitConverter.ToUInt16(ib, (first + i) * 2));
            mesh.SubMeshes.Add(idx);
        }
        return mesh;
    }

    public static MeshData? ReadBundleMesh(string bundlePath, string asset)
    {
        var am = new AssetsManager();
        try
        {
            var bundle = am.LoadBundleFile(bundlePath, true);
            var dirs = bundle.file.BlockAndDirInfo.DirectoryInfos;
            var stream = BundleStream(bundle, bundlePath);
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
                        if (field.TypeName == "Mesh") return ReadMesh(field, stream);
                    }
            }
            return null;
        }
        finally
        {
            am.UnloadAll(true);
        }
    }

    public static Func<string, long, int, byte[]> BundleStream(BundleFileInstance bundle, string bundlePath) => (name, offset, size) =>
    {
        var dir = bundle.file.BlockAndDirInfo.DirectoryInfos.FirstOrDefault(d => d.Name.Equals(name, StringComparison.OrdinalIgnoreCase))
            ?? throw new BackendException("bad-mesh", $"{Path.GetFileName(bundlePath)}: vertex data {name} is not in the bundle");
        var r = bundle.file.DataReader;
        r.Position = dir.Offset + offset;
        return r.ReadBytes(size);
    };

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
