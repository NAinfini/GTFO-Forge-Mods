using System.Numerics;
using ForgeVisual;

namespace ForgeSkin.Format;

public sealed record InspectReplaySample(float Time, float ClipTime, InspectLive Before, InspectLive? After = null,
    float Movement = 0f, float? InterruptedFor = null, float? Weight = null, InspectReplaySwitch? Switch = null, bool FrozenMelee = false,
    InspectLive? Stock = null, InspectArm.Rig? GripRig = null, InspectArm.Rig? OffRig = null, InspectBind? Binding = null,
    float? NativeTanHalf = null, bool? GripFingersApplied = null, bool? OffFingersApplied = null,
    InspectLive? Desired = null, InspectLive? Applied = null, bool ReplayNativeTargets = false,
    Dictionary<string, InspectBoneReadback>? RecordedBones = null,
    InspectIdleHand? IdleOff = null, Vector3? GripForeNormalInUpper = null, Vector3? OffForeNormalInUpper = null);

// The free melee hand before inspection, stored relative to the shoulder in camera axes.
public readonly record struct InspectIdleHand(Vector3 Wrist, Quaternion Palm, Vector3 Elbow)
{
    public void Apply(ref InspectLive live)
    {
        live.OffAt = InspectArm.Reach(live.OffShoulder, live.OffShoulder + Wrist,
            live.OffShoulder + Elbow, live.OffLengths, out _);
        live.Off = Palm;
        live.OffElbow = live.OffShoulder + Elbow;
    }
}


public readonly record struct InspectBoneReadback(Vector3 At, Quaternion Rot);

public sealed record InspectReplaySwitch(Vector3 Offset, Quaternion Turn);

// Shared playback math. Unity supplies the live holder, joint chain and camera;
// the tracer supplies those same inputs from a recorded frame.
public static class InspectPlayback
{
    public const float MaxPush = 0.20f;
    const float ViewEdge = 0.15f;

    public static (Vector3 At, Quaternion Turn) Gun(InspectClip clip, float time, InspectBind bind,
        (Vector3 At, Quaternion Turn) steady, (Vector3 At, Quaternion Turn) live, float movement, float weight)
    {
        if (clip.CarriesLiveHold)
        {
            clip.CarriedGunAt(time, bind, steady, live, clip.LiveSwayAt(time, weight, clip.FollowHold ? 1f : movement), weight, out var at, out var turn);
            return (at, turn);
        }
        clip.GunAt(time, bind, live.At, live.Turn, weight, out var target, out var rotation);
        return (Vector3.Lerp(live.At, target, weight), Quaternion.Slerp(live.Turn, rotation, weight));
    }

    public static (Vector3 At, Quaternion Turn) SwitchReturn((Vector3 At, Quaternion Turn) live,
        Vector3 offset, Quaternion turn, float weight)
        => (live.At + offset * weight, Quaternion.Normalize(Quaternion.Slerp(Quaternion.Identity, turn, weight) * live.Turn));

    public static (float TanHalf, Vector3 Placement) View(InspectClip clip, float time, float weight, float nativeTanHalf)
    {
        static float Edge(float t) { var u = Math.Clamp(t / ViewEdge, 0f, 1f); return u * u * (3f - 2f * u); }
        var requested = clip.HasItemFov ? clip.ItemFovScaleAt(time) : clip.TanHalf / nativeTanHalf;
        var share = clip.HasItemFov ? weight : weight * Edge(time) * Edge(clip.Seconds - time);
        return (nativeTanHalf * (1f + (requested - 1f) * share), clip.PlacementAt(time) * share);
    }

    public static InspectLive AuthoredHands(InspectClip clip, float time, float weight, in InspectLive stock,
        in InspectLive holder, Quaternion beforeTurn, bool frozenMelee)
    {
        var pose = holder;
        pose.HoldTurn = Quaternion.Normalize(beforeTurn * Quaternion.Inverse(stock.Gun));
        if (frozenMelee || clip.CarriesLiveHold)
            InspectClip.CarryHands(stock, ref pose, frozenMelee || clip.FollowHold ? 1f : 1f - clip.LiveSwayAt(time, weight, 0f));
        return pose;
    }

    // The path of the part's pivot is interpolated once, then the entire part
    // rotates about that pivot. PartMove stores the resulting rigid transform.
    public static (Quaternion Turn, Vector3 Move) FadePart(Vector3 pivot, Quaternion turn, Vector3 move, float weight)
    {
        if (weight >= 1f) return (turn, move);
        if (weight <= 0f) return (Quaternion.Identity, Vector3.Zero);
        var eased = Quaternion.Slerp(Quaternion.Identity, turn, weight);
        var pivotTravel = Vector3.Transform(pivot, turn) + move - pivot;
        return (eased, pivot + pivotTravel * weight - Vector3.Transform(pivot, eased));
    }

    public static Quaternion Finger(Quaternion own, Quaternion turn, Quaternion parentTurn,
        Quaternion basis, Quaternion parentBasis, float share)
        => Quaternion.Slerp(own, Quaternion.Normalize(Quaternion.Inverse(parentTurn * parentBasis) * turn * basis), share);

    public static JointClip FingerClip(InspectClip clip, bool right)
    {
        const float rate = 1f / 120f;
        // The caller owns the clock. A terminal hold sample keeps an exact end seek from wrapping.
        var frames = (int)MathF.Ceiling(clip.Seconds / rate) + 2;
        var turns = new Quaternion[frames * ClipRig.Count];
        Array.Fill(turns, Quaternion.Identity);
        Span<float> shares = stackalloc float[5];
        for (var f = 0; f < frames; f++)
            clip.FingerPose(right, MathF.Min(f * rate, clip.Seconds),
                turns.AsSpan(f * ClipRig.Count + ClipRig.BodyCount + (right ? 15 : 0), 15), shares);
        return JointClip.FromTurns(rate, ClipRig.Count, turns, new Vector3[frames]);
    }

    public static Vector3 Axis(Quaternion rotation, int axis)
    {
        var unit = (axis % 3) switch { 0 => Vector3.UnitX, 1 => Vector3.UnitY, _ => Vector3.UnitZ };
        return Vector3.Transform(axis >= 3 ? -unit : unit, rotation);
    }

    public static Quaternion Roll(Vector3 origin, Vector3 lookA, Vector3? lookB, float lookBlend,
        Vector3 upA, Vector3? upB, float upBlend)
    {
        static Vector3 Mix(Vector3 a, Vector3? b, float weight)
        {
            a = Vector3.Normalize(a);
            if (b is not { } other) return a;
            other = Vector3.Normalize(other);
            var angle = MathF.Acos(Math.Clamp(Vector3.Dot(a, other), -1f, 1f));
            var sine = MathF.Sin(angle);
            return MathF.Abs(sine) < 1e-5f ? a :
                (MathF.Sin((1f - weight) * angle) * a + MathF.Sin(weight * angle) * other) / sine;
        }
        return InspectHand.Look(Mix(lookA - origin, lookB - origin, lookBlend), Mix(upA, upB, upBlend));
    }
}
