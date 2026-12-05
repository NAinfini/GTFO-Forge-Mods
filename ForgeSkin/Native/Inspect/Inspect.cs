using BepInEx;
using ForgeCore;
using ForgeSkin.Format;
using ForgeUI;
using ForgeVisual;
using Gear;
using Player;
using UnityEngine;
using NQuaternion = System.Numerics.Quaternion;
using NVector3 = System.Numerics.Vector3;

namespace ForgeSkin.Plugin;

// Weapon inspect (PLAN §4.14). The inspect key plays one of the held item's motions in the local player's first-person hands
// (Core/InspectClip: one file per motion, Core/inspect/<id>.json, and the table of which gun is of which kind,
// Core/inspect-table.json, all embedded here). A gun or melee weapon plays one of the motions that name it or its kind, at random,
// never the one it played last; one the table does not name plays nothing, said once. Anything else in the hands (a tool, a pack)
// is of kind "item". A motion whose parts this gun lacks or does not show (InspectParts: a skin hid the node, a mounted model
// replaced the gun) is left out for this gun, said once; there is no other motion in its place.
// Nothing is solved, fitted or corrected here: a motion's keys say where the gun, both wrists, every finger joint and every part
// are, and playing is reading between them (InspectClip.GunAt, Pose, Fingers). Each frame, before the first-person holder's
// LateUpdate puts the arms' IK targets on the grips (GameHooks.FirstPersonHolderLateUpdate), the gun is put where the motion has
// it, from the hold the holder's Update gave it this frame; after the holder, both hands' IK targets and elbow goals are put where
// the motion has them (the game's own IK reaches them), and the gun's parts where it has them. A hand the motion has no track for
// stays where the game holds it on the gun. The holder writes the gun's pose and the targets again every frame, so nothing builds
// up. While a motion plays the item camera is widened to the view the motion was traced in. Every player's motion goes to the
// others as a per-player state on ForgeSkin's Net channel (the motion's number); each body plays that motion's named clip
// "ForgeSkin/inspect/<id>" on its right hand (third person shows the wrist turning; its off hand stays on the gun), which
// ForgeCore's joint player reports to Recording, so a replay shows it. No input is held back; what the player does (fire, aim,
// reload, melee, use, sprint, a hit, a menu) puts the gun back within FadeOut. Inspect never plays the game's reload and never
// touches ammunition. Nothing here reads a skin; no gun is a branch here.
static partial class Inspect
{
    const string ClipPrefix = ForgeSkinPlugin.Guid + "/inspect/";
    const float HandYaw = 0.5f;                      // the share of the motion's turn the third-person wrist bends
    const float BodyFadeIn = 0.2f, BodyFadeOut = 0.3f;

    struct State { public uint Motion; }

    // A player's body playing a motion: its joints, the clip's track and (a teammate's) the motion's sounds on their gun, the next one due.
    sealed class Body { public float Pace = 1f; public IntPtr Agent; public JointPlayer? Joints; public JointTrack Track; public InspectSounds.Sound[] Sounds = []; public int Next; public float Start; public GameObject? Gun; }

    static KeyAction? _key;
    static PlayerStateSlot<State>? _slot;
    static readonly InspectSet Set = new();
    static readonly Dictionary<(uint, float), JointClip> Clips = new();   // third-person clips by motion number and pace
    static readonly Dictionary<string, string> Owners = new();   // a pack's motion id: the pack file it came from
    static float _pace = 1f;   // the playing motion's pace (InspectSet.Pace of the gun's kind)
    static readonly Dictionary<uint, uint> Last = new();     // per gun: the number of the motion it played last
    static readonly System.Random Chance = new();
    static InspectParts? _parts;                              // the parts the playing motion moves
    static readonly HashSet<uint> Told = new();               // what was already said in the log
    static readonly JointMask Hand = new JointMask().Add(BodyPart.RightHand);
    static readonly Dictionary<ulong, Body> Bodies = new();

    // The motion playing on this machine's first-person gun (null: none), what it needs of that gun and this frame's poses.
    static InspectClip? _clip;
    static InspectBind _bind = new();
    static readonly InspectFrame _frame = new();
    static Transform? _item, _view, _offTarget, _gripTarget;
    static Camera? _camera;
    static IntPtr _gun, _damage;
    static float _began, _stopped = -1f;
    static (NVector3 At, NQuaternion Turn)? _lastLive;
    static (InspectClip Clip, IntPtr From, float Since, NVector3 Offset, NQuaternion Turn)? _switchReturn;
    static (Transform Item, Vector3 At, Quaternion Turn, Vector3 PosedAt, Quaternion PosedTurn)? _switchPose;
    static InspectSounds.Sound[] _sounds = [];   // the playing motion's sounds, and the next one due
    static int _nextSound;
    static GameObject? _gunObject;
    // This frame's: time into the motion, its weight (1 until the player stops it, then down to none over FadeOut), the view's
    // rotation and the gun's pose in view space (set before the holder's LateUpdate, read after it).
    static float _time, _weight;
    static NQuaternion _viewTurn, _gunTurn;
    static NVector3 _gunAt;
    static bool _posePending;
    static int _posedFrame = -1;
    static Animator? _meleeAnimator;
    static Transform? _meleeReference;
    static float _meleeSpeed;
    static Vector3 _meleeAt;
    static Quaternion _meleeTurn;
    static (NVector3 At, NQuaternion Turn)? _steadyHold;
    static InspectLive? _stockGrips;
    static InspectIdleHand? _idleOff;
    static PlayerFPSBody? _displayBody;
    static NQuaternion _lastCameraTurn;
    static float _moveSway;
    // Each arm's IK while a motion poses that hand: bent toward a goal at the motion's elbow, with the game's own bend setting kept
    // to put back.
    sealed class Bend
    {
        public RootMotion.FinalIK.IKSolverLimb? Solver, Limb;
        public RootMotion.FinalIK.IKSolver.UpdateDelegate? BeforeSolve;
        public NVector3 ForeNormalInUpper;
        public int ForeFrame = -1;
        public RootMotion.FinalIK.IKSolverLimb.BendModifier Modifier;
        public Transform? Target, NativeTarget, Goal, NativeGoal;
        public float BendWeight, PositionWeight, RotationWeight, MaintainRotationWeight;
        public (Vector3 At, Quaternion Turn, Vector3 WrittenAt, Quaternion WrittenTurn)? Write;
        public Transform? Upper, Fore, Hand;
        public InspectArm.Rig Rig;
    }
    static readonly Bend _gripBend = new(), _offBend = new();

    public static void Register(NetChannel? channel)
    {
        try
        {
            var assembly = typeof(Inspect).Assembly;
            string Text(string name) { using var r = new StreamReader(assembly.GetManifestResourceStream(name)!); return r.ReadToEnd(); }
            Set.Failed = message => ForgeSkinPlugin.Fail("skin-inspect-failed", message);
            Set.ReadTable(Text("ForgeSkin.inspect-table.json"));
            const string prefix = "ForgeSkin.inspect/";
            // Only the start of each motion file is read here; a gun's motions are read when it is in the hands (Equip).
            foreach (var name in assembly.GetManifestResourceNames().Where(n => n.StartsWith(prefix, StringComparison.Ordinal)).OrderBy(n => n, StringComparer.Ordinal))
                try
                {
                    using var r = new StreamReader(assembly.GetManifestResourceStream(name)!);
                    var head = new char[2048];
                    Set.AddLazy(Path.GetFileNameWithoutExtension(name[prefix.Length..]), new string(head, 0, r.ReadBlock(head, 0, head.Length)), () => Text(name));
                }
                catch (FormatException e) { ForgeSkinPlugin.Fail("skin-inspect-failed", $"{e.Message}; that motion is not played"); }
            var overrides = Path.Combine(BepInEx.Paths.ConfigPath, "ForgeSkin.inspect.json");
            if (File.Exists(overrides))
                try { ForgeSkinPlugin.Note($"inspect: {Path.GetFileName(overrides)}: {(Set.Override(File.ReadAllText(overrides)) is { Length: > 0 } said ? said : "nothing")}"); }
                catch (FormatException e) { ForgeSkinPlugin.Fail("skin-inspect-failed", $"{overrides} is not read ({e.Message}); the built-in settings stand"); }
            _key = UIKit.Mod(ForgeSkinPlugin.Guid).AddKeyAction("Inspect", "keys.inspect", "keys.group", "I", KeyMode.Press, "on-foot");
            // A weapon skin's grip is the base pose of the inspect fingers. Register it first.
            FingerPose.Hook();
            GameHooks.FirstPersonHolderLateUpdate.Before(Pose);
            GameHooks.FirstPersonHolderLateUpdate.After(PoseHands);
            GameHooks.FirstPersonRender.Around(BeforeRender, AfterRender);
            GameHooks.PlayerReceived.After(static (call, _) => { if (_item != null && call.Receiver.Pointer == _damage) Stop(); });
            GameHooks.ItemUnwielded.After(static (item, _) => Unwielded(item.Pointer));
            GameHooks.BulletWeaponUnwielded.After(static (item, _) => Unwielded(item.Pointer));
            GameEvents.LevelEnded += Reset;
            GameEvents.CheckpointReloaded += Reset;
        }
        catch (Exception e) { ForgeSkinPlugin.Fail("skin-inspect-failed", $"weapon inspect is off: {e.Message}", e); _key = null; return; }
        if (channel == null) return; // no channel (logged as skin-look-failed): the motion is seen in first person only
        _slot = channel.PlayerState<State>("inspect");
        _slot.Changed += Seen;
    }

    // A skin pack was found: its own motions (inspect/<id>.json) join the plugin's, read and refused exactly as the plugin's own are.
    // An id another pack or the plugin already has is not replaced; the pack's own re-read replaces its own.
    internal static void Learn(Skin skin)
    {
        foreach (var (id, json) in skin.Motions)
        {
            if (Set.Has(id) && (!Owners.TryGetValue(id, out var owner) || owner != skin.File))
            {
                ForgeSkinPlugin.Fail("skin-inspect-failed", $"{Path.GetFileName(skin.File)}: inspect motion {id} is not played: that id is {(owner != null ? Path.GetFileName(owner) + "'s" : "one of the plugin's own")}");
                continue;
            }
            try { Set.Add(id, json); Owners[id] = skin.File; }
            catch (FormatException e) { ForgeSkinPlugin.Fail("skin-inspect-failed", $"{Path.GetFileName(skin.File)}: {e.Message}; that motion is not played"); }
        }
    }

    // An item left the hands (the game's unwield, and UnwieldHook for the kinds with their own): its motion is cut.
    internal static void Unwielded(IntPtr item)
    {
        if (item != _gun) return;
        if (_clip is { Repeat: not null } loop && _lastLive is { } live)
            _switchReturn = (loop, _gun, Frame.GameTime, _gunAt - live.At, NQuaternion.Normalize(_gunTurn * NQuaternion.Inverse(live.Turn)));
        Stop(cut: true);
    }

    static bool Melee(ItemEquippable item) => item.TryCast<MeleeWeaponFirstPerson>() != null || item.TryCast<MeleeWeaponThirdPerson>() != null;

    // Neither a gun nor a melee weapon: of kind "item".
    static bool Plain(ItemEquippable item) => !Melee(item) && item.TryCast<BulletWeapon>() == null;

    // The kind of an item in a player's hands; null: a gun or melee weapon the table does not name.
    static string? Kind(ItemEquippable item, uint gear) => Plain(item) ? InspectSet.Item : Set.Kind(gear);

    static uint Gear(ItemEquippable item) => item.GearPartHolder != null && item.GearPartHolder.GearIDRange is { } range ? SkinnedGear.GearIdOf(range) : 0u;

    // A motion's third-person clip, so a teammate or a replay that names the motion finds it: the right wrist rolls about the
    // forearm with the motion's roll and bends with a share of its turn. Only the hand is masked, so the
    // rest of the arm keeps the game's pose and the off hand stays on the gun. Third person shows the gun's turn only: the hands on
    // the gun's parts and the fingers are first-person and are not sent.
    static JointClip Clip(InspectClip motion, float pace)
    {
        if (Clips.TryGetValue((motion.Number, pace), out var known)) return known;
        const float rate = 1f / 30f;
        const int joints = ClipRig.BodyCount;
        int frames = (int)MathF.Ceiling(motion.Seconds / rate) + 1, hand = JointMask.Joints(BodyPart.RightHand)[0];
        var turns = new NQuaternion[frames * joints];
        Array.Fill(turns, NQuaternion.Identity);
        var forearm = ClipRig.RestDirection(JointMask.Joints(BodyPart.RightForearm)[0], hand);
        for (var f = 0; f < frames; f++)
        {
            motion.Intent(MathF.Min(f * rate, motion.Seconds), out var turn, out var roll);
            roll = -roll;
            turns[f * joints + hand] = NQuaternion.CreateFromAxisAngle(forearm, roll * MathF.PI / 180f) * NQuaternion.CreateFromAxisAngle(NVector3.UnitY, turn * HandYaw * MathF.PI / 180f);
        }
        return Clips[(motion.Number, pace)] = JointClip.FromTurns(rate / pace, joints, turns, new NVector3[frames], ClipPrefix + motion.Id);
    }

    // Main-thread tick (ForgeSkinPlugin.Update): the key, and what puts a motion back.
    public static void Tick()
    {
        CaptureTick();
        if (_key == null) return;
        if (GunMount.HeldItem != _equipped) Equip();
        // Teammates' sounds, each once as its time passes (a body that joined late starts past the ones already gone).
        foreach (var body in Bodies.Values)
            for (var elapsed = (Frame.GameTime - body.Start) * body.Pace; body.Next < body.Sounds.Length && body.Sounds[body.Next].Time <= elapsed; body.Next++)
                InspectSounds.Play(body.Sounds[body.Next], body.Gun);
        if (_item == null)
        {
            if (_switchReturn is { } returning)
            {
                if (Frame.GameTime - returning.Since < returning.Clip.InterruptSeconds) return;
                _switchReturn = null;
                RestoreSwitchPose();
            }
            // A press the gun was not ready for (the game still busy with it, a move not yet over) waits PressWait seconds for it; one
            // that never found it ready is logged with what stood in the way, so the key is never swallowed unseen.
            if (_key.Pressed) { _wanted = Frame.GameTime; _why = null; }
            if (_wanted < 0f) return;
            Begin();
            if (_clip != null) _wanted = -1f;
            else if (Frame.GameTime - _wanted > PressWait) { ForgeSkinPlugin.Note($"inspect: the key was pressed and no motion started: {_why ?? "no reason found"}; {Hands()}"); _wanted = -1f; }
            return;
        }
        // Fading back: the holder's step clears it; a holder that stopped stepping (the view left the first person) leaves it here.
        if (_stopped >= 0f) { if (Frame.GameTime - _stopped >= _clip!.InterruptSeconds) Clear(); return; }
        var local = Players.Local;
        if (local == null || local.WasCollected || (_hold < 0f && _clip!.Repeat == null && (Frame.GameTime - _began) * _pace >= _clip!.Seconds)) { Stop(cut: true); return; }
        // Any item plays a motion, and only some kinds' unwield is heard (Unwielded): a motion whose item is no longer the one the
        // holder's last step had in the hands is cut (ForgeCore GunMount.HeldItem, which the mounts read every frame: no second read here).
        if (GunMount.HeldItem != _gun) { Unwielded(_gun); return; }
        if (Players.Motion(local) is not (PlayerMotion.Stand or PlayerMotion.Crouch or PlayerMotion.StandStill) || UIKit.GameScreenOpen
            || InputLease.Down(InputAction.Fire) || InputLease.Down(InputAction.Aim) || InputLease.Down(InputAction.Reload)
            || InputLease.Down(InputAction.Melee) || InputLease.Down(InputAction.Use)) Stop();
    }

    // The item in the local hands changed (ForgeCore's GunMount.HeldItem: a gun, a melee weapon or a tool): its motions are read now,
    // not at the first press, and those of the item before are let go.
    static IntPtr _equipped;

    static void Equip()
    {
        _equipped = GunMount.HeldItem;
        if (_equipped == IntPtr.Zero || Players.Local is not { WasCollected: false } local || local.FPItemHolder?.WieldedItem is not { } item || item.Pointer != _equipped) return;
        var (gear, kind) = Identify(item);
        var (reads, watch) = (Set.Reads, System.Diagnostics.Stopwatch.StartNew());
        Set.Equip(gear, kind);
        ForgeSkinPlugin.Note($"inspect: {item.name} (gear {gear}, {kind ?? Unlisted}): {Set.Reads - reads} motions read in {watch.ElapsedMilliseconds} ms");
    }

    // An item's offline gear id and kind (null kind: a gun or melee weapon the table does not name).
    static (uint Gear, string? Kind) Identify(ItemEquippable item)
    {
        var gear = Gear(item);
        var kind = Kind(item, gear);
        return (kind == InspectSet.Item && gear == 0 ? item.ItemDataBlock?.persistentID ?? 0 : gear, kind);
    }

    // A press of the key: an item in the hands at rest (not aiming, sprinting, reloading or in the game's equip sequence) plays one
    // of its motions. A press during a motion is ignored, so a motion never jumps.
    static void Begin()
    {
        if (Setup(any: _holdMotion != null) is not { } setup) return;
        Last.TryGetValue(setup.Gear, out var last);
        var motion = _holdMotion == null ? InspectSet.Pick(setup.Pool, last, Chance) : null!;
        if (_holdMotion != null)
        {
            motion = Set.Find(_holdMotion)!;
            _holdMotion = null;
            if (InspectParts.Missing(motion, setup.Parts, setup.Names) is { } lacks) { _why = $"{motion.Id} cannot play on {setup.Item.name}: {lacks}"; return; }
        }
        Last[setup.Gear] = motion.Number;
        Start(setup, motion);
    }

    // What a motion of the item in the hands needs, measured now (null: none can play now, `_why` says why): the item, the camera,
    // the arms, its kind and the motions it can play.
    sealed record Setting(ItemEquippable Item, Camera Camera, PlayerFPSBody Arms, uint Gear, string Kind, List<InspectClip> Pool, GearPartHolder? Parts,
        Dictionary<string, List<Transform>> Names, List<(Renderer Mesh, NVector3 Lo, NVector3 Hi)> Meshes);

    // `any`: whatever the table has for the item (a developer entry naming its motion).
    static Setting? Setup(bool any = false)
    {
        // The first read hooks the holder's step in ForgeCore if no gun model has: the motion starts on a later tick, when the holder
        // has stepped with this item, and Tick asks every frame.
        _ = GunMount.HeldItem;
        var local = Players.Local;
        var holder = local != null && !local.WasCollected ? local.FPItemHolder : null;
        var item = holder != null ? holder.WieldedItem : null;
        if (local == null || local.WasCollected || holder == null || (_why = NotReady(local, holder, item)) != null) return null;
        var camera = holder!.m_ItemLayerCamera;
        var arms = holder.FPSArms;
        if (camera == null || arms == null) { _why = "the item camera or the first-person arms are missing"; return null; }
        if (arms.m_rightHandIKTarget == null || arms.m_leftHandIKTarget == null || arms.m_rightHandIK == null || arms.m_leftHandIK == null)
        {
            ForgeSkinPlugin.Fail("skin-inspect-failed", "weapon inspect found no first-person arm IK or hand targets; no motion is played");
            return null;
        }
        if (!Measure(item!.transform, out _, out _, out var meshes))
        {
            ForgeSkinPlugin.Fail("skin-inspect-failed", $"weapon inspect found no shown mesh under {item.name}; no motion is played");
            return null;
        }
        var (gear, kind) = Identify(item);
        var fallback = Set.Look(0, null);
        var pool = kind == null ? new List<InspectClip>() : Set.For(gear, kind);
        if (kind == null)
        {
            // A gun or melee weapon the table does not name plays the default look, which needs no part of the gun.
            if (Told.Add(Fnv.Hash32("unknown/" + gear + "/" + item.name)))
                ForgeSkinPlugin.Note($"inspect: {item.name} (gear {gear}) is not in the inspect table: " + (fallback != null ? $"it plays the default look ({fallback.Id})" : "the table has no default look"));
            kind = Unlisted;
        }
        var parts = item.GearPartHolder;
        var names = InspectParts.Names(item.transform);
        pool.RemoveAll(motion =>
        {
            if (InspectParts.Missing(motion, parts, names) is not { } missing) return false;
            if (Told.Add(Fnv.Hash32(gear + "/" + motion.Id))) ForgeSkinPlugin.Note($"inspect: {item.name} (gear {gear}) does not play {motion.Id}: {missing}");
            return true;
        });
        if (pool.Count == 0 && fallback != null && InspectParts.Missing(fallback, parts, names) == null) pool.Add(fallback);
        if (pool.Count == 0 && !any) { _why = $"{item.name} (gear {gear}, {kind}) can play no motion: the table has {Set.For(gear, kind!).Count} for it"; return null; }
        return new Setting(item, camera, arms, gear, kind!, pool, parts, names, meshes);
    }

    const string Unlisted = "unlisted";   // the kind of a gun the table does not name (its sounds take each role's "*")
    const float PressWait = 0.5f;
    static float _wanted = -1f;   // when a press is waiting for the gun to be ready; negative: none
    static string? _why;      // what stood in the way at the last press

    // Every state NotReady reads, for the log line of a press that found no free hands (the first reason hides the others).
    static string Hands()
    {
        var local = Players.Local;
        var holder = local != null && !local.WasCollected ? local.FPItemHolder : null;
        if (local == null || local.WasCollected || holder == null) return "no local player or item holder";
        var item = holder.WieldedItem;
        return $"motion {Players.Motion(local)}, busy {holder.ItemIsBusy}, sequence {holder.IsPlayingAnimationSequence}, aimed {holder.ItemAimTrigger}, aim held {InputLease.Down(InputAction.Aim)}, reloading {(item != null && item.IsReloading)}, screen {UIKit.GameScreenOpen}";
    }

    // Why a motion cannot start now (null: it can). Only the game's own state of the hands and the player's motion are reasons.
    static string? NotReady(PlayerAgent local, FirstPersonItemHolder holder, ItemEquippable? item)
    {
        var motion = Players.Motion(local);
        if (motion is not (PlayerMotion.Stand or PlayerMotion.Crouch or PlayerMotion.StandStill)) return $"the player is {motion}";
        if (UIKit.GameScreenOpen) return "a game screen is open";
        if (InputLease.Down(InputAction.Aim)) return "aim is held";
        var swung = item != null ? item.TryCast<MeleeWeaponFirstPerson>() : null;
        if (item == null) return "no item is in hand";
        if (swung != null && swung.CurrentStateName != eMeleeWeaponState.Idle) return $"the melee weapon is in its {swung.CurrentStateName} state";
        if (holder.ItemIsBusy) return $"the item holder is busy (player {motion})";
        if (holder.IsPlayingAnimationSequence) return $"the game is playing an animation sequence (player {motion})";
        if (holder.ItemAimTrigger) return "the gun is aimed";
        if (item.IsReloading) return "the gun is reloading";
        return null;
    }

    // A hand key the arm cannot reach: Core stops the hand at full reach (InspectArm.Reach), off the key. Said once per motion and hand.
    static readonly HashSet<string> _reachSaid = new(StringComparer.Ordinal);
    static int _reachSeen;   // (this play's hands already checked against _reachSaid: bit 1 grip, bit 2 off)

    static void ShortReach(bool right, float beyond)
    {
        var bit = right ? 1 : 2;
        if (beyond <= 1e-4f || (_reachSeen & bit) != 0) return;
        _reachSeen |= bit;
        var hand = right ? "grip" : "off";
        if (_reachSaid.Add(_clip!.Id + ":" + hand))
            ForgeSkinPlugin.Fail("skin-inspect-reach-short", FormattableString.Invariant(
                $"inspect motion {_clip.Id}: the {hand} hand's key lies {beyond * 100f:0.#} cm beyond the arm's reach at {_time:0.00} s; the hand stops at full reach, off the key"));
    }

    // A motion starts on the item in the hands.
    static void Start(Setting setup, InspectClip motion)
    {
        _reachSeen = 0;
        var local = Players.Local!;
        var (item, camera, arms, gear) = (setup.Item, setup.Camera, setup.Arms, setup.Gear);
        var gunNode = item.transform;
        motion = motion.For(gear);   // (the file's "per" entry for this gun, when it has one)
        _clip = motion;
        _bind = new InspectBind();
        _parts = motion.Parts.Length == 0 ? null : InspectParts.Bind(motion, gunNode, setup.Parts, setup.Names, setup.Meshes, _bind);
        _parts?.Start(gunNode);
        InspectFingers.Start(motion, arms.m_anim);
        _sounds = InspectSounds.For(Set, motion, item, gear, setup.Kind, self: true);
        _nextSound = 0;
        _gunObject = item.gameObject;
        _camera = camera;
        _displayBody = arms;
        _gameFov = camera.fieldOfView;
        _item = gunNode;
        _view = camera.transform;
        _viewTurn = Turn(_view);
        _steadyHold = null;
        _stockGrips = null;
        _lastLive = null;
        _offTarget = arms.m_leftHandIKTarget;
        _gripTarget = arms.m_rightHandIKTarget;
        // (The keys place the grip point: where the game has the grip hand on the item now, in the item's own space.)
        _bind.GripIn = NVector3.Transform(N(_gripTarget.position - gunNode.position), NQuaternion.Inverse(Q(gunNode.rotation)));
        var melee = Melee(item);
        BindArm(_gripBend, arms.m_rightHandIK, _gripTarget, motion.Drives(true), "grip");
        BindArm(_offBend, arms.m_leftHandIK, _offTarget, motion.Drives(false) || melee, "off");
        if (melee) BindMelee(gunNode);
        _stockGrips = SampleHands(holderAt: ReadGun());
        _idleOff = melee && !motion.Drives(false) && _offBend.Hand is { } hand ? new(
            N(_view.InverseTransformPoint(hand.position)) - _stockGrips.Value.OffShoulder,
            NQuaternion.Normalize(NQuaternion.Inverse(_viewTurn) * Turn(hand) * InspectHand.Bone(false)),
            _stockGrips.Value.OffElbow - _stockGrips.Value.OffShoulder) : null;
        _gun = item.Pointer;
        _damage = local.Damage != null ? local.Damage.Pointer : IntPtr.Zero;
        _began = Frame.GameTime;
        _stopped = -1f;
        _time = 0f;
        _pace = Set.Pace(setup.Kind);
        StartCapture(setup, motion);
        _slot?.Publish(new State { Motion = motion.Number }, _began);
        Play(local, motion.Number, _began, self: true);
        ForgeSkinPlugin.Note($"inspect {item.name} (gear {gear}, {setup.Kind}): {motion.Id}, {motion.Seconds:0.00} s, {motion.Parts.Length} parts, {_sounds.Length} sounds, the game's view {camera.fieldOfView:0.#} degrees");
    }

    // The holder is about to put the arms on the grips: put the gun where the motion has it this frame, read from the hold the
    // holder's Update gave it; once the player has stopped the motion, between that hold and the motion by what is left of the fade.
    static void Pose(FirstPersonItemHolder holder)
    {
        RestoreTarget(_gripBend);
        RestoreTarget(_offBend);
        _posePending = false;
        if (_clip == null)
        {
            PoseSwitchReturn(holder);
            return;
        }
        if (_item == null || _view == null) return;
        if (holder.WieldedItem?.Pointer != _gun) return;
        FreezeMelee();
        var now = Frame.GameTime;
        _weight = _stopped < 0f ? 1f : _clip.InterruptWeight(now - _stopped);
        if (_weight <= 0f) { Clear(); return; }
        var time = _hold >= 0f ? Math.Min(_hold, _clip.Seconds) : _stopped >= 0f && _clip.Repeat.HasValue ? _time : _clip.TimeAt((now - _began) * _pace);
        // (Back at the loop's start: its sounds are due again.)
        if (time < _time && _hold < 0f) _nextSound = Array.FindIndex(_sounds, s => s.Time >= time) is var next and >= 0 ? next : _sounds.Length;
        _time = time;
        _viewTurn = Turn(_view);
        var live = ReadGun();
        if (_captureClip == _clip.Id) _captureBefore = SampleHands(live);
        _lastLive = live;
        var velocity = holder.m_owner?.Locomotion?.Velocity ?? Vec.Zero;
        var dt = Frame.DeltaTime;
        var moving = velocity.sqrMagnitude > 0.08f * 0.08f
            || _steadyHold.HasValue && Quaternion.Angle(U(_lastCameraTurn), U(_viewTurn)) > 5f * dt;
        _moveSway = _steadyHold.HasValue ? Mathf.MoveTowards(_moveSway, moving ? 1f : 0f, dt / 0.12f) : moving ? 1f : 0f;
        _steadyHold ??= live;
        _lastCameraTurn = _viewTurn;
        (_gunAt, _gunTurn) = InspectPlayback.Gun(_clip, _time, _bind, _steadyHold.Value, live, _moveSway, _weight);
        _item.SetPositionAndRotation(_view.TransformPoint(U(_gunAt)), U(_viewTurn * _gunTurn));
        _posePending = true;
        InspectFingers.Pose(_clip, _time, _weight);
        // The motion's sounds, each once as its time passes (none once the player stopped it).
        for (; _stopped < 0f && _nextSound < _sounds.Length && _sounds[_nextSound].Time <= _time; _nextSound++) InspectSounds.Play(_sounds[_nextSound], _gunObject);
    }

    // The old item's inspect is detached. The incoming item's native grips move with its frame as the
    // remaining inspect offset fades, so the holder and input keep using the incoming item normally.
    static void PoseSwitchReturn(FirstPersonItemHolder holder)
    {
        RestoreSwitchPose();
        if (_switchReturn is not { } returning || holder.WieldedItem is not { WasCollected: false } item
            || item.Pointer == returning.From || holder.m_ItemLayerCamera is not { } camera) return;
        var weight = returning.Clip.InterruptWeight(Frame.GameTime - returning.Since);
        if (weight <= 0f) return;
        var view = camera.transform;
        var transform = item.transform;
        var (at, turn) = (transform.localPosition, transform.localRotation);
        var viewTurn = Turn(view);
        var pose = InspectPlayback.SwitchReturn((N(view.InverseTransformPoint(transform.position)),
            NQuaternion.Inverse(viewTurn) * Turn(transform)), returning.Offset, returning.Turn, weight);
        transform.SetPositionAndRotation(view.TransformPoint(U(pose.At)), U(viewTurn * pose.Turn));
        _switchPose = (transform, at, turn, transform.localPosition, transform.localRotation);
    }

    static void RestoreSwitchPose()
    {
        if (_switchPose is not { } p) return;
        _switchPose = null;
        // The holder normally writes the new pose first. Only undo a frame it left untouched.
        if (p.Item.WasCollected) return;
        if (p.Item.localPosition == p.PosedAt) p.Item.localPosition = p.At;
        if (MathF.Abs(Quaternion.Dot(p.Item.localRotation, p.PosedTurn)) > 0.9999999f) p.Item.localRotation = p.Turn;
    }

    // The holder has put both hands' IK targets on the gun's grips: each hand the motion has a track for goes where the motion has
    // it (on the gun, on a part, in the view), with its elbow, and every part of the gun where the motion has it (on the gun, in a
    // hand, in the view).
    static void PoseHands(FirstPersonItemHolder holder, bool ran)
    {
        if (!ran || !_posePending || _clip == null || _view == null || _item == null || holder.WieldedItem?.Pointer != _gun) return;
        _posePending = false;
        FreezeMelee();
        _viewTurn = Turn(_view);
        (_gunAt, _gunTurn) = ReadGun();
        var live = SampleHands((_gunAt, _gunTurn));
        var authored = InspectPlayback.AuthoredHands(_clip, _time, _weight, _stockGrips ?? live, live,
            _lastLive?.Turn ?? live.Gun, _meleeReference != null);
        var native = live;
        if (_idleOff is { } idle)
        {
            idle.Apply(ref native);
            (authored.OffAt, authored.Off, authored.OffElbow) = (native.OffAt, native.Off, native.OffElbow);
        }
        _clip.Pose(_time, _bind, authored, _frame, _weight, native);
        ShortReach(true, _frame.GripBeyond);
        ShortReach(false, _frame.OffBeyond);
        DriveTarget(_gripBend, _frame.GripAt, _frame.Grip, _frame.GripElbow, true);
        DriveTarget(_offBend, _frame.OffAt, _frame.Off, _frame.OffElbow, false);
        InspectFingers.PoseArms();
        _parts?.Pose(_frame);
        _posedFrame = Frame.Count;
        Head();
        if (_captureClip == _clip.Id)
        {
            _captureHolderFrames++;
            _captureHolderFrame = Frame.Count;
            _captureInput = new(Frame.GameTime - _began, _time, _captureBefore, live, _moveSway,
                _stopped >= 0f ? Frame.GameTime - _stopped : null, _weight, FrozenMelee: _meleeReference != null,
                Stock: _stockGrips, GripRig: _gripBend.Upper != null ? _gripBend.Rig : null,
                OffRig: _offBend.Upper != null ? _offBend.Rig : null, Binding: _bind,
                NativeTanHalf: MathF.Tan(_gameFov * MathF.PI / 360f),
                Desired: live with
                {
                    GripAt = _frame.GripAt,
                    Grip = _frame.Grip,
                    GripElbow = _frame.GripElbow,
                    OffAt = _frame.OffAt,
                    Off = _frame.Off,
                    OffElbow = _frame.OffElbow
                },
                IdleOff: _idleOff);
        }
    }

    static NVector3? ForeNormal(Bend bend) => bend.ForeFrame == Frame.Count ? bend.ForeNormalInUpper : null;

    static (NVector3 At, NQuaternion Turn) ReadGun() => (N(_view!.InverseTransformPoint(_item!.position)),
        NQuaternion.Normalize(NQuaternion.Inverse(_viewTurn) * Turn(_item)));

    static InspectLive SampleHands((NVector3 At, NQuaternion Turn) holderAt)
    {
        var toView = NQuaternion.Inverse(_viewTurn);
        NVector3 At(Transform t) => N(_view!.InverseTransformPoint(t.position));
        // The elbows are the game's bend as the motion started (_stockGrips, read in the tick after the last solve). In the holder's
        // step FinalIK has reset the forearm to its initial pose and not solved yet: read there, a hold key's elbow goal lay ~0.5 m
        // off, out and behind the shoulder, and raised both elbows ~34 cm.
        var live = new InspectLive
        {
            GunAt = holderAt.At,
            Gun = holderAt.Turn,
            GripAt = At(_gripTarget!),
            Grip = NQuaternion.Normalize(toView * Turn(_gripTarget!) * InspectHand.Bone(true)),
            OffAt = At(_offTarget!),
            Off = NQuaternion.Normalize(toView * Turn(_offTarget!) * InspectHand.Bone(false)),
            GripShoulder = _gripBend.Upper is { } r ? At(r) : default,
            OffShoulder = _offBend.Upper is { } l ? At(l) : default,
            GripElbow = _stockGrips?.GripElbow ?? (_gripBend.Fore is { } re ? At(re) : default),
            OffElbow = _stockGrips?.OffElbow ?? (_offBend.Fore is { } le ? At(le) : default),
            GripLengths = _gripBend.Rig.Lengths,
            OffLengths = _offBend.Rig.Lengths,
        };
        return live;
    }

    // The motion's head track on the first-person camera, through the offset the game's own item animations move it by
    // (FPSCamera.ItemAnimationPosition and ItemAnimationRotation, in the camera's own space, degrees): by the motion's weight, and
    // none again when the motion is cleared. First person only: what teammates see of the head is the game's own look direction.
    static bool _headMoved;

    static void Head()
    {
        if (_clip!.Head.Length == 0 || Players.Local is not { WasCollected: false } local || local.FPSCamera == null) return;
        _clip.HeadAt(_time, _weight, out var at, out var turn);
        var angles = U(turn).eulerAngles;
        static float Signed(float degrees) => degrees > 180f ? degrees - 360f : degrees;
        local.FPSCamera.ItemAnimationPosition = U(at);
        local.FPSCamera.ItemAnimationRotation = new Vector3(Signed(angles.x), Signed(angles.y), Signed(angles.z));
        _headMoved = true;
    }

    static void DriveTarget(Bend bend, NVector3 at, NQuaternion palm, NVector3 goal, bool right)
    {
        if (bend.Target == null || bend.Goal == null) return;
        var target = bend.Target;
        var saved = (target.localPosition, target.localRotation);
        target.SetPositionAndRotation(_view!.TransformPoint(U(at)), U(_viewTurn * InspectArm.Wrist(palm, right)));
        bend.Goal.position = _view.TransformPoint(U(goal));
        if (bend.Solver is { WasCollected: false } solver)
        {
            solver.target = target;
            solver.bendGoal = bend.Goal;
            solver.bendModifier = RootMotion.FinalIK.IKSolverLimb.BendModifier.Goal;
            solver.bendModifierWeight = solver.IKPositionWeight = solver.IKRotationWeight = 1f;
            solver.maintainRotationWeight = 0f;
        }
        bend.Write = (saved.localPosition, saved.localRotation, target.localPosition, target.localRotation);
    }

    static void RestoreTarget(Bend bend)
    {
        if (bend.Write is not { } write) return;
        bend.Write = null;
        if (bend.Target is not { WasCollected: false } target || target == null) return;
        if ((target.localPosition - write.WrittenAt).sqrMagnitude < 1e-10f) target.localPosition = write.At;
        if (MathF.Abs(Quaternion.Dot(target.localRotation, write.WrittenTurn)) > 0.9999999f) target.localRotation = write.Turn;
    }

    static float _gameFov = -1f;

    // The gun's drawn bounds in its own space: every shown mesh under it (parts, attachments, a skin's models), each by its mesh's box
    // where it has one, else by its world box.
    // A skinned mesh whose box alone makes the gun's box more than twice as wide or tall as every other mesh's together (a sling or
    // rope whose skinned box is a large placeholder) is left out and logged once. A plain mesh never is: its box is its geometry's, and
    // on a melee weapon the head is the one mesh that much longer or wider than the rest (the knife's blade, the bat's barrel, the
    // hammer's head and the spear's blade were left out so).
    // Once left out a mesh stays out (LeftOut): a rope swings, and in some of its poses its box is small enough to count, which changed
    // the gun's bounds and meshes from one measure to the next.
    // `kept`: every mesh counted, with its box (a part's pivot is the middle of its meshes' boxes, InspectParts.Bind).
    static readonly HashSet<IntPtr> LeftOut = new();

    // A mesh counted once stays counted while the game or a skin switches it on and off (a skin's effect that shows and hides an
    // attachment, its object shown and hidden): that changed the gun's meshes from one measure to the next. One never drawn while
    // measured (a part a skin hides) is not counted.
    static readonly HashSet<IntPtr> Blinks = new();

    static bool Measure(Transform gun, out NVector3 centre, out NVector3 extents, out List<(Renderer Mesh, NVector3 Lo, NVector3 Hi)> kept)
    {
        var boxes = new List<(string Name, NVector3 Min, NVector3 Max)>();
        var renderers = new List<Renderer>();
        kept = new List<(Renderer, NVector3, NVector3)>();
        foreach (var r in gun.GetComponentsInChildren<Renderer>(true))
        {
            if (!Models.IsMesh(r)) continue;
            if (OnCharm(r.transform, gun)) continue;
            if (Models.Drawn(r) && r.gameObject.activeInHierarchy) Blinks.Add(r.Pointer);
            else if (!Blinks.Contains(r.Pointer)) continue;
            Box(r, gun, out var lo, out var hi);
            boxes.Add((r.name, lo, hi));
            renderers.Add(r);
        }
        var min = new NVector3(float.MaxValue);
        var max = new NVector3(float.MinValue);
        for (var i = 0; i < boxes.Count; i++)
        {
            NVector3 rmin = new(float.MaxValue), rmax = new(float.MinValue);
            for (var k = 0; k < boxes.Count; k++)
                if (k != i) (rmin, rmax) = (NVector3.Min(rmin, boxes[k].Min), NVector3.Max(rmax, boxes[k].Max));
            NVector3 all = NVector3.Max(rmax, boxes[i].Max) - NVector3.Min(rmin, boxes[i].Min), rest = rmax - rmin;
            if (LeftOut.Contains(renderers[i].Pointer)) continue;
            if (boxes.Count > 1 && renderers[i].TryCast<SkinnedMeshRenderer>() != null && (all.X > 2f * rest.X || all.Y > 2f * rest.Y))
            {
                LeftOut.Add(renderers[i].Pointer);
                if (Told.Add(Fnv.Hash32(boxes[i].Name)))
                    ForgeSkinPlugin.Note($"inspect: {gun.name}'s mesh {boxes[i].Name} ({all.X:0.00} x {all.Y:0.00} m with it, {rest.X:0.00} x {rest.Y:0.00} without) is left out of its bounds");
                continue;
            }
            min = NVector3.Min(min, boxes[i].Min);
            max = NVector3.Max(max, boxes[i].Max);
            kept.Add((renderers[i], boxes[i].Min, boxes[i].Max));
        }
        centre = (min + max) / 2f;
        extents = (max - min) / 2f;
        return min.X <= max.X;
    }

    // Whether a mesh hangs on a skin's charm (CharmLook.Roots): the rope and its pendant swing on the gun, so they are no part of its
    // bounds or meshes (counted, they changed both from one measure to the next).
    static bool OnCharm(Transform mesh, Transform gun)
    {
        for (var up = mesh; up != null && up.Pointer != gun.Pointer; up = up.parent)
            if (CharmLook.Roots.Contains(up.Pointer)) return true;
        return false;
    }

    // One mesh's box in the gun's space: its mesh's box where it has one, a skinned mesh's own box about its root bone, else its world
    // box. (A world box is square to the world: taken into the gun's space it grows and shrinks as the gun turns in the world, which
    // the hold's sway and the player's look do every frame.)
    static void Box(Renderer r, Transform gun, out NVector3 min, out NVector3 max)
    {
        min = new NVector3(float.MaxValue);
        max = new NVector3(float.MinValue);
        var mesh = r.TryCast<MeshRenderer>() != null && r.GetComponent<MeshFilter>() is { } filter ? filter.sharedMesh : null;
        var skinned = mesh == null ? r.TryCast<SkinnedMeshRenderer>() : null;
        var box = mesh != null ? mesh.bounds : skinned != null ? skinned.localBounds : r.bounds;
        var space = mesh != null ? r.transform : skinned != null ? (skinned.rootBone != null ? skinned.rootBone : r.transform) : null;
        for (var i = 0; i < 8; i++)
        {
            var corner = box.center + Vector3.Scale(box.extents, new Vector3((i & 1) == 0 ? -1f : 1f, (i & 2) == 0 ? -1f : 1f, (i & 4) == 0 ? -1f : 1f));
            var p = N(gun.InverseTransformPoint(space != null ? space.TransformPoint(corner) : corner));
            min = NVector3.Min(min, p);
            max = NVector3.Max(max, p);
        }
    }

    // An arm's two-bone IK bends toward a goal the motion moves, instead of its own bend setting, until Clear.
    static void BindArm(Bend bend, RootMotion.FinalIK.LimbIK? ik, Transform target, bool drive, string arm)
    {
        var solver = ik != null ? ik.solver : null;
        if (solver?.bone1?.transform is not { } upper || solver.bone2?.transform is not { } fore || solver.bone3?.transform is not { } hand)
        {
            ForgeSkinPlugin.Fail("skin-inspect-failed", $"weapon inspect found no {arm} arm chain");
            return;
        }
        NVector3 At(Transform joint) => N(_view!.InverseTransformPoint(joint.position));
        var toView = NQuaternion.Inverse(_viewTurn);
        var rig = InspectArm.Bind(At(upper), At(fore), At(hand), toView * Turn(upper), toView * Turn(fore));
        // At a canonical direction and bend normal, native GetRotation returns its bind-space offset.
        rig = rig with { UpperBasis = Q(solver.bone1.GetRotation(Vec.Forward, Vec.Up)), ForeBasis = Q(solver.bone2.GetRotation(Vec.Forward, Vec.Up)) };
        (bend.Upper, bend.Fore, bend.Hand, bend.Rig, bend.Limb) = (upper, fore, hand, rig, solver);
        if (_captureClip == _clip?.Id)
        {
            bend.BeforeSolve = (RootMotion.FinalIK.IKSolver.UpdateDelegate)(Action)(() =>
            {
                if (_captureRows == null || _captureHolderFrame != Frame.Count || solver.WasCollected || upper.WasCollected) return;
                bend.ForeNormalInUpper = NVector3.Transform(N(solver.bone2.GetBendNormalFromCurrentRotation()), NQuaternion.Inverse(Turn(upper)));
                bend.ForeFrame = Frame.Count;
            });
            var before = solver.OnPreUpdate;
            solver.OnPreUpdate = before == null ? bend.BeforeSolve
                : Il2CppSystem.Delegate.Combine(before, bend.BeforeSolve).Cast<RootMotion.FinalIK.IKSolver.UpdateDelegate>();
        }
        if (!drive) return;
        bend.Goal = new GameObject("ForgeSkin inspect elbow") { hideFlags = HideFlags.HideAndDontSave }.transform;
        bend.Target = target;
        bend.Solver = solver;
        (bend.NativeTarget, bend.NativeGoal, bend.Modifier, bend.BendWeight, bend.PositionWeight, bend.RotationWeight, bend.MaintainRotationWeight)
            = (solver.target, solver.bendGoal, solver.bendModifier, solver.bendModifierWeight, solver.IKPositionWeight, solver.IKRotationWeight, solver.maintainRotationWeight);
    }

    static void Unbend(Bend bend)
    {
        RestoreTarget(bend);
        if (bend.BeforeSolve != null && bend.Limb is { WasCollected: false } limb && limb.OnPreUpdate is { } before)
            limb.OnPreUpdate = Il2CppSystem.Delegate.Remove(before, bend.BeforeSolve)?.Cast<RootMotion.FinalIK.IKSolver.UpdateDelegate>();
        bend.BeforeSolve = null;
        bend.ForeFrame = -1;
        if (bend.Solver is { WasCollected: false } solver)
        {
            (solver.target, solver.bendGoal, solver.bendModifier, solver.bendModifierWeight, solver.IKPositionWeight, solver.IKRotationWeight, solver.maintainRotationWeight)
                = (bend.NativeTarget, bend.NativeGoal, bend.Modifier, bend.BendWeight, bend.PositionWeight, bend.RotationWeight, bend.MaintainRotationWeight);
        }
        if (bend.Goal != null) UnityEngine.Object.Destroy(bend.Goal.gameObject);
        (bend.Upper, bend.Fore, bend.Hand, bend.Target, bend.Goal, bend.NativeTarget, bend.NativeGoal) = (null, null, null, null, null, null, null);
        (bend.Solver, bend.Limb, bend.Rig) = (null, null, default);
    }

    static void BindMelee(Transform gun)
    {
        var reference = Models.Find(gun, "weapon_ref");
        if (reference == null) return;
        _meleeReference = reference;
        (_meleeAt, _meleeTurn) = (reference.localPosition, reference.localRotation);
        for (var node = reference; node != null; node = node.parent)
        {
            if (node.GetComponent<Animator>() is { } animator)
            {
                _meleeAnimator = animator;
                _meleeSpeed = animator.speed;
                animator.speed = 0f;
                break;
            }
            if (node.Pointer == gun.Pointer) break;
        }
    }

    static void FreezeMelee()
    {
        if (_meleeReference != null && !_meleeReference.WasCollected)
            (_meleeReference.localPosition, _meleeReference.localRotation) = (_meleeAt, _meleeTurn);
    }

    static void ResumeMelee()
    {
        if (_meleeAnimator != null && !_meleeAnimator.WasCollected) _meleeAnimator.speed = _meleeSpeed;
        _meleeAnimator = null;
        _meleeReference = null;
    }

    // A transform's world rotation from its axes (read through methods: no property of the game's is read each frame).
    static NQuaternion Turn(Transform t) => InspectHand.Look(N(t.TransformDirection(Vec.Forward)), N(t.TransformDirection(Vec.Up)));

    static NVector3 N(Vector3 v) => new(v.x, v.y, v.z);

    static NQuaternion Q(Quaternion q) => new(q.x, q.y, q.z, q.w);

    static Vector3 U(NVector3 v) => new(v.X, v.Y, v.Z);

    static Quaternion U(NQuaternion q) => new(q.X, q.Y, q.Z, q.W);

    // Developer entries for a driven session (drive_cli.py call static:ForgeSkin.Plugin.Inspect <entry> ...), author mode only.
    // DevPlay <motion> plays that motion through on the item in the hands as a press of the key would, whatever its pool. Hold
    // <motion> <seconds> plays it and stands at that time until Hold gives another or Release lets go. Keys says what is playing
    // (or what stood in the way of the last press). DevGun writes the item in the hands for the trace tool (InspectReadback.Gun);
    // DevMask the frame being drawn. The key never calls these.
    static string? _holdMotion;
    static float _hold = -1f;

    public static string Hold(string motion, float seconds)
    {
        if (!ForgeSkinPlugin.Development.Value) return "refused: Development is off in ForgeSkin.cfg";
        if (Set.Find(motion) == null) return "refused: no motion " + motion;
        _hold = Math.Max(0f, seconds);
        if (_clip != null && _clip.Id == motion) return $"inspect hold: {motion} at {_hold:0.000} s";
        if (_clip != null) Clear();
        (_holdMotion, _wanted, _why) = (motion, Frame.GameTime, null);
        return $"inspect hold: starting {motion} at {_hold:0.000} s";
    }

    public static string DevPlay(string motion)
    {
        if (!ForgeSkinPlugin.Development.Value) return "refused: Development is off in ForgeSkin.cfg";
        if (Set.Find(motion) == null) return "refused: no motion " + motion;
        if (_clip != null) Clear();
        (_hold, _holdMotion, _wanted, _why) = (-1f, motion, Frame.GameTime, null);
        return "inspect: starting " + motion;
    }

    public static string DevGun()
    {
        if (!ForgeSkinPlugin.Development.Value) return "refused: Development is off in ForgeSkin.cfg";
        if (_clip != null) return "refused: a motion is playing";
        if (Setup(any: true) is not { } setup) return "refused: " + (_why ?? "the item cannot be measured");
        var view = setup.Camera.transform;
        string Limb(RootMotion.FinalIK.LimbIK ik, Transform target)
        {
            var solver = ik.solver;
            return InspectReadback.Limb(N(view.InverseTransformPoint(solver.bone1.transform.position)), N(view.InverseTransformPoint(solver.bone2.transform.position)),
                N(view.InverseTransformPoint(solver.bone3.transform.position)), N(view.InverseTransformPoint(target.position)), NQuaternion.Inverse(Q(view.rotation)) * Q(target.rotation));
        }
        var parts = setup.Parts;
        return InspectReadback.Gun(setup.Item.name, setup.Gear, setup.Kind, setup.Camera, Limb(setup.Arms.m_rightHandIK, setup.Arms.m_rightHandIKTarget),
            Limb(setup.Arms.m_leftHandIK, setup.Arms.m_leftHandIKTarget), setup.Item.transform, setup.Meshes,
            [(InspectClipPart.Magazine, parts != null ? parts.m_aMag : null), (InspectClipPart.Sight, parts != null && parts.SightPart != null ? parts.SightPart.transform : null)], setup.Arms.m_anim);
    }

    // Developer entry for the consistency check (drive_cli.py call static:ForgeSkin.Plugin.Inspect DevMask <file.png>), author mode
    // only: the item camera draws, at the screen's size, only the item's counted meshes (Measure), black on white, to `file`, the
    // silhouette the offline render of the same frame is compared with. The frame's cameras and gun are in hands.jsonl.
    public static string DevMask(string file)
    {
        if (!ForgeSkinPlugin.Development.Value) return "refused: Development is off in ForgeSkin.cfg";
        if (_camera == null || _camera.WasCollected || _item == null || _item.WasCollected) return "refused: no motion is playing";
        if (!Measure(_item, out _, out _, out var kept)) return "refused: the item cannot be measured";
        var shader = Shader.Find("Hidden/Internal-Colored");
        if (shader == null) return "refused: no Hidden/Internal-Colored shader";
        var (w, h) = (UnityEngine.Screen.width, UnityEngine.Screen.height);
        var target = new RenderTexture(w, h, 24);
        // Each kept renderer drawn through the item camera's own view and projection with one material that writes zero whatever the
        // mesh's colour (the shader tints by vertex colour, black on some meshes) on a target cleared to white.
        var white = new Material(shader);
        white.SetInt("_SrcBlend", 0);
        white.SetInt("_DstBlend", 0);
        white.SetInt("_Cull", 0);
        white.SetInt("_ZWrite", 1);
        white.SetInt("_ZTest", 4);
        var buffer = new UnityEngine.Rendering.CommandBuffer();
        Texture2D? pixels = null;
        try
        {
            buffer.SetRenderTarget(target);
            buffer.ClearRenderTarget(true, true, Color.white);
            buffer.SetViewProjectionMatrices(_camera.worldToCameraMatrix, _camera.projectionMatrix);
            foreach (var k in kept)
                for (var sub = 0; sub < Math.Max(1, k.Mesh.sharedMaterials.Length); sub++) buffer.DrawRenderer(k.Mesh, white, sub, 0);
            Graphics.ExecuteCommandBuffer(buffer);
            pixels = new Texture2D(w, h, TextureFormat.RGB24, false);
            void Save(string path)
            {
                RenderTexture.active = target;
                pixels.ReadPixels(new Rect(0f, 0f, w, h), 0, 0);
                pixels.Apply();
                RenderTexture.active = null;
                File.WriteAllBytes(path, ImageConversion.EncodeToPNG(pixels));
            }
            Save(file);
            // Then the first-person arms over it (each drawn skinned mesh with the arms' right or left hand bone among its bones), to
            // `<file>-all.png`.
            var hands = InspectFingers.Body is { WasCollected: false } body
                ? new[] { body.GetBoneTransform(HumanBodyBones.RightHand), body.GetBoneTransform(HumanBodyBones.LeftHand) }.Where(t => t != null).Select(t => t.Pointer).ToHashSet()
                : [];
            var arms = UnityEngine.Object.FindObjectsOfType<SkinnedMeshRenderer>()
                .Where(s => s.enabled && s.gameObject.activeInHierarchy && s.sharedMesh != null && s.bones.Any(b => b != null && hands.Contains(b.Pointer))).ToList();
            buffer.Clear();
            buffer.SetRenderTarget(target);
            buffer.SetViewProjectionMatrices(_camera.worldToCameraMatrix, _camera.projectionMatrix);
            foreach (var s in arms)
                for (var sub = 0; sub < Math.Max(1, s.sharedMesh.subMeshCount); sub++) buffer.DrawRenderer(s, white, sub, 0);
            Graphics.ExecuteCommandBuffer(buffer);
            Save(Path.Combine(Path.GetDirectoryName(file)!, Path.GetFileNameWithoutExtension(file) + "-all.png"));
            // Beside it, the matrices it was drawn with (row by row): the camera's view and projection, each gun mesh's into the world in
            // Measure's order (DevGun's), and each arm mesh with its bones (into the world, and against their parent), so an offline
            // render can draw the very same frame.
            static string M(Matrix4x4 m)
            {
                float[] rows = [m.m00, m.m01, m.m02, m.m03, m.m10, m.m11, m.m12, m.m13,
                    m.m20, m.m21, m.m22, m.m23, m.m30, m.m31, m.m32, m.m33];
                return "[" + string.Join(",", rows.Select(x => x.ToString("R", System.Globalization.CultureInfo.InvariantCulture))) + "]";
            }
            static string N(string s) => "\"" + s.Replace("\\", "/").Replace("\"", "'") + "\"";
            static string V3(Vector3 v) => FormattableString.Invariant($"[{v.x:R},{v.y:R},{v.z:R}]");
            static string Q4(Quaternion q) => FormattableString.Invariant($"[{q.x:R},{q.y:R},{q.z:R},{q.w:R}]");
            string Arm(SkinnedMeshRenderer s)
            {
                var bones = s.bones;
                var poses = s.sharedMesh.bindposes;
                return $"{{\"renderer\":{N(s.name)},\"mesh\":{N(s.sharedMesh.name)},\"readable\":{(s.sharedMesh.isReadable ? "true" : "false")},\"toWorld\":{M(s.localToWorldMatrix)},\"bones\":["
                    + string.Join(",", Enumerable.Range(0, bones.Length).Select(i => bones[i] is { } b
                        ? $"{{\"name\":{N(b.name)},\"parent\":{N(b.parent != null ? b.parent.name : "")},\"toWorld\":{M(b.localToWorldMatrix)},\"at\":{V3(b.localPosition)},\"turn\":{Q4(b.localRotation)},\"scale\":{V3(b.localScale)}{(i < poses.Length ? $",\"bindpose\":{M(poses[i])}" : "")}}}"
                        : "null")) + "]}";
            }
            // What the offline poser needs beyond the bones: what drives the roll bones (every component on them, the game's
            // TargetTransform in full) and the finger clip's bone bases (ForgeCore JointPlayer.Base) with the arms' root turn, so the fingers' turns can be laid on the hand as the game lays them.
            var rolls = arms.SelectMany(s => s.bones).Where(b => b != null && b.name.Contains("Roll")).GroupBy(b => b.Pointer).Select(g => g.First())
                .Select(b => $"{{\"bone\":{N(b.name)},\"components\":[" + string.Join(",", b.GetComponents<Component>().Select(c => N(c.GetIl2CppType().FullName))) + "]"
                    // (The game's TargetTransform: the bone looks between two points, its up between two bones' axes.)
                    + (b.GetComponent<TargetTransforms.TargetTransform>() is { } tt
                        ? FormattableString.Invariant($",\"target\":{{\"enabled\":{(tt.enabled ? "true" : "false")},\"upA\":{N(tt.m_upTransformA != null ? tt.m_upTransformA.name : "")},\"upAxisA\":{(int)tt.m_upAxisA},\"upB\":{N(tt.m_upTransformB != null ? tt.m_upTransformB.name : "")},\"upAxisB\":{(int)tt.m_upAxisB},\"upBlend\":{tt.m_upBlend:R},\"lookA\":{N(tt.m_lookTransformA != null ? tt.m_lookTransformA.name : "")},\"lookB\":{N(tt.m_lookTransformB != null ? tt.m_lookTransformB.name : "")},\"lookBlend\":{tt.m_lookBlend:R}}}")
                        : "") + "}");
            var player = InspectFingers.Arms;
            var fingers = player != null
                ? $"{{\"root\":{Q4(player.Root.rotation)},\"joints\":[" + string.Join(",", Enumerable.Range(0, ClipRig.Count).Where(j => player.Bone(j) != null)
                    .Select(j => $"{{\"joint\":{N(ClipRig.Names[j])},\"parent\":{N(ClipRig.Parent[j] >= 0 ? ClipRig.Names[ClipRig.Parent[j]] : "")},\"bone\":{N(player.Bone(j)!.name)},\"base\":{Q4(U(player.Base(j)))}}}")) + "]}"
                : "null";
            // Each arm's FinalIK bone bases (BindArm) and the forearm's bend normal in the upper arm's axes with the forearm at its
            // default local turn (what the solver reads before each solve): the offline poser's arm calibration.
            static string Ik(Bend bend) => bend.Limb is { WasCollected: false } solver && bend.Fore is { } fore
                ? $"{{\"upperBasis\":{Q4(U(bend.Rig.UpperBasis))},\"foreBasis\":{Q4(U(bend.Rig.ForeBasis))},\"foreNormalInUpper\":{V3(solver.bone2.defaultLocalRotation * (Quaternion.Inverse(fore.rotation) * solver.bone2.GetBendNormalFromCurrentRotation()))}}}"
                : "null";
            File.WriteAllText(Path.ChangeExtension(file, ".json"), $"{{\"view\":{M(_camera.worldToCameraMatrix)},\"projection\":{M(_camera.projectionMatrix)},\"meshes\":["
                + string.Join(",", kept.Select(k => $"{{\"renderer\":{N(k.Mesh.name)},\"toWorld\":{M(k.Mesh.localToWorldMatrix)}}}")) + "],\"arms\":[" + string.Join(",", arms.Select(Arm))
                + "],\"rolls\":[" + string.Join(",", rolls) + $"],\"fingers\":{fingers},\"ik\":{{\"grip\":{Ik(_gripBend)},\"off\":{Ik(_offBend)}}}}}");
            return $"inspect mask: {kept.Count} meshes, {arms.Count} arm meshes ({string.Join(", ", arms.Select(a => a.sharedMesh.name + (a.sharedMesh.isReadable ? "" : " unreadable")))}), {w} x {h}, fov {_camera.fieldOfView:0.###} near {_camera.nearClipPlane:0.####} -> {file}";
        }
        finally
        {
            buffer.Release();
            UnityEngine.Object.Destroy(white);
            target.Release();
            UnityEngine.Object.Destroy(target);
            if (pixels != null) UnityEngine.Object.Destroy(pixels);
        }
    }

    public static string Release()
    {
        _hold = -1f;
        _holdMotion = null;
        Stop(cut: true);
        return "inspect hold: released";
    }

    public static string Keys()
    {
        if (_clip is not { } clip) return "inspect keys: no motion (" + (_why ?? "none") + ")";
        var inv = System.Globalization.CultureInfo.InvariantCulture;
        string Times(IEnumerable<InspectKey> keys) => string.Join(" ", keys.Select(k => k.Time.ToString("0.000", inv)));
        return $"inspect keys: {clip.Id} seconds {clip.Seconds.ToString("0.000", inv)} at {_time.ToString("0.000", inv)} gun {Times(clip.Gun)} grip {Times(clip.Grip)} off {Times(clip.Off)}";
    }

    // Puts the gun back over the clip's interruption time, or at once when the gun left the hands.
    static void Stop(bool cut = false)
    {
        if (_item == null) return;
        if (cut) Clear();
        else if (_stopped < 0f) _stopped = Frame.GameTime;
        _slot?.Clear();
        if (Players.Local is { WasCollected: false } local && Bodies.TryGetValue(local.Owner.Lookup, out var body)) body.Track.Stop(BodyFadeOut);
    }

    static void Clear()
    {
        _posePending = false;
        _posedFrame = -1;
        _displayBody = null;
        _idleOff = null;
        ResumeMelee();
        Unbend(_gripBend);
        Unbend(_offBend);
        _parts?.Restore();
        _parts = null;
        if (_headMoved && Players.Local is { WasCollected: false } local && local.FPSCamera != null) (local.FPSCamera.ItemAnimationPosition, local.FPSCamera.ItemAnimationRotation) = (Vec.Zero, Vec.Zero);
        _headMoved = false;
        InspectFingers.Stop();
        if (_gameFov >= 0f && _camera != null && !_camera.WasCollected) _camera.fieldOfView = _gameFov;
        _gameFov = -1f;
        _camera = null;
        _item = _view = _offTarget = _gripTarget = null;
        _lastLive = null;
        _clip = null;
        _sounds = [];
        _gunObject = null;
        _gun = IntPtr.Zero;
        _stopped = -1f;
    }

    static void Reset()
    {
        Clear();
        EndCapture("level ended or checkpoint reloaded");
        _wanted = -1f;
        _switchReturn = null;
        RestoreSwitchPose();
        _slot?.Clear();
        Bodies.Clear(); // the bodies are gone or rebuilt; ForgeCore stopped their clips
        InspectFingers.Forget();
    }

    // A teammate started or stopped a motion.
    static void Seen(ulong player, bool active)
    {
        if (active && _slot!.TryGet(player, out var state, out var start) && ForgeCore.Level.PlayerByLookup(player) is { } agent) Play(agent, state.Motion, start, self: false);
        else if (Bodies.TryGetValue(player, out var body)) { body.Track.Stop(BodyFadeOut); body.Sounds = []; }
    }

    // A player's body plays a motion's clip; a teammate's gun plays its sounds (the local player's are played by the motion itself).
    // A motion this machine does not have (another version of the plugin) is not shown on that body, said once.
    static void Play(PlayerAgent agent, uint number, float start, bool self)
    {
        var held = self || agent.Inventory == null ? null : agent.Inventory.WieldedItem;
        if (held != null) { var (heldGear, heldKind) = Identify(held); Set.Load(heldGear, heldKind); }   // that gun's motions, read once if not yet
        if (Set.Find(number) is not { } motion) { if (Told.Add(number)) ForgeSkinPlugin.Note($"inspect: motion {number:x8} of player {agent.Owner.Lookup} is not among this plugin's motions; that body shows none"); return; }
        var player = agent.Owner.Lookup;
        if (!Bodies.TryGetValue(player, out var body)) Bodies.Add(player, body = new Body());
        body.Sounds = [];
        var item = held;
        body.Pace = 1f;
        if (item != null && Gear(item) is var gear && (Kind(item, gear) ?? Unlisted) is var kind)
        {
            body.Pace = Set.Pace(kind);
            body.Sounds = InspectSounds.For(Set, motion, item, gear, kind, self: false);
            body.Gun = item.gameObject;
            body.Start = start;
            body.Next = 0;
            var elapsed = (Frame.GameTime - start) * body.Pace;
            while (body.Next < body.Sounds.Length && body.Sounds[body.Next].Time <= elapsed) body.Next++; // joined late: the past beats stay silent
        }
        if (body.Agent != agent.Pointer || body.Joints?.Root == null || body.Joints.Root.WasCollected)
        {
            body.Agent = agent.Pointer;
            body.Joints = Models.BindJoints(agent); // null logged once by ForgeCore: that body shows no inspect
        }
        if (body.Joints != null) body.Track = body.Joints.CrossFade(body.Track, Clip(motion, self ? _pace : body.Pace), new JointPlayback(start, false, Hand, 1f, BodyFadeIn, BodyFadeOut), BodyFadeOut);
    }
}
