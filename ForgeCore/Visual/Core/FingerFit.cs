using System;
using System.Collections.Generic;
using System.Numerics;

namespace ForgeVisual;

/// <summary>
/// Puts a worn model's finger pads where the game glove's pads are. The game poses its fingers so the glove's skin touches what the hand
/// holds; a model's fingers posed the same way, their joints on the glove's joints, have their pads nearer the bone by the difference in
/// skin thickness, so a thin finger stops short of the grip and a thick one sinks into it. The model's bones would have to lie nearer what
/// is held by that difference; the knuckle stays on the hand, so each finger joint, knuckle first, is turned on from the pose it is given
/// about its joint by the least turn that brings the far end of its bone (the next joint, or the tip) that much further to the side the
/// finger curls to than it is in that same pose (<see cref="Reach"/>), by <see cref="Share"/> of that difference. A joint's parent is fitted
/// first, so a joint turns only by what its parent's fit left. Whatever posed the fingers (a grip, an inspect, an open hand) the pads move
/// the same share toward where the glove's are: the fit adds no closing of its own.
/// <para>The thickness is compared as a ratio of the model's skin radius to the glove's at the same joint, fitted only within
/// <see cref="ThinnestRatio"/> to <see cref="ThickestRatio"/>: a finger thinner or thicker than that is fitted as if at the bound, the
/// rest of the gap (or of the overlap) stays. No joint turns more than <see cref="MostTurn"/> for it. The thumb's root is not fitted: its
/// skin is the ball of the palm, not a finger on the grip.</para>
/// </summary>
public static class FingerFit
{
    /// <summary>The thinnest finger, as its skin radius over the game glove's at the same joint, whose pads are brought all the way to the
    /// glove's: 0.4. Slim human and stylised hands are 0.5 to 0.65 of the game's thick glove (a bare adult finger about 0.6, a slim anime
    /// hand about 0.5); thinner fingers (a skeleton, a robot's rods) are brought as far as a 0.4 finger's and keep the rest of the gap.</summary>
    public const float ThinnestRatio = 0.4f;

    /// <summary>The thickest finger whose pads are brought back all the way to the glove's: 1.25 of the glove's radius (a padded glove or
    /// a gauntlet). Thicker fingers come back only as far as a 1.25 finger's and sink in for the rest: the hand is never pried off what it holds.</summary>
    public const float ThickestRatio = 1.25f;

    /// <summary>The share of the difference in skin thickness each joint is brought in by: 0.3. Each joint's fit also carries the joints
    /// beyond it, so the whole difference brings a fingertip in by more than its own gap; a pose made against the character's own hand (an
    /// inspect's) then has the tips sink into what is held, which a third of the difference keeps to a few millimetres, while a hand left
    /// short of the grip still closes some of the way.</summary>
    public const float Share = 0.3f;

    /// <summary>The most a joint turns for the fit, in radians (30 degrees), whatever a model or a pose reports.</summary>
    public const float MostTurn = MathF.PI / 6f;

    // The game's first-person glove (Left_Glove; the right glove is its mirror), joint by joint thumb to pinky, knuckle first: the median
    // distance of the glove's skin from the bone's axis along the bone, and the bone's length to the next joint, in the first-person body's
    // metres, read from the game's files (resources of the first-person arms, the glove's own bind poses). The thumb's root has none (not fitted).
    private static readonly float[] GloveRadius =
    {
        0f, 0.0202f, 0.0158f,
        0.0199f, 0.0156f, 0.0123f,
        0.0198f, 0.0165f, 0.0148f,
        0.0195f, 0.0146f, 0.0120f,
        0.0178f, 0.0145f, 0.0117f,
    };
    private static readonly float[] GloveLength =
    {
        0.056f, 0.041f, 0.045f,
        0.060f, 0.036f, 0.040f,
        0.056f, 0.038f, 0.042f,
        0.055f, 0.032f, 0.040f,
        0.044f, 0.025f, 0.032f,
    };

    /// <summary>Whether joint <paramref name="joint"/> (0 to 14 of a hand, thumb to pinky, knuckle first) is fitted at all.</summary>
    public static bool Fits(int joint) => (uint)joint < 15u && GloveRadius[joint] > 0f;

    /// <summary>The ratio of a skin <paramref name="radius"/> measured in the first-person body's metres (a model worn on the game's
    /// first-person arms, its joints on the glove's) to the glove's at joint <paramref name="joint"/>; 0 for a joint not fitted.</summary>
    public static float GloveRatio(int joint, float radius) => Fits(joint) && radius > 0f ? radius / GloveRadius[joint] : 0f;

    /// <summary>The ratio, at a model's own proportions (a model posed as a body is, its joints its own: skin <paramref name="radius"/>
    /// over the bone's <paramref name="length"/>), to the glove's radius over its length at joint <paramref name="joint"/>; 0 for a joint not fitted.</summary>
    public static float OwnRatio(int joint, float radius, float length)
        => Fits(joint) && radius > 0f && length > 0f ? radius / length / (GloveRadius[joint] / GloveLength[joint]) : 0f;

    /// <summary>The ratio held to <see cref="ThinnestRatio"/>..<see cref="ThickestRatio"/>; 1 (no fit) for 0, a joint that has none.</summary>
    public static float Bounded(float ratio) => ratio > 0f ? Math.Clamp(ratio, ThinnestRatio, ThickestRatio) : 1f;

    /// <summary>How far the glove's pad is out beyond a skin of <paramref name="radius"/> at <paramref name="ratio"/> of the glove's
    /// (<see cref="GloveRatio"/> or <see cref="OwnRatio"/>), in the units of <paramref name="radius"/>: the glove's radius at the model's
    /// proportions less the model's, the ratio <see cref="Bounded"/> first, times <see cref="Share"/>; negative for a thicker finger, 0
    /// for a joint not fitted.</summary>
    public static float Gap(int joint, float radius, float ratio) => Fits(joint) && radius > 0f && ratio > 0f ? Share * radius * (1f / Bounded(ratio) - 1f) : 0f;

    /// <summary>
    /// The pads of a hand in the pose it has: per joint (15, thumb to pinky, knuckle first), in the joint's own space, the far end of its
    /// bone (<paramref name="lever"/>: the next joint, or as far as a last joint's length) and the way its pad faces (<paramref name="normal"/>):
    /// across the bone, on the side the four fingers curl to (about the line through the index and little fingers' knuckles); the thumb's
    /// toward the index finger's knuckle. <paramref name="at"/> and <paramref name="turn"/> are the joints' positions and rotations in one frame,
    /// <paramref name="tip"/> each last joint's length (index 2, 5, ...; 0 for a joint not measured). False when the four fingers are too
    /// straight to tell which side they curl to: ask again in a later pose.
    /// </summary>
    public static bool Pads(ReadOnlySpan<Vector3> at, ReadOnlySpan<Quaternion> turn, ReadOnlySpan<float> tip, Span<Vector3> lever, Span<Vector3> normal)
    {
        if (at.Length < 15 || turn.Length < 15 || tip.Length < 15 || lever.Length < 15 || normal.Length < 15)
            throw new ArgumentException("A position, a rotation, a length, a lever and a normal per joint of the hand.");
        var knuckles = at[3] - at[12];
        if (!(knuckles.LengthSquared() > 1e-10f)) return false;
        knuckles = Vector3.Normalize(knuckles);
        Span<Vector3> bone = stackalloc Vector3[15];
        for (var j = 0; j < 15; j++)
        {
            var way = j % 3 < 2 ? at[j + 1] - at[j]
                : Vector3.Transform(Vector3.Transform(at[j] - at[j - 1], Quaternion.Inverse(turn[j - 1])), turn[j]) is var on && on.LengthSquared() > 1e-12f
                    ? Vector3.Normalize(on) * tip[j] : Vector3.Zero;
            // (A joint or its next one missing, NaN: no pad.)
            bone[j] = float.IsFinite(way.X) ? way : Vector3.Zero;
        }
        var curl = 0f;
        for (var f = 1; f < 5; f++)
        {
            var reach = at[3 * f + 2] - at[3 * f];
            if (float.IsFinite(reach.X)) curl += Vector3.Dot(reach, Vector3.Cross(knuckles, bone[3 * f]));
        }
        if (MathF.Abs(curl) < 0.004f) return false;
        for (var j = 0; j < 15; j++)
        {
            var axis = bone[j].LengthSquared() > 1e-12f ? Vector3.Normalize(bone[j]) : Vector3.Zero;
            var side = j < 3 ? at[3] - (at[j] + bone[j] * 0.5f) : MathF.Sign(curl) * Vector3.Cross(knuckles, axis);
            side -= axis * Vector3.Dot(side, axis);
            var back = Quaternion.Inverse(turn[j]);
            lever[j] = Vector3.Transform(bone[j], back);
            normal[j] = axis == Vector3.Zero || !(side.LengthSquared() > 1e-12f) ? Vector3.Zero : Vector3.Transform(Vector3.Normalize(side), back);
        }
        return true;
    }

    /// <summary>
    /// One finger's three joints (knuckle first) turned so its pads reach the glove's: <paramref name="at"/> and <paramref name="turn"/>
    /// the joints' positions and rotations as posed (one frame), <paramref name="parent"/> the rotation of the knuckle's parent (the
    /// hand); per joint its <see cref="Pads"/> <paramref name="lever"/> and <paramref name="normal"/> and the glove pad's
    /// <paramref name="gap"/> beyond the model's (<see cref="Gap"/>), in the frame's units: the far end of each bone is brought that much
    /// further to its pad's side than it is posed.
    /// Joints before <paramref name="first"/> and with no gap keep their pose. Writes each joint's rotation under its parent into <paramref name="local"/>.
    /// </summary>
    public static void Reach(ReadOnlySpan<Vector3> at, ReadOnlySpan<Quaternion> turn, Quaternion parent, ReadOnlySpan<Vector3> lever,
        ReadOnlySpan<Vector3> normal, ReadOnlySpan<float> gap, int first, Span<Quaternion> local)
    {
        Quaternion posedUp = parent, fittedUp = parent;
        var joint = at[0];
        for (var s = 0; s < 3; s++)
        {
            var fitted = fittedUp * (Quaternion.Inverse(posedUp) * turn[s]);
            if (s >= first && gap[s] != 0f && normal[s] != Vector3.Zero)
            {
                var end = Vector3.Transform(lever[s], fitted);
                var glove = at[s] + Vector3.Transform(lever[s] + normal[s] * gap[s], turn[s]) - joint;
                fitted = Shortest(end, glove) * fitted;
            }
            local[s] = Quaternion.Inverse(fittedUp) * fitted;
            if (s < 2) joint += Vector3.Transform(Vector3.Transform(at[s + 1] - at[s], Quaternion.Inverse(turn[s])), fitted);
            (posedUp, fittedUp) = (turn[s], fitted);
        }
    }

    // The least turn taking the way of `from` to the way of `to`, at most MostTurn.
    private static Quaternion Shortest(Vector3 from, Vector3 to)
    {
        if (from.LengthSquared() < 1e-14f || to.LengthSquared() < 1e-14f) return Quaternion.Identity;
        (from, to) = (Vector3.Normalize(from), Vector3.Normalize(to));
        var axis = Vector3.Cross(from, to);
        var sin = axis.Length();
        if (sin < 1e-7f) return Quaternion.Identity;
        var angle = MathF.Min(MathF.Atan2(sin, Vector3.Dot(from, to)), MostTurn);
        return Quaternion.CreateFromAxisAngle(axis / sin, angle);
    }

    /// <summary>
    /// The skin of each joint of a model at rest: the median distance from the bone's axis of the vertices skinned mostly
    /// (<paramref name="bone"/>: each vertex's bone holding at least half of it, -1 for none) to the joint's bone, between the joint and the
    /// next one; and the bone's length, to the next joint or, for a last joint, as far as nine in ten of its vertices reach along it.
    /// Per joint: <paramref name="jointBone"/> its bone (-1: none), <paramref name="at"/> its position, <paramref name="next"/> the next
    /// joint's (NaN for a last joint) and <paramref name="along"/> the way the bone runs (used for a last joint: from the joint before).
    /// A joint with fewer than five such vertices gets 0 for both. All in one frame (the mesh's).
    /// </summary>
    public static void Measure(ReadOnlySpan<Vector3> vertices, ReadOnlySpan<int> bone, ReadOnlySpan<int> jointBone, ReadOnlySpan<Vector3> at,
        ReadOnlySpan<Vector3> next, ReadOnlySpan<Vector3> along, Span<float> radius, Span<float> length)
    {
        var joints = jointBone.Length;
        if (at.Length < joints || next.Length < joints || along.Length < joints || radius.Length < joints || length.Length < joints)
            throw new ArgumentException("A position, a next position, a direction, a radius and a length per joint.");
        if (bone.Length < vertices.Length) throw new ArgumentException("A bone per vertex.", nameof(bone));
        var of = new Dictionary<int, int>();
        for (var j = 0; j < joints; j++) if (jointBone[j] >= 0) of.TryAdd(jointBone[j], j);
        var radial = new List<float>[joints];
        var axial = new List<float>[joints];
        var axis = new Vector3[joints];
        var reach = new float[joints];
        for (var j = 0; j < joints; j++)
        {
            radial[j] = new List<float>();
            axial[j] = new List<float>();
            var last = float.IsNaN(next[j].X);
            var d = last ? along[j] : next[j] - at[j];
            reach[j] = last ? float.PositiveInfinity : d.Length();
            axis[j] = d.LengthSquared() > 1e-12f ? Vector3.Normalize(d) : Vector3.Zero;
        }
        for (var v = 0; v < vertices.Length; v++)
        {
            if (bone[v] < 0 || !of.TryGetValue(bone[v], out var j) || axis[j] == Vector3.Zero) continue;
            var d = vertices[v] - at[j];
            var t = Vector3.Dot(d, axis[j]);
            if (t < 0f || t > reach[j]) continue;
            radial[j].Add((d - axis[j] * t).Length());
            axial[j].Add(t);
        }
        for (var j = 0; j < joints; j++)
        {
            if (radial[j].Count < 5) { radius[j] = length[j] = 0f; continue; }
            radial[j].Sort();
            radius[j] = radial[j][radial[j].Count / 2];
            if (!float.IsInfinity(reach[j])) { length[j] = reach[j]; continue; }
            axial[j].Sort();
            length[j] = axial[j][(int)(axial[j].Count * 0.9f)];
        }
    }
}
