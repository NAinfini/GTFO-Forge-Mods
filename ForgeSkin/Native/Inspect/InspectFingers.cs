using ForgeCore;
using ForgeSkin.Format;
using ForgeVisual;
using UnityEngine;

namespace ForgeSkin.Plugin;

// A motion's finger shapes on the first-person arms (InspectClip.Fingers: each hand's 15 joints at a time, and how much of them
// shows over the game's own grip). Each hand uses one clip on the game's arms, with independent weights per finger.
// The track follows inspect time and weight, so where a key leaves the fingers to the
// game, and as the motion is put back, the game's own grip shows. Apply in the holder's late step after the
// skin's base grip, before render preparation. Teammates and replays see the wrist.
static class InspectFingers
{
    static JointPlayer? _arms;
    internal static JointPlayer? Arms => _arms;   // (Inspect.DevMask reads its finger bases)
    internal static Animator? Body { get; private set; }
    static IntPtr _animator;
    static JointTrack _off, _grip;
    static string? _motion;
    static int _posedFrame = -1, _appliedFrame = -1;
    static bool _requestedOff, _requestedGrip, _notedApplied;
    internal static bool Applied(bool right) => _appliedFrame == Frame.Count && (right ? _grip.Playing : _off.Playing);

    // A motion starts on these arms: its hands' clips start, at no weight until Pose.
    public static void Start(InspectClip clip, Animator? animator)
    {
        Stop();
        (_requestedOff, _requestedGrip) = (clip.Shapes(false), clip.Shapes(true));
        _motion = clip.Id;
        try
        {
            if (animator == null || animator.WasCollected)
            {
                if (_requestedOff || _requestedGrip) Refuse("first-person arms have no animator");
                return;
            }
            if (animator.Pointer != _animator || _arms == null)
            {
                _animator = animator.Pointer;
                Body = animator;
                _arms = Models.BindArms(animator, "first-person arms", out var refusal);
                if (_arms != null) _arms.Manual = true;
                else if (_requestedOff || _requestedGrip) { Refuse(refusal ?? "arm binding failed"); return; }
            }
            if (!_requestedOff && !_requestedGrip) return;
            if (_requestedOff) _off = Play(clip, false);
            if (_requestedGrip) _grip = Play(clip, true);
            ForgeSkinPlugin.Note($"inspect fingers {clip.Id}: armed grip={_grip.Playing} off={_off.Playing}");
        }
        catch (Exception e) { Refuse(e.Message); }
    }

    static JointTrack Play(InspectClip clip, bool right)
    {
        var first = ClipRig.BodyCount + (right ? 15 : 0);
        for (var j = first; j < first + 15; j++)
            if (_arms!.Bone(j) is not { WasCollected: false })
                throw new InvalidOperationException("finger joint is missing: " + ClipRig.Names[j]);
        var mask = new JointMask().Add(right ? BodyPart.RightFingers : BodyPart.LeftFingers, 1f);
        // Hold and interruption use inspect's clock. Keep the track until inspect clears it.
        return _arms!.Play(InspectPlayback.FingerClip(clip, right), new JointPlayback(Time.time, loop: true, mask: mask, weight: 0f));
    }

    public static void Pose(InspectClip clip, float time, float weight)
    {
        if (_motion == null || (!_requestedOff && !_requestedGrip)) return;
        if ((_requestedOff && !_off.Playing) || (_requestedGrip && !_grip.Playing))
        {
            Refuse("the joint player stopped an inspect track");
            return;
        }
        if (_requestedOff) PoseHand(_off, clip, false, time, weight);
        if (_requestedGrip) PoseHand(_grip, clip, true, time, weight);
        _posedFrame = Frame.Count;
    }

    static void PoseHand(JointTrack track, InspectClip clip, bool right, float time, float weight)
    {
        Span<float> shape = stackalloc float[InspectClip.FingerValues], shares = stackalloc float[5];
        Span<float> weights = stackalloc float[ClipRig.Count];
        weights.Clear();
        clip.Fingers(right, time, shape, shares);
        var first = ClipRig.BodyCount + (right ? 15 : 0);
        for (var finger = 0; finger < shares.Length; finger++) weights.Slice(first + finger * 3, 3).Fill(shares[finger]);
        track.Seek(time);
        track.Weigh(weight);
        track.WeighJoints(weights);
    }

    // The first-person holder and the skin's base grip have both run.
    public static void PoseArms()
    {
        if (_posedFrame != Frame.Count || _appliedFrame == Frame.Count) return;
        try
        {
            if (_arms?.Root is not { WasCollected: false }) { Refuse("first-person arm rig disappeared"); return; }
            _arms.Pose();
            _appliedFrame = Frame.Count;
            if (_notedApplied) return;
            _notedApplied = true;
            ForgeSkinPlugin.Note($"inspect fingers {_motion}: applied grip={Applied(true)} off={Applied(false)}");
        }
        catch (Exception e) { Refuse(e.Message); }
    }

    static void Refuse(string reason)
    {
        var motion = _motion;
        Stop();
        if (motion != null) ForgeSkinPlugin.Note($"inspect fingers {motion}: unavailable ({reason}); the fingers keep the game's grip");
    }

    public static void Stop()
    {
        _off.Stop();
        _grip.Stop();
        Forget(arms: false);
    }

    // The level ended or a checkpoint reloaded: the arms are rebuilt and ForgeCore stopped their clips.
    public static void Forget(bool arms = true)
    {
        _off = _grip = default;
        _motion = null;
        _posedFrame = _appliedFrame = -1;
        _requestedOff = _requestedGrip = _notedApplied = false;
        if (arms) (_arms, _animator, Body) = (null, IntPtr.Zero, null);
    }

}
