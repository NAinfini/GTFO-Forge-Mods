using System.Text.Json;

namespace ForgeDesktop.Backend;

/// <summary>One BepInEx package a desktop program ships and keeps in step in a profile.</summary>
public sealed record PackageSpec(string Name, string Dll, string Team = "NAinfini", string? Source = null, string? MinVersion = null)
{
    public string Folder => Source ?? Name;
}

/// <summary>A plugin a desktop program checks in a profile (never installs), found by its GUID.</summary>
public sealed record DependencySpec(string Guid, string Name, string Package, string? MinVersion = null, bool Optional = false);

/// <summary>Packages, checked dependencies and allowed methods for a desktop program running on this backend.</summary>
public sealed record ProgramManifest
{
    public List<PackageSpec> Packages { get; init; } = [];
    public List<DependencySpec> Dependencies { get; init; } = [];
    public string? Primary { get; init; }
    public string PluginRoot { get; init; } = "";
    public string[]? Methods { get; init; }

    public PackageSpec PrimaryPackage => Packages.FirstOrDefault(p => p.Name == Primary) ?? Packages[^1];

    public static ProgramManifest Current { get; set; } = new();

    public bool Allows(string method) =>
        Methods == null || Methods.Any(m => m == "*" || m == method || (m.EndsWith(".*") && method.StartsWith(m[..^1], StringComparison.Ordinal)));

    static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web) { ReadCommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true };

    public static ProgramManifest Load(string file)
    {
        ProgramManifest? manifest;
        try { manifest = JsonSerializer.Deserialize<ProgramManifest>(File.ReadAllText(file), Options); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException)
        {
            throw new BackendException("bad-manifest", $"{file}: {e.Message}");
        }
        if (manifest == null || manifest.Packages.Count == 0 || manifest.Packages.Any(p => string.IsNullOrWhiteSpace(p.Name) || string.IsNullOrWhiteSpace(p.Dll)))
            throw new BackendException("bad-manifest", $"{file}: Packages must list at least one package with a name and a dll");
        if (manifest.Primary != null && manifest.Packages.All(p => p.Name != manifest.Primary))
            throw new BackendException("bad-manifest", $"{file}: Primary {manifest.Primary} is not among Packages");
        return manifest;
    }
}
