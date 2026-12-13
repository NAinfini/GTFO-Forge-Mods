using ForgeCore;
using ForgeSkin.Format;
using TargetTransforms;
using UnityEngine;
using NQuaternion = System.Numerics.Quaternion;

namespace ForgeSkin.Plugin;

static partial class Inspect
{
    sealed class RollBone(Transform bone, InspectForearmTwist twist)
    {
        Quaternion _native, _written;
        bool _changed;

        public void Show(NQuaternion hand, float time, (float Pose, float Motion) blend)
        {
            if (bone.WasCollected || bone == null) return;
            _native = bone.localRotation;
            var local = Q(_native);
            var shown = twist.Sample(local, hand, time, Set.ForearmRadiansPerSecond, blend);
            if (shown == local) return;
            bone.localRotation = _written = U(shown);
            _changed = true;
        }

        public void Restore()
        {
            if (!_changed) return;
            _changed = false;
            if (!bone.WasCollected && bone != null && bone.localRotation == _written) bone.localRotation = _native;
        }
    }

    static RollBone[] RollBones(Transform fore, Transform hand)
    {
        if (hand.parent != fore) return [];
        var wrist = N(hand.localPosition);
        return fore.GetComponentsInChildren<TargetTransform>(true)
            .Where(t => t.isActiveAndEnabled && t.m_lookTransformA == hand && t.m_upTransformA == hand && t.m_upTransformB == fore)
            .Where(t => t.transform.parent == fore && t.transform.childCount == 0)
            .Select(t => new RollBone(t.transform, new(wrist, (int)t.m_upAxisA, (int)t.m_upAxisB, t.m_upBlend))).ToArray();
    }

    static int _rollFrame = -1;

    static void RenderForearms()
    {
        if (_posedFrame != Frame.Count || _rollFrame == Frame.Count) return;
        _rollFrame = Frame.Count;
        var time = Frame.GameTime - _began;
        var blend = InspectPlayback.ForearmBlend(_clip!, _time, _weight, Set.ForearmRadiansPerSecond / _pace);
        Show(_gripBend);
        Show(_offBend);

        void Show(Bend arm)
        {
            if (arm.Rolls.Length == 0 || arm.Hand is not { WasCollected: false } hand || hand == null) return;
            var turn = Q(hand.localRotation);
            foreach (var bone in arm.Rolls) bone.Show(turn, time, blend);
        }
    }

    static void RestoreRolls(Bend bend)
    {
        foreach (var bone in bend.Rolls) bone.Restore();
    }
}
