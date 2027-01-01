using System;
using HarmonyLib;
using SNetwork;

namespace ForgeCore;

/// <summary>A host that quit or crashed without saying goodbye is replaced only once every player in the session, except the host, this
/// machine and players marked <c>HasTimedOut</c>, reports a bad connection with it (<c>SNet_MasterManager.Update</c>). Every later step of
/// the migration skips bots; this one does not, and a bot never reports, so a session with a bot waited for good. The host ran the bots,
/// so they are marked timed out with it. Nothing else reads the mark on a player who is not the host: it neither removes the bot nor
/// needs taking back when the host returns. Players are never marked: one who still hears the host holds the migration back as before.</summary>
internal static class HostLossWithBots
{
    private static Action<string>? _notice;

    internal static void Install(Action<string> notice)
    {
        Patches.Ensure(Modules.HostTimeout, typeof(HostLossWithBots));
        _notice = notice;
    }

    // The game inlines TryStartOnBadConnectionWithMaster here, so this is the entry that can be patched.
    [HarmonyPatch(typeof(SNet_SessionHub), nameof(SNet_SessionHub.TimeoutPlayer), new[] { typeof(ulong) })]
    [HarmonyPostfix]
    private static void TimedOut()
    {
        try
        {
            if (SNet.IsMaster || !SNet.HasMaster || !SNet.Master.HasTimedOut) return;
            var players = SNet.SessionHub.PlayersInSession;
            var bots = 0;
            for (var i = 0; i < players.Count; i++)
            {
                var player = players[i];
                if (player == null || !player.IsBot || player.HasTimedOut) continue;
                player.HasTimedOut = true;
                bots++;
            }
            if (bots > 0) Info("host-timeout-bots-skipped", "The host timed out; " + bots + " bot(s) no longer hold back the choice of a new host.");
        }
        catch (Exception error) { Plugin.Logger.Error("host-timeout-bots-failed", "The host timed out and the session's bots could not be left out; no new host may be chosen: " + error); }
    }

    private static void Info(string code, string detail) { if (Log.Developer) _notice?.Invoke(code + ": " + detail); }
}
