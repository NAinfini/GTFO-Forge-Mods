using System;
using System.Collections.Generic;
using ForgeCore;
using LevelGeneration;

namespace ForgeDevelopment.Native;

/// <summary>Tracks scan lifetime for author diagnostics while ForgeCore stops the scanners.</summary>
public static class ExitScanSettle
{
    public const int MaximumWaitFrames = ExitScanSettleGate.MaximumWaitFrames;
    private static ExitScanLifetimeCapture? _lifetime;

    public static Action<IReadOnlyDictionary<string, string>>? LifetimeSink { get; set; }

    public static void BeforeQuit() => _lifetime?.Observe("before-native-quit");
    public static void Cleanup(string phase)
    {
        try { _lifetime?.Observe("cleanup-" + phase); }
        finally { if (phase == "after") _lifetime = null; }
    }
    public static void Stop() => _lifetime = null;

    public static void ObserveCurrent()
    {
        if (Builder.CurrentFloor == null)
            throw new InvalidOperationException("exit-scan.lifetime-level-unavailable");
        if (Begin().Count == 0)
            throw new InvalidOperationException("exit-scan.lifetime-instances-unavailable");
        _lifetime!.Observe("manual-before-return");
    }

    public static ExitScanSettleGate Begin()
    {
        var lifetime = _lifetime = new ExitScanLifetimeCapture(ExitScanEnvironment.WorldEpoch);
        var gate = ExitScanSettleGate.Begin(lifetime.Add, () => lifetime.Observe("inactive-before-native-quit"));
        lifetime.Observe("return-begin");
        return gate;
    }
}
