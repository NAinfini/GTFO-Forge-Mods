using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Schema;
using System.Text.Json.Serialization.Metadata;
using ForgeSkin.Format;

namespace ForgeSkin.Backend;

// Protocol methods (PLAN §3.3). Each takes the request params and returns a JSON-serialisable result.
public static class Methods
{
    public static string Version => typeof(Methods).Assembly.GetName().Version!.ToString(3);

    static GameAssets? _assets;
    static string? _assetsDir;
    static readonly Lock AssetsGate = new();

    // One reader per game dir; AssetsTools is not thread safe, so callers hold the gate while reading. `gameDir` (the
    // assets.* override) reads another game folder with a reader of its own, still under the gate.
    public static T WithGame<T>(Func<GameAssets, T> read, string? gameDir = null)
    {
        lock (AssetsGate)
        {
            if (gameDir != null)
            {
                using var other = new GameAssets(Path.GetFullPath(gameDir));
                return read(other);
            }
            var dir = Game.Dir;
            if (_assetsDir != dir)
            {
                _assets?.Dispose();
                _assets = new GameAssets(dir);
                _assetsDir = dir;
            }
            return read(_assets!);
        }
    }

    // Closes the shared reader (it holds the game files open) while `write` replaces game files; the next read reopens it.
    public static void WithoutGame(Action write)
    {
        lock (AssetsGate)
        {
            _assets?.Dispose();
            (_assets, _assetsDir) = (null, null);
            write();
        }
    }

    // A param of the wrong type is the request's fault (bad-request); errors inside the methods are not.
    static T? Opt<T>(JsonObject p, string name)
    {
        try { return p[name] is { } node ? node.Deserialize<T>(Program.Json) : default; }
        catch (JsonException e) { throw new BackendException("bad-request", $"{name}: {e.Message}"); }
    }

    // pack.build's `rdo`: the lambdas for the encoder the program ships.
    internal sealed record RdoRequest(float Colour, float Normal);

    static T Get<T>(JsonObject p, string name) => Opt<T>(p, name) ?? throw new BackendException("bad-request", $"{name} missing");

    static string Str(JsonObject p, string name) => Get<string>(p, name);

    static SkinDocument Doc(JsonObject p) => Projects.Absolute(Get<SkinDocument>(p, "project"));

    // Requests run in parallel. Methods that read, change and write a file (settings.json, active.json, projects, plugin
    // files) take one gate; the long ones that write packs, mods and game files take another, so a build or an apply does
    // not hold up a project save.
    static readonly Lock FileGate = new(), JobGate = new();
    static readonly HashSet<string> FileWrites = ["game.setDir", "profiles.add", "profiles.remove", "project.save", "project.delete", "project.copy", "skins.import",
        "pack.install", "pack.list", "pack.remove", "pack.adopt", "pack.activate", "plugin.install", "plugin.uninstall", "content.install", "content.remove"];
    static readonly HashSet<string> Jobs = ["pack.build", "pack.exportMod", "assets.apply", "assets.restore", "assets.export"];

    public static object? Call(string method, JsonObject p, long id)
    {
        if (!ProgramManifest.Current.Allows(method)) throw new BackendException("method-not-allowed", $"{method} is not available in this program");
        var gate = FileWrites.Contains(method) ? FileGate : Jobs.Contains(method) ? JobGate : null;
        if (gate == null) return Dispatch(method, p, id);
        lock (gate) return Dispatch(method, p, id);
    }

    static object? Dispatch(string method, JsonObject p, long id) => method switch
    {
        "game.locate" => Game.Locate(Opt<string>(p, "profile")),
        "game.setDir" => Game.SetDir(Str(p, "dir")),
        "plugin.log" => Game.PluginLog(Str(p, "profile"), Opt<DateTime?>(p, "since"), Opt<long>(p, "from"), Opt<string>(p, "head")),
        "profiles.list" => Game.Profiles(),
        "profiles.get" => Game.ProfileAt(Str(p, "path")),
        "profiles.add" => Game.AddProfile(Str(p, "path")),
        "profiles.remove" => Game.RemoveProfile(Str(p, "path")),
        "catalog.get" => new { items = WithGame(Catalog.Get) },
        "enemies.list" => new { enemies = WithGame(Enemies.List) },
        "sights.list" => new { sights = WithGame(Sights.List) },
        "preview.hands" => WithGame(Hands.Get),
        "assembly.verify" => WithGame(g => Verify.Profile(g, Str(p, "profile"))),
        "preview.weapon" => WithGame(g => Preview.Weapon(g, Str(p, "id"), id)),
        "match.folder" => Match(Str(p, "weaponId"), Matching.ListImages(Str(p, "folder")), id),
        "match.files" => Match(Str(p, "weaponId"), Get<List<string>>(p, "files"), id),
        "project.new" => Projects.New(Opt<string>(p, "weaponId"), WithGame(Catalog.Get)),
        "project.load" => Projects.Load(Str(p, "path"), WithGame(Catalog.Get)),
        "project.save" => Projects.Save(Doc(p), Str(p, "path")),
        "project.list" => Projects.List(Str(p, "dir")),
        "project.listAll" => Projects.ListAll(Str(p, "root")),
        "skins.import" => SkinsFormat.Import(Str(p, "manifest"), Str(p, "root"), Opt<string>(p, "weapon"), Opt<string>(p, "lang") ?? "en",
            WithGame(Catalog.Get), GameMaterials, item => WithGame(g => SkinsFormat.Models(g, item))),
        "project.delete" => Projects.Delete(Str(p, "path")),
        "project.copy" => Projects.Copy(Doc(p), Str(p, "from"), Str(p, "to")),
        "project.missing" => Projects.Missing(Doc(p)),
        "project.files" => new { files = Projects.Files(Doc(p)) },
        "mesh.import" => MeshImport.Import(Str(p, "glb")),
        "gun.seat" => GunSwap.Seat(Get<GunSwap.Native>(p, "native"), Get<GunSwap.Model>(p, "model"), Opt<float?>(p, "scale")),
        "charm.simulate" => CharmPreview.Simulate(Get<Charm>(p, "charm"), Get<double>(p, "arm"), Opt<double[]>(p, "gear"),
            Opt<List<CharmPreview.Box>>(p, "boxes"), Get<List<CharmPreview.Frame>>(p, "frames")),
        "motion.check" => MotionPreview.Check(Doc(p)),
        "motion.sample" => MotionPreview.Sample(Get<List<Motion>>(p, "motions"), Opt<float?>(p, "from") ?? 0, Opt<MotionPreview.Preview>(p, "preview")),
        "springs.presets" => CharacterPreview.Presets(),
        "springs.simulate" => CharacterPreview.Simulate(Get<SpringChain>(p, "chain"), Get<List<CharacterPreview.Node>>(p, "nodes"),
            Opt<List<int[]>>(p, "strands"), Get<List<CharacterPreview.Frame>>(p, "frames"), Opt<double[]>(p, "bound")),
        "character.check" => CharacterPreview.Check(Get<Dictionary<string, double[]>>(p, "joints")),
        "character.links" => CharacterPreview.Links(Str(p, "descriptor"), Get<Dictionary<string, string>>(p, "bones"), Get<bool>(p, "fingers")),
        "character.arms" => CharacterPreview.Arms(Str(p, "descriptor"), Str(p, "mesh"), Get<Dictionary<string, string>>(p, "bones"), Opt<List<int>>(p, "hide")),
        "pack.build" => Build(Doc(p), Str(p, "projectPath"), Str(p, "out"), Opt<int?>(p, "maxSide"), Opt<RdoRequest>(p, "rdo") is { } r ? Precompress.Rdo.Shipped(r.Colour, r.Normal) : null, id),
        "pack.encoders" => new { rdo = Precompress.Rdo.Find() != null },
        "pack.install" => Install.Pack(Str(p, "pack"), Str(p, "profile"), Opt<bool?>(p, "activate") ?? true, Opt<bool?>(p, "pick") ?? false),
        "pack.list" => Install.List(Str(p, "profile"), Opt<bool?>(p, "tidy") ?? false),
        "pack.remove" => Install.Remove(Str(p, "profile"), Str(p, "skinId")),
        "pack.picture" => Install.Picture(Str(p, "pack"), Str(p, "cache")),
        "pack.adopt" => Projects.Adopt(Str(p, "pack"), Str(p, "dir"), Opt<List<string>>(p, "taken") ?? [], (weapon, material, channel) => weapon == null ? null
            : PackBuilder.BaselineSize(WithGame(g => Preview.Weapon(g, weapon, id).Textures), material, channel),
            weapon => weapon == null ? new Dictionary<string, string>() : Kinds(WithGame(g => Preview.Weapon(g, weapon, id)))),
        "pack.activate" => Install.Activate(Str(p, "profile"), Str(p, "skinId")),
        "pack.exportMod" => ModExport.Export(Get<string[]>(p, "packs"), Str(p, "out"), Str(p, "name"), Str(p, "version"), Opt<string>(p, "description") ?? "", Str(p, "icon"),
            Opt<string>(p, "format") ?? "forgeskin", Opt<bool?>(p, "gunPack") ?? false, () => WithGame(Catalog.Get), GameMaterials, Opt<string>(p, "readme"), Opt<Dictionary<string, string>>(p, "files")),
        "plugin.install" => Install.Plugin(Str(p, "profile")),
        "plugin.uninstall" => Install.PluginUninstall(Str(p, "profile")),
        "plugin.loadCheck" => LoadLog.Check(Str(p, "profile")),
        "plugin.gameLog" => LoadLog.Lines(Str(p, "profile")),
        "plugin.mods" => LoadLog.Mods(Str(p, "profile")),
        "content.install" => Content.Add(Str(p, "zip"), Str(p, "profile")),
        "content.list" => Content.List(Str(p, "profile")),
        "content.remove" => Content.Remove(Str(p, "profile"), Str(p, "package")),
        "export.obj" => WithGame(g => ObjExport.Export(g, Str(p, "weaponId"), Opt<List<string>>(p, "parts"), Opt<string>(p, "mode") ?? "separate", Str(p, "outDir"))),
        "assets.apply" => AssetPatch.Apply(Str(p, "pack"), Opt<string>(p, "gameDir"), id),
        "assets.restore" => AssetPatch.Restore(Opt<string>(p, "skinId"), Opt<bool?>(p, "discardStale") ?? false, Opt<string>(p, "gameDir")),
        "assets.status" => AssetPatch.Status(Opt<string>(p, "gameDir")),
        "assets.export" => AssetPatch.Export(Str(p, "pack"), Str(p, "out"), Opt<string>(p, "gameDir"), id),
        "schema" => Schema(),
        _ => throw new BackendException("bad-request", $"Unknown method {method}"),
    };

    static Dictionary<string, GameMaterial> GameMaterials(CatalogItem item) => WithGame(g => SkinsFormat.Materials(g, item));

    // Only the catalog and the weapon's textures need the game reader; the user's images are decoded after it is released.
    static MatchResult Match(string weaponId, List<string> files, long id)
    {
        var (items, textures) = WithGame(g => (Catalog.Get(g), Preview.Weapon(g, weaponId, id).Textures));
        return Matching.Match(Catalog.Item(items, weaponId), items, textures, files);
    }

    // How the game draws each of a weapon's materials (PreviewMaterial.Kind), for the albedo ceiling (Precompress.CapsAlbedo).
    static Dictionary<string, string> Kinds(PreviewResult preview) => preview.Params.ToDictionary(m => m.Key, m => m.Value.Kind);

    static object Build(SkinDocument project, string projectPath, string outPath, int? maxSide, Precompress.Rdo? rdo, long id)
    {
        // Each step's time goes to backend.log (not the log panel), so a slow apply on another machine shows where it waits.
        var clock = System.Diagnostics.Stopwatch.StartNew();
        // A character skin reads nothing of the game.
        if (project.Character != null) return PackBuilder.Build(project, projectPath, outPath, [], [], id, maxSide: maxSide, rdo: rdo);
        var (catalog, baseline, lenses, kinds) = WithGame(g =>
        {
            var items = Catalog.Get(g);
            if (project.Target.Weapon is not { } w) return (items, new Dictionary<string, Dictionary<TextureChannel, string>>(), new HashSet<string>(), new Dictionary<string, string>());
            var lensMaterials = SkinsFormat.Materials(g, Catalog.Item(items, w)).Where(m => MaterialOverride.IsLensShader(m.Value.Shader)).Select(m => m.Key).ToHashSet();
            var preview = Preview.Weapon(g, w, id);
            return (items, preview.Textures, lensMaterials, Kinds(preview));
        });
        long game = clock.ElapsedMilliseconds;
        var result = PackBuilder.Build(project, projectPath, outPath, catalog, baseline, id, lenses, maxSide, rdo, kinds);
        Log.Write($"pack.build {project.Target.Weapon}: game files {game} ms, pack {clock.ElapsedMilliseconds - game} ms", echo: false);
        return result;
    }

    static JsonNode Schema()
    {
        var options = new JsonSerializerOptions(SkinJson.Options) { TypeInfoResolver = new DefaultJsonTypeInfoResolver() };
        return options.GetJsonSchemaAsNode(typeof(SkinDocument));
    }
}
