using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;

namespace ForgeDevelopment.Native;

/// <summary>
/// Keeps a development folder's copy of the packaged probe files current. A copy this wrote and nobody changed follows the
/// package on upgrade (and goes when the package drops the file); a copy someone edited stays. The receipt <c>.shipped</c>
/// in the folder records what was last written, one "sha256 name" per line. A folder without a receipt (first run, or one
/// seeded before receipts) takes the packaged files and keeps a differing one as <c>.old</c>.
/// </summary>
internal static class ShippedFiles
{
    private const string Receipt = ".shipped";

    /// <summary>Answers what changed, for one log line; empty when the folder already matched.</summary>
    internal static string Mirror(string sourceDirectory, string targetDirectory)
    {
        if (!Directory.Exists(sourceDirectory)) return "no shipped files at " + sourceDirectory;
        Directory.CreateDirectory(targetDirectory);
        var receipt = Path.Combine(targetDirectory, Receipt);
        var written = !File.Exists(receipt) ? null : File.ReadAllLines(receipt).Select(line => line.Split(' ', 2))
            .Where(row => row.Length == 2).ToDictionary(row => row[1], row => row[0], StringComparer.OrdinalIgnoreCase);
        var next = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        List<string> copied = new(), kept = new(), removed = new();
        foreach (var file in Directory.GetFiles(sourceDirectory, "*.forge"))
        {
            var name = Path.GetFileName(file);
            var data = File.ReadAllBytes(file);
            var hash = Hash(data);
            var target = Path.Combine(targetDirectory, name);
            var current = File.Exists(target) ? Hash(File.ReadAllBytes(target)) : null;
            var last = written != null && written.TryGetValue(name, out var value) ? value : null;
            if (current != null && current != hash && written != null && current != last)
            {
                if (last != null) next[name] = last; // Putting the old copy back makes it follow the package again.
                kept.Add(name);
                continue;
            }
            // Without a receipt an edit cannot be told from an old copy: the file being replaced stays beside it.
            if (current != null && current != hash && written == null) File.Move(target, target + ".old", overwrite: true);
            if (current != hash) { File.WriteAllBytes(target, data); copied.Add(name); }
            next[name] = hash;
        }
        foreach (var (name, hash) in written ?? new Dictionary<string, string>())
        {
            var target = Path.Combine(targetDirectory, name);
            if (next.ContainsKey(name) || File.Exists(Path.Combine(sourceDirectory, name)) || !File.Exists(target)
                || Hash(File.ReadAllBytes(target)) != hash) continue;
            File.Delete(target);
            removed.Add(name);
        }
        File.WriteAllLines(receipt, next.Select(row => row.Value + " " + row.Key));
        return string.Join("; ", new[] { ("updated", copied), ("kept edited", kept), ("removed retired", removed) }
            .Where(part => part.Item2.Count != 0).Select(part => part.Item1 + " " + string.Join(", ", part.Item2)));
    }

    private static string Hash(byte[] data) => Convert.ToHexString(SHA256.HashData(data));
}
