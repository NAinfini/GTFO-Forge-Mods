using System;
using System.Collections.Generic;
using ForgeEngine.Framework;

namespace ForgeMap.Native;

/// <summary>What the game's own objects held on this machine before Forge first wrote them. A state table whose native
/// writes the game does not rewind takes the original ahead of its first write and, when a restored record no longer
/// names the thing, hands it back: a checkpoint reload then undoes a write the same way on the host and on a client.
/// The values are this machine's own and are never sent.</summary>
internal sealed class NativeOriginals<TKey, TValue> where TKey : notnull
{
    private readonly string _table;
    private readonly Dictionary<TKey, TValue> _values = new();
    // Gathered before they are put back, so the table is not changed while it is read.
    private readonly List<TKey> _dropped = new();

    /// <param name="table">What the log calls this table when it hands originals back.</param>
    internal NativeOriginals(string table) => _table = table;

    /// <summary>Whether the original is not known yet, asked by a caller whose read is not free.</summary>
    internal bool Missing(TKey key) => !_values.ContainsKey(key);
    internal bool TryGet(TKey key, out TValue value) => _values.TryGetValue(key, out value!);
    /// <summary>Keeps the first value told for a key; a later one is Forge's own write read back.</summary>
    internal void Take(TKey key, TValue value) => _values.TryAdd(key, value);
    /// <summary>The game wrote the thing again: what it holds now is the new original.</summary>
    internal void Retake(TKey key, TValue value) => _values[key] = value;
    internal void Forget(TKey key) => _values.Remove(key);

    /// <summary>Puts back every original whose thing <paramref name="held"/> no longer names. One that cannot be written
    /// yet (<paramref name="putBack"/> answers false) is kept for the next call; the answer is whether none is left.</summary>
    internal bool Return(Predicate<TKey> held, Func<TKey, TValue, bool> putBack)
    {
        if (_values.Count == 0) return true;
        _dropped.Clear();
        foreach (var key in _values.Keys) if (!held(key)) _dropped.Add(key);
        int returned = 0;
        foreach (var key in _dropped)
            if (putBack(key, _values[key])) { _values.Remove(key); returned++; }
        if (returned != 0)
            MapLog.Record(RuntimeLogLevel.Info, MapLogCodes.OriginalsReturned, "Writes the checkpoint does not hold were put back.",
                RuntimeLogValue.Quote("table", _table), RuntimeLogValue.Of("count", returned));
        return returned == _dropped.Count;
    }

    internal void Clear() => _values.Clear();
}
