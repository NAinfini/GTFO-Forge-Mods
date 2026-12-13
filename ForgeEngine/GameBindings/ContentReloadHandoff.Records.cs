using System;
using System.Collections.Generic;
using System.IO;
using ForgeCore;

namespace ForgeEngine.GameBindings;

internal static partial class ContentReloadHandoff
{
    internal const string PackageMismatch = "reload-package-mismatch";
    private const string RestartName = "restart-required";
    private const string RecordName = ".forge-installed.json";

    internal sealed record PackageAnswer(string Package, string Record, IReadOnlyList<Rejection> Rejections);
    internal sealed record Rejection(string Layer, string Document, string Path, string Code, string Detail, string AuthorId = "");

    internal static void ClearPreviousRestart(string folder, DateTime processStart)
    {
        var marker = Path.Combine(folder, RestartName);
        if (!File.Exists(marker)) return;
        if (((File.GetAttributes(folder) | File.GetAttributes(marker)) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("Cannot clear a linked restart marker.");
        // Hold off the workshop's timestamp update while deciding which game start owns this marker.
        using var file = File.Open(marker, FileMode.Open, FileAccess.Read, FileShare.Delete);
        if (file.Length != 0) throw new IOException("The restart marker contains unrecognized data.");
        if (File.GetLastWriteTimeUtc(marker) < processStart) File.Delete(marker);
    }

    /// <summary>On refusal the answer must name the records actually seen, including missing packages.</summary>
    internal static ContentGenerationRefusal? CheckInstall(string folder, string plugins, List<PackageAnswer>? packages)
    {
        string? mismatch = null;
        for (int i = 0; packages != null && i < packages.Count; i++)
        {
            var row = packages[i];
            var read = RecordDigest(plugins, row.Package);
            if (read == row.Record) continue;
            mismatch ??= read == null
                ? row.Package + " has no readable " + RecordName + "."
                : row.Package + "'s " + RecordName + " is not the one the request names; it was installed again or changed.";
            packages[i] = row with { Record = read ?? "" };
        }
        if (mismatch != null) return new ContentGenerationRefusal(PackageMismatch, "host", mismatch);
        return File.Exists(Path.Combine(folder, RestartName))
            ? new ContentGenerationRefusal(ContentGenerationRefusal.Unsupported, "MTFO",
                "GameData changed. Restart the game to load it before reloading Forge content.")
            : null;
    }

    private static string? RecordDigest(string plugins, string package)
    {
        try
        {
            using var record = File.OpenRead(Path.Combine(plugins, package, RecordName));
            return Hash.Sha256Hex(record);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException) { return null; }
    }
}
