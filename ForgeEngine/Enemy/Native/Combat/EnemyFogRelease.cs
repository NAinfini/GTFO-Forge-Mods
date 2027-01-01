using System;
using System.Collections.Generic;
using Enemies;
using ForgeEngine.Framework;
using ForgeEngine.Network;
using HarmonyLib;

namespace ForgeEnemy.Native;

/// <summary>
/// Makes a fog sphere the host released appear for everyone, once.
///
/// The game tells the other players only to enter <c>ES_TriggerFogSphere</c>, whose next update releases the sphere (build 20403457). That is
/// lost when the packet is (it goes out on the lossy channel), when the enemy's current state refuses to be left, and when the host's next
/// move packet replaces the state before its update ran; nothing sends it again and nothing is logged. So the host announces each sphere
/// that really appeared on the engine's reliable channel, and a client releases exactly those, whatever the enemy is doing. The fog state
/// itself does nothing else on a client but the sound, which is played with the sphere, so there it is only left again.
/// </summary>
internal sealed partial class EnemyModule
{
    /// <summary>How long an announced sphere waits for an enemy this machine has not finished building.</summary>
    private const long FogWaitMilliseconds = 10_000;

    private struct WaitingFog { internal ushort Enemy; internal long Until; }

    private readonly List<WaitingFog> _waitingFog = new();

    /// <summary>The host released a sphere from the enemy with this native id.</summary>
    internal void FogSphereAnnounced(ushort enemy)
    {
        CheckThread();
        if (ReleaseFog(enemy) != null) _waitingFog.Add(new WaitingFog { Enemy = enemy, Until = Environment.TickCount64 + FogWaitMilliseconds });
    }

    internal void ReleaseWaitingFogInFrame()
    {
        for (int index = _waitingFog.Count - 1; index >= 0; index--)
        {
            var waiting = _waitingFog[index];
            var missing = ReleaseFog(waiting.Enemy);
            if (missing != null && Environment.TickCount64 < waiting.Until) continue;
            _waitingFog.RemoveAt(index);
            if (missing != null) FogSphereMissing(waiting.Enemy, missing);
        }
    }

    /// <summary>Releases the sphere now, or answers what this machine does not have yet. A release the game refuses is not tried again:
    /// <see cref="EnemyFogReleasedHook"/> reports it.</summary>
    private string? ReleaseFog(ushort id)
    {
        if (!_entities.TryGetValue(id, out var entry) || !IsLive(entry)) return "enemy-absent";
        var locomotion = entry.Enemy.Locomotion;
        var ability = locomotion == null ? null : locomotion.TriggerFogSphere?.m_fogSphereAbility;
        if (ability == null || ability.m_activeFogSpheres == null || ability.m_owner == null) return "fog-ability-absent";
        try
        {
            entry.Enemy.Sound?.Post(AK.EVENTS.BIRTHER_FOG_BALL_APPEAR, true);
            ability.DoTrigger();
        }
        catch (Exception error)
        {
            NativeFault.Note("enemy.fog.release", error);
            FogSphereMissing(id, "native-failed");
        }
        return null;
    }

    internal void FogSphereShown(ushort enemy, bool announced)
    {
        if (!Log.Logs(RuntimeLogLevel.Info)) return;
        Log.Write(RuntimeLogLevel.Info, EnemyLogCodes.FogSphereShown, new RuntimeLogFacts
        {
            Values = new[] { RuntimeLogValue.Of("enemy", (long)enemy), RuntimeLogValue.Of("side", announced ? "host" : "client") }
        });
    }

    internal void FogSphereMissing(ushort enemy, string reason)
    {
        if (!Log.Logs(RuntimeLogLevel.Error)) return;
        Log.Write(RuntimeLogLevel.Error, EnemyLogCodes.FogSphereMissing, new RuntimeLogFacts
        {
            Values = new[] { RuntimeLogValue.Of("enemy", (long)enemy), RuntimeLogValue.Of("reason", reason) }
        });
    }
}

/// <summary><c>ES_TriggerFogSphere.CommonUpdate()</c> (0x155D010): the fog state's one update on every machine. A client whose host announces
/// its spheres only leaves the state here, as the game does at the end of the same function.</summary>
[HarmonyPatch(typeof(ES_TriggerFogSphere), nameof(ES_TriggerFogSphere.CommonUpdate))]
internal static class EnemyFogClientState
{
    [HarmonyPrefix]
    private static bool Prefix(ES_TriggerFogSphere __instance)
    {
        if (EnemyHost.Offer(EnemyFeature.Fog) == null || EngineNet.Current is not { HostAnnounces: true }) return true;
        __instance.m_locomotion.ChangeState(ES_StateEnum.PathMove);
        return false;
    }
}
