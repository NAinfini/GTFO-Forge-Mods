using System;
using System.Collections.Generic;
using BoosterImplants;
using DropServer;
using GameData;
using HarmonyLib;

namespace ForgeCore;

/// <summary>Local clears for delegated Rundowns. The game still applies each Rundown's unlock rules. Main thread only.</summary>
public static class Progression
{
    /// <summary>Raised on this machine after one of its clears was recorded.</summary>
    public static event Action<ExpeditionClear>? Cleared;

    /// <summary>What this machine recorded for one level: <paramref name="tier"/> 1 = A … 5 = E, <paramref name="index"/> its place in the tier from 0.</summary>
    public static ExpeditionProgress Get(uint rundownId, int tier, int index)
        => ProgressionBook.Get(rundownId, RundownManager.GetRundownProgressionExpeditionKey((eRundownTier)tier, index));

    /// <summary>Forgets every clear of one Rundown on this machine and asks the game to read its progress again.</summary>
    public static void Reset(uint rundownId)
    {
        ProgressionBook.Reset(rundownId);
        RundownManager.Current?.RequestRundownProgressionUpdate();
    }

    private static readonly Dictionary<uint, (bool Permanent, int Leases)> Supplied = new();
    private static bool _hooksInstalled;

    /// <summary>Delegates this package's own Rundown for the rest of the process.</summary>
    public static void SuppliedByMod(uint rundownId)
    {
        if (EnsureHooks()) Supplied[rundownId] = (true, Supplied.GetValueOrDefault(rundownId).Leases);
    }

    /// <summary>Delegates a reloadable Rundown until disposal. Null means the game kept control of progress.</summary>
    public static IDisposable? SupplyWhileLoaded(uint rundownId)
    {
        if (!EnsureHooks()) return null;
        var current = Supplied.GetValueOrDefault(rundownId);
        Supplied[rundownId] = (current.Permanent, current.Leases + 1);
        return new Subscription(() =>
        {
            var remaining = Supplied[rundownId];
            if (remaining.Permanent || remaining.Leases > 1)
            {
                Supplied[rundownId] = (remaining.Permanent, remaining.Leases - 1);
                return;
            }
            Supplied.Remove(rundownId);
            if (_pending?.Id == rundownId) _pending = null;
        });
    }

    private static bool EnsureHooks()
    {
        if (_hooksInstalled) return true;
        IDisposable? subscription = null;
        try
        {
            subscription = GameHooks.ExpeditionEnded.After(Ended);
            Patches.Ensure(Modules.Progression, typeof(ProgressionHook));
            _hooksInstalled = true;
            return true;
        }
        catch (Exception error)
        {
            try { subscription?.Dispose(); }
            catch (Exception cleanup) { error = new AggregateException(error, cleanup); }
            Plugin.Logger.ErrorOnce("core-progression-hook", "Local progress unavailable. The game keeps handling progress requests: " + error);
            return false;
        }
    }

    internal static bool IsCustom(uint rundownId) => Supplied.ContainsKey(rundownId);

    /// <summary>The game ended an expedition on this machine (every peer passes through its own success state): a success is recorded.</summary>
    private static void Ended(ExpeditionEndState end, bool ran)
    {
        if (!ran || end != ExpeditionEndState.Success) return;
        if (!RundownManager.TryGetIdFromLocalRundownKey(RundownManager.ActiveRundownKey, out uint rundownId) || rundownId == 0 || !IsCustom(rundownId)) return;
        var level = RundownManager.ActiveExpedition;
        if (level == null || level.ExcludeFromProgression) return;
        var active = RundownManager.GetActiveExpeditionData();
        var state = WardenObjectiveManager.CurrentState;
        bool secondary = RundownManager.HasSecondaryLayer(level) && state.second_status == eWardenObjectiveStatus.WardenObjectiveItemSolved;
        bool third = RundownManager.HasThirdLayer(level) && state.third_status == eWardenObjectiveStatus.WardenObjectiveItemSolved;
        bool all = RundownManager.HasAllCompletetionPossibility(level)
            && (secondary || !RundownManager.HasSecondaryLayer(level)) && (third || !RundownManager.HasThirdLayer(level));
        var clear = new ExpeditionClear(rundownId, (int)active.tier, active.expeditionIndex, true, secondary, third, all, all && NoBoosterNoCheckpoint());
        ProgressionBook.Record(clear, RundownManager.GetRundownProgressionExpeditionKey(active.tier, active.expeditionIndex),
            RundownDataBlock.GetBlock(rundownId)?.name ?? "");
        try { Cleared?.Invoke(clear); }
        catch (Exception error) { Plugin.Logger.ErrorOnce("core-progression-cleared-handler-failed", "A Progression.Cleared handler failed: " + error); }
    }

    private static bool NoBoosterNoCheckpoint()
    {
        if (CheckpointManager.CheckpointUsage != 0) return false;
        var players = BoosterImplantManager.Current?.m_boosterPlayers;
        if (players == null) return true;
        foreach (var player in players)
        {
            var implants = player?.BoosterImplantDatas;
            if (implants == null) continue;
            foreach (var implant in implants)
                if (implant.BoosterImplantID != 0) return false;
        }
        return true;
    }

    private static (RundownManager Manager, string Key, uint Id, bool Current)? _pending;
    private static bool _pumping;

    /// <summary>Every progress request passes here first (any key). A custom Rundown's request is taken (true) and answered on a later frame
    /// by <see cref="Deliver"/>, as the drop server's answer arrives: every page caller asks before it places the Rundown it asked for, and
    /// the page's progress handler reads that placement. Like the game's single request task, a newer request replaces one not yet
    /// answered; any other key goes on to the drop server and drops the pending one.</summary>
    internal static bool Request(RundownManager manager, string? rundownKey, bool updateCurrentRundown)
    {
        if (rundownKey == null || !RundownManager.TryGetIdFromLocalRundownKey(rundownKey, out uint rundownId) || rundownId == 0 || !IsCustom(rundownId))
        {
            _pending = null;
            return false;
        }
        _pending = (manager, rundownKey, rundownId, updateCurrentRundown);
        if (!_pumping) { _pumping = true; Frame.OnUpdate(Plugin.Id, Deliver); }
        return true;
    }

    private static void Deliver()
    {
        if (_pending is not { } request) return;
        _pending = null;
        try { Answer(request.Manager, request.Key, request.Id, request.Current); }
        catch (Exception error) { Plugin.Logger.ErrorOnce("core-progression-supply-failed", "Local progress could not be handed to the game; the Rundown shows no progress: " + error); }
    }

    /// <summary>A <c>Local_</c> Rundown's progress answered from this machine's records (through the game's own
    /// <c>RundownProgression.UpdateExpeditionCompletion</c>) to the game's own <c>SetPlayerRundownProgression</c>, which stores it,
    /// aggregates the unlocks and refreshes the page as for a drop server answer. Nothing is sent, so the same path runs online, offline
    /// and without a login.</summary>
    private static void Answer(RundownManager manager, string rundownKey, uint rundownId, bool updateCurrentRundown)
    {
        var native = new RundownProgression { Expeditions = new Il2CppSystem.Collections.Generic.Dictionary<string, RundownProgression.Expedition>() };
        foreach (var (key, c) in ProgressionBook.Expeditions(rundownId))
            for (int i = 0; i < c.main; i++)
            {
                var mask = ExpeditionLayerMask.Main | (i < c.secondary ? ExpeditionLayerMask.Secondary : 0) | (i < c.third ? ExpeditionLayerMask.Third : 0);
                native.UpdateExpeditionCompletion(key, mask, i < c.allClear);
            }
        manager.SetPlayerRundownProgression(new DropServerManager.RundownProgressionResponse
        {
            rundownName = rundownKey,
            rundownProgression = native,
            updateCurrentRundown = updateCurrentRundown
        });
    }
}

/// <summary>All progress requests enter here before the game contacts the drop server.</summary>
internal static class ProgressionHook
{
    [HarmonyPatch(typeof(RundownManager), "UpdateRundownProgression")]
    [HarmonyPrefix]
    [HarmonyPriority(Priority.First)]
    private static bool Answer(RundownManager __instance, string __0, bool __1)
    {
        try { return !Progression.Request(__instance, __0, __1); }
        catch (Exception error)
        {
            Plugin.Logger.ErrorOnce("core-progression-supply-failed", "Local progress could not be handed to the game; the request goes to the game's drop server: " + error);
            return true;
        }
    }
}
