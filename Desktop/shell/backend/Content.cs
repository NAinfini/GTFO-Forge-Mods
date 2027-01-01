using System.IO.Compression;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using ForgeCore;

namespace ForgeDesktop.Backend;

public static partial class Content
{
    const string Record = ".forge-installed.json", DataPrefix = "GameData/";
    [GeneratedRegex(@"\A[A-Za-z0-9_]+-[A-Za-z0-9_]+\z")]
    private static partial Regex PackageName();

    static string Plugins(string profile, string package) => Path.Combine(PluginInstall.Plugins(profile), Name(package));
    static string Data(string profile, string package) => Path.Combine(Game.BepInEx(profile), "GameData", Name(package));
    static string Staging(string profile) => Path.Combine(Game.BepInEx(profile), ".forge-staging");

    static string RestartMarker(string profile)
    {
        var root = Game.BepInEx(profile);
        var folder = Path.Combine(root, "forge-reload");
        var marker = Path.Combine(folder, "restart-required");
        RequireOrdinary(root);
        RequireOrdinary(folder);
        RequireOrdinary(marker);
        if (File.Exists(marker) && new FileInfo(marker).Length != 0)
            throw new BackendException("content-modified", $"The restart marker contains unrecognized data: {marker}");
        return marker;
    }

    static void MarkRestart(string marker)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(marker)!);
        using var file = File.OpenHandle(marker, FileMode.OpenOrCreate, FileAccess.Write, FileShare.Read);
        File.SetLastWriteTimeUtc(file, DateTime.UtcNow);
    }

    static string Name(string package) =>
        PackageName().IsMatch(package) ? package : throw new BackendException("bad-request", $"Package must be one Author-Name (letters, digits, _): {package}");

    static Dictionary<string, ZipArchiveEntry> Layout(ZipArchive zip)
    {
        var files = new Dictionary<string, ZipArchiveEntry>(StringComparer.OrdinalIgnoreCase);
        foreach (var entry in zip.Entries.Where(e => !e.FullName.EndsWith('/')))
        {
            var parts = entry.FullName.Split('/');
            if (!PosixPath.IsRelativeFile(entry.FullName))
                throw new BackendException("unsafe-entry", $"The zip has an unsafe entry, nothing installed: {entry.FullName}");
            var route = Array.FindIndex(parts, 0, parts.Length - 1, p => p.Equals("plugins", StringComparison.OrdinalIgnoreCase) || p.Equals("GameData", StringComparison.OrdinalIgnoreCase));
            string key;
            if (route >= 0) key = (parts[route].Equals("GameData", StringComparison.OrdinalIgnoreCase) ? DataPrefix : "") + string.Join('/', parts[(route + 1)..]);
            else if (Regex.IsMatch(entry.FullName, @"(^|/)(core|patchers|monomod|config|Assets)/", RegexOptions.IgnoreCase))
                throw new BackendException("unsafe-entry", $"The zip puts a file outside the plugin and GameData folders, nothing installed: {entry.FullName}");
            else key = parts[^1];
            if (key.Equals(Record, StringComparison.OrdinalIgnoreCase) || !files.TryAdd(key, entry))
                throw new BackendException("unsafe-entry", $"The zip cannot install {key}");
        }
        return files;
    }

    static JsonDocument ReadJson(ZipArchiveEntry entry)
    {
        using var reader = new StreamReader(entry.Open());
        return JsonDocument.Parse(reader.ReadToEnd().TrimStart('\uFEFF'));
    }

    static (string Package, bool NativeOnly) Package(string zip, ZipArchive archive, Dictionary<string, ZipArchiveEntry> files)
    {
        var identity = files.GetValueOrDefault("forge/rundown.forge") ?? files.GetValueOrDefault("forge/content/pack.forge");
        if (identity == null) return (NativePackage(zip, archive, files), true);
        if (files.ContainsKey(GameSetup) || files.Keys.Any(path => NativeIncrement().IsMatch(path)))
            throw new BackendException("unsafe-entry", "A Forge package cannot also carry an MTFO startup table or incremental DataBlocks");
        try
        {
            using var declaration = ReadJson(identity);
            if (StringProperty(declaration.RootElement, "package") is not { } package) throw new JsonException("no package field");
            return (package, false);
        }
        catch (JsonException e) { throw new BackendException("no-identity", $"{identity.FullName}: {e.Message}"); }
    }

    static string? StringProperty(JsonElement value, string name) =>
        value.ValueKind == JsonValueKind.Object && value.TryGetProperty(name, out var property) && property.ValueKind == JsonValueKind.String
            ? property.GetString()
            : null;

    static bool IsDll(string path) => path.EndsWith(".dll", StringComparison.OrdinalIgnoreCase);

    static void RequireDllsUnlocked(IEnumerable<string> files)
    {
        foreach (var f in files.Where(IsDll)) PluginInstall.RequireUnlocked(f);
    }

    static void RequireOrdinary(string path)
    {
        if ((File.Exists(path) || Directory.Exists(path)) && (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new BackendException("unsafe-entry", $"A linked path cannot be used to install content: {path}");
    }

    static IEnumerable<string> FilesUnder(string folder, bool nested = false)
    {
        RequireOrdinary(folder);
        if (!Directory.Exists(folder)) yield break;
        var entries = Directory.GetFileSystemEntries(folder);
        if (nested && entries.Length == 0)
            throw new BackendException("content-modified", $"An unrecorded directory was found in the installed package: {folder}");
        foreach (var path in entries)
        {
            RequireOrdinary(path);
            if (Directory.Exists(path))
            {
                foreach (var file in FilesUnder(path, nested: true)) yield return file;
            }
            else yield return path;
        }
    }

    static Dictionary<string, string>? CheckOwnership(string plugins, string data, string[] pluginFiles, string[] dataFiles, out string recordHash)
    {
        recordHash = "";
        if (!Directory.Exists(plugins) && !Directory.Exists(data)) return null;
        var marker = Path.Combine(plugins, Record);
        if (!File.Exists(marker))
            throw new BackendException("content-unowned", $"The existing package at {plugins} or {data} was not installed by this tool");
        try
        {
            using var stream = File.OpenRead(marker);
            recordHash = Hash.Sha256Hex(stream);
            stream.Position = 0;
            var installed = JsonSerializer.Deserialize<Dictionary<string, string>>(stream)
                ?? throw new JsonException("expected a map of paths to hashes");
            var actual = pluginFiles.Where(path => !path.Equals(marker, StringComparison.OrdinalIgnoreCase))
                .Select(path => (Path: PosixPath.ToPosix(Path.GetRelativePath(plugins, path)), File: path))
                .Concat(dataFiles.Select(path => (Path: DataPrefix + PosixPath.ToPosix(Path.GetRelativePath(data, path)), File: path)))
                .ToArray();
            if (Directory.Exists(data) != installed.Keys.Any(path => path.StartsWith(DataPrefix, StringComparison.Ordinal)) ||
                actual.Length != installed.Count || actual.Any(file => !installed.TryGetValue(file.Path, out var hash) ||
                !FileHash.Sha256(file.File).Equals(hash, StringComparison.OrdinalIgnoreCase)))
                throw new BackendException("content-modified", $"Files in the installed package {Path.GetFileName(plugins)} changed");
            return installed;
        }
        catch (JsonException e) { throw new BackendException("content-modified", $"{marker}: {e.Message}"); }
    }

    public static object Add(string zip, string profile, string? expectedPackage = null)
    {
        PluginInstall.RequireProfile(profile);
        using var archive = ZipFile.OpenRead(zip);
        var files = Layout(archive);
        var (package, nativeOnly) = Package(zip, archive, files);
        if (expectedPackage != null && Name(expectedPackage) != package)
            throw new BackendException("no-identity", $"The export declared {expectedPackage}, but the zip is {package}");
        var plugins = Plugins(profile, package);
        var data = Data(profile, package);
        var root = Staging(profile);
        foreach (var path in new[] { Game.BepInEx(profile), Path.GetDirectoryName(plugins)!, Path.GetDirectoryName(data)!, root })
            RequireOrdinary(path);
        if (nativeOnly) RequireOnlyMtfoRoot(data);

        var stage = Path.Combine(root, Guid.NewGuid().ToString("N"));
        var stagePlugins = Path.Combine(stage, "plugins");
        var stageData = Path.Combine(stage, "GameData");
        var keepStage = false;
        try
        {
            Directory.CreateDirectory(stagePlugins);
            var record = new SortedDictionary<string, string>(StringComparer.Ordinal);
            foreach (var (key, entry) in files)
            {
                var inData = key.StartsWith(DataPrefix, StringComparison.Ordinal);
                var to = Path.GetFullPath(Path.Combine(inData ? stageData : stagePlugins, inData ? key[DataPrefix.Length..] : key));
                Directory.CreateDirectory(Path.GetDirectoryName(to)!);
                entry.ExtractToFile(to);
                record[key] = FileHash.Sha256(to).ToLowerInvariant();
            }
            var pluginFiles = FilesUnder(plugins).ToArray();
            var dataFiles = FilesUnder(data).ToArray();
            RequireDllsUnlocked(files.Keys.Where(k => !k.StartsWith(DataPrefix, StringComparison.Ordinal))
                .Select(k => Path.Combine(plugins, k)).Concat(pluginFiles));
            var restart = RestartMarker(profile);
            var installed = CheckOwnership(plugins, data, pluginFiles, dataFiles, out var recordHash);
            object Receipt(bool replaced) => new
            {
                package,
                nativeOnly,
                installed = plugins,
                data = Directory.Exists(data) ? data : null,
                files = record,
                replaced,
                recordHash,
                restartRequired = File.Exists(restart)
            };
            if (installed != null && SameFiles(installed, record))
                return Receipt(false);

            var marker = Path.Combine(stage, Record);
            var bytes = JsonSerializer.SerializeToUtf8Bytes(record, new JsonSerializerOptions { WriteIndented = true, Encoder = BackendHost.Json.Encoder });
            recordHash = Hash.Sha256Hex(bytes);
            File.WriteAllBytes(marker, bytes);
            static bool InData(KeyValuePair<string, string> file) => file.Key.StartsWith(DataPrefix, StringComparison.Ordinal);
            var dataChanged = installed == null ? Directory.Exists(stageData) : !SameFiles(installed.Where(InData), record.Where(InData));
            var pluginChange = new FolderChange(stagePlugins, plugins, Path.Combine(stage, "old-plugins"));
            var dataChange = new FolderChange(Directory.Exists(stageData) ? stageData : null, data, Path.Combine(stage, "old-GameData"));
            var destination = plugins;
            try
            {
                pluginChange.Apply();
                destination = data;
                if (dataChanged) dataChange.Apply();
                destination = Path.Combine(plugins, Record);
                File.Move(marker, destination);
                if (dataChanged)
                {
                    destination = restart;
                    MarkRestart(restart);
                }
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                var failures = new List<string>();
                foreach (var change in new[] { dataChange, pluginChange })
                {
                    try { change.Restore(); }
                    catch (Exception restore) when (restore is IOException or UnauthorizedAccessException) { failures.Add(restore.Message); }
                }
                if (failures.Count > 0)
                {
                    keepStage = true;
                    throw new BackendException("rollback-failed", $"Could not restore {package}. Original folders still staged at {stage}: {e.Message}; {string.Join("; ", failures)}");
                }
                throw new BackendException("file-in-use", $"Could not install {package} at {destination}. The profile was restored: {e.Message}");
            }

            foreach (var change in new[] { pluginChange, dataChange })
            {
                try { change.RecycleOld(); }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException)
                {
                    keepStage = true;
                    Log.Write($"content.recycle-failed {profile}: {package}, previous files kept in {stage}: {e.Message}");
                }
            }
            Log.Write($"content.install {profile}: {package}, {record.Count} files");
            return Receipt(installed != null);
        }
        finally
        {
            try
            {
                if (!keepStage && Directory.Exists(stage)) Directory.Delete(stage, true);
                if (Directory.Exists(root) && !Directory.EnumerateFileSystemEntries(root).Any()) Directory.Delete(root);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                Log.Write($"content.cleanup-failed {profile}: {stage}: {e.Message}");
            }
        }
    }

    static bool SameFiles(IEnumerable<KeyValuePair<string, string>> installed, IEnumerable<KeyValuePair<string, string>> replacement) =>
        installed.OrderBy(file => file.Key, StringComparer.Ordinal).SequenceEqual(replacement);

    sealed class FolderChange(string? incoming, string target, string previous)
    {
        readonly string parent = Path.GetDirectoryName(target)!;
        bool movedPrevious, movedIncoming, createdParent;

        public void Apply()
        {
            if (Directory.Exists(target))
            {
                Directory.Move(target, previous);
                movedPrevious = true;
            }
            if (incoming == null) return;
            if (!Directory.Exists(parent))
            {
                Directory.CreateDirectory(parent);
                createdParent = true;
            }
            Directory.Move(incoming, target);
            movedIncoming = true;
        }

        public void Restore()
        {
            if (movedIncoming) Directory.Move(target, incoming!);
            if (movedPrevious) Directory.Move(previous, target);
            if (createdParent && !Directory.EnumerateFileSystemEntries(parent).Any()) Directory.Delete(parent);
        }

        public void RecycleOld()
        {
            if (movedPrevious) RecycleBin.Send(previous);
        }
    }

    public static object List(string profile)
    {
        PluginInstall.RequireProfile(profile);
        var root = PluginInstall.Plugins(profile);
        var packages = Directory.Exists(root) ? Directory.GetDirectories(root).Where(d => File.Exists(Path.Combine(d, Record))).Order().Select(dir =>
        {
            var package = Path.GetFileName(dir);
            var count = (JsonNode.Parse(File.ReadAllText(Path.Combine(dir, Record))) as JsonObject)?.Count ?? 0;
            var (title, menuMode, menuSlot) = Menu(dir, Path.Combine(Game.BepInEx(profile), "GameData", package));
            return new { package, folder = dir, files = count, modified = File.GetLastWriteTimeUtc(Path.Combine(dir, Record)).ToString("O"), title, menuMode, menuSlot };
        }).ToList() : [];
        return new { packages };
    }

    /// <summary>What an installed package shows in the main menu, from its rundown.forge; a package with only GameData is an MTFO one.</summary>
    static (string? Title, string? Mode, int? Slot) Menu(string plugins, string data)
    {
        var rundown = Path.Combine(plugins, "forge", "rundown.forge");
        if (!File.Exists(rundown)) return (null, Directory.Exists(data) ? "mtfo" : null, null);
        try
        {
            using var document = JsonDocument.Parse(File.ReadAllText(rundown).TrimStart('\uFEFF'));
            var root = document.RootElement;
            int? slot = root.ValueKind == JsonValueKind.Object && root.TryGetProperty("menuSlot", out var value) &&
                value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out var number) ? number : null;
            return (StringProperty(root, "title"), StringProperty(root, "menuMode") ?? (slot == null ? null : "slot"), slot);
        }
        catch (JsonException e)
        {
            Log.Write($"content.list {rundown} unreadable: {e.Message}");
            return (null, null, null);
        }
    }

    public static object Remove(string profile, string package)
    {
        PluginInstall.RequireProfile(profile);
        var plugins = Plugins(profile, package);
        if (!File.Exists(Path.Combine(plugins, Record))) throw new BackendException("not-found", $"{package} was not installed by content.install in {profile}");
        var data = Data(profile, package);
        var pluginFiles = FilesUnder(plugins).ToArray();
        RequireDllsUnlocked(pluginFiles);
        CheckOwnership(plugins, data, pluginFiles, FilesUnder(data).ToArray(), out _);
        var removed = new[] { plugins, data }.Where(Directory.Exists).ToArray();
        if (Directory.Exists(data)) MarkRestart(RestartMarker(profile));
        foreach (var folder in removed)
        {
            try { RecycleBin.Send(folder); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                throw new BackendException("file-in-use", $"{folder} could not be removed: {e.Message}");
            }
        }
        return new { removed };
    }
}
