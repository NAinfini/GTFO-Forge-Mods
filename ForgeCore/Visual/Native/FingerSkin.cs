using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using UnityEngine;
using NQuaternion = System.Numerics.Quaternion;
using NVector3 = System.Numerics.Vector3;

namespace ForgeVisual;

/// <summary>A model's finger skin against the game glove's (<see cref="FingerFit"/>), read once from its skinned mesh at rest: per hand
/// joint (0 to 29: left thumb to pinky, then right, knuckle first) the ratio the fit's gap comes from. Said once per model (developer
/// lines): every joint's ratio, the joints held to a bound and the joints it could not measure. <see cref="Hand"/> keeps one hand's fit.</summary>
internal static class FingerSkin
{
    internal const int Joints = 30;

    /// <summary>For a before-and-after reading only, this session: every fit off (the fingers exactly as posed), on again with false.
    /// Nothing but ForgeDevelopment's console calls it (<c>drive_cli.py call static:ForgeVisual.FingerSkin Unfit true</c>).</summary>
    internal static bool Off { get; private set; }

    internal static string Unfit(bool off)
    {
        Off = off;
        return off ? "finger fit off (this session)" : "finger fit on";
    }

    /// <summary>The hand joint (0 to 29) of <paramref name="bone"/>; -1 for a bone that is not a finger joint.</summary>
    internal static int Joint(BodyBone bone)
    {
        var k = (int)bone - (int)BodyBone.LeftThumbProximal;
        return k is >= 0 and < Joints ? k : -1;
    }

    /// <summary>The mesh's vertices in the model's root frame and each one's bone holding at least half of it (-1: none); null, said once
    /// under <paramref name="label"/>, for a mesh whose vertices cannot be read.</summary>
    internal static (NVector3[] Vertices, int[] Bones)? Read(Mesh mesh, Matrix4x4 toRoot, string label)
    {
        if (!mesh.isReadable)
        {
            Plugin.Notice("visual-finger-fit-skipped " + label + ": the model's mesh is not readable, so its fingers are not fitted to the game glove's grip");
            return null;
        }
        var points = ForgeCore.Il2CppArrays.ToManaged(mesh.vertices);
        var weights = ForgeCore.Il2CppArrays.ToManaged(mesh.boneWeights);
        if (weights.Length != points.Length)
        {
            Plugin.Notice("visual-finger-fit-skipped " + label + ": the model's mesh has no bone weights, so its fingers are not fitted to the game glove's grip");
            return null;
        }
        var vertices = new NVector3[points.Length];
        var bones = new int[points.Length];
        for (var v = 0; v < points.Length; v++)
        {
            vertices[v] = BodyConvert.N(toRoot.MultiplyPoint3x4(points[v]));
            var w = weights[v];
            bones[v] = w.weight0 >= 0.5f ? w.boneIndex0 : w.weight1 >= 0.5f ? w.boneIndex1 : w.weight2 >= 0.5f ? w.boneIndex2 : w.weight3 >= 0.5f ? w.boneIndex3 : -1;
        }
        return (vertices, bones);
    }

    /// <summary>Each hand joint's measured <paramref name="ratio"/> (0: not measured) said once under <paramref name="label"/>; the
    /// ratios of joints not fitted set to 0. Whether any joint has a gap to fit.</summary>
    internal static bool Say(float[] ratio, bool[] present, string label)
    {
        var any = false;
        string? thinnest = null, thickest = null, unmeasured = null;
        var said = new StringBuilder();
        for (var k = 0; k < Joints; k++)
        {
            var j = k % 15;
            if (k == 0 || k == 15) said.Append(k == 0 ? " left" : "; right");
            if (!present[k] || !FingerFit.Fits(j)) { ratio[k] = 0f; continue; }
            said.Append(' ').Append(Name(k)).Append(' ').Append(ratio[k] > 0f ? ratio[k].ToString("0.00", CultureInfo.InvariantCulture) : "-");
            if (ratio[k] <= 0f) { unmeasured = (unmeasured != null ? unmeasured + ", " : "") + Name(k); continue; }
            if (ratio[k] < FingerFit.ThinnestRatio) thinnest = (thinnest != null ? thinnest + ", " : "") + Name(k);
            if (ratio[k] > FingerFit.ThickestRatio) thickest = (thickest != null ? thickest + ", " : "") + Name(k);
            any |= FingerFit.Bounded(ratio[k]) != 1f;
        }
        Plugin.Notice("visual-finger-fit " + label + ": finger skin over the game glove's at each joint," + said + "; fitted between "
            + FingerFit.ThinnestRatio.ToString("0.##", CultureInfo.InvariantCulture) + " and " + FingerFit.ThickestRatio.ToString("0.##", CultureInfo.InvariantCulture));
        if (thinnest != null || thickest != null)
            Plugin.Notice("visual-finger-fit-bounded " + label + ":"
                + (thinnest != null ? " thinner than " + FingerFit.ThinnestRatio.ToString("0.##", CultureInfo.InvariantCulture) + " of the glove at " + thinnest + ", closed only as far as that and the rest of the gap stays;" : "")
                + (thickest != null ? " thicker than " + FingerFit.ThickestRatio.ToString("0.##", CultureInfo.InvariantCulture) + " of the glove at " + thickest + ", opened only as far as that and the rest sinks into what is held;" : ""));
        if (unmeasured != null)
            Plugin.Notice("visual-finger-fit-skipped " + label + ": fewer than five vertices are skinned mostly to " + unmeasured + ", so those joints keep the game's bend");
        return any;
    }

    private static readonly string[] Fingers = { "thumb", "index", "middle", "ring", "little" };

    private static string Name(int k) => Fingers[k % 15 / 3] + (k % 3 + 1);

    /// <summary>The next position of a last joint (<see cref="FingerFit.Measure"/>).</summary>
    internal static readonly NVector3 None = new(float.NaN, float.NaN, float.NaN);

    /// <summary>
    /// One hand's fit: its 15 finger bones (thumb to pinky, knuckle first; null where it has none), per joint the glove pad's gap beyond
    /// the model's skin (<see cref="FingerFit.Gap"/>) and a last joint's length, in units that <see cref="Fit"/>'s scale makes world
    /// units. <see cref="Fit"/> turns the bones from the pose they have this frame; the pose's writer (the game's animator, a pose copy)
    /// writes them again every frame, so nothing is put back when the fit stops. The pads' places on the bones are read from the first
    /// pose whose fingers curl.
    /// </summary>
    internal sealed class Hand
    {
        private readonly Transform?[] _bones;
        private readonly float[] _gap, _tip;
        private readonly IntPtr[] _up = new IntPtr[5];
        private readonly NVector3[] _at = new NVector3[15], _lever = new NVector3[15], _normal = new NVector3[15];
        private readonly NQuaternion[] _turn = new NQuaternion[15], _local = new NQuaternion[3];
        private readonly float[] _worldGap = new float[15], _worldTip = new float[15];
        private bool _padded;

        internal Hand(Transform?[] bones, float[] gap, float[] tip)
        {
            (_bones, _gap, _tip) = (bones, gap, tip);
            for (var f = 0; f < 5; f++) _up[f] = bones[3 * f] is { } knuckle && knuckle.parent != null ? knuckle.parent.Pointer : IntPtr.Zero;
        }

        internal void Fit(float scale = 1f)
        {
            for (var j = 0; j < 15; j++) (_worldGap[j], _worldTip[j]) = (_gap[j] * scale, _tip[j] * scale);
            for (var j = 0; j < 15; j++)
            {
                var bone = _bones[j];
                if (bone == null || bone.WasCollected) { (_at[j], _turn[j]) = (None, NQuaternion.Identity); continue; }
                _at[j] = BodyConvert.N(ForgeCore.EngineCalls.Position(bone.Pointer));
                _turn[j] = BodyConvert.N(ForgeCore.EngineCalls.Rotation(bone.Pointer));
            }
            if (!_padded && !(_padded = FingerFit.Pads(_at, _turn, _worldTip, _lever, _normal))) return;
            for (var f = 0; f < 5; f++)
            {
                var j = 3 * f;
                // (A missing or destroyed joint reads NaN above; the knuckle's parent outlives its child.)
                if (_up[f] == IntPtr.Zero || float.IsNaN(_at[j].X) || float.IsNaN(_at[j + 1].X) || float.IsNaN(_at[j + 2].X)) continue;
                FingerFit.Reach(_at.AsSpan(j, 3), _turn.AsSpan(j, 3), BodyConvert.N(ForgeCore.EngineCalls.Rotation(_up[f])), _lever.AsSpan(j, 3),
                    _normal.AsSpan(j, 3), _worldGap.AsSpan(j, 3), f == 0 ? 1 : 0, _local);
                for (var s = f == 0 ? 1 : 0; s < 3; s++)
                {
                    var bone = _bones[j + s]!.Pointer;
                    ForgeCore.EngineCalls.Local(bone, out var at, out _);
                    ForgeCore.EngineCalls.SetLocal(bone, at, BodyConvert.U(_local[s]));
                }
            }
        }
    }
}
