using System.Collections.Concurrent;
using System.Security.Cryptography;

namespace ForgeDesktop.Backend;

public sealed class AtomicFile : IDisposable
{
    readonly string _target;
    bool _committed;
    public string Temp { get; }

    public AtomicFile(string target)
    {
        _target = target;
        Temp = target + ".tmp";
        if (File.Exists(Temp)) File.Delete(Temp);
    }

    public void Commit(Action<string, string>? move = null)
    {
        if (move != null) move(Temp, _target);
        else File.Move(Temp, _target, true);
        _committed = true;
    }

    public void Dispose()
    {
        if (!_committed && File.Exists(Temp)) File.Delete(Temp);
    }

    public static void WriteText(string path, string text)
    {
        using var file = new AtomicFile(path);
        File.WriteAllText(file.Temp, text);
        file.Commit();
    }
}

public static class FileHash
{
    static readonly ConcurrentDictionary<string, (long Size, DateTime Time, string Sha)> Known = new(StringComparer.OrdinalIgnoreCase);

    public static string Sha256(string path, bool cached = false)
    {
        var info = new FileInfo(path);
        if (cached && Known.TryGetValue(path, out var k) && k.Size == info.Length && k.Time == info.LastWriteTimeUtc) return k.Sha;
        string sha;
        using (var s = File.OpenRead(path)) sha = Convert.ToHexString(SHA256.HashData(s));
        Known[path] = (info.Length, info.LastWriteTimeUtc, sha);
        return sha;
    }
}
