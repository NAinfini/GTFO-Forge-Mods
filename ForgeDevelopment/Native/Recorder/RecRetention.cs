using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text.RegularExpressions;

namespace ForgeDevelopment.Native;

/// <summary>
/// Bounds <c>BepInEx/ForgeReports</c>. Only output of a recording run is touched: <c>rec-*</c> session directories (a
/// session renewed at its byte budget belongs to the same run as the session it continues) and the
/// <c>&lt;stamp&gt;-&lt;id&gt;(-startup|-NNN).forge</c> diagnostic files of one game process. Everything else in the folder
/// (capture, probe, pack-test and export folders, unknown names) is left alone.
/// When a run starts (<see cref="Prune"/>) each kind keeps its newest <c>KeepSessions</c> runs, then the oldest runs go
/// until the recognized total fits <c>ReportsMaxGiB</c>; the current run and runs written within the last hour stay.
/// While recording (<see cref="Enforce"/>) the total is a hard cap: oldest runs first, then the finished sessions of the
/// run being recorded. A session a writer holds open is never deleted.
/// </summary>
internal static class RecRetention
{
    private static readonly Regex RecName = new(@"^rec-(\d{8}T\d{6}Z)-.+-[0-9a-f]{32}\z", RegexOptions.CultureInvariant);
    private static readonly Regex DiagName = new(@"^(\d{8}T\d{6})-[0-9a-f]{8}(-startup|-\d{3})\.forge$", RegexOptions.CultureInvariant);
    private static readonly Regex Previous = new("\"previousSession\":\"([^\"]+)\"", RegexOptions.CultureInvariant);
    private static readonly TimeSpan LiveWindow = TimeSpan.FromHours(1);
    private static int _ran, _busy;
    private static bool _overCapLogged;

    private sealed record Part(string Path, DateTime Started, long Bytes, bool Current);

    private sealed class Run
    {
        internal string Label = "";
        internal DateTime Started;
        internal DateTime LastWrite;
        internal long Bytes;
        internal bool Protected;
        internal readonly List<Part> Parts = new();
        internal readonly List<string> Files = new();
    }

    /// <summary>Runs the cleanup on a worker thread, once per process; the recorder start never waits for the disk.</summary>
    internal static void StartOnce(string reportsRoot, string currentRecDirectory, string currentDiagnosticsSession,
        int keepRuns, long maxBytes, Action<string> log)
    {
        if (System.Threading.Interlocked.Exchange(ref _ran, 1) != 0) return;
        InBackground(() => Prune(reportsRoot, currentRecDirectory, currentDiagnosticsSession, keepRuns, maxBytes, log), log);
    }

    /// <summary><see cref="Enforce"/> on a worker thread; a check still running absorbs the next one.</summary>
    internal static void EnforceInBackground(string reportsRoot, string currentRecDirectory, string currentDiagnosticsSession,
        long maxBytes, Action<string> log)
        => InBackground(() => Enforce(reportsRoot, currentRecDirectory, currentDiagnosticsSession, maxBytes, log), log);

    private static void InBackground(Action work, Action<string> log)
    {
        if (System.Threading.Interlocked.CompareExchange(ref _busy, 1, 0) != 0) return;
        System.Threading.Tasks.Task.Run(() =>
        {
            try { work(); }
            catch (Exception error) { log("development.reports-retention-failed " + error.Message); }
            finally { System.Threading.Interlocked.Exchange(ref _busy, 0); }
        });
    }

    internal static void Enforce(string reportsRoot, string currentRecDirectory, string currentDiagnosticsSession,
        long maxBytes, Action<string> log)
    {
        var root = Path.GetFullPath(reportsRoot);
        if (!Directory.Exists(root) || (File.GetAttributes(root) & FileAttributes.ReparsePoint) != 0) return;
        var now = DateTime.UtcNow;
        var recording = ScanRecordings(root, DirectoryName(currentRecDirectory), now);
        var diagnostics = ScanDiagnostics(root, currentDiagnosticsSession, now);
        var total = recording.Concat(diagnostics).Sum(run => run.Bytes);
        if (total <= maxBytes) return;
        var reason = "directory over " + (maxBytes >> 20) + " MiB";

        var written = recording.SelectMany(run => run.Parts).Where(part => part.Current || HeldOpen(part.Path)).ToHashSet();
        bool Writing(Run run) => run.Parts.Any(written.Contains);
        foreach (var run in recording.Where(run => !Writing(run)).Concat(diagnostics.Where(run => !run.Protected)).OrderBy(run => run.Started))
        {
            if (total <= maxBytes) return;
            if (Delete(run, reason, log)) total -= run.Bytes;
        }
        foreach (var part in recording.Where(Writing).SelectMany(run => run.Parts).Where(part => !written.Contains(part)).OrderBy(part => part.Started))
        {
            if (total <= maxBytes) return;
            var finished = new Run { Label = Path.GetFileName(part.Path), Bytes = part.Bytes };
            finished.Parts.Add(part);
            if (Delete(finished, reason + "; finished part of the running recording", log)) total -= part.Bytes;
        }
        if (total <= maxBytes || _overCapLogged) return;
        _overCapLogged = true;
        log("development.reports-over-cap bytes=" + total.ToString(CultureInfo.InvariantCulture)
            + " only the part being written and recent diagnostic files are left; " + reason);
    }

    private static string DirectoryName(string directory)
        => directory.Length == 0 ? "" : Path.GetFileName(Path.GetFullPath(directory).TrimEnd(Path.DirectorySeparatorChar));

    // A live session keeps its open segment as .jsonl with a writer on it; a crashed one leaves the file but no handle.
    private static bool HeldOpen(string directory)
    {
        foreach (var segment in Directory.EnumerateFiles(directory, "*.jsonl"))
        {
            try { using var probe = new FileStream(segment, FileMode.Open, FileAccess.Read, FileShare.None); }
            catch (IOException) { return true; }
        }
        return false;
    }

    private static bool Delete(Run run, string reason, Action<string> log)
    {
        try
        {
            foreach (var part in run.Parts) Directory.Delete(part.Path, recursive: true);
            foreach (var file in run.Files) File.Delete(file);
            log("development.reports-pruned run=" + run.Label + " bytes=" + run.Bytes.ToString(CultureInfo.InvariantCulture) + " reason=" + reason);
            return true;
        }
        catch (Exception error)
        {
            log("development.reports-prune-failed run=" + run.Label + " " + error.Message);
            return false;
        }
    }

    internal static void Prune(string reportsRoot, string currentRecDirectory, string currentDiagnosticsSession,
        int keepRuns, long maxBytes, Action<string> log)
    {
        var root = Path.GetFullPath(reportsRoot);
        if (!Directory.Exists(root) || (File.GetAttributes(root) & FileAttributes.ReparsePoint) != 0) return;
        var current = DirectoryName(currentRecDirectory);
        keepRuns = Math.Max(1, keepRuns);
        var now = DateTime.UtcNow;

        var recording = ScanRecordings(root, current, now);
        var diagnostics = ScanDiagnostics(root, currentDiagnosticsSession, now);
        var all = recording.Concat(diagnostics).ToList();
        long total = all.Sum(run => run.Bytes);

        var doomed = new List<(Run Run, string Reason)>();
        foreach (var kind in new[] { recording, diagnostics })
        {
            var newestFirst = kind.OrderByDescending(run => run.Started).ToList();
            var kept = 0;
            foreach (var run in newestFirst)
            {
                if (run.Protected) { kept++; continue; }
                if (kept < keepRuns) { kept++; continue; }
                doomed.Add((run, "older than the newest " + keepRuns));
            }
        }
        total -= doomed.Sum(entry => entry.Run.Bytes);
        var chosen = doomed.Select(entry => entry.Run).ToHashSet();
        foreach (var run in all.Where(run => !run.Protected && !chosen.Contains(run)).OrderBy(run => run.Started))
        {
            if (total <= maxBytes) break;
            doomed.Add((run, "directory over " + (maxBytes >> 20) + " MiB"));
            total -= run.Bytes;
        }

        foreach (var (run, reason) in doomed.OrderBy(entry => entry.Run.Started)) Delete(run, reason, log);
    }

    private static List<Run> ScanRecordings(string root, string currentName, DateTime now)
    {
        var sessions = new Dictionary<string, (string Path, DateTime Started, string? Previous, long Bytes, DateTime LastWrite)>(StringComparer.Ordinal);
        var options = new EnumerationOptions { RecurseSubdirectories = true, AttributesToSkip = FileAttributes.ReparsePoint, IgnoreInaccessible = false };
        foreach (var path in Directory.EnumerateDirectories(root, "rec-*"))
        {
            var name = Path.GetFileName(path);
            var match = RecName.Match(name);
            if (!match.Success || (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0) continue;
            if (!DateTime.TryParseExact(match.Groups[1].Value, "yyyyMMdd'T'HHmmss'Z'", CultureInfo.InvariantCulture,
                    DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var started)) continue;
            var segment = Path.Combine(path, name + "-000.jsonl");
            if (!File.Exists(segment)) segment += ".gz";
            if (!File.Exists(segment) || (File.GetAttributes(segment) & FileAttributes.ReparsePoint) != 0) continue;
            long bytes = 0; var last = DateTime.MinValue;
            foreach (var file in new DirectoryInfo(path).EnumerateFiles("*", options))
            {
                bytes += file.Length;
                if (file.LastWriteTimeUtc > last) last = file.LastWriteTimeUtc;
            }
            sessions[name] = (path, started, ReadPrevious(segment), bytes, last);
        }

        string Head(string name)
        {
            for (var guard = 0; guard < 4096 && sessions[name].Previous is { } before && sessions.ContainsKey("rec-" + before); guard++)
                name = "rec-" + before;
            return name;
        }

        var runs = new Dictionary<string, Run>(StringComparer.Ordinal);
        foreach (var (name, session) in sessions)
        {
            var head = Head(name);
            if (!runs.TryGetValue(head, out var run))
                runs[head] = run = new Run { Label = head, Started = sessions[head].Started };
            run.Parts.Add(new Part(session.Path, session.Started, session.Bytes, name == currentName));
            run.Bytes += session.Bytes;
            if (session.LastWrite > run.LastWrite) run.LastWrite = session.LastWrite;
            if (name == currentName) run.Protected = true;
        }
        foreach (var run in runs.Values) run.Protected |= now - run.LastWrite < LiveWindow;
        return runs.Values.ToList();
    }

    private static string? ReadPrevious(string segmentPath)
    {
        try
        {
            using var file = new FileStream(segmentPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using Stream stream = segmentPath.EndsWith(".gz", StringComparison.Ordinal) ? new GZipStream(file, CompressionMode.Decompress) : file;
            var buffer = new byte[16384];
            var read = stream.Read(buffer, 0, buffer.Length);
            var match = Previous.Match(System.Text.Encoding.UTF8.GetString(buffer, 0, read));
            return match.Success ? match.Groups[1].Value : null;
        }
        catch (Exception) { return null; } // An unreadable head only makes this session its own run.
    }

    private static List<Run> ScanDiagnostics(string root, string currentSession, DateTime now)
    {
        var runs = new Dictionary<string, Run>(StringComparer.Ordinal);
        foreach (var file in new DirectoryInfo(root).EnumerateFiles("*.forge", SearchOption.TopDirectoryOnly))
        {
            var match = DiagName.Match(file.Name);
            if (!match.Success || (file.Attributes & FileAttributes.ReparsePoint) != 0) continue;
            var session = file.Name[..(file.Name.Length - match.Groups[2].Value.Length - ".forge".Length)];
            if (!runs.TryGetValue(session, out var run))
            {
                if (!DateTime.TryParseExact(match.Groups[1].Value, "yyyyMMdd'T'HHmmss", CultureInfo.InvariantCulture,
                        DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var started)) continue;
                runs[session] = run = new Run { Label = session, Started = started, Protected = session == currentSession };
            }
            run.Files.Add(file.FullName);
            run.Bytes += file.Length;
            if (file.LastWriteTimeUtc > run.LastWrite) run.LastWrite = file.LastWriteTimeUtc;
        }
        foreach (var run in runs.Values) run.Protected |= now - run.LastWrite < LiveWindow;
        return runs.Values.ToList();
    }
}
