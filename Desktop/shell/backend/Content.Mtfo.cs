using System.IO.Compression;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace ForgeDesktop.Backend;

public static partial class Content
{
    const string GameSetup = DataPrefix + "GameData_GameSetupDataBlock_bin.json";
    static readonly string[] PackageMetadata = ["manifest.json", "icon.png", "README.md", "CHANGELOG.md"];
    static readonly string[] ManifestKeys = ["name", "version_number", "website_url", "description", "dependencies"];

    [GeneratedRegex(@"\A(?<team>[A-Za-z0-9](?:[A-Za-z0-9_]{0,126}[A-Za-z0-9])?)-(?<name>[A-Za-z0-9_]{1,128})-(?<version>(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2})\.zip\z")]
    private static partial Regex PackageFilename();

    [GeneratedRegex(@"\AGameData/GameData_(?<type>[A-Za-z][A-Za-z0-9]*)DataBlock/(?:(?<id>[1-9][0-9]*)\.json)?\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex NativeIncrement();

    static string NativePackage(string zip, ZipArchive archive, Dictionary<string, ZipArchiveEntry> files)
    {
        var filename = PackageFilename().Match(Path.GetFileName(zip));
        if (!filename.Success || filename.Groups["version"].Value.Length > 16 ||
            PackageMetadata.Any(name => !files.ContainsKey(name)) || !files.TryGetValue(GameSetup, out var setup))
            throw new BackendException("no-identity", "An MTFO-only zip needs a Team-Name-x.y.z.zip filename, Thunderstore metadata, and the GameSetup table");
        try
        {
            using var document = ReadJson(files["manifest.json"]);
            var manifest = document.RootElement;
            if (manifest.ValueKind != JsonValueKind.Object ||
                !manifest.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal).SequenceEqual(ManifestKeys.Order(StringComparer.Ordinal)) ||
                StringProperty(manifest, "name") != filename.Groups["name"].Value ||
                StringProperty(manifest, "version_number") != filename.Groups["version"].Value ||
                StringProperty(manifest, "website_url") == null || StringProperty(manifest, "description") == null ||
                manifest.GetProperty("dependencies").ValueKind != JsonValueKind.Array ||
                manifest.GetProperty("dependencies").EnumerateArray().Any(dependency => dependency.ValueKind != JsonValueKind.String))
                throw new JsonException("expected the five Thunderstore fields and a name and version matching the filename");
        }
        catch (JsonException e) { throw new BackendException("no-identity", $"manifest.json: {e.Message}"); }

        var package = filename.Groups["team"].Value + "-" + filename.Groups["name"].Value;
        var target = StartupRundown(setup);
        var foundRundown = false;
        foreach (var entry in archive.Entries)
        {
            if (entry.FullName == DataPrefix || entry.FullName == GameSetup || PackageMetadata.Contains(entry.FullName, StringComparer.Ordinal)) continue;
            var entryPath = NativeIncrement().Match(entry.FullName);
            var type = entryPath.Groups["type"].Value;
            if (!entryPath.Success || type.Equals("GameSetup", StringComparison.OrdinalIgnoreCase))
                throw new BackendException("unsafe-entry", $"An MTFO-only zip cannot install {entry.FullName}");
            if (!entryPath.Groups["id"].Success) continue;
            try
            {
                using var document = ReadJson(entry);
                var block = document.RootElement;
                if (!uint.TryParse(entryPath.Groups["id"].Value, out var id) || !UniqueObject(block) || !HasId(block, "persistentID", id))
                    throw new JsonException("expected one DataBlock object with persistentID matching its filename");
                if (!type.Equals("Rundown", StringComparison.OrdinalIgnoreCase)) continue;
                if (foundRundown || id != target || StringProperty(block, "name") != package)
                    throw new JsonException($"expected the only Rundown to be {package} with persistentID {target}");
                foundRundown = true;
            }
            catch (JsonException e) { throw new BackendException("bad-request", $"{entry.FullName}: {e.Message}"); }
        }
        if (!foundRundown) throw new BackendException("bad-request", $"The incremental Rundown {package} with persistentID {target} is missing");
        return package;
    }

    static bool UniqueObject(JsonElement value) =>
        value.ValueKind == JsonValueKind.Object &&
        value.EnumerateObject().Select(property => property.Name).Distinct(StringComparer.OrdinalIgnoreCase).Count() == value.EnumerateObject().Count();

    static bool HasId(JsonElement value, string name, uint expected) =>
        value.TryGetProperty(name, out var property) && property.ValueKind == JsonValueKind.Number && property.TryGetUInt32(out var id) && id == expected;

    static uint StartupRundown(ZipArchiveEntry entry)
    {
        try
        {
            using var document = ReadJson(entry);
            var table = document.RootElement;
            if (!UniqueObject(table) || !HasId(table, "LastPersistentID", 1) ||
                !table.TryGetProperty("Headers", out var headers) || headers.ValueKind != JsonValueKind.Array || headers.GetArrayLength() != 0 ||
                !table.TryGetProperty("Blocks", out var blocks) || blocks.ValueKind != JsonValueKind.Array || blocks.GetArrayLength() != 1)
                throw new JsonException("expected only the default GameSetup record");
            var setup = blocks[0];
            if (!UniqueObject(setup) || !HasId(setup, "persistentID", 1) || !HasId(setup, "StartupScreenToLoad", 3) ||
                StringProperty(setup, "name") != "Default" || !setup.TryGetProperty("internalEnabled", out var enabled) || enabled.ValueKind != JsonValueKind.True ||
                !setup.TryGetProperty("RundownIdsToLoad", out var rundowns) || rundowns.ValueKind != JsonValueKind.Array || rundowns.GetArrayLength() != 1 ||
                rundowns[0].ValueKind != JsonValueKind.Number || !rundowns[0].TryGetUInt32(out var target) || target == 0)
                throw new JsonException("the enabled default GameSetup must name exactly one Rundown ID");
            return target;
        }
        catch (JsonException e) { throw new BackendException("bad-request", $"{entry.FullName}: {e.Message}"); }
    }

    static void RequireOnlyMtfoRoot(string ownData)
    {
        ownData = Path.GetFullPath(ownData);
        var root = Path.GetDirectoryName(ownData)!;
        if (!Directory.Exists(root)) return;
        var ownPrefix = ownData + Path.DirectorySeparatorChar;
        var options = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = false, AttributesToSkip = FileAttributes.ReparsePoint, MatchCasing = MatchCasing.CaseInsensitive };
        var other = Directory.EnumerateFiles(root, "GameData_*.json", options)
            .FirstOrDefault(file => !file.StartsWith(ownPrefix, StringComparison.OrdinalIgnoreCase));
        if (other == null) return;
        // The folder to move away: the other package's own one under GameData, or GameData itself when its files lie loose in it.
        var parts = Path.GetRelativePath(root, other).Split(Path.DirectorySeparatorChar);
        var folder = parts.Length > 1 ? Path.Combine(root, parts[0]) : root;
        throw new BackendException("mtfo-root-conflict", $"MTFO can load only one GameData root. Another root is already present at {folder}", folder);
    }
}
