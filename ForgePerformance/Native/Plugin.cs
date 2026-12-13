using System;
using BepInEx;
using BepInEx.Unity.IL2CPP;
using Il2CppInterop.Runtime;
using UnityEngine;

namespace ForgePerformance;

/// <summary>With every setting off the plugin registers no hook, component or quit callback.</summary>
[BepInPlugin("NAinfini.ForgePerformance", "Forge Performance", "1.1.0")] // package-version: NAinfini-ForgePerformance
[BepInDependency("dev.gtfomodding.gtfo-api", ">=0.6.1")]
public sealed class Plugin : BasePlugin
{
    internal static bool Quitting;
    private Il2CppSystem.Action? _quitting;
    private LoadShedding.LoadSheddingController? _shedding;
    private LoadShedding.LoadSheddingWatch? _sheddingWatch;
    private LoadShedding.WindCapacityProtection? _wind;
    public override void Load()
    {
        Quitting = false;
        LoadShedding.FileHashCache.Store = System.IO.Path.Combine(Paths.CachePath, "ForgePerformance", "file-sha256.txt");
        var settings = LoadShedding.SheddingConfiguration.Read(Config, line => Log.LogInfo(line));
        if (settings.WindCapacityProtection || settings.WindNearest)
        {
            _wind = new LoadShedding.WindCapacityProtection(Log, settings);
            try { _wind.Install(); }
            catch (Exception error) { Log.LogError("performance-install-failed: wind protection is off: " + error); _wind = null; }
        }
        Crowd.CrowdSwitches.Configure(settings);
        if (settings.ClientHiddenSyncThrottle)
            Crowd.CrowdPatches.Install(line => Log.LogError(line));
        var plan = LoadShedding.SheddingHookPlan.Create(settings);
        if (plan.HasShedding)
        {
            var shedding = new LoadShedding.LoadSheddingController(Log, plan);
            try
            {
                shedding.Install();
                _shedding = shedding;
                _sheddingWatch = AddComponent<LoadShedding.LoadSheddingWatch>();
                _sheddingWatch.Owner = shedding;
            }
            catch (Exception error)
            {
                Log.LogError("performance-install-failed: load shedding: " + error);
                if (_shedding != null)
                {
                    try { _shedding.Dispose(); _shedding = null; }
                    catch (Exception cleanup) { Log.LogError("Load shedding rollback failed: " + cleanup); }
                }
            }
        }
        if (_wind == null && _shedding == null) return;
        // dump.cs: UnityEngine.Application.add_quitting (RVA 0x1DD0930),
        // invoked by RequiredByNativeCode Internal_ApplicationQuit (0x1DD0500).
        // The QA interop exposes add/remove methods, not a C# event. Retain the
        // converted Il2Cpp delegate for the entire subscription lifetime.
        _quitting = DelegateSupport.ConvertDelegate<Il2CppSystem.Action>((Action)OnQuitting);
        Application.add_quitting(_quitting);
    }
    private void OnQuitting()
    {
        Quitting = true;
        try { _wind?.Finish(); }
        catch (Exception error) { Log.LogError("Wind capacity quit cleanup failed: " + error); }
        try { _shedding?.EndLevel(); }
        catch (Exception error) { Log.LogError("Load shedding quit restore failed: " + error); }
        // Keep native callbacks/trampolines rooted until process teardown. Quit
        // can run inside one of them; synchronous Undo would wait for itself.
    }
    public override bool Unload()
    {
        if (Quitting) return true;
        var cleanup = new Cleanup();
        if (_wind is { } wind && cleanup.Try(wind.Dispose)) _wind = null;
        if (_shedding is { } shedding && cleanup.Try(shedding.Dispose)) _shedding = null;
        if (_sheddingWatch is { } watch && cleanup.Try(() =>
        {
            watch.Owner = null;
            if (!watch.WasCollected && watch != null) UnityEngine.Object.Destroy(watch);
        })) _sheddingWatch = null;
        cleanup.Try(Crowd.CrowdPatches.Uninstall);
        if (_quitting is { } quitting && cleanup.Try(() => Application.remove_quitting(quitting))) _quitting = null;
        if (cleanup.Failure is { } failure) throw failure;
        return true;
    }
}

internal sealed class Cleanup
{
    internal Exception? Failure { get; private set; }

    internal bool Try(Action action)
    {
        try { action(); return true; }
        catch (Exception error)
        {
            Failure = Failure == null ? error : new AggregateException(Failure, error);
            return false;
        }
    }
}
