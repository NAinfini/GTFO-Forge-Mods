using System;
using HarmonyLib;
using SNetwork;

namespace ForgeCore;

// The host sends StartPlaying only once. Vanilla ignores it if the client is still landing.
internal static class StartPlayingCatchUp
{
    private static bool _held, _due;
    private static pMasterCommand _command;
    private static Action<string>? _notice;

    internal static void Install(Action<string> notice)
    {
        Patches.Ensure(Modules.Landing, typeof(StartPlayingCatchUp));
        _notice = notice;
        GameEvents.StateChanged += StateChanged;
        GameEvents.LevelEnded += LevelCleanedUp;
        GameEvents.MasterChanged += MasterChanged;
    }

    [HarmonyPatch(typeof(GS_StopElevatorRide), nameof(GS_StopElevatorRide.OnMasterCommand))]
    [HarmonyPrefix]
    private static void Received(pMasterCommand __0)
    {
        try
        {
            if (__0.type != eMasterCommandType.StartPlaying || SNet.IsMaster) return;
            _command = __0;
            _held = true;
            Info("start-playing-deferred", "StartPlaying arrived in StopElevatorRide; it runs once the game enters ReadyToStartLevel.");
        }
        catch (Exception error) { Plugin.Logger.Error("start-playing-replay-failed", "Keeping StartPlaying failed: " + error); }
    }

    private static void StateChanged()
    {
        if (!_held) return;
        var next = GameEventSources.State;
        if (next == eGameStateName.ReadyToStartLevel) _due = true;
        else if (next != eGameStateName.StopElevatorRide) Discard("state " + next);
    }

    // Defer until the state event has reached every listener. A nested state change reverses their order.
    internal static void Update()
    {
        if (_due) Replay();
    }

    private static void Replay()
    {
        try
        {
            if (SNet.IsMaster || GameStateManager.CurrentStateName != eGameStateName.ReadyToStartLevel)
            {
                Discard("host or state changed");
                return;
            }
            _held = _due = false;
            GameStateManager.CurrentState.OnMasterCommand(_command);
            Info("start-playing-replayed", "StartPlaying handed to ReadyToStartLevel; state is now " + GameStateManager.CurrentStateName + ".");
        }
        catch (Exception error)
        {
            _held = _due = false;
            Plugin.Logger.Error("start-playing-replay-failed", "Handing StartPlaying to ReadyToStartLevel failed: " + error);
        }
    }

    private static void LevelCleanedUp() => Discard("level cleanup");
    private static void MasterChanged() => Discard("host changed");

    private static void Info(string code, string detail) { if (Log.Developer) _notice?.Invoke(code + ": " + detail); }

    private static void Discard(string reason)
    {
        if (!_held) return;
        _held = _due = false;
        Info("start-playing-discarded", "The kept StartPlaying was dropped (" + reason + ").");
    }
}
