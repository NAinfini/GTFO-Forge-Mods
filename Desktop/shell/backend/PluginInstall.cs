using System.Diagnostics;
using System.Text.Json.Nodes;

namespace ForgeDesktop.Backend;

public sealed record InstallNote(string Code, Dictionary<string, string> Args, string Detail);

/// <summary>Optional app-specific legacy cleanup hooks (former install folder, retired files, pre-install migration).</summary>
public sealed record PluginInstallHooks(
    Func<string, string>? FormerFolder = null,
    string[]? RetiredFiles = null,
    Action<string>? BeforeInstall = null,
    Func<ProgramManifest, bool>? AppliesTo = null);

public static class PluginInstall
{
    static ProgramManifest Manifest => ProgramManifest.Current;
    public static PluginInstallHooks? Hooks { get; set; }

    static bool HooksActive() => Hooks != null && (Hooks.AppliesTo?.Invoke(Manifest) ?? true);

    public static void RequireProfile(string profile)
    {
        if (!Directory.Exists(Path.Combine(profile, "BepInEx"))) throw new BackendException("not-found", $"{profile} has no BepInEx folder");
    }

    public static string? ShippedVersion()
    {
        if (Manifest.Packages.Count == 0) return null;
        try { return DllVersion(Path.Combine(PluginSource(), Manifest.PrimaryPackage.Folder, Manifest.PrimaryPackage.Dll)).ToString(3); }
        catch (BackendException) { return null; }
    }

    public static string PluginSource()
    {
        var needed = Manifest.Packages;
        if (needed.Count == 0) throw new BackendException("no-plugin", "Program manifest lists no packages to install");
        string? named = null, checkout = null;
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir != null; dir = dir.Parent)
        {
            var candidates = string.IsNullOrEmpty(Manifest.PluginRoot)
                ? new[] { Path.Combine(dir.FullName, "plugin") }
                : new[] { Path.Combine(dir.FullName, "plugin"), Path.Combine(dir.FullName, Manifest.PluginRoot) };
            foreach (var plugin in candidates)
            {
                if (needed.All(p => File.Exists(Path.Combine(plugin, p.Folder, p.Dll)))) return plugin;
                if (Directory.Exists(plugin)) named ??= plugin;
            }
            if (checkout == null && !string.IsNullOrEmpty(Manifest.PluginRoot) && Path.Exists(Path.Combine(dir.FullName, ".git")))
                checkout = Path.Combine(dir.FullName, Manifest.PluginRoot);
        }
        var where = named ?? checkout ?? Path.Combine(AppContext.BaseDirectory, "plugin");
        var missing = needed.Select(p => Path.Combine(where, p.Folder, p.Dll)).Where(f => !File.Exists(f));
        throw new BackendException("no-plugin", "The plugin files this program installs are missing: " + string.Join("; ", missing)
            + ". A packaged program carries them in resources/publish/plugin (reinstall it); a checkout stages them before installing.");
    }

    static Version DllVersion(string dll)
    {
        var v = FileVersionInfo.GetVersionInfo(dll);
        return new Version(v.FileMajorPart, v.FileMinorPart, v.FileBuildPart);
    }

    public static string Home(string profile, string name) =>
        Path.Combine(Plugins(profile), (Manifest.Packages.FirstOrDefault(p => p.Name == name)?.Team ?? "NAinfini") + "-" + name, name);

    public static string Plugins(string profile) => Path.Combine(profile, "BepInEx", "plugins");

    static List<string> Folders(string profile, string dll) => Directory.Exists(Plugins(profile))
        ? [.. Directory.EnumerateFiles(Plugins(profile), dll, new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true }).Select(f => Path.GetDirectoryName(Path.GetFullPath(f))!)]
        : [];

    static bool SameFolder(string a, string b) => string.Equals(Path.GetFullPath(a).TrimEnd('\\', '/'), Path.GetFullPath(b).TrimEnd('\\', '/'), StringComparison.OrdinalIgnoreCase);

    static bool Same(string source, string target, bool cached = false) =>
        Directory.GetFiles(source, "*", SearchOption.AllDirectories).All(file =>
        {
            var to = Path.Combine(target, Path.GetRelativePath(source, file));
            return File.Exists(to) && FileHash.Sha256(to, cached) == FileHash.Sha256(file, cached);
        });

    static void CopyOver(string source, string target)
    {
        var files = Directory.GetFiles(source, "*", SearchOption.AllDirectories);
        foreach (var file in files) RequireUnlocked(Path.Combine(target, Path.GetRelativePath(source, file)));
        foreach (var file in files)
        {
            var to = Path.Combine(target, Path.GetRelativePath(source, file));
            Directory.CreateDirectory(Path.GetDirectoryName(to)!);
            File.Copy(file, to, true);
        }
    }

    public static string? InstalledPlugin(string profile, PackageSpec? package = null)
    {
        package ??= Manifest.PrimaryPackage;
        var home = Path.Combine(Home(profile, package.Name), package.Dll);
        return File.Exists(home) ? home : Folders(profile, package.Dll).Select(f => Path.Combine(f, package.Dll)).MaxBy(DllVersion);
    }

    public static Func<bool> PackagedProbe { get; set; } = () =>
    {
        var edition = Environment.GetEnvironmentVariable("FORGE_EDITION");
        if (edition == null && !editionLogged)
        {
            editionLogged = true;
            Log.Write("FORGE_EDITION is not set by the shell; treating this run as a development run (an equal-version store plugin is compared by content)");
        }
        return edition is "installed" or "portable";
    };
    static bool editionLogged;

    // A higher version stays wherever it came from (the other editor, a store, a hand copy): an install never downgrades. At the
    // shipped version only a release editor leaves a copy alone, and only an untouched store one; otherwise the content decides.
    static bool KeepInstalled(string profile, string dll, Version shipped)
    {
        if (!File.Exists(dll)) return false;
        var version = DllVersion(dll);
        if (version != shipped) return version > shipped;
        return PackagedProbe() && StoreVersion(profile, dll) == version;
    }

    static Version? StoreVersion(string profile, string dll, string? package = null)
    {
        var plugins = Path.GetFullPath(Plugins(profile));
        var top = Path.GetRelativePath(plugins, Path.GetFullPath(dll)).Split(Path.DirectorySeparatorChar);
        if (top.Length < 2 || top[0] == "..") return null;
        var path = Path.Combine(plugins, top[0], "manifest.json");
        if (!File.Exists(path)) return null;
        try
        {
            var manifest = JsonNode.Parse(File.ReadAllText(path));
            if (package != null && !string.Equals(manifest?["name"]?.GetValue<string>(), package[(package.IndexOf('-') + 1)..], StringComparison.OrdinalIgnoreCase))
                return null;
            return Version.TryParse(manifest?["version_number"]?.GetValue<string>(), out var store) && store.Build >= 0 ? store : null;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Text.Json.JsonException or InvalidOperationException)
        {
            Log.Write($"Cannot read package version from {path}: {e.Message}");
            return null;
        }
    }

    sealed record Step(string Name, string Source, string Home, string Dll, bool Keep, List<string> Others, string Why);

    static List<Step> Plan(string profile, string source)
    {
        var steps = new List<Step>();
        var ends = new Dictionary<string, (string Name, Version Version)>();
        foreach (var spec in Manifest.Packages)
        {
            var (name, dll) = (spec.Name, spec.Dll);
            var from = Path.Combine(source, spec.Folder);
            var home = Home(profile, name);
            var shipped = DllVersion(Path.Combine(from, dll));
            var folders = Folders(profile, dll);
            // BepInEx loads the highest copy, so one above the shipped version counts wherever it sits (home wins a tie).
            var at = Path.Combine(home, dll);
            var top = folders.Select(f => Path.Combine(f, dll)).Prepend(at).Where(File.Exists).MaxBy(DllVersion);
            if (top != null && DllVersion(top) > shipped) at = top;
            var keep = KeepInstalled(profile, at, shipped);
            var why = "";
            if (keep)
            {
                var found = $"{at} {DllVersion(at)} is " + (DllVersion(at) == shipped ? "the store copy of the shipped version" : $"newer than the shipped {shipped}");
                why = found + ", so it stays";
                if (PluginMeta.Read(at) is { } meta)
                    foreach (var (guid, (need, have)) in ends)
                        if (meta.Minimum(guid) is { } min && min > have)
                        {
                            keep = false;
                            why = $"{found}, but it needs {need} >={min} and the profile ends with {need} {have}, so the shipped {name} replaces it";
                            break;
                        }
            }
            if (PluginMeta.Read(Path.Combine(from, dll))?.Guid is { } own) ends[own] = (name, keep ? DllVersion(at) : shipped);
            var target = keep ? Path.GetDirectoryName(Path.GetFullPath(at))! : home;
            steps.Add(new Step(name, from, target, dll, keep, [.. folders.Where(f => !SameFolder(f, target))], why));
        }
        return steps;
    }

    static bool StepCurrent(Step s, bool cached = true) => s.Others.Count == 0 && (s.Keep || Same(s.Source, s.Home, cached));

    public static (List<PackageStatus> Packages, List<DependencyStatus> Dependencies) Status(string profile)
    {
        string? source = null;
        if (Manifest.Packages.Count > 0) try { source = PluginSource(); } catch (BackendException) { }
        var plan = source == null ? null : Plan(profile, source);
        var packages = Manifest.Packages.Select(spec =>
        {
            var dll = InstalledPlugin(profile, spec);
            var version = dll == null ? null : DllVersion(dll);
            var step = plan?.First(s => s.Name == spec.Name);
            return new PackageStatus(spec.Name, version?.ToString(3), step == null ? null : DllVersion(Path.Combine(step.Source, step.Dll)).ToString(3),
                dll != null && step != null && StepCurrent(step), version != null && Version.TryParse(spec.MinVersion, out var min) && version < min);
        }).ToList();
        Dictionary<string, List<(string Path, string Version)>>? found = null;
        var dependencies = Manifest.Dependencies.Select(d =>
        {
            found ??= PluginsByGuid(profile);
            var copies = found.GetValueOrDefault(d.Guid) ?? [];
            var best = copies.Select(c => (
                Plugin: Version.TryParse(c.Version.Split('+', '-')[0], out var version) ? version : null,
                Package: StoreVersion(profile, c.Path, d.Package)
            )).Where(v => v.Plugin is { Build: >= 0 }).OrderByDescending(v => v.Package ?? v.Plugin).FirstOrDefault();
            var ok = best.Plugin != null && (!Version.TryParse(d.MinVersion, out var min) || best.Plugin >= min);
            return new DependencyStatus(d.Name, d.Package, best.Plugin?.ToString(3), ok, d.Optional, best.Package?.ToString(3));
        }).ToList();
        return (packages, dependencies);
    }

    public static Dictionary<string, List<(string Path, string Version)>> PluginsByGuid(string profile)
    {
        var found = new Dictionary<string, List<(string, string)>>();
        if (!Directory.Exists(Plugins(profile))) return found;
        foreach (var dll in Directory.EnumerateFiles(Plugins(profile), "*.dll", new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true }))
            if (PluginMeta.Read(dll) is { } meta)
                (found.TryGetValue(meta.Guid, out var list) ? list : found[meta.Guid] = []).Add((dll, meta.Version));
        return found;
    }

    public static string[] Newer(string profile)
    {
        if (Manifest.Packages.Count == 0) return [];
        string source;
        try { source = PluginSource(); } catch (BackendException) { return []; }
        return [.. Plan(profile, source).Where(s => s.Keep).Select(s => $"{s.Name} {DllVersion(Path.Combine(s.Home, s.Dll)).ToString(3)}")];
    }

    public static bool PluginCurrent(string profile)
    {
        if (Manifest.Packages.Count == 0) return false;
        string source;
        try { source = PluginSource(); } catch (BackendException) { return false; }
        var active = HooksActive();
        var former = active ? Hooks!.FormerFolder?.Invoke(profile) : null;
        var retired = active ? Hooks!.RetiredFiles ?? [] : [];
        return !(former != null && retired.Any(f => File.Exists(Path.Combine(former, f)))) && Plan(profile, source).All(s => StepCurrent(s));
    }

    static IEnumerable<string> Texts(string folder) =>
        Directory.Exists(Path.Combine(folder, "lang")) ? Directory.GetFiles(Path.Combine(folder, "lang"), "*.forge").Select(f => Path.Combine("lang", Path.GetFileName(f))) : [];

    public static void RequireUnlocked(string dll)
    {
        if (!File.Exists(dll) || !Game.Running) return;
        try { using var _ = File.Open(dll, FileMode.Open, FileAccess.ReadWrite, FileShare.None); }
        catch (IOException) { throw new BackendException("game-running", $"Close GTFO first: it has {dll} loaded, and the plugin files cannot be replaced while it runs"); }
    }

    public static object Plugin(string profile)
    {
        RequireProfile(profile);
        var source = PluginSource();
        var active = HooksActive();
        if (active) Hooks!.BeforeInstall?.Invoke(profile);
        var former = active ? Hooks!.FormerFolder?.Invoke(profile) : null;
        var retired = active ? Hooks!.RetiredFiles ?? [] : [];
        var plan = Plan(profile, source);
        if (former != null) foreach (var f in retired.Append(Manifest.PrimaryPackage.Dll)) RequireUnlocked(Path.Combine(former, f));
        foreach (var s in plan)
        {
            foreach (var other in s.Others) RequireUnlocked(Path.Combine(other, s.Dll));
            if (!s.Keep) RequireUnlocked(Path.Combine(s.Home, s.Dll));
        }
        var notes = new List<InstallNote>();
        var replaced = new List<string>();
        var newer = new List<string>();
        foreach (var s in plan)
        {
            var kept = s.Keep ? DllVersion(Path.Combine(s.Home, s.Dll)) : DllVersion(Path.Combine(s.Source, s.Dll));
            var copies = string.Join(", ", s.Others.Prepend(s.Home).Where(f => File.Exists(Path.Combine(f, s.Dll))).Select(f => $"{f} {DllVersion(Path.Combine(f, s.Dll))}"));
            foreach (var other in s.Others)
                if (former != null && SameFolder(other, former))
                {
                    foreach (var f in Texts(other).Append(s.Dll).Concat(retired).Select(f => Path.Combine(other, f)).Where(File.Exists)) File.Delete(f);
                    Log.Write($"plugin.install {profile}: removed {s.Name} from {other}, where editors before this one installed it; it is at {s.Home} now");
                }
                else notes.Add(MoveAway(profile, s, other, copies, kept));
            if (s.Why.Length > 0) Log.Write($"plugin.install {profile}: {s.Name}: {s.Why}");
            if (s.Keep) newer.Add($"{s.Name} {kept.ToString(3)}");
            else if (!Same(s.Source, s.Home))
            {
                CopyOver(s.Source, s.Home);
                Directory.SetLastWriteTimeUtc(s.Home, DateTime.UtcNow);
                replaced.Add(s.Home);
            }
        }
        if (former != null) foreach (var f in retired.Select(f => Path.Combine(former, f)).Where(File.Exists)) File.Delete(f);
        return new { installed = Home(profile, Manifest.PrimaryPackage.Name), replaced, newer, notes, version = Game.ProfileAt(profile).PluginVersion };
    }

    static InstallNote MoveAway(string profile, Step s, string other, string copies, Version kept)
    {
        var dll = Path.Combine(other, s.Dll);
        var version = DllVersion(dll);
        var shipped = Directory.GetFiles(s.Source, "*", SearchOption.AllDirectories).Select(f => Path.GetRelativePath(s.Source, f)).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var whole = !SameFolder(other, Plugins(profile)) && Directory.GetFiles(other, "*", SearchOption.AllDirectories)
            .All(f => Path.GetRelativePath(other, f) is var rel && (shipped.Contains(rel) || rel.StartsWith("lang" + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)));
        var moved = whole ? other : dll;
        RecycleBin.Send(moved);
        var detail = $"plugin.install {profile}: BepInEx would load {s.Name} from more than one folder ({copies}); it loads one and skips the others "
            + $"(\"Skipping [...] because a newer version exists\" in BepInEx/LogOutput.log), so which one runs is not ours to choose. The profile keeps one copy, "
            + $"{s.Name} {kept} at {s.Home}. {moved} ({s.Name} {version}) is not that copy, so it was moved "
            + $"to the Recycle Bin, not deleted{(whole ? "" : $"; the other files in {other} stay")}. Fix if it was wanted: restore it from the Recycle Bin and remove "
            + $"the copy at {s.Home} instead; if a mod manager lists the moved copy, remove it there too.";
        Log.Write(detail);
        return new InstallNote("plugin-copy-removed", new() { ["package"] = s.Name, ["path"] = moved }, detail);
    }

    public static object PluginUninstall(string profile)
    {
        var primary = Manifest.PrimaryPackage;
        var home = Home(profile, primary.Name);
        var active = HooksActive();
        var former = active ? Hooks!.FormerFolder?.Invoke(profile) : null;
        var retired = active ? Hooks!.RetiredFiles ?? [] : [];
        var dirs = new List<string>();
        if (former != null) dirs.Add(former);
        if (!File.Exists(Path.Combine(Path.GetDirectoryName(home)!, "manifest.json"))) dirs.Add(home);
        else Log.Write($"plugin.uninstall {profile}: {home} kept, a mod manager installed it (remove it there)");
        var files = dirs.SelectMany(dir => new[] { primary.Dll }.Concat(retired).Concat(Texts(dir)).Select(f => Path.Combine(dir, f))).ToList();
        foreach (var f in files) RequireUnlocked(f);
        foreach (var f in files.Where(File.Exists)) File.Delete(f);
        return new { removed = dirs };
    }
}
