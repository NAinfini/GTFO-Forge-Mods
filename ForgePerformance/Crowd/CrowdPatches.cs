using System;
using Enemies;
using HarmonyLib;

namespace ForgePerformance.Crowd;

internal static class CrowdPatches
{
    private static readonly Harmony Patcher = new("NAinfini.ForgePerformance.Crowd");
    internal static bool SyncHooked { get; private set; }
    internal static long SyncSkippedTotal;

    /// <summary>Takes every patch <see cref="Install"/> put on off again (the plugin's unload).</summary>
    internal static void Uninstall()
    {
        Patcher.UnpatchSelf();
        SyncHooked = false;
    }

    internal static void Install(Action<string> error)
        => SyncHooked = EntryAdmission.PatchClass(Patcher, typeof(SyncThrottle), error);

    // ClientHiddenSyncThrottle: an enemy the crowd tick listed (client, out of sight, far) runs the game's update one frame in
    // HiddenSyncInterval, staggered by its pointer. The host's own update returns at once and is never listed.
    [HarmonyPatch(typeof(EnemyTransformSync), nameof(EnemyTransformSync.Update))]
    private static class SyncThrottle
    {
        private static bool Prefix(EnemyTransformSync __instance)
        {
            var self = __instance.Pointer;
            if (CrowdSwitches.ClientHiddenSyncThrottle && CrowdLoad.ThrottledSyncs.Contains(self)
                && (CrowdLoad.Frame + (int)((self.ToInt64() >> 4) & 0xffff)) % CrowdSwitches.HiddenSyncInterval != 0)
            {
                SyncSkippedTotal++;
                return false;
            }
            return true;
        }
    }
}
