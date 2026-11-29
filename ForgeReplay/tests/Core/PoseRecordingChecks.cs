using System.Numerics;
using ForgeCore;
using ForgeVisual;

namespace ForgeReplay.Tests;

internal static class PoseRecordingChecks
{
    private const uint End = 3200;
    // The wide IDs exercise varint boundaries, the old 0/4 collision, and the slot type's full range.
    private static readonly int[] WideTracks = { 0, 1, 2, 3, 4, 5, 128, 65536, int.MaxValue };

    private static ShownPoseRecord Start(byte anchor, int track, int name, uint time)
        => new(false, anchor, 1, track, name, time, true, 0.8f, 0.1f, 0.2f, 1UL << name, new byte[] { 75 }, 0f);

    private static IEnumerable<(uint Time, ShownPoseRecord Pose)> Script(int[] tracks)
    {
        for (var i = 0; i < tracks.Length; i++) yield return (100, Start(1, tracks[i], i + 1, 100));
        yield return (100, Start(2, 0, 15, 100));
        yield return (900, Start(1, tracks[^1], tracks.Length, 100) with { Stopped = true });
        yield return (1050, Start(1, tracks[^1], tracks.Length + 1, 1050));
        yield return (2450, Start(1, 0, 1, 100) with { Stopped = true });
    }

    private static void RecordFile(string path, int[] tracks)
    {
        using var stream = File.Create(path);
        var writer = ChunkLog.Create(stream, ReplayHeader.FormatVersion);
        writer.Append(ChunkTypes.Header, 0, 0, new ReplayHeader { RecorderName = "Offline fixture", RundownName = "Fixture" }.Encode());
        var states = new KeyframeStates();
        var payload = new PayloadWriter();
        var pipeline = new BlockPipeline(writer, failure => throw new InvalidOperationException(failure),
            (block, time) => states.Write(block, time), 0, blockMs: 400, keyframeMs: 800);

        void Emit(uint time, ushort kind, ulong key, int track = 0, byte anchor = 0)
        {
            var bytes = payload.Span;
#if LEGACY_FIXTURE
            if (states.Holds(kind, key, bytes)) return;
            if (!pipeline.Event(time, kind, bytes)) throw new InvalidOperationException("event dropped");
            states.Set(kind, key, bytes);
#else
            if (states.Holds(kind, key, bytes, track, anchor)) return;
            if (!pipeline.Event(time, kind, bytes)) throw new InvalidOperationException("event dropped");
            states.Set(kind, key, bytes, track, anchor);
#endif
        }

        var script = Script(tracks).ToLookup(row => row.Time);
        for (uint ms = 0; ms <= End; ms += 50)
        {
            pipeline.Tick(ms);
            pipeline.WaitForWriter();
            pipeline.Sample(ms, 1, ms * 0.006f, 0, 4, 0, 0, 0, 1, 0);
            foreach (var (_, pose) in script[ms])
            {
                if (!pose.Stopped)
                {
                    ShownCodec.Name(payload.Reset(), pose.Name, "fixture/clip-" + pose.Name);
                    Emit(ms, EventKind.ShownName, (ulong)pose.Name);
                }
                ShownCodec.Write(payload.Reset(), pose);
#if LEGACY_FIXTURE
                Emit(ms, EventKind.ShownPose, ShownCodec.PoseKey(pose.Anchor, pose.Id, pose.Track));
#else
                Emit(ms, EventKind.ShownPose, (ulong)pose.Id, pose.Track, pose.Anchor);
#endif
            }
            if (ms == 950)
            {
                ShownCodec.Name(payload.Reset(), 80, "a new state can reuse a retired pose's dictionary slot");
                Emit(ms, EventKind.ShownName, 80);
            }
            if (ms == 1400)
                pipeline.Event(ms, 32000, new byte[] { 0xF3, 0, 0x7F }); // opaque to this reader and still must be carried
        }
        pipeline.Finish(End, new RunSummary { Outcome = Outcome.Success, DurationMs = End }.Encode());
    }

    private static IEnumerable<ShownPoseRecord> Poses(WorldState state)
    {
        foreach (var (key, payload) in state.Extras)
            if (key.Kind == EventKind.ShownPose) yield return ShownCodec.ReadPose(new PayloadReader(payload));
    }

    // The same canonical clip evaluator that JointPlayer uses, sampled at the elapsed time requested by replay.
    private static string Frame(uint ms, IEnumerable<ShownPoseRecord> poses)
    {
        var results = new List<string>();
        var turns = new Quaternion[ClipRig.Count];
        foreach (var pose in poses.OrderBy(p => p.Anchor).ThenBy(p => p.Id).ThenBy(p => p.Track))
        {
            var name = "fixture/clip-" + pose.Name;
            var clip = JointClip.Find(name);
            if (clip == null)
            {
                var source = Enumerable.Repeat(Quaternion.Identity, 2 * ClipRig.Count).ToArray();
                source[ClipRig.Count + pose.Name] = Quaternion.CreateFromAxisAngle(Vector3.UnitZ, 0.11f * pose.Name);
                clip = JointClip.FromTurns(0.75f, ClipRig.Count, source, new Vector3[2], name);
            }
            var elapsed = (ms - pose.StartMs) / 1000f;
            clip.Evaluate(elapsed, pose.Loop, turns, out _);
            var turn = turns[pose.Name];
            results.Add(FormattableString.Invariant($"{pose.Anchor}/{pose.Id}/{pose.Track}/{pose.Name}/{elapsed:R}/{pose.Weight:R}/{pose.FadeIn:R}/{pose.FadeOut:R}/{pose.Weights![0]}/{turn.X:R}/{turn.Y:R}/{turn.Z:R}/{turn.W:R}"));
        }
        return string.Join('|', results);
    }

    private static string Order(WorldState state) =>
        string.Join("|", Poses(state).Select(p => $"{p.Anchor}/{p.Id}/{p.Track}"));

    private static string[] Render(string path, int[]? sourceTracks = null)
    {
        using var stream = File.OpenRead(path);
        var timeline = new Timeline(ChunkLog.Open(stream, ReplayHeader.FormatVersion));
        var results = new List<string> { "ms,root_x,root_y,root_z,active_tracks_with_sampled_joint_turns,application_order" };
        var expected = sourceTracks == null ? null : Script(sourceTracks).ToArray();
        for (uint frame = 0; frame <= End * 60 / 1000; frame++)
        {
            var ms = frame * 1000 / 60;
            timeline.Advance(ms, null);
            var active = Frame(ms, Poses(timeline.State));
            timeline.State.Place(1, ms, out var x, out var y, out var z, out _, out _, out _, out _);
            if (expected != null)
            {
                var source = expected.Where(row => row.Time <= ms)
                    .GroupBy(row => (row.Pose.Anchor, row.Pose.Track)).Select(track => track.Last().Pose).Where(pose => !pose.Stopped);
                if (active != Frame(ms, source)) throw new InvalidOperationException("Playback differs from the source at " + ms + " ms.");
            }
            results.Add(FormattableString.Invariant($"{ms},{x:R},{y:R},{z:R},{active},{Order(timeline.State)}"));
        }
        foreach (var ms in new uint[] { 0, 850, 1000, 1100, 2400, 2600, End })
        {
            timeline.Seek(ms);
            var active = Frame(ms, Poses(timeline.State));
            if (active != results[(int)(ms * 60 / 1000) + 1].Split(',')[4])
                throw new InvalidOperationException("Seek differs from playback at " + ms + " ms.");
            results.Add($"{ms},seek,,,{active},{Order(timeline.State)}");
        }
        return results.ToArray();
    }

#if LEGACY_FIXTURE
    internal static void WriteBaseline(string folder)
    {
        var path = Path.Combine(folder, "legacy12.frpl");
        RecordFile(path, new[] { 0, 1, 2, 3 });
        File.WriteAllLines(Path.Combine(folder, "legacy-before-frames.csv"), Render(path));
    }
#else
    internal static void Run(Action<bool, string> check)
    {
        var evidence = Environment.GetEnvironmentVariable("FORGE_REPLAY_TRACK_EVIDENCE");
        var folder = evidence ?? Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder);
        try
        {
            VerifyOlderFormats(folder, check);
            VerifyConversionBoundary(folder, check);
            var wide = Path.Combine(folder, "nine-tracks.frpl");
            RecordFile(wide, WideTracks);
            var frames = Render(wide, WideTracks);
            check(frames.Length == 201 && frames.Any(row => row.Contains("/2147483647/") && row.Contains("/4/")),
                "format 13: 193 frames with nine same-body tracks, full-width track ID, stop/reuse, keyframes and seeks");
            if (evidence != null) File.WriteAllLines(Path.Combine(folder, "nine-tracks-frames.csv"), frames);

            var legacy = Path.Combine(folder, "legacy12.frpl");
            if (File.Exists(legacy) && evidence != null) VerifyUpgrade(folder, legacy, check);
        }
        finally { if (evidence == null) Directory.Delete(folder, recursive: true); }
    }

    private static void VerifyOlderFormats(string folder, Action<bool, string> check)
    {
        for (uint version = 9; version < 12; version++)
        {
            var path = Path.Combine(folder, "format-" + version + "-interrupted.frpl");
            var tail = new byte[] { (byte)'C', (byte)'H', (byte)'N' };
            var model = ShownCodec.Write(new PayloadWriter(),
                new ShownModelRecord(2, ShownCodec.ModelPresent, 1, ShownCodec.WorldRoot, 0, "", 0, 0, 0, 0, 0, 0, 1, 1, 1, 1)).Span[..^1].ToArray();
            using (var stream = File.Create(path))
            {
                var writer = ChunkLog.Create(stream, version);
                writer.Append(ChunkTypes.Header, 0, 0, new ReplayHeader().Encode());
                var block = new byte[256];
                var encoder = new SampleEncoder();
                encoder.Begin(block, 0, keyframe: true);
                encoder.Event(0, EventKind.PlayerMotion, Convert.FromHexString(version == 9 ? "010201" : "0102010000"));
                encoder.Event(0, EventKind.ShownPose, Convert.FromHexString("0B0001000064000002"));
                encoder.Event(0, EventKind.ShownModelState, model);
                writer.Append(DataChunks.Keyframe, 0, 33, block.AsSpan(0, encoder.Length));
                stream.Write(tail); // the start of an interrupted chunk header
            }
            var entry = ReplayLibrary.Find(folder, path, waitForConversion: true);
            using var result = File.OpenRead(path);
            var reader = ChunkLog.Open(result, ReplayHeader.FormatVersion);
            var state = new Timeline(reader).State;
            result.Position = reader.ReadableBytes;
            var remainder = new byte[tail.Length];
            check(entry?.Header != null && !entry.Complete && !reader.HasInvalidChunk &&
                result.Read(remainder) == tail.Length && remainder.SequenceEqual(tail) &&
                state.PlayerForward[1] == 0.05f && state.PlayerRight[1] == -0.05f &&
                state.PlayerCrouch[1] == 0 && state.PlayerAimPitch[1] == 0 &&
                Poses(state).Single().Track == 3 &&
                ShownCodec.ReadModel(new PayloadReader(state.Extras[(EventKind.ShownModelState, 2UL)])).Follows == -1,
                "format " + version + ": open converts interrupted recording, preserves partial tail, motion and model defaults, and joint tracks");
        }
    }

    private static void VerifyConversionBoundary(string folder, Action<bool, string> check)
    {
        var path = Path.Combine(folder, "too-old.frpl");
        using (var stream = File.Create(path))
        {
            var writer = ChunkLog.Create(stream, 8);
            writer.Append(ChunkTypes.Header, 0, 0, new ReplayHeader().Encode());
            writer.Finish();
        }
        var before = File.ReadAllBytes(path);
        var log = new List<string>();
        ReplayLibrary.ConversionFailed = (code, detail) => log.Add(code + ": " + detail);
        try
        {
            var entry = ReplayLibrary.Find(folder, path, waitForConversion: true);
            ReplayLibrary.Find(folder, path, waitForConversion: true);
            check(entry?.Header == null && entry?.ConversionError?.Contains("format 8") == true &&
                before.SequenceEqual(File.ReadAllBytes(path)) &&
                log.Count == 1 && log[0].StartsWith("replay-conversion-failed", StringComparison.Ordinal),
                "format 8: one conversion failure with its reason, original bytes preserved");
        }
        finally
        {
            ReplayLibrary.ConversionFailed = null;
            File.Delete(path);
        }
    }

    private static void VerifyUpgrade(string folder, string legacy, Action<bool, string> check)
    {
        var bytes = File.ReadAllBytes(legacy);
        var corrupt = Path.Combine(folder, "legacy12-corrupt.frpl");
        using (var stream = new MemoryStream(bytes))
        {
            var old = ChunkLog.Open(stream, 12);
            var damaged = bytes.ToArray();
            damaged[checked((int)old.Chunks[1].Offset + 28)] ^= 1; // preserve the header and the index, damage a data chunk
            File.WriteAllBytes(corrupt, damaged);
        }
        var corruptBytes = File.ReadAllBytes(corrupt);
        var log = new List<string>();
        ReplayLibrary.ConversionFailed = (code, message) => log.Add(code + ": " + message);
        try
        {
            ReplayLibrary.List(folder, waitForConversion: false); // exercise the automatic library entry point
            var entries = ReplayLibrary.List(folder, waitForConversion: true);
            var changed = entries.Single(e => e.Path == legacy);
            var failure = entries.Single(e => e.Path == corrupt);
            if (changed.ConversionError != null) throw new InvalidOperationException(changed.ConversionError);
            var after = Render(legacy);
            var before = File.ReadAllLines(Path.Combine(folder, "legacy-before-frames.csv"));
            check(changed.Header != null && changed.Complete && !bytes.SequenceEqual(File.ReadAllBytes(legacy)) &&
                after.SequenceEqual(before), "format 12: original file replaced atomically; all 193 playback frames match the preceding build");
            check(failure.ConversionError?.Contains("checksum") == true && failure.Header == null && !failure.Converting &&
                File.ReadAllBytes(corrupt).SequenceEqual(corruptBytes) && log.Count == 1 &&
                log[0].StartsWith("replay-conversion-failed", StringComparison.Ordinal) && !Directory.GetFiles(folder, "*.tmp").Any(),
                "damaged format 12: identical original bytes, Cannot convert status with reason, one diagnostic, no temp left");
            File.WriteAllLines(Path.Combine(folder, "legacy-after-frames.csv"), after);
            static string Sha(byte[] data) => Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(data));
            File.WriteAllLines(Path.Combine(folder, "conversion-evidence.log"),
                new[] { "legacy original SHA256 " + Sha(bytes), "legacy replaced SHA256 " + Sha(File.ReadAllBytes(legacy)),
                    "damaged before SHA256 " + Sha(corruptBytes), "damaged after SHA256 " + Sha(File.ReadAllBytes(corrupt)),
                    "list classification: " + (failure.ConversionError != null ? "short.conversionfailed" : "short.damaged"),
                    "list reason: " + failure.ConversionError }.Concat(log));
        }
        finally { ReplayLibrary.ConversionFailed = null; }
    }
#endif
}
