using System;
using System.Collections.Generic;
using ChainedPuzzles;
using Il2CppInterop.Runtime.InteropTypes;
using LevelGeneration;
using SNetwork;
using UnityEngine;

namespace ForgeCore;

public sealed partial class ExitScanSettleGate
{
    public const int MaximumWaitFrames = 120;

    public static ExitScanSettleGate Begin(Action<string, ChainedPuzzleInstance>? observe = null, Action? prepared = null)
    {
        var floor = Builder.CurrentFloor;
        if (floor == null || floor.WasCollected)
            throw new ExitScanSettleException("exit-scan.world-unavailable", "no current floor");
        var probes = new List<ExitScanProbe>();
        Add(probes, "ElevatorShaftLanding.Current.m_puzzle", ElevatorShaftLanding.Current?.m_puzzle, observe);
        foreach (var exit in floor.GetComponentsInChildren<LG_LevelExitGeo>(true))
            if (exit != null && !exit.WasCollected)
                Add(probes, "LG_LevelExitGeo.m_puzzle", exit.m_puzzle, observe);
        return new ExitScanSettleGate(floor.Pointer.ToInt64(), Time.frameCount, MaximumWaitFrames, probes, prepared);
    }

    /// <summary>Poll on the host until every exit scanner has stopped on the same floor.</summary>
    public bool ReadyToQuit()
    {
        if (!SNet.IsMaster) throw new ExitScanSettleException("exit-scan.not-host", "only the host can stop scans");
        var floor = Builder.CurrentFloor;
        return Tick(floor == null || floor.WasCollected ? -1 : floor.Pointer.ToInt64(), Time.frameCount);
    }

    private static void Add(List<ExitScanProbe> probes, string source, ChainedPuzzleInstance? puzzle,
        Action<string, ChainedPuzzleInstance>? observe)
    {
        if (puzzle == null || puzzle.WasCollected || puzzle.Pointer == IntPtr.Zero) return;
        var scanners = new List<ExitScanScannerProbe>();
        var cores = puzzle.m_chainedPuzzleCores
            ?? throw new ExitScanSettleException("exit-scan.cores-unavailable", source + " has no core list");
        foreach (var core in cores) AddScanners(scanners, source, core, 0);
        probes.Add(new ExitScanProbe(source, puzzle.Pointer.ToInt64(),
            () => Read(puzzle, source, solved: false),
            () => Read(puzzle, source, solved: true),
            () => puzzle.AttemptInteract(eChainedPuzzleInteraction.Deactivate),
            scanners));
        observe?.Invoke(source, puzzle);
    }

    private static void AddScanners(List<ExitScanScannerProbe> scanners, string source, Il2CppObjectBase? value, int depth)
    {
        if (depth > 4) throw new ExitScanSettleException("exit-scan.core-depth", source + " nests cluster cores too deeply");
        if (value == null || value.WasCollected)
            throw new ExitScanSettleException("exit-scan.core-unavailable", source + " has a missing core");
        var bioscan = value.TryCast<CP_Bioscan_Core>();
        if (bioscan != null)
        {
            var name = "core@0x" + bioscan.Pointer.ToInt64().ToString("X");
            var scanner = bioscan.m_playerScanner?.TryCast<CP_PlayerScanner>()
                ?? throw new ExitScanSettleException("exit-scan.scanner-unavailable", source + "/" + name + " has no player scanner");
            var sync = bioscan.m_sync?.TryCast<CP_Bioscan_Sync>()
                ?? throw new ExitScanSettleException("exit-scan.scanner-unavailable", source + "/" + name + " has no bioscan sync");
            // Disabling the puzzle alone leaves both scanner coroutines alive.
            scanners.Add(new ExitScanScannerProbe(name, () => ReadScanner(scanner, sync, source + "/" + name),
                () => GameFloor.ResetScanner(scanner, restart: false)));
            return;
        }
        var cluster = value.TryCast<CP_Cluster_Core>();
        if (cluster != null)
        {
            var children = cluster.m_childCores
                ?? throw new ExitScanSettleException("exit-scan.cores-unavailable", source + " has a cluster core with no children");
            foreach (var child in children) AddScanners(scanners, source, child, depth + 1);
            return;
        }
        throw new ExitScanSettleException("exit-scan.core-unsupported",
            source + " has a core whose scanner cannot be stopped or read: 0x" + value.Pointer.ToInt64().ToString("X"));
    }

    private static ExitScanScannerState ReadScanner(CP_PlayerScanner scanner, CP_Bioscan_Sync sync, string name)
    {
        if (scanner.WasCollected || scanner.Pointer == IntPtr.Zero || sync.WasCollected || sync.Pointer == IntPtr.Zero)
            throw new InvalidOperationException(name + " was collected before its scanner stopped");
        return new ExitScanScannerState(scanner.m_scanActive, scanner.m_scanRoutine != null,
            scanner.m_checkPlayerIsCloseRoutine != null, scanner.m_lastPlayerCount, sync.GetCurrentState().status.ToString());
    }

    private static bool Read(ChainedPuzzleInstance puzzle, string source, bool solved)
    {
        if (puzzle.WasCollected || puzzle.Pointer == IntPtr.Zero)
            throw new InvalidOperationException(source + " was collected before it became inactive");
        return solved ? puzzle.IsSolved : puzzle.IsActive;
    }
}
