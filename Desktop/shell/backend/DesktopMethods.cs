using System.Text.Json;
using System.Text.Json.Nodes;

namespace ForgeDesktop.Backend;

public static class DesktopMethods
{
    public static string Version => typeof(DesktopMethods).Assembly.GetName().Version!.ToString(3);

    static GameAssets? _assets;
    static string? _assetsDir;
    static readonly Lock AssetsGate = new();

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

    public static void WithoutGame(Action write)
    {
        lock (AssetsGate)
        {
            _assets?.Dispose();
            (_assets, _assetsDir) = (null, null);
            write();
        }
    }

    public static T? Opt<T>(JsonObject p, string name)
    {
        try { return p[name] is { } node ? node.Deserialize<T>(BackendHost.Json) : default; }
        catch (JsonException e) { throw new BackendException("bad-request", $"{name}: {e.Message}"); }
    }

    public static T Get<T>(JsonObject p, string name) => Opt<T>(p, name) ?? throw new BackendException("bad-request", $"{name} missing");
    public static string Str(JsonObject p, string name) => Get<string>(p, name);

    public static readonly Lock FileGate = new(), JobGate = new();
    static readonly HashSet<string> CommonFileWrites =
    [
        "game.setDir", "profiles.add", "profiles.remove",
        "plugin.install", "plugin.uninstall",
        "content.install", "content.remove",
    ];

    public static object? Call(
        string method,
        JsonObject p,
        long id,
        Func<string, JsonObject, long, object?>? fallback = null,
        IReadOnlySet<string>? extraFileWrites = null,
        IReadOnlySet<string>? extraJobs = null)
    {
        if (!ProgramManifest.Current.Allows(method)) throw new BackendException("method-not-allowed", $"{method} is not available in this program");
        var gate = CommonFileWrites.Contains(method) || (extraFileWrites?.Contains(method) ?? false) ? FileGate
            : (extraJobs?.Contains(method) ?? false) ? JobGate : null;
        if (gate == null) return Dispatch(method, p, id, fallback);
        lock (gate) return Dispatch(method, p, id, fallback);
    }

    static object? Dispatch(string method, JsonObject p, long id, Func<string, JsonObject, long, object?>? fallback) => method switch
    {
        "game.locate" => Game.Locate(Opt<string>(p, "profile")),
        "game.setDir" => Game.SetDir(Str(p, "dir")),
        "profiles.list" => Game.Profiles(),
        "profiles.get" => Game.ProfileAt(Str(p, "path")),
        "profiles.add" => Game.AddProfile(Str(p, "path")),
        "profiles.remove" => Game.RemoveProfile(Str(p, "path")),
        "plugin.install" => PluginInstall.Plugin(Str(p, "profile")),
        "plugin.uninstall" => PluginInstall.PluginUninstall(Str(p, "profile")),
        "plugin.loadCheck" => LoadLog.Check(Str(p, "profile")),
        "plugin.gameLog" => LoadLog.Lines(Str(p, "profile")),
        "plugin.mods" => LoadLog.Mods(Str(p, "profile")),
        "content.install" => Content.Add(Str(p, "zip"), Str(p, "profile"), Opt<string>(p, "package")),
        "content.list" => Content.List(Str(p, "profile")),
        "content.remove" => Content.Remove(Str(p, "profile"), Str(p, "package")),
        "geo.room" => GeoRooms.Room(WithGame(g => g.DataDir), Str(p, "profile"), Str(p, "prefab")),
        "geo.prefabs" => GeoRooms.Prefabs(Str(p, "profile"), TryGamePrefabs()),
        _ => fallback != null ? fallback(method, p, id) : throw new BackendException("bad-request", $"Unknown method {method}"),
    };

    static string[]? TryGamePrefabs()
    {
        try { return WithGame(g => g.PrefabPaths().ToArray()); }
        catch (BackendException e)
        {
            Log.Write($"geo: game prefab scan skipped ({e.Code}): {e.Message}");
            return null;
        }
    }
}
