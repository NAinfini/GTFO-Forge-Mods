using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using ForgeCore;

namespace ForgeReplay;

/// <summary>How the level ended, written in the footer chunk.</summary>
public enum Outcome : byte
{
    /// <summary>No footer: the file was cut off before the level ended.</summary>
    Unknown = 0,
    /// <summary>The expedition was completed.</summary>
    Success = 1,
    /// <summary>The expedition failed.</summary>
    Failed = 2,
    /// <summary>The level was left without the game saying success or failure.</summary>
    Left = 3,
}

/// <summary>One recording on disk, as the list shows it. <see cref="Summary"/> is the footer of a finished recording (null for an unfinished one). <see cref="Refusal"/> is why it cannot be played (null when it can): the file
/// cannot be read (no header). <see cref="ConversionError"/> is the reason a legacy file could not be converted.
/// An unfinished file (crash, quit) is still listed, <see cref="Complete"/> false, and plays up to its last block.</summary>
internal sealed record ReplayEntry(string Path, bool Starred, DateTime Start, string Level, uint DurationMs, Outcome Outcome, bool Complete, ReplayHeader? Header, string? Refusal, RunSummary? Summary = null, string? ConversionError = null, bool Converting = false);

/// <summary>The recordings in the replay folder (<c>replay/</c> and <c>replay/starred/</c>): the list, the keep-20 rule and the disk limit. A recording
/// whose header can be read plays here whatever game build, data or mods it was made with: what cannot be restored is skipped while it plays.</summary>
internal static class ReplayLibrary
{
    internal const int Keep = 20;
    internal const string StarredFolder = "starred";

    /// <summary>The recent non-starred recordings (at most <see cref="Keep"/>) and every starred one, newest first. A legacy file still converting
    /// is listed with <see cref="ReplayEntry.Converting"/> set; only an offline caller passes <paramref name="waitForConversion"/> to wait for it,
    /// never the game's main thread.</summary>
    internal static List<ReplayEntry> List(string folder, bool waitForConversion = false)
    {
        var all = Scan(folder, starred: false, waitForConversion).Concat(Scan(System.IO.Path.Combine(folder, StarredFolder), starred: true, waitForConversion))
            .OrderByDescending(e => e.Start).ToList();
        var recent = 0;
        return all.Where(e => e.Starred || ++recent <= Keep).ToList();
    }

    /// <summary>Opens one recording in the library; waits for that file's conversion only when <paramref name="waitForConversion"/> is set.</summary>
    internal static ReplayEntry? Find(string folder, string path, bool waitForConversion = false)
    {
        path = Path.GetFullPath(path);
        folder = Path.TrimEndingDirectorySeparator(Path.GetFullPath(folder));
        var parent = Path.GetDirectoryName(path);
        var starred = string.Equals(parent, Path.Combine(folder, StarredFolder), StringComparison.OrdinalIgnoreCase);
        if (!starred && !string.Equals(parent, folder, StringComparison.OrdinalIgnoreCase)) return null;
        if (!string.Equals(Path.GetExtension(path), ".frpl", StringComparison.OrdinalIgnoreCase) || !File.Exists(path)) return null;
        return One(path, starred, waitForConversion);
    }

    /// <summary>Deletes the oldest non-starred recordings beyond <see cref="Keep"/>, and then, while the folder holds more than
    /// <paramref name="limitBytes"/> (0: no limit), the oldest non-starred ones left, whichever rule is stricter. Starred ones are never
    /// deleted and count towards the size; the newest recording is never deleted. Returns how many went.</summary>
    internal static int Prune(string folder, long limitBytes = 0)
    {
        if (!Directory.Exists(folder)) return 0;
        var files = Directory.GetFiles(folder, "*.frpl").OrderByDescending(f => System.IO.Path.GetFileName(f), StringComparer.Ordinal).ToList();
        var total = TotalBytes(folder);
        var removed = 0;
        for (var i = files.Count - 1; i >= 1; i--)
        {
            if (i < Keep && (limitBytes <= 0 || total <= limitBytes)) break;
            total -= new FileInfo(files[i]).Length;
            Delete(files[i]);
            removed++;
        }
        return removed;
    }

    /// <summary>The bytes all recordings take, starred ones included.</summary>
    internal static long TotalBytes(string folder)
    {
        long total = 0;
        foreach (var where in new[] { folder, System.IO.Path.Combine(folder, StarredFolder) })
            if (Directory.Exists(where)) foreach (var file in Directory.GetFiles(where, "*.frpl")) total += new FileInfo(file).Length;
        return total;
    }

    /// <summary>Deletes one recording (starred or not), its exported statistics with it, and forgets it.</summary>
    internal static void Delete(string path)
    {
        File.Delete(path);
        var stats = StatsExport.PathOf(path);
        if (File.Exists(stats)) File.Delete(stats);
        lock (Known) Known.Remove(path);
    }

    // Each file as last read, kept while its length and write time stay the same: the list is built again at every click, and reading
    // every header each time made a click stall. Locked: a closed recording is pruned and read on a worker thread.
    private static readonly Dictionary<string, (long Length, DateTime Written, ReplayEntry Entry)> Known = new(StringComparer.OrdinalIgnoreCase);

    private static readonly Dictionary<string, Task<ReplayEntry>> Conversions = new(StringComparer.OrdinalIgnoreCase);
    private static int _conversionRevision;
    internal static int ConversionRevision => Volatile.Read(ref _conversionRevision);
    internal static Action<string, string>? ConversionFailed;

    private static IEnumerable<ReplayEntry> Scan(string folder, bool starred, bool waitForConversion)
    {
        if (!Directory.Exists(folder)) yield break;
        foreach (var path in Directory.GetFiles(folder, "*.frpl"))
        {
            ReplayEntry entry;
            try { entry = One(path, starred, waitForConversion); }
            catch (FileNotFoundException) { continue; } // pruned on the worker thread after the folder was listed
            yield return entry;
        }
    }

    /// <summary>The recording at <paramref name="path"/> as the list shows it (read again only when the file changed).</summary>
    internal static ReplayEntry One(string path, bool starred, bool waitForConversion = false)
    {
        var info = new FileInfo(path);
        Task<ReplayEntry>? conversion;
        lock (Known)
        {
            if (Known.TryGetValue(path, out var known) && info.Exists && known.Length == info.Length && known.Written == info.LastWriteTimeUtc)
                return known.Entry;
            Conversions.TryGetValue(path, out conversion);
        }
        var name = System.IO.Path.GetFileNameWithoutExtension(path);
        var split = name.IndexOf('_');
        var level = split < 0 ? name : name.Substring(split + 1);
        DateTime.TryParseExact(split < 0 ? name : name.Substring(0, split), "yyyyMMdd-HHmmss", CultureInfo.InvariantCulture, DateTimeStyles.None, out var start);
        var placeholder = new ReplayEntry(path, starred, start, level, 0, Outcome.Unknown, false, null, null);
        if (conversion != null) return Result(placeholder, conversion, waitForConversion);
        ReplayEntry entry;
        try { entry = Read(placeholder); }
        catch (ChunkLogFormatException error) when (error.FoundVersion is not null)
        {
            lock (Known)
            {
                if (!Conversions.TryGetValue(path, out conversion!))
                {
                    var version = error.FoundVersion.Value;
                    conversion = Task.Run(() => Convert(placeholder, version));
                    Conversions[path] = conversion;
                    _ = conversion.ContinueWith(_ => Interlocked.Increment(ref _conversionRevision), TaskScheduler.Default);
                }
            }
            return Result(placeholder, conversion, waitForConversion);
        }
        lock (Known) if (info.Exists) Known[path] = (info.Length, info.LastWriteTimeUtc, entry);
        return entry;
    }

    private static ReplayEntry Result(ReplayEntry entry, Task<ReplayEntry> conversion, bool wait) =>
        !wait && !conversion.IsCompleted ? entry with { Converting = true } : conversion.GetAwaiter().GetResult();

    private static ReplayEntry Convert(ReplayEntry entry, uint version)
    {
        var info = new FileInfo(entry.Path);
        ReplayEntry result;
        try
        {
            ReplayUpgrade.Upgrade(entry.Path, version);
            result = Read(entry);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or FormatException or OverflowException
            or InvalidDataException or ChunkLogFormatException or ArgumentException or InvalidOperationException or NotSupportedException)
        {
            result = entry with { Refusal = error.Message, ConversionError = error.Message };
            ConversionFailed?.Invoke("replay-conversion-failed", entry.Path + ": " + error.Message);
        }
        lock (Known)
        {
            info.Refresh();
            if (info.Exists) Known[entry.Path] = (info.Length, info.LastWriteTimeUtc, result);
            Conversions.Remove(entry.Path);
        }
        return result;
    }

    private static ReplayEntry Read(ReplayEntry entry)
    {
        var path = entry.Path;
        try
        {
            using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            var reader = ChunkLog.Open(stream, ReplayHeader.FormatVersion);
            ReplayHeader? header = null; var outcome = Outcome.Unknown; uint duration = 0; RunSummary? summary = null;
            foreach (var chunk in reader.Chunks)
            {
                if (chunk.Type == ChunkTypes.Header && header == null) header = ReplayHeader.Decode(reader.Read(chunk));
                else if (chunk.Type == DataChunks.Footer) { summary = RunSummary.Decode(reader.Read(chunk)); outcome = summary.Outcome; }
                else duration = Math.Max(duration, chunk.EndMs);
            }
            return entry with
            {
                DurationMs = duration,
                Outcome = outcome,
                Complete = reader.IsComplete,
                Header = header,
                Refusal = header == null ? "The recording has no header." : null,
                Summary = summary
            };
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or FormatException or OverflowException
            or InvalidDataException or ChunkLogFormatException { FoundVersion: null })
        {
            return entry with { Refusal = "The recording cannot be read: " + error.Message };
        }
    }
}

internal static class ChunkTypes
{
    internal const ushort Header = 0;
}
