using System;
using System.Collections.Generic;
using Enemies;
using ForgeEnemy.Profile;
using ForgeEngine.Framework;
using UnityEngine;

namespace ForgeEnemy.Native;

/// <summary>
/// The per-life half of the look (<see cref="EnemyLookProfile"/>): the glow pulses, the propagated wake-up colour
/// and the tag marker (text, scales, blinks, marking while hibernating). Each is
/// started from the spawn path (<see cref="ApplyProfiles"/>) on every peer from the same documents, lives on the
/// tracked life's entry and goes with it on despawn or a world change.
///
/// The pulses and the marker blinks run on the kernel's own clock: the module's lifecycle observer already sees
/// every <c>TickAdvanced</c>, and the step reads the kernel tick and its rate, so no Unity update is patched. It
/// walks only when some loaded profile has a pulse or a blink, iterates the tracked lives without allocating and
/// writes only through the game's own entries: <c>EnemyAppearance.InterpolateGlow(Color, float)</c> (dump.cs
/// 535814) for a pulse and <c>CoroutineManager.BlinkIn(GameObject, float)</c> (579864) for a blink.
///
/// Every native member used here is named with its dump.cs line of build 20403457 where it is called.
/// </summary>
internal sealed partial class EnemyModule
{
    private bool _tickedLooks;
    private bool _propagateLooks;
    private double _pulseTicksPerSecond;
    private long _pulseRateWorld = -1;
    /// <summary>The game's propagated wake-up colour while one authored wake-up has it swapped out, restored when
    /// that wake-up returns.</summary>
    internal static readonly EnemyColorWindow<Vector4> WakeupWindow = new(
        static () => ES_HibernateWakeUp.m_propagatedWakeupColor,
        static color => ES_HibernateWakeUp.m_propagatedWakeupColor = color,
        static (written, saved) =>
        {
            if (ES_HibernateWakeUp.m_propagatedWakeupColor.Equals(written)) ES_HibernateWakeUp.m_propagatedWakeupColor = saved;
        }, static (left, right) => left.Equals(right));

    /// <summary>Starts the look's per-life state for one tracked life. Called from the spawn path after the
    /// spawn-time glow write, so a pulse lerps from the colour that write left.</summary>
    private void StartLook(EnemyAgent enemy, uint typeId, string? source, EnemyLookProfile look,
        EnemyAppearanceProfile? appearance)
    {
        if (look.AllowMarkingOnHibernate) AllowMarkingOnHibernate(enemy, typeId, source);
        if (!look.HasLifeState) return;
        if (!_entities.TryGetValue(enemy.GlobalID, out var entry) || entry.EnemyPointer != enemy.Pointer) return;
        var life = new EnemyLookLife(look, typeId, source);
        if (look.PropagateWakeupColor is { } propagate)
        {
            var color = ToColor(propagate);
            life.PropagateWakeup = new Vector4(color.r, color.g, color.b, color.a); // Vector4(float x4), dump.cs 266920
        }
        if (look.Pulses.Count != 0)
        {
            // The pulse lerps from `CharacterMaterialHandler.m_defaultGlowColor` (dump.cs 533340, a Vector4 whose x..w are
            // 266896-266899); a profile that authored the default glow colour set that colour at spawn instead.
            Color baseColor;
            if (appearance?.GlowColor is { } authored) baseColor = ToColor(authored);
            else if (enemy.MaterialHandler is { } handler) // EnemyAgent.MaterialHandler, dump.cs 662341
            {
                var fallback = handler.m_defaultGlowColor;
                baseColor = new Color(fallback.x, fallback.y, fallback.z, fallback.w); // Color(float x4), 265581
            }
            else
            {
                LookFailed(life, "pulse-default-glow-missing", "MaterialHandler");
                entry.Look = life;
                return;
            }
            life.Pulses = StartPulses(enemy, look, baseColor);
        }
        entry.Look = life;
    }

    /// <summary>`AllowMarkingOnHibernate`: the spawn writes `ScannerData.m_soundIndex = 0`, which the game's
    /// tagging reads to let a hibernating enemy be marked. The object is the agent's own (EnemyAgent.m_scannerData, with its
    /// per-enemy matrix, property block and update id, dump.cs 616388), not a block shared by type, so no undo entry is kept.</summary>
    private void AllowMarkingOnHibernate(EnemyAgent enemy, uint typeId, string? source)
    {
        var scanner = enemy.ScannerData; // EnemyAgent.get_ScannerData, dump.cs 662462
        if (scanner == null)
        {
            TypeRecord(RuntimeLogLevel.Error, EnemyLogCodes.AppearanceFailed, typeId, source, "scanner-data-missing", "ScannerData");
            return;
        }
        scanner.m_soundIndex = 0; // Gear.EnemyScannerDataObject.m_soundIndex, 616394
        TypeRecord(RuntimeLogLevel.Info, EnemyLogCodes.MarkerOnHibernate, typeId, source);
    }

    /// <summary>Called from the lifecycle observer on every kernel tick; a no-op unless a loaded profile has a
    /// pulse or a marker blink. The kernel's rate is read once per world (it throws `runtime-not-ready` until the
    /// host reports it).</summary>
    private void AdvanceLooks(RuntimeLifecycleSnapshot current)
    {
        if (!_tickedLooks || _entities.Count == 0) return;
        long tick = current.SimulationTick;
        if (tick < 0) return;
        if (_pulseRateWorld != current.WorldEpoch)
        {
            _pulseRateWorld = current.WorldEpoch;
            try { _pulseTicksPerSecond = _kernel.TicksPerSecond; }
            catch (RuntimeContractException error)
            {
                // The host reports the rate when it begins the world, before the first tick; a world without one
                // cannot time a pulse, and says so once instead of every tick.
                _pulseTicksPerSecond = 0d;
                if (Log.Logs(RuntimeLogLevel.Error))
                    Log.Write(RuntimeLogLevel.Error, EnemyLogCodes.AppearanceFailed, new RuntimeLogFacts
                    {
                        Values = new[] { RuntimeLogValue.Of("reason", "pulse-clock-unknown"), RuntimeLogValue.Of("code", error.Code) }
                    });
            }
        }
        if (!(_pulseTicksPerSecond > 0d)) return;
        double now = tick / _pulseTicksPerSecond;
        foreach (var entry in _entities.Values)
        {
            if (entry.Look is not { } life) continue;
            if (life.Pulses is { } pulses)
            {
                try { StepPulses(entry.Enemy, pulses, now); }
                catch (Exception error)
                {
                    EnemyLog.Contained(error);
                    // A native read that throws stops this life's pulses instead of repeating the failure each tick.
                    life.Pulses = null;
                    LookFailed(life, "pulse-native-error", error.GetType().Name);
                }
            }
            if (life.Blink is { } blink)
            {
                try { StepBlink(life, blink, now); }
                catch (Exception error)
                {
                    EnemyLog.Contained(error);
                    life.Blink = null;
                    LookFailed(life, "marker-blink-native-error", error.GetType().Name);
                }
            }
        }
    }

    /// <summary>How long the glow takes back to its resting colour when an enemy leaves the modes its pulses play in.</summary>
    private const float GlowReturnSeconds = 0.5f;
    /// <summary>The shortest round, so that no authored duration overflows the beat count; a tick is longer than this.</summary>
    private const double ShortestRound = 0.001d;

    /// <summary>The running state of one life's pulses: every colour, length and offset is worked out here, once.</summary>
    private static EnemyLookPulses StartPulses(EnemyAgent enemy, EnemyLookProfile look, Color restColor)
    {
        var tracks = new List<EnemyPulseTrack>(look.Pulses.Count);
        for (int index = 0; index < look.Pulses.Count; index++)
        {
            var pulse = look.Pulses[index];
            var levels = pulse.Pattern.Levels;
            if (levels.Length == 0) continue; // only pauses: the glow never moves
            var full = ToColor(pulse.Color);
            var colors = new Color[levels.Length];
            for (int move = 0; move < levels.Length; move++) colors[move] = Mix(restColor, full, levels[move]);
            double offset = pulse.RandomizeTime ? ForgeCore.DeterministicRandom.Unit(enemy.GlobalID, (ulong)index) : 0d;
            tracks.Add(new EnemyPulseTrack(pulse, colors, Math.Max(pulse.Duration, ShortestRound), offset));
        }
        return new EnemyLookPulses(enemy, restColor, tracks.ToArray());
    }

    /// <summary>One kernel tick of one life's pulses. A round runs on the world's clock whether it shows or not, so enemies
    /// without `RandomizeTime` stay in step, and a pulse that returns joins the round where it is by now. Nothing jumps on
    /// either side: `InterpolateGlow` always starts from the colour on screen. When several pulses play at once, the latest
    /// move shows.</summary>
    private static void StepPulses(EnemyAgent enemy, EnemyLookPulses pulses, double now)
    {
        bool alive = enemy.Alive; // EnemyAgent.get_Alive, dump.cs 662454
        int mode = (int)pulses.Ai.Mode; // AgentAI.get_Mode, 680884
        bool? gameDrives = null;
        bool playing = false;
        foreach (var track in pulses.Tracks)
        {
            // A dead enemy keeps the mode it died in, so its mode says nothing: `KeepOnDead` or the authored "after death" decides.
            var pulse = track.Pulse;
            bool plays = alive ? pulse.Modes.Includes(mode) : pulse.KeepOnDead || pulse.Modes.AfterDeath;
            if (!plays || !pulse.AlwaysPulse && (gameDrives ??= GameDrivesGlow(pulses)))
            {
                track.Shown = EnemyPulseTrack.Nothing;
                continue;
            }
            playing = true;
            // The move number counts rounds too, so a glow the game reset without a state change comes back within one round.
            long move = pulse.Pattern.MoveAt(now / track.Round + track.Offset);
            if (move == track.Shown) continue;
            track.Shown = move;
            int count = track.Colors.Length;
            pulses.Appearance.InterpolateGlow(track.Colors[(int)((move + count) % count)], track.MoveSeconds); // 535814
        }
        // The game returns the glow itself after its own states and at death; only a plain change of mode leaves a pulse colour standing.
        if (pulses.Lit && !playing && alive && !(gameDrives ?? GameDrivesGlow(pulses)))
            pulses.Appearance.InterpolateGlow(pulses.RestColor, GlowReturnSeconds);
        pulses.Lit = playing;
    }

    /// <summary>Whether the game is using the glow to show what the enemy does. These are the states whose code calls
    /// `InterpolateGlow` in build 20403457; a plain `Scream`, `TankAttack` and `StrikerMelee` do not. A sleeper's glow is the
    /// game's while it detects someone or its heartbeat runs, a scout's while its feelers are out.</summary>
    private static bool GameDrivesGlow(EnemyLookPulses pulses)
    {
        switch (pulses.Locomotion.CurrentStateEnum) // EnemyLocomotion.get_CurrentStateEnum, dump.cs 663114
        {
            case ES_StateEnum.HibernateWakeUp:
            case ES_StateEnum.ScoutScream:
            case ES_StateEnum.StrikerAttack:
            case ES_StateEnum.ShooterAttack:
            case ES_StateEnum.ShooterAttackFlyer:
            case ES_StateEnum.TankMultiTargetAttack:
                return true;
            case ES_StateEnum.Hibernate:
                // EnemyAgent.IsHibernationDetecting 662390, ES_Hibernate.m_heartbeatLength 664367, m_heartbeatActive 664382
                return pulses.Enemy.IsHibernationDetecting || pulses.Sleep.m_heartbeatLength > 0f || pulses.Sleep.m_heartbeatActive;
            case ES_StateEnum.ScoutDetection:
                pulses.Feelers = pulses.Scout.m_antennaDetection; // ES_ScoutDetection, 537884
                return pulses.Feelers != null && pulses.Feelers.m_wantsToHaveTendrils; // 659537
            default:
                return false;
        }
    }

    /// <summary>The marker of one life was placed, or placed again, with `BlinkIn` or `Blink` authored: the blinking starts
    /// over for the new marker. <see cref="StepBlink"/> does the rest.</summary>
    private void StartBlink(EnemyAgent enemy, EnemyLookLife life, EnemyMarkerProfile profile, NavMarkerComponent icon)
    {
        double window = 0d;
        if (profile.Blink is { } blink)
        {
            if (enemy.EnemyBalancingData is { } balancing) // EnemyAgent.EnemyBalancingData 662365, TagTime 622572
                window = Math.Min(blink.Duration, balancing.TagTime);
            else LookFailed(life, "marker-blink-window-unknown", "EnemyBalancingData");
        }
        life.Blink = new EnemyMarkerBlinkRun(enemy.GlobalID, icon, window > 0d ? profile.Blink : null, window, profile.BlinkIn);
    }

    /// <summary>One kernel tick of one marker's blinks. The game shows a new marker a random 0.1-0.5 s after placing it, and
    /// only while the enemy is on screen: the first blink waits for the player to be able to see it, a later one that falls
    /// off screen is passed over. A blink is the game's own quick flicker, the one its menus use.</summary>
    private static void StepBlink(EnemyLookLife life, EnemyMarkerBlinkRun run, double now)
    {
        if (run.IconObject == null) { life.Blink = null; return; } // the marker is gone
        if (!run.Started)
        {
            run.Started = true;
            run.EndsAt = now + run.Window;
            run.At = now;
            if (!run.Appearing) { Rest(life, run, now); return; }
        }
        if (now < run.At) return;
        if (run.Flickering)
        {
            run.Flickering = false;
            // The flicker ends by switching the icon on, even when the marker left the screen meanwhile.
            if (!run.Icon.m_enabled) run.IconObject.SetActive(false); // NavMarkerComponent.m_enabled, dump.cs 552787
        }
        else if (run.IconObject.activeInHierarchy)
        {
            run.Appearing = false;
            CoroutineManager.BlinkIn(run.IconObject, 0f); // 579864
            run.Flickering = true;
            run.At = now + EnemyMarkerBlinkRun.FlickerSeconds;
            return;
        }
        else if (run.Appearing) return;
        Rest(life, run, now);
    }

    /// <summary>Waits out one random gap, or ends the blinking when the next blink would not fit in its time.</summary>
    private static void Rest(EnemyLookLife life, EnemyMarkerBlinkRun run, double now)
    {
        run.At = now + run.NextGap();
        if (run.At + EnemyMarkerBlinkRun.FlickerSeconds > run.EndsAt) life.Blink = null;
    }

    /// <summary>`EnemyAgent.SyncPlaceNavMarkerTag` (dump.cs 662718) placed the tag marker. The icon is swapped first
    /// (its sprite is the game's own asset of that shape), then the marker's colour and the icon part's size are written,
    /// then the blinks start.</summary>
    internal void MarkerPlaced(EnemyAgent? enemy)
    {
        if (!TryLook(enemy, out var life) || life.Profile.Marker is not { } profile) return;
        var marker = enemy!.m_tagMarker; // EnemyAgent.m_tagMarker, dump.cs 662421
        if (marker == null)
        {
            LookFailed(life, "marker-missing", "m_tagMarker");
            return;
        }
        bool iconApplied = profile.Icon == EnemyMarkerIcon.Vanilla || SwapMarkerIcon(life, marker.m_enemySubObj, profile.Icon); // NavMarker.m_enemySubObj, 552446
        if (profile.Color is { } color) marker.SetColor(ToColor(color)); // NavMarker.SetColor(Color), 552626
        if (profile.SpriteScale is float spriteScale) ScaleSubObject(marker.m_enemySubObj, spriteScale, life, "m_enemySubObj");
        if (profile.BlinkIn || profile.Blink != null)
        {
            var sprite = marker.m_enemySubObj;
            if (sprite == null)
            {
                LookFailed(life, "marker-missing", "m_enemySubObj");
                return;
            }
            StartBlink(enemy, life, profile, sprite);
        }
        // An unauthored scale is written as -1: the marker kept the game's.
        if (TypeRecordDue(RuntimeLogLevel.Info, EnemyLogCodes.MarkerStyled, life.TypeId))
            WriteTypeRecord(RuntimeLogLevel.Info, EnemyLogCodes.MarkerStyled, life.TypeId, life.Source, null, null, new[]
            {
                RuntimeLogValue.Of("icon", EnemyMarkerIcons.Name(profile.Icon)), RuntimeLogValue.Of("iconApplied", iconApplied),
                RuntimeLogValue.Of("blinkIn", profile.BlinkIn), RuntimeLogValue.Of("blink", profile.Blink != null),
                RuntimeLogValue.Of("color", profile.Color != null), RuntimeLogValue.Of("spriteScale", (double)(profile.SpriteScale ?? -1f))
            });
    }

    /// <summary>One refused look write for a life's type, once per type, reason and detail.</summary>
    private void LookFailed(EnemyLookLife life, string reason, string detail)
        => TypeRecord(RuntimeLogLevel.Error, EnemyLogCodes.AppearanceFailed, life.TypeId, life.Source, reason, detail);

    /// <summary>`SpriteScale` is a multiple of the icon part's own scale, which the game sets per prefab (about 54): the
    /// scale the part had when this marker was first placed is kept, so a marker placed again is not scaled twice.</summary>
    private void ScaleSubObject(NavMarkerComponent? part, float scale, EnemyLookLife life, string member)
    {
        if (part == null)
        {
            LookFailed(life, "marker-missing", member);
            return;
        }
        var transform = part.transform; // Component.get_transform 267894
        int id = part.GetInstanceID();
        if (life.SpriteBaseId != id)
        {
            life.SpriteBase = transform.localScale; // Transform.get_localScale
            life.SpriteBaseId = id;
        }
        var own = life.SpriteBase;
        transform.localScale = new Vector3(own.x * scale, own.y * scale, own.z * scale); // Transform.set_localScale 271040, Vector3(float x3) 266109
    }
    /// <summary>`ES_HibernateWakeUp.DoWakeup` (dump.cs 664518) is starting. For a propagated wake-up of a life
    /// whose type authored `PropagateWakeupColor`, the game's one static colour (`m_propagatedWakeupColor`, 664488)
    /// — which `DoWakeup` passes to the glow on that path — is swapped for the authored one until the call returns,
    /// so a nested vanilla wake-up keeps the baseline. The call's finalizer closes its own scope on exceptions.</summary>
    internal EnemyColorWindow<Vector4>.Scope WakeupStarting(ES_HibernateWakeUp? state, bool isPropagatedWakeup)
    {
        if (!_propagateLooks || !isPropagatedWakeup || state == null) return WakeupWindow.Enter(null);
        var owner = state.m_enemyAgent; // ES_Base.m_enemyAgent, dump.cs 663281
        if (!TryLook(owner, out var life) || life.PropagateWakeup is not { } color) return WakeupWindow.Enter(null);
        TypeRecord(RuntimeLogLevel.Info, EnemyLogCodes.PropagateWakeupColor, life.TypeId, life.Source);
        return WakeupWindow.Enter(color);
    }

    /// <summary>World/owner teardown: close remaining native call windows and release only owned instance writes.</summary>
    internal void ClearLooks(bool releaseInstanceAppearance)
    {
        WakeupWindow.Clear();
        ScreamWindow.Clear();
        if (releaseInstanceAppearance) ClearInstanceAppearance();
    }

    private bool TryLook(EnemyAgent? enemy, out EnemyLookLife life)
    {
        life = null!;
        if (enemy == null || !_entities.TryGetValue(enemy.GlobalID, out var entry) || entry.EnemyPointer != enemy.Pointer
            || entry.Look is not { } found) return false;
        life = found;
        return true;
    }

    /// <summary>Unclamped, because glow colours are HDR.</summary>
    private static Color Mix(Color from, Color to, float share)
        => new(from.r + (to.r - from.r) * share, from.g + (to.g - from.g) * share, from.b + (to.b - from.b) * share, from.a + (to.a - from.a) * share);

    private static Color ToColor(float[] color) => new(color[0], color[1], color[2], color.Length > 3 ? color[3] : 1f);
}

/// <summary>One tracked life's look state.</summary>
internal sealed class EnemyLookLife
{
    internal EnemyLookLife(EnemyLookProfile profile, uint typeId, string? source)
    {
        Profile = profile; TypeId = typeId; Source = source;
    }

    internal EnemyLookProfile Profile { get; }
    /// <summary>The life's enemy type and the profile file it came from, which every look record names.</summary>
    internal uint TypeId { get; }
    internal string? Source { get; }
    internal EnemyLookPulses? Pulses { get; set; }
    /// <summary>The authored propagated wake-up colour as the vector the game's static holds.</summary>
    internal Vector4? PropagateWakeup { get; set; }
    /// <summary>The blinking of the marker standing now; null when it has none, or none left.</summary>
    internal EnemyMarkerBlinkRun? Blink { get; set; }
    /// <summary>The icon part's own scale when this life's marker was first placed, and the part it belongs to.</summary>
    internal Vector3 SpriteBase { get; set; }
    internal int SpriteBaseId { get; set; }
}

/// <summary>The running state of one life's pulses. The game's objects are held here because every read of one through its owner
/// makes a new wrapper object once the last is collected.</summary>
internal sealed class EnemyLookPulses
{
    internal EnemyLookPulses(EnemyAgent enemy, Color restColor, EnemyPulseTrack[] tracks)
    {
        Enemy = enemy; Ai = enemy.AI; Locomotion = enemy.Locomotion; Appearance = enemy.Appearance;
        Sleep = Locomotion.Hibernate; Scout = Locomotion.ScoutDetection; // EnemyLocomotion, dump.cs 663046 and 663044
        RestColor = restColor; Tracks = tracks;
    }

    internal EnemyAgent Enemy { get; }
    internal EnemyAI Ai { get; }
    internal EnemyLocomotion Locomotion { get; }
    internal EnemyAppearance Appearance { get; }
    internal ES_Hibernate Sleep { get; }
    internal ES_ScoutDetection Scout { get; }
    internal ScoutAntennaDetection? Feelers { get; set; }
    internal Color RestColor { get; }
    internal EnemyPulseTrack[] Tracks { get; }
    /// <summary>Whether a pulse showed on the last tick.</summary>
    internal bool Lit { get; set; }
}

/// <summary>One pulse of one life.</summary>
internal sealed class EnemyPulseTrack
{
    internal const long Nothing = long.MinValue;

    internal EnemyPulseTrack(EnemyPulseProfile pulse, Color[] colors, double round, double offset)
    {
        Pulse = pulse; Colors = colors; Round = round; Offset = offset;
        MoveSeconds = EnemyNativeProfile.GlowSeconds((float)(pulse.Pattern.Beat * round));
    }

    internal EnemyPulseProfile Pulse { get; }
    /// <summary>The colour of each of the pattern's moves.</summary>
    internal Color[] Colors { get; }
    internal double Round { get; }
    /// <summary>How far into the round this life is ahead of the world's clock, in rounds.</summary>
    internal double Offset { get; }
    internal float MoveSeconds { get; }
    /// <summary>The move last handed to the game, or <see cref="Nothing"/> while the pulse is not showing.</summary>
    internal long Shown { get; set; } = Nothing;
}

/// <summary>The blinking of one placed marker. All times are in seconds of the world's clock.</summary>
internal sealed class EnemyMarkerBlinkRun
{
    /// <summary>The game's flicker takes 0.33 s (`CoroutineManager.BlinkDuration`) and a last frame; the next step waits for both.</summary>
    internal const double FlickerSeconds = 0.5d;
    /// <summary>Keeps the gaps apart from the pulse offsets, which draw from the same enemy id from 0 up.</summary>
    private const ulong FirstDraw = 1UL << 32;

    private readonly ulong _enemy;
    private readonly EnemyMarkerBlink? _repeat;
    private ulong _draws;

    internal EnemyMarkerBlinkRun(ushort enemy, NavMarkerComponent icon, EnemyMarkerBlink? repeat, double window, bool appearing)
    {
        _enemy = enemy; _repeat = repeat;
        Icon = icon; IconObject = icon.gameObject; Window = window; Appearing = appearing;
    }

    internal NavMarkerComponent Icon { get; }
    internal GameObject IconObject { get; }
    internal double Window { get; }
    internal bool Started { get; set; }
    /// <summary>`BlinkIn` is still to come.</summary>
    internal bool Appearing { get; set; }
    internal bool Flickering { get; set; }
    internal double EndsAt { get; set; }
    internal double At { get; set; }

    /// <summary>A random rest within the author's range, the same on every peer; without `Blink` there is no next one.</summary>
    internal double NextGap() => _repeat == null ? double.PositiveInfinity
        : _repeat.MinDelay + (_repeat.MaxDelay - _repeat.MinDelay) * ForgeCore.DeterministicRandom.Unit(_enemy, FirstDraw + _draws++);
}
