using System;
using System.Collections.Generic;
using BepInEx;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;

namespace ForgeDevelopment.Native;

[BepInPlugin(PluginGuid, PluginName, PluginVersion)]
[BepInDependency("dev.gtfomodding.gtfo-api", ">=0.6.1")]
[BepInDependency("NAinfini.ForgeCore", ">=1.2.3")] // package-version: NAinfini-ForgeCore
public sealed class Plugin : BasePlugin
{
    public const string PluginGuid = "NAinfini.ForgeDevelopment";
    public const string PluginName = "Forge Development";
    public const string PluginVersion = "1.0.5"; // package-version: NAinfini-ForgeDevelopment
    private bool _loadAttempted;
    private bool _sharedCleanupArmed;
    private bool _hookRequestsEnabled;
    private bool _performanceAttempted;
    private PerformanceMonitor? _performanceMonitor;
    private AuthoringMonitor? _monitor;
    private ExperimentRunner? _experimentRunner;
    private ExperimentPanel? _experimentPanel;
    private IDisposable? _collectionHooks;
    private IDisposable? _gameHooks;
    private bool _collectionAttempted;
    internal static ManualLogSource PluginLog { get; private set; } = null!;
    /// <summary>This plugin's settings file, held by ForgeCore's one configuration path (<see cref="ForgeCore.Settings"/>).</summary>
    internal static BepInEx.Configuration.ConfigFile Configuration { get; private set; } = null!;
    internal Exception? StartupFailure { get; private set; }

    public override void Load()
    {
        using var timing = new ForgeCore.StartupTiming(PluginGuid, message => Log.LogInfo(message));
        LoadCore(timing);
    }

    private void LoadCore(ForgeCore.StartupTiming timing)
    {
        if (_loadAttempted)
        {
            ReportFailure("repeat-load", new InvalidOperationException("Forge Development Load is single-attempt; restart the process after failure."));
            return;
        }
        _loadAttempted = true;
        bool recorderAttempted = false;
        string stage = "host";
        try
        {
            PluginLog = Log;
            ForgeCore.Settings.Adopt(PluginGuid, Config);
            Configuration = ForgeCore.Settings.For(PluginGuid);
            if (!ForgeCore.Settings.Bind(PluginGuid, "General", "Enabled", true,
                    "Run the developer tools (console, recorder, capture, diagnostics). Restart required.").Value)
            {
                Log.LogInfo("Forge Development inactive: [General] Enabled = false; no diagnostic hooks or collectors.");
                timing.Complete("inactive");
                return;
            }
            stage = "settings"; timing.Mark(stage);
            GTFO.API.LevelAPI.OnBuildStart += RecTime.AdvanceWorld;
            GTFO.API.LevelAPI.OnLevelCleanup += RecTime.AdvanceWorld;
            ForgeCore.DiagnosticCpuBudget.Shared.SetFrameSource(static () => UnityEngine.Time.frameCount);
            ForgeCore.DiagnosticCpuBudget.Shared.BeginFrame(UnityEngine.Time.frameCount);
            // BepInEx's registration window is synchronous. Account even an indivisible injection overrun.
            using var cpu = ForgeCore.DiagnosticCpuBudget.Shared.MeasureRequired();
            StartupSettings.Bind();
            _sharedCleanupArmed = true;
            _hookRequestsEnabled = true;
            RecRuntime.ConfigureCollection(PrepareCollection, StartCapture, StopCollection);
            stage = "recorder"; timing.Mark(stage);
            recorderAttempted = true;
            RecRuntime.Start(BepInEx.Paths.BepInExRootPath, requested: LevelGuideCaptureMaterials.Requested);
            if (Settings.PerformanceLogging.Value)
            {
                stage = "performance"; timing.Mark(stage);
                StartPerformance();
            }
            stage = "network-simulation";
            NetSim.StartConfigured();
            Log.LogInfo($"{PluginName} {PluginVersion} loaded.");
            timing.Complete();
        }
        catch (Exception original)
        {
            _hookRequestsEnabled = false;
            StartupFailure = original;
            var failures = new List<Exception>();
            StopObservers(failures);
            if (recorderAttempted) Rollback("recorder", RecRuntime.Stop, failures);
            Rollback("collection", StopCollection, failures);
            if (_sharedCleanupArmed) Rollback("hooks", () => DevelopmentHookSafety.StopAll(), failures);
            if (failures.Count != 0)
            {
                try { original.Data["ForgeDevelopment.StartupCleanupFailures"] = new AggregateException("Forge Development startup cleanup failures", failures); }
                catch (Exception) { /* An unwritable exception Data dictionary must not replace the startup exception. */ }
            }
            ReportFailure(stage, original);
        }
    }

    private void StartPerformance()
    {
        _performanceAttempted = true;
        DropTimingHost.Start();
        NativeFunctionTimings.Configure();
        NativeGameTimings.ConfigureMarkers((target, callback) =>
        {
            RequireHookRequests();
            return DevelopmentHookInstall.Observe("ForgeDevelopment.Performance.Marker", target, null, callback, null);
        });
        PerformanceLogWriter.Traffic = static () =>
        {
            var sent = ForgeCore.Net.Traffic;
            return (sent.Messages, sent.Bytes, sent.LossyMessages, sent.LossyBytes);
        };
        _performanceMonitor = AddComponent<PerformanceMonitor>();
    }

    // Before anything reads the development folder, including an external driver that names a command by its file's hash.
    private void MirrorShippedProbes()
    {
        var probes = System.IO.Path.Combine(System.IO.Path.GetDirectoryName(typeof(Plugin).Assembly.Location) ?? ".", "probes");
        foreach (var folder in new[] { "commands", RecTracer.ConfigFolder })
        {
            try
            {
                var changes = ShippedFiles.Mirror(System.IO.Path.Combine(probes, folder), System.IO.Path.Combine(DevelopmentPaths.Root, folder));
                if (changes.Length != 0) Log.LogInfo("development.probes-mirrored folder=" + folder + " " + changes);
            }
            catch (Exception error) { Log.LogWarning("development.probes-mirror-failed folder=" + folder + " " + error.Message); }
        }
    }

    private void PrepareCollection()
    {
        ForgeCore.DiagnosticCpuBudget.Shared.BeginFrame(RecTime.Frame);
        using var cpu = ForgeCore.DiagnosticCpuBudget.Shared.MeasureRequired();
        RequireHookRequests();
        _collectionAttempted = true;
        try
        {
            DevelopmentTypedHooks.Register(DevelopmentNativeHooks.Shared);
            var hooks = DevelopmentHookSafety.Validate(typeof(Plugin).Assembly);
            RuntimeDiagnostics.Initialize();
            MirrorShippedProbes();
            ForgeCore.Players.Joined += RecRuntime.PlayerJoined;
            CaptureTriggers.Subscribe();
            ExitScanSettle.LifetimeSink = fields => RuntimeDiagnostics.Report?.Event("exit-scan", "lifetime", fields["instance"], new Dictionary<string, string>(fields));
            _collectionHooks = DevelopmentHookSafety.Install(hooks);
            _gameHooks = DevelopmentGameHooks.Enter();
            Log.LogInfo("startup.hooks-ready plugin=" + PluginGuid);
            _monitor = AddComponent<AuthoringMonitor>();
            _experimentRunner = AddComponent<ExperimentRunner>();
            _experimentPanel = AddComponent<ExperimentPanel>();
            ExperimentCatalog.DeferLoad(ExperimentPanel.Load);
        }
        catch (Exception original)
        {
            var failures = new List<Exception>();
            Rollback("collection", StopCollection, failures);
            if (failures.Count != 0)
                try { original.Data["ForgeDevelopment.CollectionCleanupFailures"] = new AggregateException(failures); }
                catch (Exception) { /* Preserve the original startup error. */ }
            throw;
        }
    }

    private void StartCapture()
    {
        using var cpu = ForgeCore.DiagnosticCpuBudget.Shared.MeasureRequired();
        if (!Settings.WorldCaptureEnabled.Value)
        {
            Log.LogInfo("development.world-capture enabled=false; world snapshots and change records are not collected this session");
            return;
        }
        CaptureRegistry.EnsureStarted(() => AddComponent<CaptureMonitor>(), CaptureRegistry.DefaultPeriodicSeconds);
    }

    private void StopCollection()
    {
        if (!_collectionAttempted) return;
        using var cpu = ForgeCore.DiagnosticCpuBudget.Shared.MeasureRequired();
        var failures = new List<Exception>();
        ForgeCore.Players.Joined -= RecRuntime.PlayerJoined;
        Rollback("capture", CaptureRegistry.Stop, failures);
        Rollback("capture_triggers", CaptureTriggers.Unsubscribe, failures);
        // What a command leaves on until a later command ends it. The console goes with the collection (a second player joining
        // stops it), so nothing could give these back afterwards: every player would stay invulnerable for the rest of the game.
        Rollback("player_protection", () => AuthoringWaveDrive.Unprotect(), failures);
        Rollback("held_input", () => GameInputDrive.LetAll(), failures);
        Rollback("command_network_simulation", NetSim.EndCommandSimulation, failures);
        if (_experimentPanel != null) Rollback("experiment_panel", () => { _experimentPanel.enabled = false; UnityEngine.Object.Destroy(_experimentPanel); _experimentPanel = null; }, failures);
        if (_experimentRunner != null) Rollback("experiment_runner", () => { _experimentRunner.enabled = false; UnityEngine.Object.Destroy(_experimentRunner); _experimentRunner = null; }, failures);
        // Destroy schedules OnDestroy; revoke callbacks now, before the session closes.
        Rollback("diagnostics", RuntimeDiagnostics.Pause, failures);
        if (_monitor != null) Rollback("authoring_component", () => { _monitor.enabled = false; UnityEngine.Object.Destroy(_monitor); _monitor = null; }, failures);
        if (_gameHooks != null) Rollback("game_hooks", () => { _gameHooks.Dispose(); _gameHooks = null; }, failures);
        if (_collectionHooks != null) Rollback("collection_hooks", () => { _collectionHooks.Dispose(); _collectionHooks = null; }, failures);
        if (failures.Count != 0) throw new AggregateException("Development collection cleanup incomplete.", failures);
        _collectionAttempted = false;
    }

    private void RequireHookRequests()
    {
        if (!_hookRequestsEnabled) throw new InvalidOperationException("Development hook providers are stopped; restart required.");
    }


    private void ReportFailure(string stage, Exception error)
    {
        StartupFailure ??= error;
        try { Log.LogError($"development.startup-failed stage={stage}; startup stopped, restart required: {error}"); }
        catch (Exception reporter)
        {
            Console.Error.WriteLine($"development.startup-failed stage={stage}: {error}; BepInEx logger failed: {reporter}");
        }
    }

    private void Rollback(string stage, Action cleanup, List<Exception> failures)
    {
        try { cleanup(); }
        catch (Exception error)
        {
            failures.Add(new InvalidOperationException("Forge Development startup cleanup: " + stage, error));
            try { Log.LogError($"Forge Development startup cleanup {stage} failed: {error}"); }
            catch (Exception reporter) { failures.Add(new InvalidOperationException("Forge Development startup cleanup reporter: " + stage, reporter)); }
        }
    }

    private void StopObservers(List<Exception> failures)
    {
        Rollback("network_simulation", NetSim.Stop, failures);
        if (_performanceMonitor != null) Rollback("performance_component", () =>
        {
            _performanceMonitor.enabled = false;
            UnityEngine.Object.Destroy(_performanceMonitor);
            _performanceMonitor = null;
        }, failures);
        if (_performanceAttempted)
        {
            Rollback("performance", PerformanceDiagnostics.Stop, failures);
            Rollback("drop_timing", DropTimingHost.Stop, failures);
        }
        Rollback("build_start", () => GTFO.API.LevelAPI.OnBuildStart -= RecTime.AdvanceWorld, failures);
        Rollback("level_cleanup", () => GTFO.API.LevelAPI.OnLevelCleanup -= RecTime.AdvanceWorld, failures);
    }

    // Native log callbacks and IL2CPP components are process-lifetime; no hot unload contract exists.
    public override bool Unload()
    {
        _hookRequestsEnabled = false;
        if (!_sharedCleanupArmed) return false;
        using var cpu = ForgeCore.DiagnosticCpuBudget.Shared.MeasureRequired();
        var failures = new List<Exception>();
        Rollback("capture", CaptureRegistry.Stop, failures);
        Rollback("recorder", RecRuntime.Stop, failures);
        Rollback("combat_sampling", CombatSampling.Stop, failures);
        StopObservers(failures);
        Rollback("hooks", () => DevelopmentHookSafety.StopAll(), failures);
        Rollback("diagnostics", RuntimeDiagnostics.Stop, failures);
        if (failures.Count != 0) ReportFailure("unload-cleanup", new AggregateException("Development cleanup incomplete.", failures));
        return false;
    }
}
