using System.Numerics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using AssetsTools.NET;
using AssetsTools.NET.Extra;

namespace ForgeDesktop.Backend;

// Reads a mod geomorph from the profile's MTFO asset bundles into a local cached GLB for room point picking.
public static class GeoRooms
{
    static IEnumerable<string> Roots(string bep) =>
        new[] { Path.Combine(bep, "Assets", "AssetBundles"), Path.Combine(bep, "config", "Assets", "AssetBundles") }
            .Concat(Directory.Exists(Path.Combine(bep, "plugins"))
                ? Directory.EnumerateDirectories(Path.Combine(bep, "plugins")).SelectMany(p => new[] { Path.Combine(p, "Assets", "AssetBundles"), Path.Combine(p, "AssetBundles") })
                : [])
            .Concat(Directory.Exists(Path.Combine(bep, "GameData"))
                ? Directory.EnumerateDirectories(Path.Combine(bep, "GameData")).Select(p => Path.Combine(p, "Assets", "AssetBundles"))
                : [])
            .Where(Directory.Exists);

    static bool BundleFile(string path) =>
        !path.EndsWith(".manifest", StringComparison.OrdinalIgnoreCase) && !path.EndsWith(".json", StringComparison.OrdinalIgnoreCase);

    public sealed record Result(string File, string? Ceiling, string Prefab, float[] Min, float[] Max, int Meshes, int Skipped, string Bundle);
    public sealed record PrefabsResult(string[] Geomorphs, string[] Plugs, int Bundles);

    static bool Names(string path, string prefab) =>
        path.Equals(prefab, StringComparison.OrdinalIgnoreCase) || Path.GetFileNameWithoutExtension(path).Equals(prefab, StringComparison.OrdinalIgnoreCase);

    static bool IsPlugPrefab(string path, bool fromBundle)
    {
        var norm = path.Replace('\\', '/');
        if (norm.Contains("/plugs/", StringComparison.OrdinalIgnoreCase) || norm.Contains("/plug/", StringComparison.OrdinalIgnoreCase)) return true;
        if (!fromBundle) return false;
        var name = Path.GetFileNameWithoutExtension(norm);
        return name.Contains("plug", StringComparison.OrdinalIgnoreCase);
    }

    static bool IsGeomorphPrefab(string path, bool fromBundle)
    {
        var norm = path.Replace('\\', '/');
        if (norm.Contains("/geomorphs/", StringComparison.OrdinalIgnoreCase) || norm.Contains("/geomorph/", StringComparison.OrdinalIgnoreCase)) return true;
        if (!fromBundle) return false;
        var name = Path.GetFileNameWithoutExtension(norm);
        return name.StartsWith("geo_", StringComparison.OrdinalIgnoreCase) || name.StartsWith("geo-", StringComparison.OrdinalIgnoreCase) || name.Contains("geomorph", StringComparison.OrdinalIgnoreCase);
    }

    static void AddPreferred(Dictionary<string, string> target, string path)
    {
        if (!target.TryGetValue(path, out var existing) || (existing == existing.ToLowerInvariant() && path != path.ToLowerInvariant()))
            target[path] = path;
    }

    public static PrefabsResult Prefabs(string profile, IEnumerable<string>? gamePrefabs = null)
    {
        var bep = Path.Combine(profile, "BepInEx");
        var geomorphs = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var plugs = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        int bundles = 0;
        foreach (var bundle in Roots(bep).SelectMany(r => Directory.EnumerateFiles(r, "*", SearchOption.AllDirectories)).Where(BundleFile))
        {
            bundles++;
            foreach (var p in Index(bundle))
            {
                if (IsPlugPrefab(p, fromBundle: true)) AddPreferred(plugs, p);
                else if (IsGeomorphPrefab(p, fromBundle: true)) AddPreferred(geomorphs, p);
            }
        }
        if (gamePrefabs != null)
            foreach (var p in gamePrefabs)
            {
                if (!p.EndsWith(".prefab", StringComparison.OrdinalIgnoreCase)) continue;
                if (IsPlugPrefab(p, fromBundle: false)) AddPreferred(plugs, p);
                else if (IsGeomorphPrefab(p, fromBundle: false)) AddPreferred(geomorphs, p);
            }
        return new PrefabsResult(
            geomorphs.Values.OrderBy(p => p, StringComparer.OrdinalIgnoreCase).ToArray(),
            plugs.Values.OrderBy(p => p, StringComparer.OrdinalIgnoreCase).ToArray(),
            bundles);
    }

    public static Result Room(string gameData, string profile, string prefab)
    {
        var bep = Path.Combine(profile, "BepInEx");
        var bundle = Roots(bep).SelectMany(r => Directory.EnumerateFiles(r, "*", SearchOption.AllDirectories)).Where(BundleFile)
            .FirstOrDefault(b => Index(b).Any(p => Names(p, prefab)))
            ?? throw new BackendException("not-found", $"{prefab} is in no asset bundle of the profile's mods");
        var stamp = new FileInfo(bundle);
        var key = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{CacheFormat}|{bundle}|{stamp.Length}|{stamp.LastWriteTimeUtc.Ticks}|{prefab.ToLowerInvariant()}")))[..24];
        var file = Path.Combine(Paths.Cache, "geo", key + ".glb");
        var meta = file + ".json";
        if (File.Exists(file) && File.Exists(meta)) return JsonSerializer.Deserialize<Result>(File.ReadAllText(meta))!;
        var result = Write(gameData, bundle, prefab, file);
        AtomicFile.WriteText(meta, JsonSerializer.Serialize(result));
        return result;
    }

    const int CacheFormat = 3;

    static readonly Dictionary<string, HashSet<string>> Indexes = new();
    static HashSet<string> Index(string bundle)
    {
        var stamp = new FileInfo(bundle);
        var key = $"{bundle}|{stamp.Length}|{stamp.LastWriteTimeUtc.Ticks}";
        lock (Indexes)
            if (Indexes.TryGetValue(key, out var known)) return known;
        var found = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var am = new AssetsManager();
        try
        {
            var b = am.LoadBundleFile(bundle, true);
            for (int i = 0; i < b.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
            {
                if (!b.file.IsAssetsFile(i)) continue;
                var inst = am.LoadAssetsFileFromBundle(b, i, false);
                ClassDatabase(am, b, inst);
                foreach (var info in inst.file.GetAssetsOfType(AssetClassID.AssetBundle))
                    foreach (var entry in am.GetBaseField(inst, info)["m_Container.Array"].Children)
                        if (entry["first"].AsString.EndsWith(".prefab", StringComparison.OrdinalIgnoreCase)) found.Add(entry["first"].AsString);
            }
        }
        catch (Exception e) when (e is not BackendException)
        {
            Log.Write($"geo: {bundle} is not a readable asset bundle ({e.Message}); its prefabs are not offered");
        }
        finally { am.UnloadAll(true); }
        lock (Indexes) Indexes[key] = found;
        return found;
    }

    static void ClassDatabase(AssetsManager am, BundleFileInstance b, AssetsFileInstance inst)
    {
        if (inst.file.Metadata.TypeTreeEnabled) return;
        var version = inst.file.Metadata.UnityVersion;
        GameAssets.UseClassDatabase(am, version is { Length: > 0 } && !version.StartsWith("0.") ? version : b.file.Header.EngineVersion);
    }

    static Result Write(string gameData, string bundlePath, string prefab, string file)
    {
        var am = new AssetsManager();
        try
        {
            var b = am.LoadBundleFile(bundlePath, true);
            var stream = UnityMesh.BundleStream(b, bundlePath);
            for (int i = 0; i < b.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
            {
                if (!b.file.IsAssetsFile(i)) continue;
                var inst = am.LoadAssetsFileFromBundle(b, i, true);
                ClassDatabase(am, b, inst);
                foreach (var info in inst.file.GetAssetsOfType(AssetClassID.AssetBundle))
                    foreach (var entry in am.GetBaseField(inst, info)["m_Container.Array"].Children)
                    {
                        if (!Names(entry["first"].AsString, prefab)) continue;
                        GameFiles(am, inst, gameData);
                        var root = am.GetExtAsset(inst, entry["second.asset"], false, AssetReadFlags.None);
                        if (root.baseField == null || root.baseField.TypeName != "GameObject")
                            throw new BackendException("not-found", $"{prefab} in {Path.GetFileName(bundlePath)} is not a GameObject");
                        return Glb(am, root.file, root.baseField, stream, bundlePath, entry["first"].AsString, file);
                    }
            }
            throw new BackendException("not-found", $"{prefab} is no longer in {Path.GetFileName(bundlePath)}");
        }
        finally { am.UnloadAll(true); }
    }

    static Result Glb(AssetsManager am, AssetsFileInstance file, AssetTypeValueField go, Func<string, long, int, byte[]> stream, string bundle, string prefab, string path)
    {
        GlbWriter[] glbs = [new(), new()];
        var meshes = new Dictionary<(string, long), MeshData?>();
        var made = new Dictionary<(int, (string, long)), int>();
        List<int>[] nodes = [[], []];
        int skipped = 0;
        var outside = new SortedSet<string>();
        var stale = new SortedSet<string>();
        Vector3 min = new(float.MaxValue), max = new(float.MinValue);

        void Visit(AssetsFileInstance at, AssetTypeValueField obj, Matrix4x4 parent, bool root)
        {
            if (!obj["m_IsActive"].AsBool) return;
            Matrix4x4 world = parent;
            AssetExternal? filter = null;
            bool drawn = false;
            var children = new List<AssetExternal>();
            foreach (var comp in obj["m_Component.Array"].Children)
            {
                var c = am.GetExtAsset(at, comp["component"], false, AssetReadFlags.None);
                if (c.baseField == null) continue;
                switch (c.baseField.TypeName)
                {
                    case "Transform" or "RectTransform":
                        var t = c.baseField;
                        var local = Matrix4x4.CreateScale(V3(t["m_LocalScale"]))
                            * Matrix4x4.CreateFromQuaternion(new Quaternion(t["m_LocalRotation.x"].AsFloat, t["m_LocalRotation.y"].AsFloat, t["m_LocalRotation.z"].AsFloat, t["m_LocalRotation.w"].AsFloat))
                            * Matrix4x4.CreateTranslation(V3(t["m_LocalPosition"]));
                        world = root ? Matrix4x4.Identity : local * parent;
                        foreach (var child in t["m_Children.Array"].Children)
                        {
                            var ct = am.GetExtAsset(c.file, child, false, AssetReadFlags.None);
                            if (ct.baseField == null) { skipped++; continue; }
                            var cgo = am.GetExtAsset(ct.file, ct.baseField["m_GameObject"], false, AssetReadFlags.None);
                            if (cgo.baseField == null) { skipped++; continue; }
                            children.Add(cgo);
                        }
                        break;
                    case "MeshFilter": filter = c; break;
                    case "MeshRenderer": drawn = c.baseField["m_Enabled"].AsBool && c.baseField["m_CastShadows"].AsInt != 3; break;
                }
            }
            if (drawn && filter is { } f && MeshOf(f) is var (id, data) && Matrix4x4.Decompose(world, out var scale, out var rot, out var pos))
            {
                int part = Ceiling(data, world) ? 1 : 0;
                if (!made.TryGetValue((part, id), out var mesh)) made[(part, id)] = mesh = glbs[part].Mesh(data, []);
                nodes[part].Add(glbs[part].Node(obj["m_Name"].AsString, pos, rot, scale, mesh, []));
                foreach (var p in data.Positions) { var w = Vector3.Transform(p, world); min = Vector3.Min(min, w); max = Vector3.Max(max, w); }
            }
            foreach (var child in children) Visit(child.file, child.baseField, world, false);
        }

        ((string, long), MeshData)? MeshOf(AssetExternal filter)
        {
            var pptr = filter.baseField["m_Mesh"];
            if (pptr["m_PathID"].AsLong == 0) return null;
            var at = am.GetExtAsset(filter.file, pptr, false, AssetReadFlags.None);
            var id = (at.file?.path ?? Outside(filter.file, pptr), at.info?.PathId ?? pptr["m_PathID"].AsLong);
            if (!meshes.TryGetValue(id, out var data))
            {
                if (at.baseField == null) { skipped++; outside.Add(id.Item1); }
                else if (at.baseField.TypeName != "Mesh")
                {
                    skipped++;
                    stale.Add(at.file?.name ?? "");
                }
                else
                    try { data = UnityMesh.ReadMesh(at.baseField, stream); }
                    catch (BackendException e)
                    {
                        skipped++;
                        Log.Write($"geo: {Path.GetFileName(bundle)} mesh {at.baseField["m_Name"].AsString} skipped: {e.Message}");
                    }
                meshes[id] = data;
            }
            return data == null ? null : (id, data);
        }

        Visit(file, go, Matrix4x4.Identity, true);
        if (nodes[0].Count + nodes[1].Count == 0) throw new BackendException("bad-mesh", $"{go["m_Name"].AsString} in {Path.GetFileName(bundle)} draws no mesh this reader can read ({skipped} skipped; outside the bundle: {string.Join(", ", outside)}; other objects in this game build: {string.Join(", ", stale)})");
        if (skipped > 0) Log.Write($"geo: {go["m_Name"].AsString} in {Path.GetFileName(bundle)}: {skipped} references or meshes not drawn; outside the bundle: {string.Join(", ", outside)}; meshes that are other objects in this game build (a pack built against an older game): {string.Join(", ", stale)}");
        var half = new Quaternion(0, -1, 0, 0);
        glbs[0].Save(path, glbs[0].Node(go["m_Name"].AsString, Vector3.Zero, half, Vector3.One, null, nodes[0]));
        var ceiling = Path.ChangeExtension(path, null) + "-ceiling.glb";
        if (nodes[1].Count > 0) glbs[1].Save(ceiling, glbs[1].Node(go["m_Name"].AsString, Vector3.Zero, half, Vector3.One, null, nodes[1]));
        return new Result(Path.GetFileName(path), nodes[1].Count > 0 ? Path.GetFileName(ceiling) : null, prefab, [min.X, min.Y, min.Z], [max.X, max.Y, max.Z], meshes.Values.Count(m => m != null), skipped, Path.GetFileName(bundle));
    }

    static bool Ceiling(MeshData data, Matrix4x4 world)
    {
        float down = 0, all = 0, flip = world.GetDeterminant() < 0 ? -1 : 1;
        foreach (var tris in data.SubMeshes)
            for (int i = 0; i + 2 < tris.Length; i += 3)
            {
                var a = Vector3.Transform(data.Positions[tris[i]], world);
                var n = Vector3.Cross(Vector3.Transform(data.Positions[tris[i + 1]], world) - a, Vector3.Transform(data.Positions[tris[i + 2]], world) - a) * flip;
                var area = n.Length();
                if (area <= 0) continue;
                all += area;
                if (n.Y / area < -0.65f) down += area;
            }
        return all > 0 && down > all / 2;
    }

    static void GameFiles(AssetsManager am, AssetsFileInstance inst, string gameData)
    {
        foreach (var external in inst.file.Metadata.Externals)
        {
            if (external.PathName.StartsWith("archive:", StringComparison.OrdinalIgnoreCase)) continue;
            var path = Path.Combine(gameData, external.PathName);
            if (!File.Exists(path)) continue;
            var game = am.LoadAssetsFile(path, false);
            if (am.ClassDatabase == null && !game.file.Metadata.TypeTreeEnabled) GameAssets.UseClassDatabase(am, game.file.Metadata.UnityVersion);
        }
    }

    static string Outside(AssetsFileInstance from, AssetTypeValueField pptr) =>
        pptr["m_FileID"].AsInt is > 0 and var i && i <= from.file.Metadata.Externals.Count ? from.file.Metadata.Externals[i - 1].PathName : "(this file)";

    static Vector3 V3(AssetTypeValueField f) => new(f["x"].AsFloat, f["y"].AsFloat, f["z"].AsFloat);
}
