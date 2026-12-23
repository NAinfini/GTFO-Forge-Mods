using System.IO.Compression;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace ForgeSkin.Format;

public static class SkinJson
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DictionaryKeyPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    public static SkinDocument Read(string json)
    {
        if (JsonNode.Parse(json) is not JsonObject root) throw new SkinFormatException("empty", "Document is empty");
        Upgrade(root);
        return root.Deserialize<SkinDocument>(Options) ?? throw new SkinFormatException("empty", "Document is empty");
    }

    // Upgrades persisted motion entries step by step (missing version -> 0 -> CurrentVersion) while keeping unknown fields.
    static void Upgrade(JsonObject root)
    {
        static void UpgradeList(JsonNode? node)
        {
            if (node is not JsonArray arr) return;
            foreach (var item in arr)
                if (item is JsonObject obj) Motions.Upgrade(obj);
        }
        UpgradeList(root["motions"]);
        if (root["attachments"] is JsonArray attachments)
            foreach (var a in attachments)
                if (a is JsonObject obj) UpgradeList(obj["motions"]);
    }

    public static string Write(SkinDocument doc) => JsonSerializer.Serialize(doc, Options);

    // The members of `json` that SkinDocument and the types under it do not map, as paths (`/attachments[]/motions`; an array
    // element is `[]`, so one unknown field repeated in every element is one path). System.Text.Json drops them silently, and
    // the game runs on its 6.0 (no UnmappedMemberHandling), so the document is walked against its types: a newer editor's field
    // is reported by the caller (skin-field-unknown in game, a warning in the editor) while the skin still loads.
    public static List<string> Unknown(string json)
    {
        var found = new List<string>();
        using var document = JsonDocument.Parse(json);
        Walk(document.RootElement, typeof(SkinDocument), "", found);
        return found;
    }

    static void Walk(JsonElement e, Type type, string path, List<string> found)
    {
        type = Nullable.GetUnderlyingType(type) ?? type;
        if (e.ValueKind == JsonValueKind.Array)
        {
            var item = type.IsArray ? type.GetElementType() : type.IsGenericType ? type.GetGenericArguments()[0] : null;
            if (item != null) foreach (var x in e.EnumerateArray()) Walk(x, item, path + "[]", found);
        }
        else if (e.ValueKind == JsonValueKind.Object && type.IsGenericType && type.GetGenericTypeDefinition() == typeof(Dictionary<,>))
        {
            foreach (var p in e.EnumerateObject()) Walk(p.Value, type.GetGenericArguments()[1], path + "/" + p.Name, found);
        }
        else if (e.ValueKind == JsonValueKind.Object && type.IsClass && type != typeof(object) && type != typeof(string))
        {
            var known = new Dictionary<string, Type>();
            foreach (var p in type.GetProperties())
                if (p.GetCustomAttribute<JsonIgnoreAttribute>() is not { Condition: JsonIgnoreCondition.Always })
                    known[p.GetCustomAttribute<JsonPropertyNameAttribute>()?.Name ?? Options.PropertyNamingPolicy!.ConvertName(p.Name)] = p.PropertyType;
            foreach (var p in e.EnumerateObject())
            {
                var at = path + "/" + p.Name;
                if (known.TryGetValue(p.Name, out var t)) Walk(p.Value, t, at, found);
                else if (!found.Contains(at)) found.Add(at);
            }
        }
    }
}

public sealed class SkinFormatException : Exception
{
    public string Code { get; }
    public SkinFormatException(string code, string message) : base(message) => Code = code;
}

// A .forgeskin file: a zip with manifest.json at the root and every referenced file beside it.
public sealed class SkinPack : IDisposable
{
    public const string Extension = ".forgeskin";
    public const string ManifestName = "manifest.json";
    /// <summary>A one-shot "this skin goes before the player's picker choice" from the editor's 应用到游戏, in the skins folder.</summary>
    public const string PickExtension = ".pick";
    /// <summary>The longest one sound may play; the editor's build and the plugin's load refuse a longer one (bad-audio).</summary>
    public const double MaxSoundSeconds = 10;

    /// <summary>A motion table older packs carried beside the manifest; nothing reads it (the plugin says so once per pack).</summary>
    public const string InspectName = "inspect.json";
    /// <summary>The folder of the pack's own weapon inspect motions, one file a motion (<c>inspect/&lt;id&gt;.json</c>, the shape of Core/inspect).</summary>
    public const string InspectFolder = "inspect";

    /// <summary>The pack's own inspect motions as written (id, JSON); the plugin reads them as it reads its own.</summary>
    public IReadOnlyList<(string Id, string Json)> Motions { get; }

    /// <summary>The index of the pack's files kept in a shared store beside it (SharedIndex); a pack without it holds every file itself.</summary>
    public const string SharedName = "shared.json";
    /// <summary>A store of files several packs of one mod share, beside them: a zip of entries named by their content's SHA-256.</summary>
    public const string StoreExtension = ".forgeskinshared";

    /// <summary>shared.json: the store's file name beside the pack and, per entry name the manifest uses, the store entry holding it.</summary>
    public sealed class SharedIndex
    {
        public string Store { get; set; } = "";
        public Dictionary<string, string> Entries { get; set; } = new();

        // Entry names are keys as they are (the document's options would camel-case them).
        public static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    }

    readonly ZipArchive _zip;
    readonly ZipArchive? _store;
    readonly SharedIndex? _shared;
    readonly string? _storePath;
    public SkinDocument Manifest { get; }
    public string FilePath { get; }
    /// <summary>Whether the pack carries an <see cref="InspectName"/>.</summary>
    public bool HasInspect { get; }

    /// <summary>Members of manifest.json this version does not read (SkinJson.Unknown); the skin loads without them.</summary>
    public IReadOnlyList<string> UnknownFields { get; }

    SkinPack(string path, ZipArchive zip, ZipArchive? store, SharedIndex? shared, string? storePath, SkinDocument manifest, bool inspect, IReadOnlyList<string> unknownFields)
    {
        FilePath = path;
        _zip = zip;
        _store = store;
        _shared = shared;
        _storePath = storePath;
        Manifest = manifest;
        HasInspect = inspect;
        UnknownFields = unknownFields;
        var motions = new List<(string, string)>();
        foreach (var entry in zip.Entries.Where(e => e.FullName.StartsWith(InspectFolder + "/", StringComparison.Ordinal) && e.FullName.EndsWith(".json", StringComparison.Ordinal)).OrderBy(e => e.FullName, StringComparer.Ordinal))
        {
            using var reader = new StreamReader(entry.Open());
            motions.Add((Path.GetFileNameWithoutExtension(entry.Name), reader.ReadToEnd()));
        }
        Motions = motions;
    }

    // A file the manifest names: the pack's own entry, else the shared store's one its index names.
    static ZipArchiveEntry? Entry(ZipArchive zip, ZipArchive? store, SharedIndex? shared, string name) =>
        zip.GetEntry(name) ?? (store != null && shared!.Entries.TryGetValue(name, out var key) ? store.GetEntry(key) : null);

    ZipArchiveEntry? Entry(string name) => Entry(_zip, _store, _shared, name);
    /// <summary>True when the pack (or its shared store) holds `name`; ReadBytes refuses a name this is false for.</summary>
    public bool Has(string name) => Entry(name) != null;

    /// <summary>Where `name` comes from when the shared store holds it ("store path|store entry", one key for every pack of the
    /// store that names those bytes), else null.</summary>
    public string? SharedKey(string name) =>
        _shared != null && _zip.GetEntry(name) == null && _shared.Entries.TryGetValue(name, out var key) ? $"{_storePath}|{key}" : null;

    public static SkinPack Open(string path)
    {
        var zip = ZipFile.OpenRead(path);
        ZipArchive? store = null;
        try
        {
            var entry = zip.GetEntry(ManifestName) ?? throw new SkinFormatException("no-manifest", $"{path}: manifest.json missing");
            using var reader = new StreamReader(entry.Open());
            var json = reader.ReadToEnd();
            var doc = SkinJson.Read(json);
            SharedIndex? shared = null;
            string? storePath = null;
            if (zip.GetEntry(SharedName) is { } index)
            {
                using (var r = new StreamReader(index.Open()))
                    try { shared = JsonSerializer.Deserialize<SharedIndex>(r.ReadToEnd(), SharedIndex.Json); }
                    catch (JsonException e) { throw new SkinFormatException("bad-shared", $"{path}: {SharedName}: {e.Message}"); }
                // The store is a file beside the pack, named by its file name alone.
                if (shared == null || shared.Store.Length == 0 || Path.GetFileName(shared.Store) != shared.Store || !shared.Store.EndsWith(StoreExtension, StringComparison.OrdinalIgnoreCase))
                    throw new SkinFormatException("bad-shared", $"{path}: {SharedName} names no {StoreExtension} file beside the pack");
                storePath = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(path))!, shared.Store);
                if (!File.Exists(storePath)) throw new SkinFormatException("missing-file", $"{path}: its shared store {shared.Store} missing");
                store = ZipFile.OpenRead(storePath);
            }
            Validate(doc, name => Head(Entry(zip, store, shared, name)), name => ReadEntry(Entry(zip, store, shared, name)));
            return new SkinPack(path, zip, store, shared, storePath, doc, Entry(zip, store, shared, InspectName) != null, SkinJson.Unknown(json));
        }
        catch
        {
            zip.Dispose();
            store?.Dispose();
            throw;
        }
    }

    static byte[]? ReadEntry(ZipArchiveEntry? entry)
    {
        if (entry == null) return null;
        using var stream = entry.Open();
        using var buffer = new MemoryStream((int)entry.Length);
        stream.CopyTo(buffer);
        return buffer.ToArray();
    }

    static byte[]? Head(ZipArchiveEntry? entry)
    {
        if (entry == null) return null;
        using var stream = entry.Open();
        var head = new byte[8];
        int n = 0, read;
        while (n < head.Length && (read = stream.Read(head, n, head.Length - n)) > 0) n += read;
        return head.Take(n).ToArray();
    }

    public static bool IsImage(byte[] head) =>
        (head.Length >= 8 && head[0] == 0x89 && head[1] == 'P' && head[2] == 'N' && head[3] == 'G') ||
        (head.Length >= 3 && head[0] == 0xFF && head[1] == 0xD8 && head[2] == 0xFF);

    // The container only; the plugin checks the Vorbis stream when it decodes.
    public static bool IsOgg(byte[] head) => head.Length >= 4 && head[0] == 'O' && head[1] == 'g' && head[2] == 'g' && head[3] == 'S';

    public byte[] ReadBytes(string name)
    {
        var entry = Entry(name) ?? throw new SkinFormatException("missing-file", $"{FilePath}: {name} missing");
        using var stream = entry.Open();
        using var buffer = new MemoryStream((int)entry.Length);
        stream.CopyTo(buffer);
        return buffer.ToArray();
    }

    /// <summary>True when the pack names files of a shared store beside it: a copy of the pack file alone would miss them.</summary>
    public bool UsesStore => _store != null;

    public void Dispose()
    {
        _zip.Dispose();
        _store?.Dispose();
    }

    // A pack entry name is a relative file path under ForgeCore's one rule; the loader and the builder both ask here.
    public static void RequirePath(string path, string where)
    {
        if (!ForgeCore.PosixPath.IsRelativeFile(path))
            throw new SkinFormatException("bad-path", $"{path}: illegal path in {where}"); // the editor shows the part before ": illegal path"
    }

    // Rejects a document the plugin cannot apply. `head` returns the first 8 bytes of a referenced file, or null when it is missing;
    // `read` optionally returns full file bytes for structured checks (model clips).
    public static void Validate(SkinDocument doc, Func<string, byte[]?> head, Func<string, byte[]?>? read = null)
    {
        if (doc.Schema != SkinDocument.CurrentSchema)
            throw new SkinFormatException("schema", $"Unsupported schema {doc.Schema}");
        if (string.IsNullOrWhiteSpace(doc.Id))
            throw new SkinFormatException("no-id", "Skin id is empty");
        bool character = doc.Target.Weapon == CharacterSkin.Target;
        if (character != (doc.Character != null) || character && (doc.Target.GearId != null || doc.Target.ItemId != null
            || doc.Materials.Count > 0 || doc.Attachments.Count > 0 || doc.Parts.Count > 0 || doc.Sounds.Count > 0 || doc.CodeEffects is { Count: > 0 } || doc.Sight != null))
            throw new SkinFormatException("bad-character-target", $"a character skin has the target {CharacterSkin.Target} and its character only, nothing of a gear");
        if (!character && doc.Target.Weapon != null && (doc.Target.GearId == null) == (doc.Target.ItemId == null))
            throw new SkinFormatException("no-gear", $"Weapon {doc.Target.Weapon} needs exactly one of a gear id and an item id");

        // packed: a texture set straight on a material, which may be precompressed (Dds); a layer atlas may not.
        void File(string? path, string where, bool image = false, bool audio = false, bool mesh = false, bool packed = false)
        {
            if (path == null) return;
            RequirePath(path, where);
            var bytes = head(path) ?? throw new SkinFormatException("missing-file", $"{where}: {path} missing");
            if (image && !IsImage(bytes) && !(packed && ForgeVisual.Dds.IsDds(bytes)))
                throw new SkinFormatException("bad-image", $"{where}: {path} is not a PNG or JPEG{(packed ? " or DDS" : "")}");
            if (audio && !IsOgg(bytes))
                throw new SkinFormatException("bad-audio", $"{where}: {path} is not an Ogg Vorbis file");
            if (mesh && !ForgeSkinMesh.IsMesh(bytes))
                throw new SkinFormatException("bad-mesh", $"{where}: {path} is not a .forgeskinmesh");
        }
        static void Vec(float[]? v, int n, string where)
        {
            if (v != null && (v.Length != n || v.Any(x => float.IsNaN(x) || float.IsInfinity(x))))
                throw new SkinFormatException("bad-vector", $"{where}: expected {n} finite numbers");
        }
        static void Params(MaterialParams p, string where)
        {
            Vec(p.EmissiveColor, 3, where);
            Vec(p.Tint, 4, where);
            // The plugin writes these straight to the shader, where NaN or infinity cannot go.
            if (new[] { p.Metallic, p.Smoothness, p.EmissiveIntensity }.Any(v => v is { } f && !float.IsFinite(f)))
                throw new SkinFormatException("bad-vector", $"{where}: metallic, smoothness and emissive intensity must be finite numbers");
            foreach (var (channel, r) in p.Reticles ?? new Dictionary<TextureChannel, Reticle>())
            {
                // A reticle needs a reticle channel to name its layer; NaN or infinity cannot go to the shader.
                if (!channel.IsReticle() || new[] { r.Intensity, r.Scale, r.Offset }.Any(v => v is { } f && !float.IsFinite(f)))
                    throw new SkinFormatException("bad-reticle", $"{where}: reticle {channel} needs a reticle channel (reticleA to reticleC) and finite numbers");
                Vec(r.Color, 3, $"{where} reticle {channel}");
            }
        }
        static bool Fraction(float f) => f is >= 0 and <= 1;

        var names = new HashSet<string>();
        foreach (var m in doc.Materials)
        {
            if (string.IsNullOrWhiteSpace(m.Material)) throw new SkinFormatException("no-material", "Material override without a material name");
            // The plugin matches renderers by material name, so two overrides of one material would silently shadow each other.
            if (!names.Add(m.Material)) throw new SkinFormatException("duplicate-material", $"{m.Material}: more than one override");
            if (m.Attached() is { } owner && (!doc.Attachments.Exists(a => a.Id == owner && a.Mesh != null) || m.Textures.Count > 0 || m.Wear != null))
                throw new SkinFormatException("bad-material-target", $"{m.Material}: names no attachment with a model, or has textures of its own (they belong to the attachment's material)");
            foreach (var t in m.Textures.Values.Concat(m.Wear?.SelectMany(w => w.Textures.Values) ?? [])) File(t, m.Material, true, packed: true);
            Params(m.Params, m.Material);
            if (m.Shader is not (null or CharacterMaterial.Lit or CharacterMaterial.Toon) || (m.Toon ?? new()).Values.Any(v => v.Length is < 1 or > 4 || !v.All(float.IsFinite)))
                throw new SkinFormatException("bad-material-shader", $"{m.Material}: shader lit or toon, each toon parameter one to four finite numbers");
            foreach (var l in m.Layers)
            {
                if (l.Play == PlayMode.LoopFor && !(l.PlaySeconds > 0))
                    throw new SkinFormatException("bad-trigger", $"{m.Material}/{l.Id}: loopFor needs playSeconds > 0");
                if (!Fraction(l.LowAmmoFraction))
                    throw new SkinFormatException("bad-trigger", $"{m.Material}/{l.Id}: lowAmmoFraction 0 to 1");
                if (l.Atlas == null) throw new SkinFormatException("no-atlas", $"{m.Material}/{l.Id}: layer not baked");
                File(l.Atlas.Path, $"{m.Material}/{l.Id}", true);
                var a = l.Atlas;
                if (a.FrameCount < 1 || a.Columns < 1 || a.TargetRect.Length != 4 || a.FrameWidth < 1 || a.FrameHeight < 1
                    || a.TargetRect[2] < a.FrameWidth || a.TargetRect[3] < a.FrameHeight)
                    throw new SkinFormatException("bad-atlas", $"{m.Material}/{l.Id}: bad atlas layout");
            }
        }
        foreach (var t in doc.Parts)
        {
            var where = $"{t.Part}/{t.Path}";
            if (string.IsNullOrWhiteSpace(t.Part)) throw new SkinFormatException("no-anchor", "Part layout without a part id");
            Vec(t.Position, 3, where);
            Vec(t.Rotation, 3, where);
            Vec(t.Scale, 3, where);
            File(t.Mesh, where, mesh: true);
        }
        foreach (var s in doc.Sounds)
        {
            if (s.Trigger == Trigger.Always || !Fraction(s.Volume) || !Fraction(s.LowAmmoFraction) || !(s.Weight is > 0 and <= 100)
                || s.EnemyId != null && s.Trigger != Trigger.Kill)
                throw new SkinFormatException("bad-trigger", $"{s.Id}: a sound needs an event trigger, a volume 0 to 1, a lowAmmoFraction 0 to 1, a weight above 0 up to 100 and an enemy only on Kill");
            File(s.File, s.Id, audio: true);
        }
        foreach (var a in doc.Attachments)
        {
            if (string.IsNullOrWhiteSpace(a.Part)) throw new SkinFormatException("no-anchor", $"{a.Id}: no anchor part");
            if (a.Mesh == null && a.Screen == null) throw new SkinFormatException("empty-attachment", $"{a.Id}: neither mesh nor screen");
            Vec(a.Position ?? Array.Empty<float>(), 3, a.Id);
            Vec(a.Rotation ?? Array.Empty<float>(), 3, a.Id);
            Vec(a.Scale ?? Array.Empty<float>(), 3, a.Id);
            File(a.Mesh, a.Id, mesh: true);
            if (a.ModelClips != null) File(a.ModelClips, a.Id);
            if (a.ModelNodes != null)
            {
                for (int ni = 0; ni < a.ModelNodes.Count; ni++)
                {
                    var node = a.ModelNodes[ni];
                    if (node == null || string.IsNullOrWhiteSpace(node.Name) || node.Parent < -1 || node.Parent >= ni)
                        throw new SkinFormatException("bad-motion", $"{a.Id}: model node {ni} needs a name and parent < {ni}");
                    Vec(node.Position, 3, $"{a.Id}/{node.Name}");
                    Vec(node.Rotation, 4, $"{a.Id}/{node.Name}");
                    Vec(node.Scale, 3, $"{a.Id}/{node.Name}");
                    if (node.Rotation[0] * node.Rotation[0] + node.Rotation[1] * node.Rotation[1] + node.Rotation[2] * node.Rotation[2] + node.Rotation[3] * node.Rotation[3] < 1e-8f)
                        throw new SkinFormatException("bad-vector", $"{a.Id}/{node.Name}: zero rotation quaternion");
                    File(node.Mesh, $"{a.Id}/{node.Name}", mesh: true);
                }
            }
            foreach (var e in a.Effects)
            {
                if (e.Trigger == Trigger.Always || !(e.Seconds > 0))
                    throw new SkinFormatException("bad-trigger", $"{a.Id}: an effect needs an event trigger and seconds > 0");
                Vec(e.Color ?? Array.Empty<float>(), 3, a.Id);
            }
            if (a.Hologram is { } h)
            {
                if (!Fraction(h.Flicker) || !Fraction(h.Opacity) || !Fraction(h.Scanlines) || !Fraction(h.EdgeGlow))
                    throw new SkinFormatException("bad-vector", $"{a.Id}: hologram flicker, opacity, scanlines and edge glow 0 to 1");
                Vec(h.Color2, 3, a.Id);
            }
            if (a.Charm is { } c)
            {
                if (c.Length is < 0.005f or > 0.3f || c.Segments < 1 || c.Weight is < 0.1f or > 3f
                    || !Fraction(c.Damping) || !Fraction(c.Stiffness) || c.Thickness is < 0.0003f or > 0.01f || !Enum.IsDefined(c.Style))
                    throw new SkinFormatException("bad-vector", $"{a.Id}: charm length 0.005 to 0.3, segments 1 or more, weight 0.1 to 3, damping and stiffness 0 to 1, thickness 0.0003 to 0.01");
                Vec(c.Color, 3, a.Id);
            }
            if (a.Material != null)
            {
                // An attachment's model is drawn with a gear or hologram material, which has no reticle layers.
                if (a.Material.Textures.Keys.Any(c => c.IsReticle()) || a.Material.Params.Reticles != null)
                    throw new SkinFormatException("bad-reticle", $"{a.Id}: an attachment's material has no reticle layers");
                foreach (var t in a.Material.Textures.Values) File(t, a.Id, true, packed: true);
                Vec(a.Material.Color, 4, a.Id);
                Params(a.Material.Params, a.Id);
            }
            if (a.Screen != null)
            {
                if (a.Screen.Digits is < 0 or > 6) throw new SkinFormatException("bad-screen", $"{a.Id}: digits 0 (automatic) to 6");
                if (a.Screen.Style == ScreenStyle.Bar && !a.Screen.Source.Bounded())
                    throw new SkinFormatException("bad-screen", $"{a.Id}: a bar needs a source with a maximum, not {a.Screen.Source}");
                if (!Fraction(a.Screen.LowAmmoGradientStart) || !Fraction(a.Screen.LowAmmoFraction))
                    throw new SkinFormatException("bad-screen", $"{a.Id}: low-ammo fraction and gradient start 0 to 1");
                Vec(a.Screen.Size, 2, a.Id);
                Vec(a.Screen.PanelColor, 4, a.Id);
                Vec(a.Screen.BorderColor, 4, a.Id);
                Vec(a.Screen.TextColor, 4, a.Id);
                Vec(a.Screen.LowAmmoColor, 4, a.Id);
                if (a.Screen.Source != ScreenSource.Static && a.Screen.GlyphMeshes == null)
                    throw new SkinFormatException("no-glyphs", $"{a.Id}: glyph meshes not baked");
                if (a.Screen.GlyphMeshes is { } glyphs)
                {
                    // 12: packs baked before the strip had '%'.
                    if (glyphs.Length != 12 && glyphs.Length != Screen.Glyphs.Length || !(a.Screen.GlyphAspect > 0))
                        throw new SkinFormatException("no-glyphs", $"{a.Id}: needs {Screen.Glyphs.Length} glyph meshes and their aspect");
                    foreach (var g in glyphs) File(g, a.Id, mesh: true);
                }
                File(a.Screen.TextMesh, a.Id, mesh: true);
                File(a.Screen.BorderMesh, a.Id, mesh: true);
            }
        }

        // The sight: a lens needs its style and exactly one place, a pane its size; the lens look's override needs a lens. Whether the
        // ids are sight parts of the game is the plugin's to see (skin-sight-skipped).
        if (doc.Sight is { } sight)
        {
            static void BadSight(string why) => throw new SkinFormatException("bad-sight", $"sight: {why}");
            if (sight.Lens == null && sight.Zoom == null) BadSight("neither a lens nor a zoom");
            if (sight.Zoom == 0 || sight.Style == 0) BadSight("a style or zoom is a sight part id above 0");
            if (sight.Lens is { } lens)
            {
                if (sight.Style == null) BadSight("a lens needs a style");
                if ((lens.Attachment == null) == string.IsNullOrWhiteSpace(lens.Part)) BadSight("a lens is on exactly one of an attachment and a part");
                if (lens.Attachment != null && (lens.Size != null || lens.Path != null || !doc.Attachments.Exists(a => a.Id == lens.Attachment && a.Mesh != null)))
                    BadSight($"attachment {lens.Attachment} is no attachment with a model, or the lens names a node or size on it");
                if (lens.Size != null && (lens.Size.Length != 2 || !lens.Size.All(v => float.IsFinite(v) && v > 0))) BadSight("a pane's size is two finite numbers above 0");
                if (lens.Size == null && (lens.Position != null || lens.Rotation != null)) BadSight("only a pane has a position and rotation");
                Vec(lens.Position, 3, "sight lens");
                Vec(lens.Rotation, 3, "sight lens");
            }
            else if (sight.Style != null) BadSight("a style needs a lens");
        }
        if (doc.Materials.Find(m => m.Material == Sight.LensMaterial) is { } lensLook)
        {
            if (doc.Sight?.Lens == null) throw new SkinFormatException("bad-sight", $"{Sight.LensMaterial}: the lens look needs a lens");
            // The lens is the game's lens material: only its reticles change (the plugin reads nothing else of this override).
            var p = lensLook.Params;
            if (lensLook.Textures.Keys.Any(c => !c.IsReticle()) || lensLook.Layers.Count > 0 || lensLook.Finish != null || lensLook.Livery is { Count: > 0 }
                || p.EmissiveEnabled != null || p.EmissiveColor != null || p.EmissiveIntensity != null || p.Metallic != null || p.Smoothness != null || p.Tint != null)
                throw new SkinFormatException("bad-sight", $"{Sight.LensMaterial}: the lens look carries reticles only");
        }

        if (doc.Picture != null) File(doc.Picture, "picture", image: true);
        if (doc.Character is { } person) Character(person);

        // The character's fields and ranges (Character.cs); its skeleton is checked against the map when the model is read (CharacterRig.Check).
        void Character(CharacterSkin c)
        {
            static void Bad(string code, string why) => throw new SkinFormatException(code, why);
            void Model(CharacterModelFiles? m, string where)
            {
                if (m == null) return;
                File(m.Descriptor, where);
                File(m.Mesh, where);
                if (head(m.Mesh) is { } mesh && !ForgeVisual.ImportedModelDescriptor.IsMeshFile(mesh)) Bad("bad-character-model", $"{where}: {m.Mesh} is not a Forge model mesh");
                foreach (var t in m.Textures) File(t, where, image: true, packed: true); // the descriptor checks each against its use (CheckFiles)
            }
            Model(c.Model, "character model");
            Model(c.Arms?.Model, "character arms");
            if (c.Picture != null) File(c.Picture, "character picture", image: true);
            var names = ForgeVisual.ClipRig.Names;
            foreach (var (joint, bone) in c.Bones)
                if (Array.IndexOf(names, joint) < 0 || string.IsNullOrWhiteSpace(bone)) Bad("bad-character-bones", $"{joint}: not a joint of the humanoid, or no bone");
            if (c.Bones.Values.Distinct(StringComparer.Ordinal).Count() != c.Bones.Count) Bad("bad-character-bones", "one bone is mapped to two joints");
            var missing = CharacterRig.Required.Where(j => !c.Bones.ContainsKey(j)).ToList();
            if (missing.Count > 0) Bad("bad-character-bones", $"no bone for {string.Join(", ", missing)}");
            var chains = c.Springs.Chains;
            var ids = new HashSet<string>();
            foreach (var s in chains)
            {
                static bool In(float? v, float min, float max) => v is not { } x || x >= min && x <= max;
                if (string.IsNullOrWhiteSpace(s.Id) || !ids.Add(s.Id) || string.IsNullOrWhiteSpace(s.Anchor) || !Enum.IsDefined(s.Kind))
                    Bad("bad-character-spring", $"spring {s.Id}: an id of its own, an anchor bone and a kind");
                if (s.Strands.Count < 1 || s.Strands.Any(b => b.Count < 2 || b.Any(string.IsNullOrWhiteSpace)))
                    Bad("bad-character-spring", $"spring {s.Id}: one or more strands of two or more bones");
                if (!In(s.Weight, 0.1f, 3) || !In(s.Damping, 0, 1) || !In(s.Stiffness, 0, 1) || !In(s.Gravity, 0, 3) || !In(s.Radius, 0, CharacterSkin.MaxRadius))
                    Bad("bad-character-spring", $"spring {s.Id}: weight 0.1 to 3, damping and stiffness 0 to 1, gravity 0 to 3, radius 0 to {CharacterSkin.MaxRadius}");
                if (s.Limits is { } limits && (limits.Count != s.Strands.Count || limits.Where((l, k) => l is null || l.Count != s.Strands[k].Count).Any()))
                    Bad("bad-character-spring", $"spring {s.Id}: limits, one list per strand as long as it");
                else if (s.Limits?.SelectMany(l => l).Select(d => d?.Fault()).FirstOrDefault(f => f != null) is { } fault)
                    Bad("bad-character-spring", $"spring {s.Id}: each limit {fault}");
            }
            foreach (var k in c.Springs.Capsules)
            {
                if (!c.Bones.ContainsKey(k.Joint) || !(k.Radius is >= 0.005f and <= CharacterSkin.MaxRadius)) Bad("bad-character-capsule", $"capsule on {k.Joint}: a mapped joint and a radius 0.005 to {CharacterSkin.MaxRadius}");
                Vec(k.A, 3, $"capsule on {k.Joint}");
                Vec(k.B, 3, $"capsule on {k.Joint}");
            }
            foreach (var m in c.Materials)
                if (m.Shader is not (CharacterMaterial.Lit or CharacterMaterial.Toon) || (m.Params ?? new()).Values.Any(v => v.Length is < 1 or > 4 || !v.All(float.IsFinite)))
                    Bad("bad-character-material", $"material {m.Name}: shader lit or toon, each parameter one to four finite numbers");
        }

        CodeEffects.Validate(doc);
        ForgeSkin.Format.Motions.Validate(doc, read);

        // Player colours: unique ids, each slot a colour this document has, no slot driven by two of them.
        var colorIds = new HashSet<string>();
        var slots = new HashSet<(ColorSlotKind, string, int)>();
        foreach (var c in doc.PlayerColors ?? [])
        {
            void Bad(string why) => throw new SkinFormatException("bad-player-color", $"player colour {c.Id}: {why}");
            if (string.IsNullOrWhiteSpace(c.Id) || !colorIds.Add(c.Id)) Bad("empty or repeated id");
            if (c.Slots.Count == 0) Bad("drives no colour");
            Vec(c.Default, 3, $"player colour {c.Id}");
            foreach (var s in c.Slots)
            {
                // A character's Tint and Emissive colours go to its materials by name.
                if (doc.Character is { } who)
                {
                    if (s.Kind is not (ColorSlotKind.Tint or ColorSlotKind.Emissive) || !who.Materials.Exists(x => x.Name == s.Target)) Bad($"{s.Kind} of {s.Target} is not in this character");
                    if (!slots.Add((s.Kind, s.Target, 0))) Bad($"{s.Kind} of {s.Target} is driven twice");
                    continue;
                }
                var m = doc.Materials.Find(x => x.Material == s.Target);
                var a = doc.Attachments.Find(x => x.Id == s.Target);
                var exists = s.Kind switch
                {
                    ColorSlotKind.Tint or ColorSlotKind.Emissive => m != null,
                    ColorSlotKind.AttachmentColor => a?.Mesh != null,
                    ColorSlotKind.ScreenText or ColorSlotKind.ScreenPanel or ColorSlotKind.ScreenBorder => a?.Screen != null,
                    ColorSlotKind.ScreenLowAmmo => a?.Screen?.LowAmmoColor != null,
                    ColorSlotKind.EffectColor => a != null && s.Effect >= 0 && s.Effect < a.Effects.Count && a.Effects[s.Effect].Action == EffectAction.Flash,
                    _ => false,
                };
                if (!exists) Bad($"{s.Kind} of {s.Target} is not in this skin");
                if (!slots.Add((s.Kind, s.Target, s.Kind == ColorSlotKind.EffectColor ? s.Effect : 0))) Bad($"{s.Kind} of {s.Target} is driven twice");
            }
        }

        // Colour schemes: unique ids, each colour one of this skin's player colours.
        var schemeIds = new HashSet<string>();
        foreach (var x in doc.ColorSchemes ?? [])
        {
            if (string.IsNullOrWhiteSpace(x.Id) || !schemeIds.Add(x.Id)) throw new SkinFormatException("bad-color-scheme", $"colour scheme {x.Id}: empty or repeated id");
            foreach (var (id, rgb) in x.Colors)
            {
                if (!colorIds.Contains(id)) throw new SkinFormatException("bad-color-scheme", $"colour scheme {x.Id}: {id} is not a player colour of this skin");
                Vec(rgb, 3, $"colour scheme {x.Id}");
            }
        }
    }
}

// .forgeskinmesh: little-endian. "SFM1", u32 vertexCount, u32 indexCount, u32 flags (1 normals, 2 uv0, 4 tangents),
// then float3 positions, [float3 normals], [float2 uv0], [float4 tangents], u32 indices (triangles).
// Unity space (left-handed, Y up, metres).
public sealed class ForgeSkinMesh
{
    public const uint Magic = 0x314D4653; // "SFM1"
    public float[] Positions = Array.Empty<float>();
    public float[]? Normals;
    public float[]? Uv0;
    public float[]? Tangents;
    public uint[] Indices = Array.Empty<uint>();

    public static bool IsMesh(byte[] head) => head.Length >= 4 && BitConverter.ToUInt32(head, 0) == Magic;

    public static ForgeSkinMesh Read(byte[] data)
    {
        if (data.Length < 16 || !IsMesh(data)) throw new SkinFormatException("bad-mesh", "Not a .forgeskinmesh");
        using var r = new BinaryReader(new MemoryStream(data));
        r.ReadUInt32();
        int vc = r.ReadInt32(), ic = r.ReadInt32();
        uint flags = r.ReadUInt32();
        if (vc <= 0 || ic <= 0 || ic % 3 != 0) throw new SkinFormatException("bad-mesh", "Bad vertex or index count");
        // The counts must fit the data before anything is allocated from them.
        long floats = 3 + ((flags & 1) != 0 ? 3 : 0) + ((flags & 2) != 0 ? 2 : 0) + ((flags & 4) != 0 ? 4 : 0);
        if (16 + (floats * vc + ic) * 4L > data.Length) throw new SkinFormatException("bad-mesh", "Vertex or index count larger than the data");
        float[] F(int n) { var a = new float[n]; for (int i = 0; i < n; i++) a[i] = r.ReadSingle(); return a; }
        var m = new ForgeSkinMesh { Positions = F(vc * 3) };
        if ((flags & 1) != 0) m.Normals = F(vc * 3);
        if ((flags & 2) != 0) m.Uv0 = F(vc * 2);
        if ((flags & 4) != 0) m.Tangents = F(vc * 4);
        m.Indices = new uint[ic];
        for (int i = 0; i < ic; i++)
        {
            m.Indices[i] = r.ReadUInt32();
            if (m.Indices[i] >= vc) throw new SkinFormatException("bad-mesh", "Index out of range");
        }
        return m;
    }

    public byte[] Write()
    {
        using var ms = new MemoryStream();
        using var w = new BinaryWriter(ms);
        int vc = Positions.Length / 3;
        w.Write(Magic); w.Write(vc); w.Write(Indices.Length);
        w.Write((Normals != null ? 1u : 0) | (Uv0 != null ? 2u : 0) | (Tangents != null ? 4u : 0));
        foreach (var arr in new[] { Positions, Normals, Uv0, Tangents })
            if (arr != null) foreach (var f in arr) w.Write(f);
        foreach (var i in Indices) w.Write(i);
        w.Flush();
        return ms.ToArray();
    }
}
