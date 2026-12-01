using System;
using System.Collections.Generic;
using UnityEngine;
using NVector3 = System.Numerics.Vector3;

namespace ForgeVisual;

/// <summary>A collider a bound chain is kept out of: a capsule on a bone from A to B in the bone's own space (a sphere when A is B), its
/// radius in metres.</summary>
public readonly struct ChainCapsule
{
    public ChainCapsule(Transform bone, Vector3 a, Vector3 b, float radius) { Bone = bone; A = a; B = b; Radius = radius; }
    public Transform Bone { get; }
    public Vector3 A { get; }
    public Vector3 B { get; }
    public float Radius { get; }
}

/// <summary>A chain physics (<see cref="ChainState"/>) bound to bone chains: hair, a ponytail, a skirt, a tail. Every frame, after the pose
/// copies, it steps and turns each bone so its child lands where the chain put it; a chain more than <see cref="Chains.CullDistance"/>
/// from the local eye is not stepped (its bones keep the animated pose) and starts again at rest when it comes back.</summary>
public sealed class ChainBinding
{
    // Held so the objects at _anchorAt and _bodyAt stay where they are (the wrapper keeps the object from being collected).
    private readonly Transform _anchor;
    private readonly Transform? _body;
    private readonly Renderer? _seenBy;
    private readonly Transform[] _bones; // every strand's bones, root first, in node order (the tips have none)
    private readonly int[] _child; // per bone, the node its child is
    private readonly Vector3[] _tip; // per bone, its child (the next bone, or the strand's tip) in its own space as bound
    private readonly Quaternion[] _rest; // local rotations as bound, given back on release
    private readonly ChainCapsule[] _capsules;
    private readonly ChainState _state;
    private readonly double[] _matrix = new double[16], _body3 = new double[3];
    // The native objects of the anchor, the body, the bones and the capsules' bones, read once: every frame reads and turns them through
    // the engine's own calls (EngineCalls), with their liveness read in place, and asks the runtime for none of them.
    private readonly IntPtr _anchorAt, _bodyAt;
    private readonly IntPtr[] _boneAt, _capsuleAt;
    private readonly float _cull; // the cull distance in world units: CullDistance metres of the chain (ChainSpec.Scale)
    private readonly int _layers; // the layer bit of seenBy, read once: the eye's distance counts only when the eye's camera draws it
    // For Describe: the spec's scale, the anchor's world turn when bound, what the last frame did (0 none yet, 1 stepped, 2 too far from
    // the eye, 3 not seen) and when it last stepped.
    private readonly double _scale;
    private readonly Quaternion _boundTurn;
    private readonly float _boundLean; // degrees the model's up stood off the world's vertical when bound
    private byte _last;
    private double _steppedAt = double.NaN;
    internal bool Bound = true;

    internal ChainBinding(Transform anchor, IReadOnlyList<Transform[]> strands, ChainSpec spec, IReadOnlyList<ChainCapsule>? capsules, bool linkSide, bool loop, Transform? body, Renderer? seenBy, Func<int, int, ChainLimit?>? limit)
    {
        if (!ForgeCore.EngineCalls.Prepare(out var why)) throw new InvalidOperationException("an engine call is missing (" + why + ")");
        _anchor = anchor;
        _body = body;
        _seenBy = seenBy;
        _anchorAt = anchor.Pointer;
        _bodyAt = body is null ? IntPtr.Zero : body.Pointer;
        var shape = new ChainShape();
        var bones = new List<Transform>();
        var children = new List<int>();
        var tips = new List<Vector3>();
        var side = new List<int[]>();
        var turn = anchor.rotation;
        _boundTurn = turn;
        _scale = spec.Scale;
        var turnBack = Quaternion.Inverse(turn);
        var origin = anchor.position;
        // The shape is the model's at rest, taken in the anchor's frame whatever the model's lean. What an upright chain keeps hanging is
        // the anchor's turn as it would be with the model standing (its own up, the renderer's object or else the body, on the world's
        // vertical): bound on a body not upright that moment (lying, seated, tipped over), a lean kept would hold the cloth at that slant
        // for good.
        var up = seenBy != null ? seenBy.transform.up : body != null ? body.up : Vector3.up;
        _boundLean = Vector3.Angle(up, Vector3.up);
        var standing = Quaternion.FromToRotation(up, Vector3.up) * turn;
        shape.Bound(standing.x, standing.y, standing.z, standing.w);
        for (int s = 0; s < strands.Count; s++)
        {
            var strand = strands[s];
            if (strand == null || strand.Length < 2) throw new ArgumentException("a strand needs at least two bones");
            var ids = new int[strand.Length + 1];
            var r = turnBack * (strand[0].position - origin);
            ids[0] = shape.AddRoot(r.x, r.y, r.z);
            for (int j = 1; j <= strand.Length; j++)
            {
                // The tip continues the last bone by its length.
                Vector3 from = strand[j - 1].position, to = j < strand.Length ? strand[j].position : from + (from - strand[j - 2].position);
                var d = turnBack * (to - from);
                // The bone's own limit, from its own space into the anchor's frame.
                var own = limit?.Invoke(s, j - 1);
                var into = turnBack * strand[j - 1].rotation;
                ids[j] = shape.Add(ids[j - 1], Math.Max(d.magnitude, 1e-4), d.x, d.y, d.z, limit: own?.Turned(into.x, into.y, into.z, into.w));
            }
            for (int j = 0; j < strand.Length; j++)
            {
                bones.Add(strand[j]);
                children.Add(ids[j + 1]);
                var p = strand[j].position;
                tips.Add(strand[j].InverseTransformPoint(j + 1 < strand.Length ? strand[j + 1].position : p + (p - strand[j - 1].position)));
            }
            side.Add(ids);
        }
        if (linkSide) shape.LinkSide(side, loop);
        _bones = bones.ToArray();
        _child = children.ToArray();
        _tip = tips.ToArray();
        _rest = new Quaternion[_bones.Length];
        for (int i = 0; i < _bones.Length; i++) _rest[i] = _bones[i].localRotation;
        _capsules = capsules == null ? Array.Empty<ChainCapsule>() : new List<ChainCapsule>(capsules).ToArray();
        _boneAt = new IntPtr[_bones.Length];
        for (int i = 0; i < _bones.Length; i++) _boneAt[i] = _bones[i].Pointer;
        _capsuleAt = new IntPtr[_capsules.Length];
        for (int c = 0; c < _capsules.Length; c++) _capsuleAt[c] = _capsules[c].Bone is { } bone ? bone.Pointer : IntPtr.Zero;
        _state = new ChainState(shape, spec) { Capsules = _capsules.Length };
        // The capsules are fitted to the bound shape here, in the pose it was bound in. Fitted at the first step, they met the shape in
        // whatever pose the body was copied into by then (legs apart, a step): a leg standing in the hanging skirt cut its capsule to
        // nothing and the skirt hung through it for good.
        if (_capsules.Length > 0)
        {
            SetCapsules();
            ReadAnchor();
            _state.Rest(_matrix);
        }
        _cull = (float)(Chains.CullDistance * spec.Scale);
        _layers = seenBy is null ? ~0 : 1 << seenBy.gameObject.layer;
    }

    /// <summary>One frame: false once the anchor or a bone is gone (the binding then stops). The vector maths is managed: the interop's
    /// operators and Transform helpers are calls into the game.</summary>
    internal bool Step(double time, Vector3 eye, int eyeLayers)
    {
        if (ForgeCore.NativeObjects.GoneAt(_anchorAt)) return false;
        var m = ForgeCore.EngineCalls.LocalToWorld(_anchorAt);
        // Not stepped far from the eye or unseen: it comes back at rest (the gap). The eye's distance says nothing of a model its camera
        // does not draw (a lobby figure, drawn by the menu's camera in the menu's units): that one goes by being seen alone.
        float ex = m.m03 - eye.x, ey = m.m13 - eye.y, ez = m.m23 - eye.z;
        if ((eyeLayers & _layers) != 0 && ex * ex + ey * ey + ez * ez > _cull * _cull) { _last = 2; return true; }
        if (_seenBy is not null && !ForgeCore.NativeObjects.Gone(_seenBy) && !_seenBy.isVisible) { _last = 3; return true; }
        _last = 1;
        _steppedAt = time;
        ReadAnchor(m);
        if (!ForgeCore.NativeObjects.GoneAt(_bodyAt))
        {
            var b = ForgeCore.EngineCalls.Position(_bodyAt);
            _body3[0] = b.x; _body3[1] = b.y; _body3[2] = b.z;
        }
        else { _body3[0] = m.m03; _body3[1] = m.m13; _body3[2] = m.m23; }
        SetCapsules();
        _state.Update(time, _matrix, _body3);
        // Top down: each bone turned by the shortest turn that takes where its child is now onto where the chain put it.
        var p = _state.Nodes;
        for (int i = 0; i < _bones.Length; i++)
        {
            var bone = _boneAt[i];
            if (ForgeCore.NativeObjects.GoneAt(bone)) return false;
            int k = _child[i] * 3;
            var bm = ForgeCore.EngineCalls.LocalToWorld(bone);
            var from = new NVector3(bm.m03, bm.m13, bm.m23);
            var now = BodyConvert.N(ForgeCore.EngineCalls.Point(bm, _tip[i]));
            var want = new NVector3((float)p[k], (float)p[k + 1], (float)p[k + 2]);
            var turned = BodyMath.FromTo(now - from, want - from) * BodyConvert.N(ForgeCore.EngineCalls.Rotation(bone));
            ForgeCore.EngineCalls.SetRotation(bone, BodyConvert.U(turned));
        }
        return true;
    }

    private void ReadAnchor() => ReadAnchor(ForgeCore.EngineCalls.LocalToWorld(_anchorAt));

    private void ReadAnchor(Matrix4x4 m)
    {
        _matrix[0] = m.m00; _matrix[1] = m.m10; _matrix[2] = m.m20; _matrix[3] = m.m30;
        _matrix[4] = m.m01; _matrix[5] = m.m11; _matrix[6] = m.m21; _matrix[7] = m.m31;
        _matrix[8] = m.m02; _matrix[9] = m.m12; _matrix[10] = m.m22; _matrix[11] = m.m32;
        _matrix[12] = m.m03; _matrix[13] = m.m13; _matrix[14] = m.m23; _matrix[15] = m.m33;
    }

    // Each capsule where its bone is now (one whose bone is gone is put far below, radius 0).
    private void SetCapsules()
    {
        for (int c = 0; c < _capsules.Length; c++)
        {
            var cap = _capsules[c];
            if (ForgeCore.NativeObjects.GoneAt(_capsuleAt[c])) { _state.SetCapsule(c, 0, -1e6, 0, 0, -1e6, 0, 0); continue; }
            var cm = ForgeCore.EngineCalls.LocalToWorld(_capsuleAt[c]);
            Vector3 pa = ForgeCore.EngineCalls.Point(cm, cap.A), pb = ForgeCore.EngineCalls.Point(cm, cap.B);
            _state.SetCapsule(c, pa.x, pa.y, pa.z, pb.x, pb.y, pb.z, cap.Radius);
        }
    }

    /// <summary>One line for a diagnostic dump, read on demand (it allocates; never per frame): the chain's scale; the anchor's world turn
    /// when bound and its turn since then split into the part about the world's vertical and the rest (an upright chain's bound shape
    /// follows only the first); what the last frame did; asleep; how far its farthest node is from the bound shape carried by the anchor
    /// now; its capsules' radii after their fit.</summary>
    public string Describe()
    {
        if (!Bound) return "released";
        var e = _boundTurn.eulerAngles;
        var turn = ForgeCore.NativeObjects.GoneAt(_anchorAt) ? _boundTurn : _anchor.rotation;
        var since = turn * Quaternion.Inverse(_boundTurn);
        // The part about the world's vertical (twist about Y) and the angle of what is left.
        var twist = new Quaternion(0, since.y, 0, since.w);
        float tl = Mathf.Sqrt(twist.y * twist.y + twist.w * twist.w);
        twist = tl < 1e-6f ? Quaternion.identity : new Quaternion(0, twist.y / tl, 0, twist.w / tl);
        float swing = Quaternion.Angle(twist, since), yaw = Quaternion.Angle(Quaternion.identity, twist);
        string last = !Chains.Enabled ? "not stepped: chain physics switched off (held in the bound shape)" : _last switch { 1 => $"stepped {Scene.Now - _steppedAt:0.00} s ago", 2 => "not stepped: too far from the eye", 3 => "not stepped: not seen", _ => "not stepped yet" };
        int zero = 0;
        double least = double.MaxValue, most = 0;
        for (int c = 0; c < _capsules.Length; c++)
        {
            var (radius, _) = _state.CapsuleState(c);
            if (radius <= 0) zero++;
            least = Math.Min(least, radius);
            most = Math.Max(most, radius);
        }
        string capsules = _capsules.Length == 0 ? "no capsules" : $"{_capsules.Length} capsules, {zero} cut to nothing, radii {least:0.000}..{most:0.000} m";
        return $"scale {_scale:0.###}; anchor bound at ({e.x:0},{e.y:0},{e.z:0}) deg with the model {_boundLean:0} deg off upright (taken out), turned since by {yaw:0} deg about the vertical and {swing:0} deg otherwise; {last}; "
            + $"{(_state.Asleep ? "asleep" : "awake")}; farthest node {_state.Strayed() * 100:0.0} cm from its bound shape; {capsules}";
    }

    /// <summary>Stops stepping and gives the bones back their bound local rotations (nothing to give back once the game destroyed them).</summary>
    public void Release()
    {
        if (!Bound) return;
        Bound = false;
        Chains.Forget(this);
        Hold();
    }

    // The bones at their bound local rotations: the chain then hangs in the model's own shape and goes wherever its parents go.
    internal void Hold()
    {
        for (int i = 0; i < _bones.Length; i++)
            if (!ForgeCore.NativeObjects.Gone(_bones[i])) _bones[i].localRotation = _rest[i];
    }

    // Stepping again: the next step starts at rest from where the anchor is then (ChainState.Update rests after a gap).
    internal void Restart() => _state.Restart();
}

/// <summary>Binds <see cref="ChainState"/> to bone chains and steps every binding once a frame after the pose copies (VisualFrame.LateUpdate).</summary>
public static class Chains
{
    /// <summary>Metres from the local eye beyond which a bound chain is not stepped.</summary>
    public const float CullDistance = 25f;

    private static readonly List<ChainBinding> Live = new();
    private static bool _enabled = true;

    /// <summary>The switch for every bound chain on this machine (a display preference, never sent; on by default). Off: no chain is
    /// stepped, and each one's bones are put back at their bound local rotations, so it hangs in the model's own shape and goes wherever its
    /// parent bones go; a chain bound while off hangs so too. On again: each starts at rest from where it is that moment.</summary>
    public static bool Enabled
    {
        get => _enabled;
        set
        {
            if (value == _enabled) return;
            _enabled = value;
            foreach (var binding in Live)
                if (value) binding.Restart();
                else binding.Hold();
        }
    }

    /// <summary>Binds strands of bones (each from its root bone down, at least two) to one chain set hanging from `anchor` (the head, the
    /// hips), shaped as the bones are now, each capsule fitted to that shape where its bone is now (bind before the bones are posed).
    /// `linkSide` links neighbouring strands node to node (a skirt), `loop` also the last to the first.
    /// `body` is what the chain rides along with (the character's root; the anchor when null); while `seenBy` (the model's renderer) is
    /// not visible this frame the chain is not stepped. `limit` (strand, bone) is that bone's own limit on its piece, its centre and axis
    /// in the bone's own space (ChainLimit; a cone of 0 keeps its bound bend, null the spec's); none: every bone the spec's.</summary>
    public static ChainBinding Bind(Transform anchor, IReadOnlyList<Transform[]> strands, ChainSpec spec, IReadOnlyList<ChainCapsule>? capsules = null,
        bool linkSide = false, bool loop = false, Transform? body = null, Renderer? seenBy = null, Func<int, int, ChainLimit?>? limit = null)
    {
        var binding = new ChainBinding(anchor, strands, spec, capsules, linkSide, loop, body, seenBy, limit);
        Live.Add(binding);
        return binding;
    }

    internal static void Forget(ChainBinding binding) => Live.Remove(binding);

    internal static void TickAll()
    {
        if (Live.Count == 0 || !_enabled) return;
        double time = Scene.Now;
        var eye = Scene.Eye;
        var camera = Scene.EyeCamera;
        int eyeLayers = camera is null ? 0 : camera.cullingMask;
        for (int i = Live.Count - 1; i >= 0; i--)
        {
            var binding = Live[i];
            try { if (binding.Step(time, eye, eyeLayers)) continue; }
            catch (Exception error) { Plugin.Logger.ErrorOnce("visual-chain-failed", "ForgeVisual chain physics failed and stopped: " + error); }
            binding.Bound = false;
            Live.RemoveAt(i);
        }
    }
}
