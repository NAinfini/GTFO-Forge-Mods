using System;
using System.Collections.Generic;

namespace ForgeReplay;

/// <summary>The latest state payload of every live object, per kind and key, written again at the start of each keyframe block so a jump can start from it.
/// An object whose payload <see cref="EventKind.Ends"/> leaves the table: its end stays in the delta record, and the keyframes after it no longer carry it.</summary>
internal sealed class KeyframeStates
{
    private readonly Dictionary<StateKey, byte[]> _live = new();

    internal int Count => _live.Count;

    internal void Set(ushort kind, ulong key, ReadOnlySpan<byte> payload, int track = 0, byte anchor = 0)
    {
        var id = new StateKey(kind, key, track, anchor);
        if (EventKind.Ends(kind, payload)) _live.Remove(id);
        // The same size is the usual update (a state repeats with new numbers): the held bytes are written over, nothing is made.
        else if (_live.TryGetValue(id, out var held) && held.Length == payload.Length) payload.CopyTo(held);
        else _live[id] = payload.ToArray();
    }

    /// <summary>Whether the object's held state is exactly <paramref name="payload"/>: writing it again would say nothing.</summary>
    internal bool Holds(ushort kind, ulong key, ReadOnlySpan<byte> payload, int track = 0, byte anchor = 0) => _live.TryGetValue(new StateKey(kind, key, track, anchor), out var held) && payload.SequenceEqual(held);

    internal void Write(BlockPipeline pipeline, uint nowMs)
    {
        foreach (var (id, payload) in _live) pipeline.Event(nowMs, id.Kind, payload);
    }

    internal void Clear() => _live.Clear();
}
