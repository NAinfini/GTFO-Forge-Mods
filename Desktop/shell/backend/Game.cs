using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace ForgeDesktop.Backend;

public sealed record GameInfo(string? GameDir, string? DataDir, bool Found, bool Running);
public sealed record ProfileInfo(string Name, string Path, bool HasBepInEx, string? PluginVersion, bool PluginCurrent, string? Reason, bool Custom, DateTime Modified, string? PluginShipped, int Packs = 0, string[]? PluginNewer = null,
    List<PackageStatus>? Packages = null, List<DependencyStatus>? Dependencies = null);
public sealed record PackageStatus(string Name, string? Version, string? Shipped, bool Current, bool BelowMinimum);
public sealed record DependencyStatus(string Name, string Package, string? Version, bool Ok, bool Optional, string? PackageVersion);

public static class Game
{
    static string? _chosen = ReadSetting();
    static string? _searched;

    public static Func<bool> RunningProbe { get; set; } = () => Process.GetProcessesByName("GTFO").Length > 0;
    public static Func<string, bool>? ProfileRunningProbe { get; set; }
    public static Func<string, int>? ProfilePacksCount { get; set; }

    public static bool Running => RunningProbe();

    public static bool RunsFrom(string profile)
    {
        if (ProfileRunningProbe != null) return ProfileRunningProbe(profile);
        var log = Path.Combine(BepInEx(profile), "LogOutput.log");
        if (!File.Exists(log)) return false;
        var written = File.GetLastWriteTime(log);
        return Process.GetProcessesByName("GTFO").Any(p =>
        {
            using (p)
                try { return written >= p.StartTime; }
                catch (Exception e) when (e is InvalidOperationException or System.ComponentModel.Win32Exception) { return true; }
        });
    }

    public static GameInfo Locate(string? profile = null)
    {
        var dir = Valid(_chosen) ? _chosen : Valid(_searched) ? _searched : _searched = Candidates().FirstOrDefault(Valid);
        return new GameInfo(dir, dir == null ? null : Path.Combine(dir, "GTFO_Data"), dir != null, profile == null ? Running : RunsFrom(profile));
    }

    public static GameInfo SetDir(string dir)
    {
        dir = Path.GetFullPath(dir);
        if (Path.GetFileName(dir).Equals("GTFO_Data", StringComparison.OrdinalIgnoreCase)) dir = Path.GetDirectoryName(dir)!;
        if (!Valid(dir)) throw new BackendException("game-not-found", $"{dir} is not a GTFO install (GTFO.exe and GTFO_Data expected)");
        _chosen = dir;
        var settings = ReadSettings();
        settings["gameDir"] = dir;
        WriteSettings(settings);
        return Locate();
    }

    public static string Dir => Locate().GameDir ?? throw new BackendException("game-not-found", "GTFO install not found; choose its folder");

    static bool Valid(string? dir) =>
        dir != null && File.Exists(Path.Combine(dir, "GTFO.exe")) && File.Exists(Path.Combine(dir, "GTFO_Data", "resources.assets"));

    static string? ReadSetting()
    {
        try { return (string?)ReadSettings()["gameDir"]; }
        catch (BackendException e) { Log.Write(e.Message); return null; }
    }

    static JsonObject ReadSettings()
    {
        if (!File.Exists(Paths.Settings)) return new();
        try { return JsonNode.Parse(File.ReadAllText(Paths.Settings)) as JsonObject ?? throw new JsonException("not a JSON object"); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException)
        {
            throw new BackendException("settings-unreadable", $"{Paths.Settings} could not be read and was left unchanged: {e.Message}");
        }
    }

    static void WriteSettings(JsonObject settings)
    {
        Directory.CreateDirectory(Paths.Data);
        AtomicFile.WriteText(Paths.Settings, settings.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
    }

    static IEnumerable<string> Candidates()
    {
        var steamRoots = new List<string>();
        foreach (var (hive, key) in new[] {
            (Registry.CurrentUser, @"Software\Valve\Steam"),
            (Registry.LocalMachine, @"SOFTWARE\WOW6432Node\Valve\Steam"),
            (Registry.LocalMachine, @"SOFTWARE\Valve\Steam") })
        {
            using var k = hive.OpenSubKey(key);
            foreach (var name in new[] { "SteamPath", "InstallPath" })
                if (k?.GetValue(name) is string v && v.Length > 0) steamRoots.Add(v);
        }
        steamRoots.AddRange(new[] { @"C:\Program Files (x86)\Steam", @"C:\Program Files\Steam" });
        foreach (var drive in "CDEFGH") steamRoots.AddRange(new[] { $@"{drive}:\Steam", $@"{drive}:\SteamLibrary" });

        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var root in steamRoots)
        {
            var libraries = new List<string> { root };
            foreach (var vdf in new[] { Path.Combine(root, "steamapps", "libraryfolders.vdf"), Path.Combine(root, "config", "libraryfolders.vdf") })
                if (File.Exists(vdf))
                    libraries.AddRange(Regex.Matches(File.ReadAllText(vdf), "\"path\"\\s+\"([^\"]+)\"", RegexOptions.IgnoreCase)
                        .Select(m => m.Groups[1].Value.Replace(@"\\", @"\")));
            foreach (var lib in libraries)
            {
                var dir = Path.GetFullPath(Path.Combine(lib, "steamapps", "common", "GTFO"));
                if (seen.Add(dir)) yield return dir;
            }
        }
    }

    static IEnumerable<string> ProfileRoots()
    {
        var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var dataDirs = new List<string> { Path.Combine(appData, "r2modmanPlus-local"), Path.Combine(appData, "Thunderstore Mod Manager", "DataFolder") };
        var options = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, MaxRecursionDepth = 6 };
        foreach (var store in new[] { Path.Combine(appData, "r2modman"), Path.Combine(appData, "Thunderstore Mod Manager"), Path.Combine(local, "Overwolf"), Path.Combine(appData, "Overwolf") }
                     .Where(Directory.Exists))
            foreach (var db in Directory.EnumerateDirectories(store, "*indexeddb.leveldb", options))
                foreach (var file in Directory.EnumerateFiles(db).Where(f => f.EndsWith(".ldb") || f.EndsWith(".log")))
                {
                    string text;
                    try { text = File.ReadAllText(file, System.Text.Encoding.Latin1); }
                    catch (IOException) { continue; }
                    foreach (Match m in Regex.Matches(text, @"""dataDirectory"":""((?:[^""\\]|\\.)+)"""))
                        dataDirs.Add(Regex.Unescape(m.Groups[1].Value));
                }
        var gale = Path.Combine(appData, "com.kesomannen.gale");
        yield return Path.Combine(gale, "gtfo", "profiles");
        if (File.Exists(Path.Combine(gale, "prefs.json"))
            && Regex.Match(File.ReadAllText(Path.Combine(gale, "prefs.json")), @"""data_?[dD]ir""\s*:\s*""((?:[^""\\]|\\.)+)""") is { Success: true } g)
            yield return Path.Combine(Regex.Unescape(g.Groups[1].Value), "gtfo", "profiles");
        foreach (var dir in dataDirs) yield return Path.Combine(dir, "GTFO", "profiles");
    }

    public static List<ProfileInfo> Profiles()
    {
        var list = ProfileRoots().Where(Directory.Exists).SelectMany(Directory.GetDirectories).Select(d => Profile(d, false)).ToList();
        if (Locate().GameDir is { } game) list.Add(Profile(game, false) with { Name = "GTFO (game folder)" });
        foreach (var path in CustomProfiles()) list.Add(Profile(path, true));
        return list.DistinctBy(p => Path.GetFullPath(p.Path).TrimEnd('\\'), StringComparer.OrdinalIgnoreCase).ToList();
    }

    public static ProfileInfo ProfileAt(string path)
    {
        var dir = Path.GetFullPath(path).TrimEnd('\\', '/');
        if (!Directory.Exists(dir)) throw new BackendException("not-found", $"{dir} does not exist");
        return Profile(dir, CustomProfiles().Contains(dir, StringComparer.OrdinalIgnoreCase));
    }

    static List<string> CustomProfiles() => ReadSettings()["profiles"] is JsonArray a ? a.Select(n => (string)n!).ToList() : new();

    static string? NotProfile(string dir)
    {
        var core = Path.Combine(dir, "BepInEx", "core");
        if (!Directory.Exists(Path.Combine(dir, "BepInEx"))) return "BepInEx folder missing";
        if (!Directory.Exists(core)) return "BepInEx/core missing";
        if (!File.Exists(Path.Combine(core, "BepInEx.Core.dll")) && !File.Exists(Path.Combine(core, "BepInEx.Unity.IL2CPP.dll")))
            return "BepInEx/core has neither BepInEx.Core.dll nor BepInEx.Unity.IL2CPP.dll";
        return null;
    }

    static string ShortVersion(FileVersionInfo v) => $"{v.FileMajorPart}.{v.FileMinorPart}.{v.FileBuildPart}";

    static ProfileInfo Profile(string dir, bool custom)
    {
        var dll = ProgramManifest.Current.Packages.Count > 0 ? PluginInstall.InstalledPlugin(dir) : null;
        var reason = NotProfile(dir);
        var modified = new[] { dir, Path.Combine(dir, "BepInEx"), Path.Combine(dir, "BepInEx", "plugins"), Path.Combine(dir, "BepInEx", "LogOutput.log") }
            .Where(p => Directory.Exists(p) || File.Exists(p)).Select(File.GetLastWriteTimeUtc).Max();
        var packs = ProfilePacksCount?.Invoke(dir) ?? 0;
        var (packages, dependencies) = PluginInstall.Status(dir);
        return new ProfileInfo(Path.GetFileName(dir.TrimEnd('\\', '/')), dir, reason == null,
            dll != null ? ShortVersion(FileVersionInfo.GetVersionInfo(dll)) : null, dll != null && PluginInstall.PluginCurrent(dir), reason, custom, modified, PluginInstall.ShippedVersion(), packs, dll != null ? PluginInstall.Newer(dir) : null,
            packages, dependencies);
    }

    public static ProfileInfo AddProfile(string path)
    {
        var dir = Path.GetFullPath(path).TrimEnd('\\', '/');
        if (Path.GetFileName(dir).Equals("BepInEx", StringComparison.OrdinalIgnoreCase)) dir = Path.GetDirectoryName(dir)!;
        if (!Directory.Exists(dir)) throw new BackendException("not-a-profile", $"{dir} does not exist");
        if (NotProfile(dir) is { } reason) throw new BackendException("not-a-profile", $"{dir}: {reason}");
        var settings = ReadSettings();
        var list = CustomProfiles();
        if (!list.Contains(dir, StringComparer.OrdinalIgnoreCase)) list.Add(dir);
        settings["profiles"] = new JsonArray(list.Select(p => (JsonNode)p).ToArray());
        WriteSettings(settings);
        return Profile(dir, true);
    }

    public static object RemoveProfile(string path)
    {
        var dir = Path.GetFullPath(path).TrimEnd('\\', '/');
        var list = CustomProfiles();
        if (list.RemoveAll(p => p.Equals(dir, StringComparison.OrdinalIgnoreCase)) == 0)
            throw new BackendException("not-found", $"{dir} is not an added profile");
        var settings = ReadSettings();
        settings["profiles"] = new JsonArray(list.Select(p => (JsonNode)p).ToArray());
        WriteSettings(settings);
        return new { removed = dir };
    }

    public static string BepInEx(string profile) => Path.Combine(profile, "BepInEx");
}
