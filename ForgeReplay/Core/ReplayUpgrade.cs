using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using ForgeCore;

namespace ForgeReplay;

/// <summary>Converts formats 9 through 12 into format 13. Recording and playback only open the current format.</summary>
internal static class ReplayUpgrade
{
    private static readonly object Gate = new();

    internal static void Upgrade(string path, uint version)
    {
        if (version is < 9 or > 12)
            throw new InvalidDataException("No converter is available for recording format " + version + ".");
        lock (Gate)
        {
            var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                var before = File.GetLastWriteTimeUtc(path);
                long length;
                using (var source = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                {
                    length = source.Length;
                    ChunkReader old;
                    try { old = ChunkLog.Open(source, version); }
                    catch (ChunkLogFormatException error) when (error.FoundVersion == ReplayHeader.FormatVersion) { return; }
                    if (old.HasInvalidChunk) throw new InvalidDataException("A legacy chunk fails its checksum.");
                    if (old.Chunks.Count == 0 || old.Chunks[0].Type != ChunkTypes.Header)
                        throw new InvalidDataException("The old recording has no readable header.");
                    using (var output = new FileStream(temp, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None))
                    {
                        var writer = ChunkLog.Create(output, ReplayHeader.FormatVersion);
                        foreach (var chunk in old.Chunks)
                            writer.Append(chunk.Type, chunk.StartMs, chunk.EndMs, Rewrite(old, chunk));
                        if (old.IsComplete) writer.Finish();
                        else
                        {
                            // Preserve any unwritten tail as well as all complete chunks. A recovered run stays incomplete.
                            source.Position = old.ReadableBytes;
                            source.CopyTo(output);
                            output.Flush(true);
                        }
                        Verify(old, ChunkLog.Open(output, ReplayHeader.FormatVersion));
                    }
                }
                if (new FileInfo(path).Length != length || File.GetLastWriteTimeUtc(path) != before)
                    throw new IOException("The recording changed during conversion.");
                // The temporary file lives beside the source, so this is a same-volume, atomic rename over it.
                File.Move(temp, path, overwrite: true);
            }
            finally
            {
                if (File.Exists(temp)) File.Delete(temp);
            }
        }
    }

    private static bool Data(ChunkInfo chunk) => chunk.Type is DataChunks.Keyframe or DataChunks.Delta;

    private static byte[] Rewrite(ChunkReader old, ChunkInfo chunk)
    {
        var body = old.Read(chunk);
        if (body.Length != chunk.RawLength) throw new InvalidDataException("A legacy chunk length disagrees with its index.");
        if (!Data(chunk)) return body;

        using var result = new MemoryStream();
        var length = new byte[Compact.MaxVarBytes];
        var copied = 0;
        SampleDecoder.EventSpans(body, body.Length, chunk.StartMs, (lengthAt, end, record) =>
        {
            var payload = record.Payload!;
            byte[] next;
            var at = 0;
            if (record.EventType == EventKind.ShownPose)
            {
                var key = Compact.ReadVar(payload, ref at);
                var head = new byte[3 * Compact.MaxVarBytes];
                var size = 0;
                Compact.WriteVar(head, ref size, ((key >> 2) & 1) + 1);
                Compact.WriteVar(head, ref size, key >> 3);
                Compact.WriteVar(head, ref size, key & 3);
                next = new byte[size + payload.Length - at];
                head.AsSpan(0, size).CopyTo(next);
                payload.AsSpan(at).CopyTo(next.AsSpan(size));
            }
            else if (old.FormatVersion == 9 && record.EventType == EventKind.PlayerMotion)
                next = AppendDefaults(payload, 2); // crouch and aim pitch were zero before these fields existed
            else if (old.FormatVersion < 12 && record.EventType == EventKind.ShownModelState && StartsModel(payload))
                next = AppendDefaults(payload, 1); // no followed player
            else return;

            result.Write(body, copied, lengthAt - copied);
            var used = 0;
            Compact.WriteVar(length, ref used, (ulong)next.Length);
            result.Write(length, 0, used);
            result.Write(next);
            copied = end;
        });
        if (copied == 0) return body;
        result.Write(body, copied, body.Length - copied);
        return result.ToArray();
    }

    private static bool StartsModel(byte[] payload)
    {
        var at = 0;
        Compact.ReadVar(payload, ref at); // model key
        return Compact.ReadVar(payload, ref at) == ShownCodec.ModelPresent;
    }

    private static byte[] AppendDefaults(byte[] payload, int count)
    {
        var next = new byte[payload.Length + count];
        payload.CopyTo(next, 0);
        return next;
    }

    private static void Verify(ChunkReader old, ChunkReader current)
    {
        if (old.IsComplete != current.IsComplete || current.HasInvalidChunk || old.Chunks.Count != current.Chunks.Count)
            throw new InvalidDataException("The converted recording has a different chunk table.");

        var previousDecoder = new SampleDecoder();
        var currentDecoder = new SampleDecoder();
        var previousRecords = new List<Record>();
        var index = 0;
        foreach (var before in old.Chunks)
        {
            var after = current.Chunks[index++];
            if ((before.Type, before.StartMs, before.EndMs) != (after.Type, after.StartMs, after.EndMs))
                throw new InvalidDataException("The converted recording changed a chunk's type or time.");
            var source = old.Read(before);
            var replacement = current.Read(after);
            if (!Data(before))
            {
                if (!source.AsSpan().SequenceEqual(replacement))
                    throw new InvalidDataException("The converted recording changed a non-data chunk.");
                if (before.Type == ChunkTypes.Header) ReplayHeader.Decode(replacement);
                if (before.Type == DataChunks.Footer) RunSummary.Decode(replacement);
                continue;
            }
            previousRecords.Clear();
            previousDecoder.Decode(source, before.RawLength, before.StartMs, before.Type == DataChunks.Keyframe, previousRecords.Add);
            var used = 0;
            currentDecoder.Decode(replacement, after.RawLength, after.StartMs, after.Type == DataChunks.Keyframe, record =>
            {
                if (used == previousRecords.Count || !Equivalent(old.FormatVersion, previousRecords[used++], record))
                    throw new InvalidDataException("A converted record differs at " + record.TimeMs + " ms.");
            });
            if (used != previousRecords.Count) throw new InvalidDataException("The converted recording is missing records.");
        }

        var legacy = new Timeline(old, chunk => Rewrite(old, chunk));
        var replay = new Timeline(current);
        if (legacy.DurationMs != replay.DurationMs) throw new InvalidDataException("The converted duration differs.");

        // Match the actual timeline's playback drive at 60 Hz, including the final partial frame. Identical sample records
        // drive the same interpolation at any render time. Unity assets and native effects are outside this file check.
        var expected = new List<Record>();
        var mark = 0;
        for (long frame = 0; ; frame++)
        {
            var time = (uint)Math.Min(frame * 1000 / 60, replay.DurationMs);
            expected.Clear();
            mark = 0;
            legacy.Advance(time, expected.Add, expected.Add);
            replay.Advance(time, Match, Match);
            if (mark != expected.Count || !EqualStates(legacy.State, replay.State))
                throw new InvalidDataException("The converted playback differs at " + time + " ms.");
            if (time == replay.DurationMs) break;
        }

        void Match(Record record)
        {
            if (mark == expected.Count || !SameRecord(expected[mark++], record))
                throw new InvalidDataException("The converted playback differs at " + record.TimeMs + " ms.");
        }
    }

    private static bool EqualStates(WorldState old, WorldState current)
    {
        if (old.Extras.Count != current.Extras.Count) return false;
        using var other = current.Extras.GetEnumerator();
        foreach (var (id, bytes) in old.Extras)
        {
            other.MoveNext();
            if (id != other.Current.Key || !bytes.AsSpan().SequenceEqual(other.Current.Value)) return false;
        }
        return true;
    }

    private static bool SameRecord(Record a, Record b) =>
        (a with { Payload = null }) == (b with { Payload = null }) && a.Payload.AsSpan().SequenceEqual(b.Payload);

    private static bool Equivalent(uint version, Record previous, Record next)
    {
        if ((previous with { Payload = null }) != (next with { Payload = null })) return false;
        var old = previous.Payload;
        var current = next.Payload;
        if (old == null || current == null) return old == current;
        if (next.EventType == EventKind.ShownPose)
        {
            var start = 0;
            var key = Compact.ReadVar(old, ref start);
            var read = new PayloadReader(current);
            var pose = ShownCodec.ReadPose(read);
            var tail = 0;
            for (var i = 0; i < 3; i++) Compact.ReadVar(current, ref tail);
            return read.AtEnd && (ulong)pose.Id == key / 8 && pose.Anchor == 1 + (key / 4) % 2 &&
                (ulong)pose.Track == key % 4 && old.AsSpan(start).SequenceEqual(current.AsSpan(tail));
        }
        if (old.AsSpan().SequenceEqual(current)) return true;
        if (version == 9 && next.EventType == EventKind.PlayerMotion)
        {
            var read = new PayloadReader(old);
            read.U(); read.S(); read.S();
            return read.AtEnd && HasDefaults(old, current, 2);
        }
        if (version < 12 && next.EventType == EventKind.ShownModelState)
        {
            var read = new PayloadReader(current);
            var model = ShownCodec.ReadModel(read);
            return read.AtEnd && model.Phase == ShownCodec.ModelPresent && model.Follows == -1 && HasDefaults(old, current, 1);
        }
        return false;
    }

    private static bool HasDefaults(byte[] old, byte[] current, int count) =>
        current.Length == old.Length + count && old.AsSpan().SequenceEqual(current.AsSpan(0, old.Length)) &&
        current.Skip(old.Length).All(value => value == 0);
}
