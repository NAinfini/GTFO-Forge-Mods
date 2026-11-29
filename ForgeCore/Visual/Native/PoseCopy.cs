using System;
using System.Collections.Generic;
using RootMotion.FinalIK;
using UnityEngine;
using NQuaternion = System.Numerics.Quaternion;
using NVector3 = System.Numerics.Vector3;

namespace ForgeVisual;

/// <summary>The model side of a pose copy (<see cref="Models.ReadPoseTarget(Transform, SkinnedMeshRenderer, IReadOnlyList{PoseLink}, string)"/>, or
/// <see cref="Models.ReadPoseTarget(GameObject, ModelHandle, string)"/> for a body model), read once per model instance from its skinned mesh's
/// bind poses: the model bones in link order, each bone's frame at rest, and the bones as built to go back to.</summary>
public sealed class PoseTarget
{
    private readonly Transform[] _bones;
    private readonly Vector3[] _restPosition;
    private readonly Quaternion[] _restRotation;

    private PoseTarget(Transform root, SkinnedMeshRenderer skin, IReadOnlyList<PoseLink> links, IReadOnlyList<PoseReach> reach, Transform[] bones, bool[] skipped, NQuaternion[] unframe, NVector3[] restAt, float headHeight)
    {
        Root = root;
        Skin = skin;
        Reach = reach;
        RestAt = restAt;
        RootRest = restAt[0];
        Skipped = skipped;
        HeadHeight = headHeight;
        Links = links;
        _bones = bones;
        Unframe = unframe;
        _restPosition = new Vector3[bones.Length];
        _restRotation = new Quaternion[bones.Length];
        for (var i = 0; i < bones.Length; i++) if (bones[i] != null) { _restPosition[i] = bones[i].localPosition; _restRotation[i] = bones[i].localRotation; }
    }

    /// <summary>Per link: left out of the copy because the model lacks its bone (or an optional bone it points at).</summary>
    internal bool[] Skipped { get; }

    /// <summary>The model's root (its size and turn are the copy's frame).</summary>
    public Transform Root { get; }

    /// <summary>The skinned renderer the model was read from: whether it is drawn decides whether a copy that follows an enemy's body runs.</summary>
    internal SkinnedMeshRenderer Skin { get; }

    /// <summary>The height of the head bone at rest in the root's own units (the model standing on the root's floor); 0 without a head link.
    /// A caller fits a model to a body by the ratio of the body's head height to this.</summary>
    public float HeadHeight { get; }

    public IReadOnlyList<PoseLink> Links { get; }

    /// <summary>The limbs a copy onto this target bends (a body model's declared reach, <see cref="ModelHandle.FollowsBodies"/>); empty when read from links alone.</summary>
    public IReadOnlyList<PoseReach> Reach { get; }

    /// <summary>The link whose model bone holds a copy of what the body holds (a body model's declaration, <see cref="ModelHandle.FollowsBodies"/>);
    /// -1: the model holds nothing of the body's.</summary>
    public int HoldsIn { get; internal set; } = -1;

    /// <summary>The copy a recording was told this model follows, until it rests or that copy is released.</summary>
    internal PoseCopy? Reported { get; set; }

    internal NQuaternion[] Unframe { get; }

    /// <summary>Link 0's rest position in the root's space.</summary>
    internal NVector3 RootRest { get; }

    /// <summary>Each link's rest position in the root's space (zero for a skipped one).</summary>
    internal NVector3[] RestAt { get; }

    /// <summary>The model bone of link <paramref name="link"/>; null for an optional link the model lacks.</summary>
    public Transform Bone(int link) => _bones[link];

    internal Transform[] Bones => _bones;

    /// <summary>The bones as built (the model standing in its rest pose); a recording hears that it follows no body now.</summary>
    public void Rest()
    {
        Reported?.Unreport();
        for (var i = 0; i < _bones.Length; i++)
            if (_bones[i] != null && !_bones[i].WasCollected) { _bones[i].localPosition = _restPosition[i]; _bones[i].localRotation = _restRotation[i]; }
    }

    internal static PoseTarget? Read(Transform root, SkinnedMeshRenderer skin, IReadOnlyList<PoseLink> links, string label, IReadOnlyList<PoseReach>? reach = null)
    {
        if (PoseSolver.Validate(links) is { } bad) { Error(label, "the links are wrong: " + bad); return null; }
        var bones = skin.bones;
        var mesh = skin.sharedMesh;
        var binds = mesh != null ? mesh.bindposes : null;
        if (bones == null || binds == null || binds.Length != bones.Length) { Error(label, "the model has no bind poses"); return null; }
        var index = new Dictionary<string, int>(StringComparer.Ordinal);
        for (var b = 0; b < bones.Length; b++) if (bones[b] != null) index.TryAdd(bones[b].name, b);
        var toRoot = root.worldToLocalMatrix * skin.transform.localToWorldMatrix;
        var found = new Transform[links.Count];
        var position = new NVector3[links.Count];
        var rotation = new NQuaternion[links.Count];
        var skinOf = new int[links.Count];
        var missing = "";
        var absent = new bool[links.Count];
        for (var i = 0; i < links.Count; i++)
        {
            skinOf[i] = -1;
            if (!index.TryGetValue(links[i].Model, out var b))
            {
                if (links[i].Optional) absent[i] = true;
                else missing += (missing.Length > 0 ? ", " : "") + links[i].Model;
                continue;
            }
            var rest = toRoot * binds[b].inverse;
            skinOf[i] = b;
            found[i] = bones[b];
            position[i] = BodyConvert.N(rest.GetColumn(3));
            rotation[i] = BodyConvert.N(rest.rotation);
        }
        if (missing.Length > 0) { Error(label, "the model lacks the bones " + missing); return null; }
        var head = 0f;
        for (var i = 0; i < links.Count; i++) if (links[i].Body == BodyBone.Head) head = position[i].Y;
        return new PoseTarget(root, skin, links, reach ?? Array.Empty<PoseReach>(), found, PoseSolver.Skipped(links, absent), PoseSolver.Unframe(links, position, rotation), position, head)
        {
            Fingers = FingerSkins(links, skinOf, position, mesh!, toRoot, label),
        };
    }

    /// <summary>The fit of the model's fingers onto what the body's hand holds, at the model's own proportions (<see cref="FingerFit.OwnRatio"/>):
    /// per hand joint (<see cref="FingerSkin.Joint"/>) the glove pad's gap beyond the model's skin and a last joint's length in the
    /// model root's units, and the joint's link (-1: none); null for a model with no finger to fit.</summary>
    internal (float[] Gap, float[] Tip, int[] Link)? Fingers { get; private init; }

    private static (float[] Gap, float[] Tip, int[] Link)? FingerSkins(IReadOnlyList<PoseLink> links, int[] skinOf, NVector3[] position, Mesh mesh, Matrix4x4 toRoot, string label)
    {
        var joints = new List<int>();
        for (var i = 0; i < links.Count; i++) if (skinOf[i] >= 0 && FingerSkin.Joint(links[i].Body) >= 0) joints.Add(i);
        if (joints.Count == 0) return null;
        if (FingerSkin.Read(mesh, toRoot, label) is not { } skin) return null;
        // The next joint of a finger is the link of the next one in it; the way a last bone runs is from the joint before it.
        int LinkOf(int joint)
        {
            foreach (var i in joints) if (FingerSkin.Joint(links[i].Body) == joint) return i;
            return -1;
        }
        var m = joints.Count;
        var (jointBone, at, next, along) = (new int[m], new NVector3[m], new NVector3[m], new NVector3[m]);
        for (var a = 0; a < m; a++)
        {
            var i = joints[a];
            var k = FingerSkin.Joint(links[i].Body);
            jointBone[a] = skinOf[i];
            at[a] = position[i];
            var after = k % 3 < 2 ? LinkOf(k + 1) : -1;
            var before = k % 3 > 0 ? LinkOf(k - 1) : -1;
            next[a] = after >= 0 ? position[after] : FingerSkin.None;
            along[a] = before >= 0 ? position[i] - position[before] : NVector3.Zero;
        }
        var (radius, length) = (new float[m], new float[m]);
        FingerFit.Measure(skin.Vertices, skin.Bones, jointBone, at, next, along, radius, length);
        var (ratio, present) = (new float[FingerSkin.Joints], new bool[FingerSkin.Joints]);
        var (skinRadius, gap, tip, link) = (new float[FingerSkin.Joints], new float[FingerSkin.Joints], new float[FingerSkin.Joints], new int[FingerSkin.Joints]);
        Array.Fill(link, -1);
        for (var a = 0; a < m; a++)
        {
            var k = FingerSkin.Joint(links[joints[a]].Body);
            present[k] = true;
            (skinRadius[k], tip[k], link[k]) = (radius[a], length[a], joints[a]);
            ratio[k] = FingerFit.OwnRatio(k % 15, radius[a], length[a]);
        }
        if (!FingerSkin.Say(ratio, present, label)) return null;
        for (var k = 0; k < FingerSkin.Joints; k++) gap[k] = FingerFit.Gap(k % 15, skinRadius[k], ratio[k]);
        return (gap, tip, link);
    }

    internal static void Error(string label, string why)
        => Plugin.Logger.ErrorOnce("visual-pose-copy-model-does-not-follow", "ForgeVisual pose copy " + label + ": " + why + "; the model does not follow the body.");
}

/// <summary>
/// A body's humanoid pose copied onto a <see cref="PoseTarget"/> of other proportions (<see cref="Models.CopyPose(Animator, PoseTarget, IReadOnlyList{PoseReach}, string)"/>, or from bones the caller found): the body's bones
/// in link order (by the game's own <c>Animator.GetBoneTransform</c>), each with its fixed correction to the model bone, read once from
/// the body's bind poses. Call <see cref="Apply"/> every frame after the game animated the body: each model bone takes the turn of its
/// body bone and the root its height and sway, scaled by root height over root height, then each <see cref="PoseReach"/> limb bends as
/// the body's does at the limb's own proportions (turns alone put a limb of other proportions elsewhere). A player's body carries what it
/// holds in its hand socket to the model's hand, and the other hand grips it where the body's does, as much as the body's IK holds it
/// there; the slots a player's put-away items hang in go with the bones they hang under the same way; the socket and the slots are
/// back where the game keeps them before the game's next frame. While bound the body's animator always animates
/// (a body hidden inside a model would otherwise stop); <see cref="Release"/> hands it back as it was. A copy from bones the caller found
/// (an enemy's) that follows (<see cref="Follow"/>) animates the body and copies its pose only while the model's own renderer is drawn or
/// in view; otherwise the animator culls as the game set it and the model keeps its last pose. Applying looks nothing up and
/// allocates nothing.
/// </summary>
public sealed class PoseCopy
{
    private readonly Animator? _animator;
    private readonly AnimatorCullingMode _culling;
    private readonly Transform _body;
    private readonly Transform[] _source;
    private readonly PoseTarget _target;
    private readonly NVector3 _rootRest;
    private readonly float _ratio;
    private readonly PoseReach[] _reach;
    private readonly float[] _limb; // per reach: world units on the model per world unit on the body, along that limb
    private readonly int[] _active;
    private readonly Quaternion[] _turned; // per link: the turn this frame's copy gave its model bone
    // The item the body holds (a player's hand socket, PlayerSyncModelData.ItemAlign): carried to the model's hand each frame and put back
    // where the game keeps it before the game's next frame. _holding is the reach whose hand holds it, _other the other hand's (-1: none).
    private int _holding = -1, _other = -1;
    private IKSolver? _otherSolver; // the body's IK that puts the other hand on the item: its weight says how much it is there
    private bool _moved;
    private Vector3 _socketPosition;
    private Quaternion _socketRotation;
    // The slots the body's put-away items hang in (whatever the player's backpack items hang under on this body, whichever inventory placed
    // them: back, hips and thigh, a vanity backpack's own once worn), each carried with the linked body bone it hangs under (_slotLink; -1:
    // none, left where it is) at the model's size, and put back with the hand socket. Re-read every SlotCheck seconds: items move between
    // the hands and their slots, and the game resolves the slots anew when it places them.
    private Player.PlayerAgent? _agent;
    private IntPtr _socketAt;
    private readonly List<Transform> _read = new();
    private readonly List<IntPtr> _readAt = new();
    private static readonly Player.InventorySlot[] Kinds = (Player.InventorySlot[])Enum.GetValues(typeof(Player.InventorySlot));
    private IntPtr[] _slotAt = Array.Empty<IntPtr>();
    private int[] _slotLink = Array.Empty<int>();
    private Vector3[] _slotPosition = Array.Empty<Vector3>();
    private Quaternion[] _slotRotation = Array.Empty<Quaternion>();
    private bool _slotsMoved;
    private float _nextSlots;
    private string _label = "";
    // What the body holds, copied into the model's holding bone (PoseTarget.HoldsIn), re-read every HeldCheck seconds.
    private HeldMirror? _held;
    private float _nextHeld;
    private const float HeldCheck = 0.25f;

    // The native objects read and turned every frame, read once (each held by the wrapper beside it): the per-link turns go through the
    // engine's own calls (EngineCalls) with managed maths, and liveness is read in place.
    private readonly IntPtr _animatorAt, _bodyAt, _rootAt;
    private readonly IntPtr[] _sourceAt, _boneAt;
    private readonly NQuaternion[] _correctionN;
    // An enemy's copy runs by sight (Wake): _shown is whether the model was drawn or in view at this frame's check.
    private readonly bool _bySight;
    private bool _shown = true;
    // The model's fingers fitted onto the glove's pads (FingerFit); null: nothing to fit.
    private readonly FingerSkin.Hand? _fitLeft, _fitRight;

    private PoseCopy(Transform body, Animator? animator, PoseTarget target, Transform[] source, int[] active, Quaternion[] correction, NVector3 rootRest, float ratio, float scale, PoseReach[] reach, float[] limb, bool bySight)
    {
        _bySight = bySight && animator != null;
        _limb = limb;
        _active = active;
        _turned = new Quaternion[source.Length];
        _animator = animator;
        _body = body;
        _target = target;
        _source = source;
        _animatorAt = animator is null ? IntPtr.Zero : animator.Pointer;
        _bodyAt = body.Pointer;
        _rootAt = target.Root.Pointer;
        _sourceAt = new IntPtr[source.Length];
        _boneAt = new IntPtr[source.Length];
        _correctionN = new NQuaternion[source.Length];
        foreach (var i in active)
        {
            _sourceAt[i] = source[i].Pointer;
            _boneAt[i] = target.Bones[i].Pointer;
            _correctionN[i] = BodyConvert.N(correction[i]);
        }
        _rootRest = rootRest;
        _ratio = ratio;
        _reach = reach;
        Scale = scale;
        // Only the finger joints this copy turns are fitted (one it does not keeps its rest).
        if (target.Fingers is { } fit)
        {
            var copied = new bool[source.Length];
            foreach (var i in active) copied[i] = true;
            FingerSkin.Hand Hand(int first)
            {
                var bones = new Transform?[15];
                for (var j = 0; j < 15; j++) bones[j] = fit.Link[first + j] is var link && link >= 0 && copied[link] ? target.Bones[link] : null;
                return new FingerSkin.Hand(bones, fit.Gap[first..(first + 15)], fit.Tip[first..(first + 15)]);
            }
            (_fitLeft, _fitRight) = (Hand(0), Hand(15));
        }
        if (animator == null) return;
        _culling = animator.cullingMode;
        animator.cullingMode = AnimatorCullingMode.AlwaysAnimate;
    }

    /// <summary>The model's size against the body's (root height over root height, in the world).</summary>
    public float Scale { get; }

    /// <summary>This frame's turn from the body to the model (set by <see cref="Apply"/>).</summary>
    public Quaternion Turn { get; private set; } = Quaternion.identity;

    /// <summary>Whether this frame's <see cref="Apply"/> carried what the body holds to the model's hand (the item is there already).</summary>
    public bool CarriesHeld => _moved;

    public PoseTarget Target => _target;

    /// <summary>The copy of what the body holds in the model's holding bone, when the target declares one (<see cref="PoseTarget.HoldsIn"/>)
    /// and the body is a player's (an agent's, or a body with the game's hand socket such as a replay's stand-in); placed by every
    /// <see cref="Apply"/> and destroyed by <see cref="Release"/>.</summary>
    public HeldMirror? Held => _held;

    /// <summary>The body bone of link <paramref name="link"/>.</summary>
    public Transform Source(int link) => _source[link];

    internal static PoseCopy? Bind(Animator animator, PoseTarget target, IReadOnlyList<PoseReach> reach, string label)
    {
        if (animator == null || animator.WasCollected || !animator.isHuman) { PoseTarget.Error(label, "the body has no humanoid animator"); return null; }
        var links = target.Links;
        if (PoseSolver.ValidateReach(reach, links.Count) is { } badReach) { PoseTarget.Error(label, badReach); return null; }
        var body = animator.transform;
        var rest = BodyConvert.BindRest(animator, body);
        var source = new Transform[links.Count];
        var pose = new Matrix4x4[links.Count];
        var toward = new NVector3?[links.Count];
        var absent = (bool[])target.Skipped.Clone();
        var missing = "";
        for (var i = 0; i < links.Count; i++)
        {
            if (absent[i] || Resolve(animator, rest, links[i].Body, links[i].BodyAlt, out source[i], out pose[i])) continue;
            if (links[i].Optional) absent[i] = true;
            else missing += (missing.Length > 0 ? ", " : "") + links[i].Body;
        }
        if (missing.Length > 0) { PoseTarget.Error(label, "the body lacks the bones (or their bind poses) " + missing); return null; }
        for (var i = 0; i < links.Count; i++)
            if (links[i].TowardBody is { } t && Resolve(animator, rest, t, links[i].TowardBodyAlt, out _, out var m)) toward[i] = BodyConvert.N(m.GetColumn(3));
        var copy = Create(body, animator, target, source, pose, toward, PoseSolver.Skipped(links, absent), reach, label, false);
        copy?.FindHeld(animator, label);
        return copy;
    }

    // A player's body (an agent's, a lobby figure's, a replay stand-in's) hangs what it holds in its model's hand socket: the reach of
    // the hand above that socket holds it, the reach of the other hand grips it as the body's IK on that hand says. A target that holds what
    // the body holds gets its copy: of the player's wielded item for an agent's body, of what hangs in the socket for a body with no player.
    private void FindHeld(Animator animator, string label)
    {
        var model = animator.GetComponentInParent<PlayerSyncModelData>();
        _label = label;
        // The agent the body belongs to (a remote player, a bot, the local player's third-person body); none for a stand-in or a lobby figure.
        _agent = animator.GetComponentInParent<Player.PlayerAgent>();
        var socket = model != null ? model.ItemAlign : null;
        if (socket == null) return;
        _socketAt = socket.Pointer;
        if (_target.HoldsIn >= 0 && _target.Bone(_target.HoldsIn) != null)
        {
            var owner = model!.Owner;
            _held = new HeldMirror(owner, owner == null ? socket : null, _target.Root.gameObject.layer, label);
        }
        for (var i = 0; i < _reach.Length; i++)
        {
            var hand = _source[_reach[i].End];
            if (socket.IsChildOf(hand)) _holding = i;
        }
        if (_holding < 0) return;
        for (var i = 0; i < _reach.Length; i++)
            if (i != _holding && _target.Links[_reach[i].End].Body is BodyBone.LeftHand or BodyBone.RightHand) _other = i;
        if (_other < 0) return;
        var otherHand = _source[_reach[_other].End];
        foreach (var ik in BodySolvers(animator))
        {
            var solver = ik.GetIKSolver();
            var points = solver?.GetPoints();
            if (points == null) continue;
            foreach (var point in points)
                if (point?.transform is { } at && at.Pointer == otherHand.Pointer) { _otherSolver = solver; return; }
        }
    }

    /// <summary>A copy from body bones the caller resolved itself (<see cref="Models.CopyPose(Transform, IReadOnlyList{Transform}, IReadOnlyList{Matrix4x4}, Animator?, PoseTarget, string)"/>):
    /// one per link, each with its rest pose in <paramref name="body"/>'s frame. No reach, no toward-body bones.</summary>
    internal static PoseCopy? Bind(Transform body, IReadOnlyList<Transform> bones, IReadOnlyList<Matrix4x4> rest, Animator? animator, PoseTarget target, string label)
    {
        var links = target.Links;
        if (bones.Count != links.Count || rest.Count != links.Count) { PoseTarget.Error(label, "the body has " + bones.Count + " bones for the " + links.Count + " links"); return null; }
        var source = new Transform[links.Count];
        var pose = new Matrix4x4[links.Count];
        var absent = (bool[])target.Skipped.Clone();
        for (var i = 0; i < links.Count; i++)
        {
            if (absent[i]) continue;
            if (bones[i] == null || bones[i].WasCollected)
            {
                if (links[i].Optional) { absent[i] = true; continue; }
                PoseTarget.Error(label, "the body has no bone for " + links[i].Model);
                return null;
            }
            source[i] = bones[i];
            pose[i] = rest[i];
        }
        return Create(body, animator, target, source, pose, new NVector3?[links.Count], PoseSolver.Skipped(links, absent), Array.Empty<PoseReach>(), label, true);
    }

    private static PoseCopy? Create(Transform body, Animator? animator, PoseTarget target, Transform[] source, Matrix4x4[] pose, NVector3?[] toward, bool[] skip, IReadOnlyList<PoseReach> reach, string label, bool bySight)
    {
        var links = target.Links;
        if (!ForgeCore.EngineCalls.Prepare(out var missing)) { PoseTarget.Error(label, "an engine call is missing (" + missing + ")"); return null; }
        var position = new NVector3[links.Count];
        var rotation = new NQuaternion[links.Count];
        var active = new List<int>(links.Count);
        for (var i = 0; i < links.Count; i++)
        {
            if (skip[i]) continue;
            active.Add(i);
            position[i] = BodyConvert.N(pose[i].GetColumn(3));
            rotation[i] = BodyConvert.N(pose[i].rotation);
        }
        if (PoseSolver.Ratio(target.RootRest.Y, position[0].Y, out var ratio) is { } why) { PoseTarget.Error(label, why); return null; }
        if (ratio <= 0f)
            Plugin.Logger.ErrorOnce("visual-pose-copy-root-does-not-rise", "ForgeVisual pose copy " + label + ": the model's root (hips) rests at " + target.RootRest.Y.ToString("0.###") + " m, on its floor or under it, so there is no height to scale the body's by; the model keeps its rest height and does not rise, sink or sway with the body.");
        var corrections = PoseSolver.Correct(links, position, rotation, toward, target.Unframe);
        var correction = new Quaternion[links.Count];
        for (var i = 0; i < links.Count; i++) correction[i] = BodyConvert.U(corrections[i]);
        var world = target.Root.lossyScale.y / Math.Max(1e-4f, body.lossyScale.y);
        var scale = (ratio > 0f ? ratio : 1f) * world;
        // A limb with a link left out cannot be bent onto the body's: its bones keep their copied turns.
        var reachable = PoseSolver.Reachable(reach, skip);
        if (reachable.Count < reach.Count)
        {
            var left = "";
            foreach (var r in reach)
                if (skip[r.Upper] || skip[r.Lower] || skip[r.End]) left += (left.Length > 0 ? ", " : "") + links[r.End].Body;
            Plugin.Logger.ErrorOnce("visual-pose-copy-limb-does-not-reach", "ForgeVisual pose copy " + label + ": the limb ending at " + left + " lacks a bone on the model or the body, so it is not bent to where the body's ends; its bones only turn as the body's do, and what the body holds in that hand stays at the body's own hand.");
        }
        var reaches = new PoseReach[reachable.Count];
        var limb = new float[reaches.Length];
        var at = target.RestAt;
        for (var i = 0; i < reaches.Length; i++)
        {
            var r = reaches[i] = reachable[i];
            limb[i] = PoseSolver.LimbScale(at[r.Upper], at[r.Lower], at[r.End], position[r.Upper], position[r.Lower], position[r.End], ratio) * world;
        }
        return new PoseCopy(body, animator, target, source, active.ToArray(), correction, position[0], ratio, scale, reaches, limb, bySight);
    }

    /// <summary>The body bone <paramref name="first"/> (else <paramref name="second"/>) and its rest in the body's frame.</summary>
    private static bool Resolve(Animator animator, Dictionary<IntPtr, Matrix4x4> rest, BodyBone first, BodyBone? second, out Transform bone, out Matrix4x4 pose)
    {
        var t = animator.GetBoneTransform((HumanBodyBones)(int)first);
        if (t != null && rest.TryGetValue(t.Pointer, out pose)) { bone = t; return true; }
        if (second is { } alt)
        {
            t = animator.GetBoneTransform((HumanBodyBones)(int)alt);
            if (t != null && rest.TryGetValue(t.Pointer, out pose)) { bone = t; return true; }
        }
        bone = null!;
        pose = default;
        return false;
    }

    /// <summary>Every frame, after the game animated the body: the model's root bone at the body's (height and sway scaled) and every
    /// model bone turned as its body bone is. False when the body or the model is gone.</summary>
    public bool Apply()
    {
        var root = _target.Root;
        if (_animator is not null && ForgeCore.NativeObjects.GoneAt(_animatorAt) || ForgeCore.NativeObjects.GoneAt(_bodyAt) || ForgeCore.NativeObjects.GoneAt(_rootAt)) return false;
        if (!_shown)
        {
            if (_target.Reported != this && ForgeCore.Recording.Watched) Report();
            return true;
        }
        var turnN = BodyConvert.N(ForgeCore.EngineCalls.Rotation(_rootAt)) * NQuaternion.Inverse(BodyConvert.N(ForgeCore.EngineCalls.Rotation(_bodyAt)));
        var turn = BodyConvert.U(turnN);
        Turn = turn;
        var bones = _target.Bones;
        var hips = BodyConvert.N(_body.InverseTransformPoint(_source[0].position));
        bones[0].position = root.TransformPoint(BodyConvert.U(PoseSolver.Root(_target.RootRest, hips, _rootRest, _ratio)));
        for (var k = 0; k < _active.Length; k++)
        {
            var i = _active[k];
            IntPtr from = _sourceAt[i], to = _boneAt[i];
            // The engine's own call raises in native code on a destroyed bone: a bone gone stops the copy as the wrapper's throw did.
            if (ForgeCore.NativeObjects.GoneAt(from) || ForgeCore.NativeObjects.GoneAt(to)) return false;
            var turned = _turned[i] = BodyConvert.U(turnN * BodyConvert.N(ForgeCore.EngineCalls.Rotation(from)) * _correctionN[i]);
            ForgeCore.EngineCalls.SetRotation(to, turned);
        }
        // Fingers thinner (or thicker) than the game glove: their pads put where the glove's would be at the model's proportions
        // (FingerFit), from the pose just copied (the arm's reach below turns the hand, not the fingers under it). It depends only on the
        // model and the pose, so it is the same on every machine.
        if (_fitLeft != null && !FingerSkin.Off)
        {
            var size = _target.Root.lossyScale.x;
            _fitLeft.Fit(size);
            _fitRight!.Fit(size);
        }
        // The holding hand first: the item goes with it, and the other hand reaches the item there.
        var carried = false;
        Vector3 hand = default, bodyHand = default;
        if (_holding >= 0 && !ForgeCore.NativeObjects.GoneAt(_socketAt))
        {
            var end = _reach[_holding].End;
            Reach(_holding, turnN, default, 0f);
            hand = ForgeCore.EngineCalls.Position(_boneAt[end]);
            bodyHand = ForgeCore.EngineCalls.Position(_sourceAt[end]);
            Carry(hand, bodyHand, turn);
            carried = true;
        }
        for (var i = 0; i < _reach.Length; i++)
        {
            if (i == _holding && carried) continue;
            // On the item as the body's hand is (seen from the holding hand: the item keeps its size), as far as the body's IK puts it there.
            if (i == _other && carried && _otherSolver != null)
                Reach(i, turnN, BodyConvert.N(hand) + NVector3.Transform(BodyConvert.Position(_sourceAt[_reach[i].End]) - BodyConvert.N(bodyHand), turnN), Math.Clamp(_otherSolver.GetIKPositionWeight(), 0f, 1f));
            else Reach(i, turnN, default, 0f);
        }
        CarrySlots(turnN);
        PlaceHeld();
        if (_target.Reported != this && ForgeCore.Recording.Watched) Report();
        return true;
    }

    /// <summary>Puts the copy of what the body holds (<see cref="Held"/>) at the model's holding bone as it is posed now: <see cref="Apply"/>
    /// does; a caller that turns the model's bones further after it calls it again.</summary>
    public void PlaceHeld()
    {
        if (_held == null) return;
        var now = ForgeCore.Frame.UnscaledTime;
        if (now >= _nextHeld) { _nextHeld = now + HeldCheck; _held.Refresh(); }
        _held.Place(this, _source[_target.HoldsIn], _target.Bones[_target.HoldsIn]);
    }

    // A recording hears which body the model follows from its first applied frame, and that it follows none once it rests or the copy is
    // released (a replay copies the same body's pose onto the same model: ModelHandle.FollowsBodies).
    private void Report()
    {
        _target.Reported?.Unreport();
        _target.Reported = this;
        ForgeCore.Recording.Model(new ForgeCore.ShownModel(ForgeCore.ShownModelKind.Follows, 0, null, _body, _target.Root));
    }

    internal void Unreport()
    {
        if (_target.Reported != this) return;
        _target.Reported = null;
        if (ForgeCore.Recording.Watched) ForgeCore.Recording.Model(new ForgeCore.ShownModel(ForgeCore.ShownModelKind.Follows, 0, null, null, _target.Root));
    }

    /// <summary>Limb <paramref name="i"/> bent (in the body limb's bend plane) so its end joint sits where the body's is seen from the
    /// limb's upper joint, at the limb's proportions (<see cref="PoseReach"/>), moved toward <paramref name="grip"/> by <paramref name="weight"/>.
    /// Its bones are linked bones Apply has just found alive this frame.</summary>
    private void Reach(int i, NQuaternion turn, NVector3 grip, float weight)
    {
        var r = _reach[i];
        var bodyUpper = BodyConvert.Position(_sourceAt[r.Upper]);
        var target = BodyConvert.Position(_boneAt[r.Upper]) + NVector3.Transform(BodyConvert.Position(_sourceAt[r.End]) - bodyUpper, turn) * _limb[i];
        if (weight > 0f) target = NVector3.Lerp(target, grip, weight);
        LimbReach.Bend(_boneAt[r.Upper], _boneAt[r.Lower], _boneAt[r.End], target, NVector3.Transform(BodyConvert.Position(_sourceAt[r.Lower]) - bodyUpper, turn));
        ForgeCore.EngineCalls.SetRotation(_boneAt[r.End], _turned[r.End]);
    }

    // The held item moved with the model's hand: the socket keeps its place and turn against the hand as on the body. Where the game keeps
    // it is put back before the game's next frame (RestoreHeld), so the game's own aim and hand IK never see the move.
    private void Carry(Vector3 hand, Vector3 bodyHand, Quaternion turn)
    {
        // The socket's own native calls (EngineCalls, by the pointer read once): no wrapper and no managed call per read or write. Apply has just
        // found the socket alive this frame.
        var socket = _socketAt;
        // Applied twice in one frame (one more solver solved): from where the game keeps it again, never from last time's move.
        if (_moved) ForgeCore.EngineCalls.SetLocal(socket, _socketPosition, _socketRotation);
        else ForgeCore.EngineCalls.Local(socket, out _socketPosition, out _socketRotation);
        var at = ForgeCore.EngineCalls.Position(socket);
        var rotation = ForgeCore.EngineCalls.Rotation(socket);
        ForgeCore.EngineCalls.SetPosition(socket, hand + turn * (at - bodyHand));
        ForgeCore.EngineCalls.SetRotation(socket, turn * rotation);
        if (!_moved && !_slotsMoved) Carried.Add(this);
        _moved = true;
    }

    // The put-away items moved with the model: each slot keeps its place and turn against the bone it hangs under as on the body, that
    // offset scaled to the model's size (the item keeps its own), and goes back with the hand socket (RestoreHeld).
    private void CarrySlots(NQuaternion turn)
    {
        // Applied twice in one frame: from where the game keeps them again; the slots are re-read only before a frame's first carry.
        if (_slotsMoved) PutSlotsBack();
        else
        {
            if (_agent != null && ForgeCore.Frame.UnscaledTime >= _nextSlots) ReadSlots();
            if (_slotAt.Length == 0) return;
            for (var i = 0; i < _slotAt.Length; i++)
                if (_slotLink[i] >= 0 && !ForgeCore.NativeObjects.GoneAt(_slotAt[i])) ForgeCore.EngineCalls.Local(_slotAt[i], out _slotPosition[i], out _slotRotation[i]);
        }
        var scale = Scale;
        for (var i = 0; i < _slotAt.Length; i++)
        {
            var link = _slotLink[i];
            var at = _slotAt[i];
            if (link < 0 || ForgeCore.NativeObjects.GoneAt(at)) continue;
            var offset = NVector3.Transform(BodyConvert.Position(at) - BodyConvert.Position(_sourceAt[link]), turn) * scale;
            ForgeCore.EngineCalls.SetPosition(at, BodyConvert.U(BodyConvert.Position(_boneAt[link]) + offset));
            ForgeCore.EngineCalls.SetRotation(at, BodyConvert.U(turn * BodyConvert.N(ForgeCore.EngineCalls.Rotation(at))));
        }
        if (!_moved && !_slotsMoved) Carried.Add(this);
        _slotsMoved = true;
    }

    private void PutSlotsBack()
    {
        for (var i = 0; i < _slotAt.Length; i++)
            if (_slotLink[i] >= 0 && !ForgeCore.NativeObjects.GoneAt(_slotAt[i])) ForgeCore.EngineCalls.SetLocal(_slotAt[i], _slotPosition[i], _slotRotation[i]);
    }

    private const float SlotCheck = 1f;

    // The slots the player's backpack items hang in now (each item's parent, the hand socket left out: that one is carried with the hand),
    // read from the player's backpack whatever inventory placed them; anchors are found again only when the slots changed.
    private void ReadSlots()
    {
        _nextSlots = ForgeCore.Frame.UnscaledTime + SlotCheck;
        _read.Clear();
        _readAt.Clear();
        if (ForgeCore.NativeObjects.Gone(_agent)) _agent = null;
        else if (_agent!.Owner is { } owner && Player.PlayerBackpackManager.TryGetBackpack(owner, out var backpack) && backpack != null)
            foreach (var kind in Kinds)
            {
                if (!backpack.TryGetBackpackItem(kind, out var item) || item?.Instance is not { } instance || instance.transform.parent is not { } slot) continue;
                if (slot.Pointer == _socketAt || _readAt.Contains(slot.Pointer)) continue;
                // Local first-person gear deliberately stays on the first-person body, outside this third-person copy.
                if (_agent.FPItemHolder is { WasCollected: false } holder && holder != null &&
                    (slot.Pointer == holder.transform.Pointer || slot.IsChildOf(holder.transform))) continue;
                _read.Add(slot);
                _readAt.Add(slot.Pointer);
            }
        var same = _readAt.Count == _slotAt.Length;
        for (var i = 0; same && i < _readAt.Count; i++) same = _readAt[i] == _slotAt[i];
        if (same) return;
        var count = _readAt.Count;
        _slotAt = _readAt.ToArray();
        _slotLink = new int[count];
        _slotPosition = new Vector3[count];
        _slotRotation = new Quaternion[count];
        var loose = "";
        for (var i = 0; i < count; i++)
        {
            // -2: not on this body. Off the agent (an item the game keeps elsewhere, the local player's first-person ones) it is not this
            // copy's to carry; on the agent but outside its animated body it is said once with the rest.
            var link = Anchor(_read[i]);
            _slotLink[i] = link < 0 ? -1 : link;
            if (link == -1 || link == -2 && _agent != null && _read[i].IsChildOf(_agent.transform)) loose += (loose.Length > 0 ? ", " : "") + _read[i].name;
        }
        if (loose.Length > 0)
            Plugin.Logger.ErrorOnce("visual-pose-copy-slot-not-carried", "ForgeVisual pose copy " + _label + ": the put-away item slots " + loose + " hang on the player under no bone the copy follows, so what is put away there stays where the body carries it.");
    }

    // The link whose body bone the slot hangs under, nearest first; -1 on the body under none, -2 not on the body.
    private int Anchor(Transform slot)
    {
        for (var at = slot.parent; at != null; at = at.parent)
        {
            if (at.Pointer == _bodyAt) return -1;
            foreach (var i in _active)
                if (_sourceAt[i] == at.Pointer) return i;
        }
        return -2;
    }

    private static readonly List<PoseCopy> Carried = new();

    // Before the game's frame: every carried socket back where the game keeps it, the last carried first (two copies of one body: the
    // first one's capture is where the game keeps it).
    internal static void RestoreHeld()
    {
        for (var i = Carried.Count - 1; i >= 0; i--) Carried[i].PutBack();
        Carried.Clear();
    }

    private void PutBack()
    {
        if (_slotsMoved) { _slotsMoved = false; PutSlotsBack(); }
        if (!_moved) return;
        _moved = false;
        if (ForgeCore.NativeObjects.GoneAt(_socketAt)) return;
        ForgeCore.EngineCalls.SetLocal(_socketAt, _socketPosition, _socketRotation);
    }

    private static readonly List<PoseCopy> Following = new();
    private bool _following;

    // The body's own FinalIK solvers (a player's, driven by the game's PlayerSyncIK), which pose the body after its animation in their own
    // late update, in an order against this library's late update that nothing fixes. A following copy of such a body is applied once every
    // one of them that solves this frame has solved (each solver's OnPostUpdate), so the model takes the solved pose (hands on the grip,
    // spine along the aim) the same way on a real player and on any other body; with none solving it is applied in this library's late update.
    private IK[] _solvers = Array.Empty<IK>();
    private IKSolver.UpdateDelegate? _solved;
    private int _frame = -1, _expected, _done;

    /// <summary>From now on the library applies the copy every frame itself, after the game animated the body, after the joint clips
    /// played on it (<see cref="JointPlayer"/>) and after the body's own IK solved, until <see cref="Release"/>, the body or the model is
    /// gone, or the level ends. For a caller with nothing of its own to do between (a skin on an enemy, a character on a player); a caller
    /// that poses more after the copy calls <see cref="Apply"/> itself.</summary>
    public void Follow()
    {
        if (_following) return;
        _following = true;
        Following.Add(this);
        if (_animator == null) return;
        _solvers = BodySolvers(_animator);
        if (_solvers.Length == 0) return;
        _solved = (IKSolver.UpdateDelegate)(Action)Solved;
        foreach (var ik in _solvers)
        {
            var solver = ik.GetIKSolver();
            var after = solver.OnPostUpdate;
            solver.OnPostUpdate = after == null ? _solved : Il2CppSystem.Delegate.Combine(after, _solved).Cast<IKSolver.UpdateDelegate>();
        }
    }

    // The FinalIK solvers that pose this body: under the model's object (the animator's parent), the player agent it belongs to and that
    // agent's PlayerSyncIK, whose solver root is this body or holds it.
    private static IK[] BodySolvers(Animator animator)
    {
        var body = animator.transform;
        var found = new List<IK>();
        var seen = new HashSet<IntPtr>();
        var agent = animator.GetComponentInParent<Player.PlayerAgent>();
        foreach (var root in new Component?[] { body.parent != null ? body.parent : body, agent, agent != null ? agent.SyncIK : null })
        {
            if (root == null || root.WasCollected) continue;
            foreach (var ik in root.GetComponentsInChildren<IK>(true))
                if (ik != null && seen.Add(ik.Pointer) && ik.GetIKSolver()?.GetRoot() is { } at && (at == body || at.IsChildOf(body) || body.IsChildOf(at)))
                    found.Add(ik);
        }
        return found.ToArray();
    }

    // How many of the body's solvers solve this frame: those whose late update runs and that are set up. A solver the game destroyed
    // (its wrapper stays) solves no more and leaves the list: the copy goes on with the rest, and in this library's late update with
    // none, where a body that is gone too stops it.
    private void Begin(int frame)
    {
        _frame = frame; _done = 0; _expected = 0;
        var gone = false;
        foreach (var ik in _solvers)
            if (ForgeCore.NativeObjects.Gone(ik)) gone = true;
            else if (ik.isActiveAndEnabled && ik.GetIKSolver().initiated) _expected++;
        if (gone) _solvers = Array.FindAll(_solvers, ik => !ForgeCore.NativeObjects.Gone(ik));
    }

    // A solver of the body solved: once every one that solves this frame has, the copy is applied (again, should one more solve after).
    private void Solved()
    {
        var frame = ForgeCore.Frame.Count;
        if (frame != _frame) Begin(frame);
        if (++_done < _expected || !_following) return;
        var i = Following.IndexOf(this);
        if (i >= 0) ApplyFollowing(i);
    }

    /// <summary>LateUpdate, before the joint clips: each following copy onto an enemy's body runs while its model's renderer was drawn last
    /// frame (by any camera, its shadow too) or stands in the eye's view now (padded, so it is already posed as it comes on screen). Out of
    /// both the body's animator culls as the game set it (its own renderers are hidden, so it stops) and the copy is not applied. Back in, the
    /// animator always animates again and is evaluated at once, so the first frame on screen shows the body's pose of now, not the last one.</summary>
    internal static void WakeAll()
    {
        for (var i = 0; i < Following.Count; i++)
            if (Following[i]._bySight) Following[i].Wake();
    }

    private void Wake()
    {
        var skin = _target.Skin;
        // Gone: Apply stops the copy (the model's root is the renderer's).
        if (ForgeCore.NativeObjects.Gone(skin) || ForgeCore.NativeObjects.GoneAt(_animatorAt)) return;
        var shown = skin.isVisible || InView(skin);
        if (shown == _shown) return;
        _shown = shown;
        var animator = _animator!;
        if (!shown) { animator.cullingMode = _culling; return; }
        animator.cullingMode = AnimatorCullingMode.AlwaysAnimate;
        if (animator.isActiveAndEnabled) animator.Update(0f);
    }

    private static bool InView(Renderer skin)
    {
        if (!Scene.HasEye) return false;
        if (!ForgeCore.EngineCalls.Bounds(skin, out var c, out var e))
        {
            var bounds = skin.bounds; // the engine lacks the direct call: the wrapper's read
            c = bounds.center;
            e = bounds.extents;
        }
        Vector3 eye = Scene.Eye, forward = Scene.EyeForward;
        var radius = (float)Math.Sqrt(e.x * e.x + e.y * e.y + e.z * e.z);
        return !CullMath.Hidden(false, c.x - eye.x, c.y - eye.y, c.z - eye.z, radius, 0f, forward.x, forward.y, forward.z, Scene.TanCone);
    }

    /// <summary>Every following copy applied (LateUpdate, after the joint clips) unless its body's IK solves this frame (then applied when
    /// it has solved); a copy whose body or model is gone stops following.</summary>
    internal static void TickAll()
    {
        var frame = ForgeCore.Frame.Count;
        for (var i = Following.Count - 1; i >= 0; i--)
        {
            var copy = Following[i];
            if (copy._solvers.Length > 0)
            {
                if (copy._frame != frame) copy.Begin(frame);
                if (copy._expected > 0) continue;
            }
            ApplyFollowing(i);
        }
    }

    private static void ApplyFollowing(int i)
    {
        var copy = Following[i];
        try { if (copy.Apply()) return; }
        catch (Exception error) { Plugin.Logger.ErrorOnce("visual-pose-copy-failed", "ForgeVisual pose copy failed and stopped following: " + error); }
        copy.Unfollow();
        Following.RemoveAt(i);
    }

    internal static void StopAll()
    {
        foreach (var copy in Following) copy.Unfollow();
        Following.Clear();
        RestoreHeld();
    }

    // Stops following: the solvers' callback goes (a solver destroyed with its body has nothing to take back).
    private void Unfollow()
    {
        _following = false;
        if (_solved != null)
            foreach (var ik in _solvers)
                if (!ForgeCore.NativeObjects.Gone(ik) && ik.GetIKSolver() is { } solver && solver.OnPostUpdate is { } after)
                    solver.OnPostUpdate = Il2CppSystem.Delegate.Remove(after, _solved)?.Cast<IKSolver.UpdateDelegate>();
        _solvers = Array.Empty<IK>();
        _solved = null;
        // Not following, the copy is as bound: the body always animates and Apply copies.
        if (_shown) return;
        _shown = true;
        if (!ForgeCore.NativeObjects.GoneAt(_animatorAt)) _animator!.cullingMode = AnimatorCullingMode.AlwaysAnimate;
    }

    /// <summary>The copy stops following and the body's animator is back as it was (nothing to give back once the game has destroyed it, as a
    /// level unload does).</summary>
    public void Release()
    {
        if (_following) { Unfollow(); Following.Remove(this); }
        Unreport();
        PutBack();
        Carried.Remove(this);
        _held?.Destroy();
        _held = null;
        if (_animator != null && !_animator.WasCollected) _animator.cullingMode = _culling;
    }
}

/// <summary>A two-bone limb (upper arm, forearm, hand; thigh, shin, foot) turned so its end joint lands on a point, with the bone math of
/// <see cref="PoseSolver.Elbow"/>. Call it after the animator has posed the body (late update): the animator writes the bones again next frame.</summary>
public static class LimbReach
{
    /// <summary>Turns <paramref name="upper"/> and <paramref name="lower"/> so <paramref name="end"/> sits on <paramref name="target"/>
    /// (or as near as the bones reach), the middle joint bending toward <paramref name="bend"/>. The end joint's own rotation turns with its parents.</summary>
    public static void Bend(Transform upper, Transform lower, Transform end, Vector3 target, Vector3 bend)
    {
        if (ForgeCore.NativeObjects.Gone(upper) || ForgeCore.NativeObjects.Gone(lower) || ForgeCore.NativeObjects.Gone(end)) throw new ArgumentException("a limb bone is destroyed");
        if (!ForgeCore.EngineCalls.Prepare(out var why)) throw new InvalidOperationException("an engine call is missing (" + why + ")");
        Bend(upper.Pointer, lower.Pointer, end.Pointer, BodyConvert.N(target), BodyConvert.N(bend));
    }

    /// <summary><see cref="Bend(Transform, Transform, Transform, Vector3, Vector3)"/> on bones the caller holds and found alive, by pointer, in
    /// managed maths through the engine's own calls (the per-frame path of the pose copy).</summary>
    internal static void Bend(IntPtr upper, IntPtr lower, IntPtr end, NVector3 target, NVector3 bend)
    {
        NVector3 a = BodyConvert.Position(upper), b = BodyConvert.Position(lower), c = BodyConvert.Position(end);
        var elbow = PoseSolver.Elbow(a, target, NVector3.Distance(a, b), NVector3.Distance(b, c), bend, out var reached);
        var swing = BodyMath.FromTo(b - a, elbow - a);
        ForgeCore.EngineCalls.SetRotation(upper, BodyConvert.U(swing * BodyConvert.N(ForgeCore.EngineCalls.Rotation(upper))));
        // Turned about the upper joint at its own length, the middle joint is on the elbow and the end turned with it.
        c = a + NVector3.Transform(c - a, swing);
        ForgeCore.EngineCalls.SetRotation(lower, BodyConvert.U(BodyMath.FromTo(c - elbow, reached - elbow) * BodyConvert.N(ForgeCore.EngineCalls.Rotation(lower))));
    }
}
