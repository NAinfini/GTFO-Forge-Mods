using System;
using UnityEngine;

namespace ForgeVisual;

/// <summary>One joint of an arm for <see cref="ArmDrive"/>: the upper arm, the forearm, the hand (the wrist), a finger joint, or one
/// of the twist bones a rig has along its upper arm or forearm.</summary>
public readonly struct ArmJoint : IEquatable<ArmJoint>
{
    /// <summary>The most twist bones counted along the forearm, and along the upper arm.</summary>
    public const int MaxTwists = 4;
    internal const int FirstFinger = 3, FirstForearmTwist = FirstFinger + 15, FirstUpperTwist = FirstForearmTwist + MaxTwists, Count = FirstUpperTwist + MaxTwists;

    internal readonly int Index;
    private ArmJoint(int index) => Index = index;

    public static readonly ArmJoint UpperArm = new(0), Forearm = new(1), Hand = new(2);

    /// <summary>Joint <paramref name="joint"/> (0 at the knuckle to 2) of finger <paramref name="finger"/> (0 the thumb to 4 the little finger), the order of <see cref="ClipFingers"/>.</summary>
    public static ArmJoint Finger(int finger, int joint)
    {
        if ((uint)finger > 4u || (uint)joint > 2u) throw new ArgumentOutOfRangeException(nameof(finger), "a finger is 0 to 4 and its joint 0 to 2");
        return new ArmJoint(FirstFinger + finger * 3 + joint);
    }

    /// <summary>The forearm's twist bone <paramref name="index"/>, counted from the elbow (<see cref="ArmDrive.ForearmTwists"/> of them).</summary>
    public static ArmJoint ForearmTwist(int index)
    {
        if ((uint)index >= MaxTwists) throw new ArgumentOutOfRangeException(nameof(index));
        return new ArmJoint(FirstForearmTwist + index);
    }

    /// <summary>The upper arm's twist bone <paramref name="index"/>, counted from the shoulder (<see cref="ArmDrive.UpperArmTwists"/> of them).</summary>
    public static ArmJoint UpperArmTwist(int index)
    {
        if ((uint)index >= MaxTwists) throw new ArgumentOutOfRangeException(nameof(index));
        return new ArmJoint(FirstUpperTwist + index);
    }

    public bool Equals(ArmJoint other) => Index == other.Index;
    public override bool Equals(object? obj) => obj is ArmJoint other && Equals(other);
    public override int GetHashCode() => Index;
}

/// <summary>
/// Drives the joints of one arm of a humanoid body over the pose the game gives them: the upper arm, the forearm with its twist bones,
/// the hand and every finger joint, each turned and moved on its own (<see cref="Set"/>, <see cref="Apply"/>) and drawn at a size of its own (<see cref="Size"/>). Works on any humanoid animator: a player's
/// first-person arms, a third-person body.
/// <para>The game poses the arm; after it has, each set joint is turned and moved on from that pose. A joint the game wrote this
/// frame is driven from what it wrote; one it left alone (a bone no animation moves) is driven from the pose it had before the first
/// drive, so nothing builds up either way, and a joint no longer driven is put back once. A joint that is not driven is never read.</para>
/// <para>A move of a joint in the middle of the chain stretches the skin between it and its parent: moves are for the root of what is
/// driven and for placing the hand; the interface takes them on any joint all the same.</para>
/// <para>Two drives on one joint stack only where the game writes that joint every frame (each takes the other's write for the
/// game's otherwise); else two drives set different joints. Main thread only.</para>
/// </summary>
public sealed class ArmDrive
{
    private static readonly Quaternion Unturned = new(0f, 0f, 0f, 1f); // the identity, without the interop getter each frame

    private readonly Transform?[] _bones = new Transform?[ArmJoint.Count];
    private readonly Quaternion[] _turn = new Quaternion[ArmJoint.Count], _from = new Quaternion[ArmJoint.Count], _written = new Quaternion[ArmJoint.Count];
    private readonly Vector3[] _move = new Vector3[ArmJoint.Count], _fromAt = new Vector3[ArmJoint.Count], _writtenAt = new Vector3[ArmJoint.Count];
    private readonly float[] _weight = new float[ArmJoint.Count];
    private readonly bool[] _driven = new bool[ArmJoint.Count], _moved = new bool[ArmJoint.Count];
    private int _drivenCount, _setCount;
    // (A joint's size: 0 for one not sized, the same as 1.)
    private readonly float[] _size = new float[ArmJoint.Count];
    private readonly Vector3[] _fromSize = new Vector3[ArmJoint.Count], _writtenSize = new Vector3[ArmJoint.Count];
    private readonly bool[] _sized = new bool[ArmJoint.Count];
    private int _sizedCount, _sizeCount;

    private ArmDrive() { }

    /// <summary>The arm of <paramref name="body"/> (its left, or its <paramref name="right"/>). Null, with <paramref name="refusal"/> saying
    /// why, for a body that is not humanoid or lacks the arm's three bones; nothing is logged: the caller says what it then does without.</summary>
    public static ArmDrive? Bind(Animator body, bool right, out string? refusal)
    {
        if (body == null || body.WasCollected) throw new ArgumentNullException(nameof(body));
        refusal = null;
        if (!body.isHuman) { refusal = "the body is not humanoid"; return null; }
        var drive = new ArmDrive();
        Transform? upper = body.GetBoneTransform(right ? HumanBodyBones.RightUpperArm : HumanBodyBones.LeftUpperArm),
            fore = body.GetBoneTransform(right ? HumanBodyBones.RightLowerArm : HumanBodyBones.LeftLowerArm),
            hand = body.GetBoneTransform(right ? HumanBodyBones.RightHand : HumanBodyBones.LeftHand);
        if (upper == null || fore == null || hand == null) { refusal = "the body has no " + (right ? "right" : "left") + " upper arm, forearm or hand bone"; return null; }
        (drive._bones[ArmJoint.UpperArm.Index], drive._bones[ArmJoint.Forearm.Index], drive._bones[ArmJoint.Hand.Index]) = (upper, fore, hand);
        var first = (int)(right ? HumanBodyBones.RightThumbProximal : HumanBodyBones.LeftThumbProximal);
        for (var i = 0; i < 15; i++) drive._bones[ArmJoint.FirstFinger + i] = body.GetBoneTransform((HumanBodyBones)(first + i));
        drive.UpperArmTwists = Twists(upper, fore, drive._bones, ArmJoint.FirstUpperTwist);
        drive.ForearmTwists = Twists(fore, hand, drive._bones, ArmJoint.FirstForearmTwist);
        return drive;
    }

    // The twist bones of a limb bone: its children, other than the next bone of the arm, that lie on its line to that bone, between
    // the two (a helper at either end is none), nearest first.
    private static int Twists(Transform bone, Transform next, Transform?[] bones, int first)
    {
        var line = next.localPosition;
        var length = line.magnitude;
        if (length < 1e-5f) return 0;
        var count = 0;
        Span<float> along = stackalloc float[ArmJoint.MaxTwists];
        for (var i = 0; i < bone.childCount; i++)
        {
            var child = bone.GetChild(i);
            if (child.Pointer == next.Pointer) continue;
            var at = child.localPosition;
            var a = Vector3.Dot(at, line) / length;
            if (a < 0.02f * length || a > 0.98f * length || (at - line * (a / length)).magnitude > 0.02f * length) continue;
            // (Kept nearest first; a rig with more than MaxTwists keeps the nearest ones.)
            var slot = count;
            while (slot > 0 && along[slot - 1] > a) slot--;
            if (slot >= ArmJoint.MaxTwists) continue;
            for (var k = Math.Min(count, ArmJoint.MaxTwists - 1); k > slot; k--) (along[k], bones[first + k]) = (along[k - 1], bones[first + k - 1]);
            (along[slot], bones[first + slot]) = (a, child);
            if (count < ArmJoint.MaxTwists) count++;
        }
        return count;
    }

    /// <summary>How many twist bones the forearm has.</summary>
    public int ForearmTwists { get; private set; }

    /// <summary>How many twist bones the upper arm has.</summary>
    public int UpperArmTwists { get; private set; }

    /// <summary>The bone of <paramref name="joint"/>; null where the body has none.</summary>
    public Transform? Bone(ArmJoint joint) => _bones[joint.Index];

    /// <summary>A joint is driven, or its last drive is still to be put back by <see cref="Apply"/>.</summary>
    public bool Driven => _drivenCount > 0 || _sizedCount > 0;

    /// <summary>From the next <see cref="Apply"/> on, <paramref name="joint"/> is turned by <paramref name="turn"/> (in its own space, on
    /// from the game's pose: <c>pose * turn</c>) and moved by <paramref name="move"/> (in its parent's space, metres), by
    /// <paramref name="weight"/> of the way. An identity turn with no move, or a weight of 0, hands the joint back to the game.</summary>
    public void Set(ArmJoint joint, Quaternion turn, Vector3 move = default, float weight = 1f)
    {
        var i = joint.Index;
        var had = _weight[i] > 0f;
        var none = weight <= 0f || (turn.x == 0f && turn.y == 0f && turn.z == 0f && move.x == 0f && move.y == 0f && move.z == 0f);
        (_turn[i], _move[i], _weight[i]) = (turn, move, none ? 0f : Math.Min(weight, 1f));
        if (had != !none) _setCount += none ? -1 : 1;
    }

    /// <summary>From the next <see cref="Apply"/> on, <paramref name="joint"/> is drawn at <paramref name="size"/> times the size the game gives it
    /// (its bone's scale, everything under it with it: a hand with its fingers). A size of 1 hands its size back to the game.</summary>
    public void Size(ArmJoint joint, float size)
    {
        if (!(size > 0f)) throw new ArgumentOutOfRangeException(nameof(size), "a joint's size is above 0");
        var i = joint.Index;
        var had = _size[i] != 0f;
        _size[i] = size == 1f ? 0f : size;
        if (had != (_size[i] != 0f)) _sizeCount += had ? -1 : 1;
    }

    /// <summary>Hands <paramref name="joint"/> back to the game (put back by the next <see cref="Apply"/>).</summary>
    public void Clear(ArmJoint joint)
    {
        Set(joint, Unturned, default, 0f);
        Size(joint, 1f);
    }

    /// <summary>Hands every joint back to the game.</summary>
    public void Clear()
    {
        Array.Clear(_weight);
        Array.Clear(_size);
        (_setCount, _sizeCount) = (0, 0);
    }

    /// <summary>Writes the set joints over the game's pose and puts back the ones no longer set. Call each frame in a late update,
    /// after the game has posed the arm and before Unity skins the frame's meshes: for the fingers any late update will do; a joint the
    /// arm's IK moves (upper arm, forearm, hand) after the IK has solved (the solver's <c>OnPostUpdate</c>). Never from
    /// <c>ForgeCore.Frame.OnPreCull</c>: that runs after the skinning, so the drawn mesh would not show the write.</summary>
    public void Apply()
    {
        if (_setCount != 0 || _drivenCount != 0) for (var i = 0; i < ArmJoint.Count; i++) One(i);
        if (_sizeCount != 0 || _sizedCount != 0) for (var i = 0; i < ArmJoint.Count; i++) Sized(i);
    }

    // A sized joint's scale, over the one the game gives it: as One does its turn (from what the game wrote, or from the scale before
    // the first write; put back once when no longer sized).
    private void Sized(int i)
    {
        var none = _size[i] == 0f;
        if (!_sized[i] && none) return;
        var joint = _bones[i];
        if (joint == null || joint.WasCollected) return;
        var now = joint.localScale;
        var untouched = _sized[i] && now == _writtenSize[i];
        if (none)
        {
            if (untouched) joint.localScale = _fromSize[i];
            _sized[i] = false;
            _sizedCount--;
            return;
        }
        if (!untouched) _fromSize[i] = now;
        _writtenSize[i] = _fromSize[i] * _size[i];
        joint.localScale = _writtenSize[i];
        if (!_sized[i]) { _sized[i] = true; _sizedCount++; }
    }

    private void One(int i)
    {
        var none = _weight[i] <= 0f;
        if (!_driven[i] && none) return;
        var joint = _bones[i];
        if (joint == null || joint.WasCollected) return;
        var moves = _weight[i] > 0f && (_move[i].x != 0f || _move[i].y != 0f || _move[i].z != 0f);
        var now = joint.localRotation;
        var nowAt = moves || _moved[i] ? joint.localPosition : default;
        var untouched = _driven[i] && now == _written[i] && (!_moved[i] || nowAt == _writtenAt[i]);
        if (none)
        {
            // The last driven frame is put back once, then the joint is not read again.
            if (untouched)
            {
                joint.localRotation = _from[i];
                if (_moved[i]) joint.localPosition = _fromAt[i];
            }
            (_driven[i], _moved[i]) = (false, false);
            _drivenCount--;
            return;
        }
        if (!untouched)
        {
            _from[i] = now;
            // (A joint the game wrote keeps the place it was moved from: the game's animation writes turns, and only a moved joint's place is read.)
            if (!_moved[i]) _fromAt[i] = nowAt;
        }
        var w = _weight[i];
        _written[i] = _from[i] * (w >= 1f ? _turn[i] : Quaternion.Slerp(Unturned, _turn[i], w));
        joint.localRotation = _written[i];
        if (moves)
        {
            if (!_moved[i]) { _fromAt[i] = nowAt; _moved[i] = true; }
            _writtenAt[i] = _fromAt[i] + _move[i] * w;
            joint.localPosition = _writtenAt[i];
        }
        else if (_moved[i])
        {
            joint.localPosition = _fromAt[i];
            _moved[i] = false;
        }
        if (!_driven[i]) { _driven[i] = true; _drivenCount++; }
    }
}
