using System.Numerics;

namespace ForgeSkin.Format;

// Package gates are opt-in on the offline tracer. Existing packs can be audited
// against these rules without changing what the pack reader accepts.
public sealed class InspectAudit
{
    readonly List<Failure> _failures = [];
    readonly InspectClip _clip;
    readonly InspectBind _bind;
    public sealed record Failure(string Rule, float Time, string Track, float Actual, float Limit);
    public IReadOnlyList<Failure> Failures => _failures;
    public bool Passed => _failures.Count == 0;

    public InspectAudit(InspectClip clip, InspectBind bind)
    {
        (_clip, _bind) = (clip, bind);
        for (var n = 0; n < clip.Moves.Length; n++)
        {
            var keys = clip.Moves[n];
            var name = clip.Parts[n].Name;
            for (var first = 0; first < keys.Length; first++)
            {
                if (keys[first].In == InspectIn.View)
                    _failures.Add(new("part-view-space", keys[first].Time, name, 0, 0));
                if (keys[first].In != InspectIn.Air) continue;
                var last = first;
                while (last + 1 < keys.Length && keys[last + 1].In == InspectIn.Air) last++;
                bool Hand(InspectKey key) => key.In is InspectIn.Grip or InspectIn.Off;
                bool Boundary(InspectKey key) => Hand(key) || clip.Parts[n].IsRound && key.In == InspectIn.Gun && !key.Show;
                if (first == 0 || last + 1 == keys.Length || !Boundary(keys[first - 1]) || !Boundary(keys[last + 1])
                    || Enumerable.Range(first, last - first + 1).Any(i => !keys[i].Show))
                    _failures.Add(new("unbounded-flight", keys[first].Time, name, 0, 0));
                first = last;
            }
        }
    }

    public void Sample(float time, in InspectLive holder, InspectFrame pose, float nativeTanHalf)
    {
        var turn = (holder.GunAt, holder.Gun);
        var wanted = InspectPlayback.Gun(_clip, time, _bind, turn, turn, 0f, 1f);
        var grip = wanted.At + Vector3.Transform(_bind.GripIn, wanted.Turn);
        var rest = turn.GunAt + Vector3.Transform(_bind.GripIn, turn.Gun);
        var projection = InspectPlayback.View(_clip, time, 1f, nativeTanHalf).Placement;
        Check("axial-push", time, "gun", grip.Z + projection.Z - rest.Z, InspectPlayback.MaxPush, 1e-5f);
        Check("arm-reach", time, "grip", pose.GripBeyond, 0f, 1e-4f);
        Check("arm-reach", time, "off", pose.OffBeyond, 0f, 1e-4f);
    }

    void Check(string rule, float time, string track, float actual, float limit, float tolerance)
    {
        if (actual > limit + tolerance) _failures.Add(new(rule, time, track, actual, limit));
    }
}
