using ForgeCore;
using ForgeSkin.Format;
using ForgeVisual;
using Player;
using UnityEngine;

namespace ForgeSkin.Plugin;

// A skin's finger turns (HandShapes.LeftFingers / RightFingers) on the hands that hold its gun. The game poses the fingers; after it
// has, each finger joint is turned on from that pose by the skin's turn for it. A joint the game wrote this frame is turned from what
// it wrote; one it left alone (a body whose animation does not move the fingers) is turned from the pose it had before the first
// turn, so nothing builds up either way.
//  - First person (the local player's arms): after the first-person holder has placed itself (GameHooks.FirstPersonHolderLateUpdate).
//    While the gun reloads the turns fade out (the game moves the hands onto the magazine then) and fade back in after it. A weapon
//    inspect's hand shape (InspectFingers) is posed right after, in the same hook, so it lies over these turns while it plays.
//  - Third person (what others see, and the local player's own body): the same turns on the body of whoever holds the gun, in
//    ForgeCore's late update, while the gun is in that body's hand. Every machine works it out from the skin; nothing is sent.
static class FingerPose
{
    const float FadePerSecond = 6f;

    // One body's finger joints, driven over the game's pose by ForgeCore (ArmDrive: a joint the game wrote is turned from what it
    // wrote, one it left alone from the pose before the first turn, and a joint no longer turned is put back once).
    sealed class Fingers
    {
        IntPtr _animator;
        ArmDrive? _left, _right;
        public Transform? RightHand;
        public bool Turned => (_left?.Driven ?? false) || (_right?.Driven ?? false);

        public bool On(Animator? animator)
        {
            if (animator == null) return false;
            if (animator.Pointer == _animator) return true; // a body taken earlier was human
            if (!animator.isHuman) return false;
            _animator = animator.Pointer;
            (_left, _right) = (ArmDrive.Bind(animator, false, out _), ArmDrive.Bind(animator, true, out var why));
            RightHand = animator.GetBoneTransform(HumanBodyBones.RightHand);
            if (_left == null || _right == null) ForgeSkinPlugin.Note($"skin finger turns: {animator.name} lacks an arm ({why ?? "its left arm"}); that hand keeps its shape");
            return true;
        }

        public void Turn(Quaternion[]? left, Quaternion[]? right, float weight)
        {
            One(_left, left, weight);
            One(_right, right, weight);
        }

        static void One(ArmDrive? arm, Quaternion[]? turns, float weight)
        {
            if (arm == null) return;
            if (turns == null || weight <= 0f) { if (!arm.Driven) return; arm.Clear(); }
            else for (var i = 0; i < HandShapes.Joints; i++) arm.Set(ArmJoint.Finger(i / 3, i % 3), turns[i], default, weight);
            arm.Apply();
        }
    }
    sealed class Worn
    {
        public Quaternion[]? Left, Right;
        public ItemEquippable? Third; // the third-person item, null for the first-person one
        public Transform? ThirdTransform; // its transform, read once when the turns are set
        public string Label = "";
        public readonly Fingers Body = new();
        public bool Said;
    }

    static readonly Dictionary<IntPtr, Worn> Skins = new();
    static readonly Fingers Arms = new();
    static bool _hooked;
    static IntPtr _item;
    static float _weight;

    /// <summary>The finger turns of the skin on <paramref name="item"/>; rows that are not 15 x 3 numbers are refused and said once.</summary>
    public static void Set(ItemEquippable item, HandShapes hands, string label)
    {
        var worn = new Worn { Left = Read(hands.LeftFingers, label, "left"), Right = Read(hands.RightFingers, label, "right"), Third = item.m_isFirstPerson ? null : item, Label = label };
        if (worn.Left == null && worn.Right == null) { Clear(item.Pointer); return; }
        if (worn.Third != null) worn.ThirdTransform = item.transform;
        Skins[item.Pointer] = worn;
        Hook();
    }

    // The first-person and third-person passes, once, when a skin first turns fingers.
    public static void Hook()
    {
        if (_hooked) return;
        _hooked = true;
        GameHooks.FirstPersonHolderLateUpdate.After(static (holder, _) => FirstPerson(holder));
        Frame.OnLateUpdate(ForgeSkinPlugin.Guid, ThirdPerson);
    }

    public static void Clear(IntPtr item)
    {
        if (Skins.Remove(item, out var worn) && worn.Third != null) worn.Body.Turn(null, null, 0f);
    }

    static Quaternion[]? Read(float[][]? rows, string label, string side)
    {
        if (rows == null) return null;
        if (rows.Length != HandShapes.Joints || rows.Any(r => r == null || r.Length != 3))
        {
            ForgeSkinPlugin.Fail("skin-hand-fingers-skipped", $"{label}: the {side} hand's finger turns are not {HandShapes.Joints} rows of three numbers; the hand keeps its shape");
            return null;
        }
        return rows.All(r => r[0] == 0f && r[1] == 0f && r[2] == 0f) ? null : rows.Select(r => Quaternion.Euler(r[0], r[1], r[2])).ToArray();
    }

    static void FirstPerson(FirstPersonItemHolder holder)
    {
        if (Skins.Count == 0) return;
        var arms = holder.FPSArms;
        if (!Arms.On(arms != null ? arms.m_anim : null)) return;
        var item = holder.WieldedItem;
        if (item == null || !Skins.TryGetValue(item.Pointer, out var worn)) { _item = IntPtr.Zero; Arms.Turn(null, null, 0f); return; }
        var want = item.IsReloading ? 0f : 1f;
        if (item.Pointer != _item) { _item = item.Pointer; _weight = want; }
        _weight = Mathf.MoveTowards(_weight, want, Frame.DeltaTime * FadePerSecond);
        Arms.Turn(worn.Left, worn.Right, _weight);
    }

    static void ThirdPerson()
    {
        foreach (var worn in Skins.Values)
        {
            var item = worn.Third;
            if (item == null || item.WasCollected) continue;
            var owner = item.Owner;
            if (owner == null || !worn.Body.On(owner.AnimatorBody)) continue;
            // In the hand: the game hangs the gun a body holds under that body's right hand.
            var held = worn.Body.RightHand != null && worn.ThirdTransform != null && worn.ThirdTransform.IsChildOf(worn.Body.RightHand);
            if (!held && !worn.Body.Turned) continue; // put away and its turns already put back: nothing to do
            worn.Body.Turn(worn.Left, worn.Right, held ? 1f : 0f);
            if (!held || worn.Said) continue;
            worn.Said = true;
            ForgeSkinPlugin.Info($"{worn.Label}: finger turns on the body that holds it");
        }
    }
}
