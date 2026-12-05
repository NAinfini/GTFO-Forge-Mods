using System.IO.Compression;
using System.Text.Json;
using System.Text.RegularExpressions;
using SkiaSharp;
using ForgeSkin.Format;

namespace ForgeSkin.Backend;

// A Thunderstore skin mod: the built packs plus the `forgeskin.forge` marker the plugin looks for in each mod folder, and
// the files Thunderstore itself requires (manifest.json, icon.png 256x256, README.md). r2modman unpacks it into
// BepInEx/plugins/<Team>-<Name>/, where the plugin finds the marker and the packs beside it. The mod depends on the base library.
// In the Skins format (SkinsFormat) the packs are skin groups under Assets/Skins/, which the mod manager unpacks into
// BepInEx/Assets/Skins/ where the Skins library looks; the mod depends on that library instead. A gun pack is one group
// for all the packs (one skin per gear); otherwise each pack is its own group, so a gear may get several to pick from.
public static class ModExport
{
    // Thunderstore ids of the libraries the skin mods depend on; the base library is this release of the ForgeSkin plugin.
    const string BaseVersion = "1.0.8"; // package-version: NAinfini-ForgeSkin
    const string BaseLibrary = "NAinfini-ForgeSkin-" + BaseVersion, SkinsLibrary = "food-Skins-0.12.0";

    public static object Export(string[] packs, string output, string name, string version, string description, string icon,
        string format, bool gunPack, Func<List<CatalogItem>> catalog, Func<CatalogItem, Dictionary<string, GameMaterial>> materials,
        string? readme = null, IReadOnlyDictionary<string, string>? extra = null)
    {
        if (!Regex.IsMatch(name, "^[A-Za-z0-9_]+$")) throw new BackendException("bad-request", "Mod name: letters, digits and _ only");
        if (!Regex.IsMatch(version, @"^\d+\.\d+\.\d+$")) throw new BackendException("bad-request", "Version must look like 1.0.0");
        if (description.Length > 250) throw new BackendException("bad-request", "Description: at most 250 characters");
        if (packs.Length == 0) throw new BackendException("bad-request", "No skin packs to export");
        var docs = packs.Select(p => { using var pack = SkinPack.Open(p); return pack.Manifest; }).ToList();
        // `extra`: the author's own files at the zip's root (a model's readme or usage rules), by the name they go in under.
        var own = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "manifest.json", "icon.png", "README.md", SkinFolders.ModMarker };
        own.UnionWith(packs.Select(Path.GetFileName)!);
        foreach (var (entry, file) in extra ?? new Dictionary<string, string>())
        {
            if (entry.Length == 0 || entry != Path.GetFileName(entry) || entry.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || !own.Add(entry))
                throw new BackendException("bad-request", $"Extra file name {entry}: a plain file name, not one the mod already has");
            if (!File.Exists(file)) throw new BackendException("bad-request", $"Extra file {file} not found");
        }
        bool skins = format == "skins";
        var dropped = new List<SkinsNote>();

        using var temp = new AtomicFile(output);
        using (var zip = ZipFile.Open(temp.Temp, ZipArchiveMode.Create))
        {
            Text(zip, "manifest.json", JsonSerializer.Serialize(new
            {
                name,
                version_number = version,
                website_url = "",
                description,
                dependencies = new[] { skins ? SkinsLibrary : BaseLibrary },
            }, new JsonSerializerOptions { WriteIndented = true }));
            using (var s = zip.CreateEntry("icon.png").Open()) Icon(icon, s);
            foreach (var (entry, file) in extra ?? new Dictionary<string, string>()) zip.CreateEntryFromFile(file, entry);
            if (skins)
            {
                var items = catalog();
                bool any = gunPack
                    ? SkinsFormat.Write(zip, $"Assets/Skins/{name}", name.Replace('_', ' '), description, "forgeskin." + name, packs, items, materials, dropped)
                    : packs.Select((pack, i) => SkinsFormat.Write(zip, $"Assets/Skins/{Preview.Safe(docs[i].Id)}", docs[i].Name, description, "forgeskin." + docs[i].Id, [pack], items, materials, dropped)).ToList().Contains(true);
                if (!any) throw new BackendException("bad-request", "None of these skins can go in a Skins mod (Skins skins guns, melee weapons and tools)");
            }
            else
            {
                // Beside the marker: a mod manager flattens every folder that is not one of its routes into the mod folder.
                var files = packs.Select(p => Path.GetFileName(p)).ToList();
                Text(zip, SkinFolders.ModMarker, "# ForgeSkin skin packs in this mod, one per line\n" + string.Join("\n", files) + "\n");
                using var split = Share(packs, name);
                for (int i = 0; i < packs.Length; i++) zip.CreateEntryFromFile(split.Packs[i], files[i], CompressionLevel.NoCompression);
                if (split.Store != null) zip.CreateEntryFromFile(split.Store, Path.GetFileName(split.Store), CompressionLevel.NoCompression);
            }
            // The credits character models' licences ask for (each pack's CREDITS.txt).
            var credits = packs.Select(p =>
            {
                using var pack = ZipFile.OpenRead(p);
                if (pack.GetEntry(PackBuilder.CreditsName) is not { } entry) return null;
                using var r = new StreamReader(entry.Open());
                return r.ReadToEnd().Trim();
            }).Where(c => !string.IsNullOrEmpty(c)).Distinct().ToList();
            // The author's own README (a Markdown file) replaces the generated one; the credits are added to either. The generated one
            // names each distinct skin once (a set of 38 skins of one name is one line).
            var body = !string.IsNullOrEmpty(readme)
                ? File.ReadAllText(File.Exists(readme) ? readme : throw new BackendException("bad-request", $"README {readme} not found")).TrimEnd() + "\n"
                : $"# {name.Replace('_', ' ')}\n\n{(string.IsNullOrWhiteSpace(description) ? "" : description.Trim() + "\n\n")}Skins for GTFO, applied by {(skins ? "the Skins library" : "ForgeSkin")} (installed automatically as a dependency).\n\n"
                    + string.Join("\n", docs.Select(d => $"- {d.Name}").Distinct()) + "\n";
            Text(zip, "README.md", body + (credits.Count > 0 ? "\n## Credits\n\n" + string.Join("\n", credits.Select(c => $"- {c}")) + "\n" : ""));
        }
        temp.Commit();
        return new { mod = output, dropped };
    }

    // The packs as a ForgeSkin mod ships them: a file two or more of them hold byte for byte (one magazine's textures on several guns,
    // a casing, a mesh) goes once into <name>.forgeskinshared beside them, under its SHA-256, and each pack that held it names it in
    // its shared.json (SkinPack.SharedIndex): the mod carries it once and the plugin uploads it once for every skin that wears it. The
    // rest of each pack is copied as it is; packs that share nothing go unchanged. Written in a folder beside the output, removed after.
    sealed class Split(string[] packs, string? store, string? dir) : IDisposable
    {
        public string[] Packs { get; } = packs;
        public string? Store { get; } = store;
        public void Dispose() { if (dir != null && Directory.Exists(dir)) Directory.Delete(dir, true); }
    }

    static Split Share(string[] packs, string name)
    {
        var sha = new Dictionary<(int Pack, string Entry), string>();
        var holders = new Dictionary<string, HashSet<int>>(StringComparer.Ordinal);
        for (int i = 0; i < packs.Length; i++)
        {
            using var zip = ZipFile.OpenRead(packs[i]);
            if (zip.GetEntry(SkinPack.SharedName) != null)
                throw new BackendException("bad-request", $"{Path.GetFileName(packs[i])} already names a shared store; export the packs the editor built");
            foreach (var e in zip.Entries)
            {
                if (e.Name.Length == 0 || e.FullName == SkinPack.ManifestName) continue;
                using var s = e.Open();
                var hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(s)).ToLowerInvariant();
                sha[(i, e.FullName)] = hash;
                (holders.TryGetValue(hash, out var set) ? set : holders[hash] = new()).Add(i);
            }
        }
        var shared = holders.Where(h => h.Value.Count > 1).Select(h => h.Key).ToHashSet(StringComparer.Ordinal);
        if (shared.Count == 0) return new Split(packs, null, null);

        var dir = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(packs[0]))!, ".export-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(dir);
        try
        {
            var store = Path.Combine(dir, name + SkinPack.StoreExtension);
            var keys = new Dictionary<string, string>(StringComparer.Ordinal); // sha -> store entry
            using (var to = ZipFile.Open(store, ZipArchiveMode.Create))
                foreach (var ((pack, entry), hash) in sha.OrderBy(x => x.Key.Pack))
                {
                    if (!shared.Contains(hash) || keys.ContainsKey(hash)) continue;
                    keys[hash] = hash + Path.GetExtension(entry).ToLowerInvariant();
                    using var from = ZipFile.OpenRead(packs[pack]);
                    Copy(from.GetEntry(entry)!, to, keys[hash]);
                }
            var made = new string[packs.Length];
            for (int i = 0; i < packs.Length; i++)
            {
                made[i] = Path.Combine(dir, Path.GetFileName(packs[i]));
                var index = new SkinPack.SharedIndex { Store = Path.GetFileName(store) };
                using (var from = ZipFile.OpenRead(packs[i]))
                using (var to = ZipFile.Open(made[i], ZipArchiveMode.Create))
                {
                    foreach (var e in from.Entries)
                    {
                        if (e.Name.Length == 0) continue;
                        if (sha.TryGetValue((i, e.FullName), out var hash) && shared.Contains(hash)) index.Entries[e.FullName] = keys[hash];
                        else Copy(e, to, e.FullName);
                    }
                    using var w = new StreamWriter(to.CreateEntry(SkinPack.SharedName).Open());
                    w.Write(JsonSerializer.Serialize(index, SkinPack.SharedIndex.Json));
                }
                using (SkinPack.Open(made[i])) { } // read back as the plugin reads it, its store beside it
            }
            Log.Write($"mod export {name}: {shared.Count} files shared by two or more of {packs.Length} packs go once into {Path.GetFileName(store)}", echo: false);
            return new Split(made, store, dir);
        }
        catch
        {
            Directory.Delete(dir, true);
            throw;
        }
    }

    static void Copy(ZipArchiveEntry from, ZipArchive to, string name)
    {
        using var s = from.Open();
        using var d = to.CreateEntry(name, PackBuilder.EntryLevel(name)).Open();
        s.CopyTo(d);
    }

    static void Text(ZipArchive zip, string entry, string text)
    {
        using var w = new StreamWriter(zip.CreateEntry(entry).Open());
        w.Write(text);
    }

    // Thunderstore wants a 256x256 PNG. The whole picture fits inside the square on a mid grey (game guns are dark), so a long gun
    // keeps its muzzle and stock; a picture with a transparent margin (the gear pictures the editor draws) is cut to what it shows first.
    static void Icon(string path, Stream output)
    {
        using var source = SKBitmap.Decode(path) ?? throw new BackendException("bad-request", $"Icon {path} is not an image");
        var shown = Shown(source);
        const float size = 256, margin = 12;
        float scale = (size - 2 * margin) / Math.Max(shown.Width, shown.Height);
        float w = shown.Width * scale, h = shown.Height * scale;
        using var surface = SKSurface.Create(new SKImageInfo(256, 256));
        surface.Canvas.Clear(new SKColor(0x4a, 0x50, 0x58));
        using var paint = new SKPaint { FilterQuality = SKFilterQuality.High };
        surface.Canvas.DrawBitmap(source, shown, new SKRect((size - w) / 2, (size - h) / 2, (size + w) / 2, (size + h) / 2), paint);
        using var image = surface.Snapshot();
        image.Encode(SKEncodedImageFormat.Png, 100).SaveTo(output);
    }

    // The part of a picture that is not see-through (alpha above 8), or the whole picture when nothing is.
    static SKRectI Shown(SKBitmap b)
    {
        int left = b.Width, top = b.Height, right = -1, bottom = -1;
        for (int y = 0; y < b.Height; y++)
            for (int x = 0; x < b.Width; x++)
                if (b.GetPixel(x, y).Alpha > 8)
                {
                    left = Math.Min(left, x); right = Math.Max(right, x);
                    top = Math.Min(top, y); bottom = Math.Max(bottom, y);
                }
        return right < 0 ? new SKRectI(0, 0, b.Width, b.Height) : new SKRectI(left, top, right + 1, bottom + 1);
    }
}
