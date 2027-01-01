using System;
using System.IO;
using System.Linq;
using BepInEx;
using BepInEx.Unity.IL2CPP;
using GTFO.API;
using UnityEngine;

namespace ForgeCore;

[BepInPlugin(Id, "Forge Core", Version)]
[BepInDependency("dev.gtfomodding.gtfo-api", ">=0.6.1")]
internal sealed class Plugin : BasePlugin
{
    internal const string Id = "NAinfini.ForgeCore", Version = "1.2.3"; // package-version: NAinfini-ForgeCore

    internal static ModLog Logger { get; private set; } = null!;

    public override void Load()
    {
        var own = base.Log;
        Settings.Adopt(Id, Config);
        // Before any package that depends on ForgeCore loads, so their own startup lines already follow it.
        var development = ForgeCore.Log.DevelopmentInstalled = DevelopmentInstalled();
        ForgeCore.Log.Developer = development || Settings.Bind(Id, "Logging", "DeveloperLogs", false,
            "Write Forge's information and debug lines (startup timings, progress, routine reports) to the BepInEx log. Off: only warnings and errors. Always on while ForgeDevelopment is installed.",
            on => ForgeCore.Log.Developer = on || development).Value;
        using var timing = ForgeCore.Log.Developer ? new StartupTiming(Id, own.LogInfo) : null;
        ForgeCore.Log.Sinks = id =>
        {
            var source = id == Id ? own : BepInEx.Logging.Logger.CreateLogSource(id);
            return message => source.LogError(message);
        };
        Logger = ForgeCore.Log.For(Id);
        // Before any package that depends on ForgeCore loads: every Il2Cpp entry a Forge package patches gets the same prologue check.
        HarmonyLib.Public.Patching.PatchManager.ResolvePatcher += Hooks.Resolve;
        SharedNativeBodies.Notice = message => { if (ForgeCore.Log.Developer) own.LogInfo(message); };
        if (HookBridgeBackend.Mismatch() is { } bridge) Logger.ErrorOnce("core-hook-bridge-mismatch", bridge);
        Store.Root = Path.Combine(Paths.BepInExRootPath, "ForgeCore", "Store");
        FileHashes.CacheFile = Path.Combine(Paths.CachePath, "ForgeCore", "file-sha256.txt");
        // A shutdown that skips the driver's OnDestroy still writes the values not yet on the disk.
        AppDomain.CurrentDomain.ProcessExit += static (_, _) => Store.Flush();
        Net.Node = new NetNode(new GtfoTransport(), Id) { Clock = static () => Time.time };
        Net.Notice = message => { if (ForgeCore.Log.Developer) own.LogInfo(message); };
        OwnHits.Open();
        SpecialSlotHooks.Open();
        // Before any dependent mod subscribes, so the world has moved on when their own handlers of the same events run.
        LevelAPI.OnBuildStart += static () =>
        {
            if (SNetwork.SNet.Sync?.IsInDropIn == true) Net.Node!.NoteLevelJoined();
            else Net.Node!.NoteWorld(NetWorldReason.Build);
        };
        Patches.CheckTargets();
        // Once every plugin has loaded (and declared its hooks at load), each owned run-time target must still have one package.
        IL2CPPChainloader.Instance.Finished += Hooks.CheckAll;
        HoldPoint.NeedShutHook = static () => Patches.Ensure(Modules.HoldPointShut, typeof(HoldPointShutHook));
        // Before any dependent mod subscribes, so their own build-done handlers already find the level's dimensions.
        LevelAPI.OnBuildDone += Level.ReadDimensions;
        LevelAPI.OnLevelCleanup += () =>
        {
            Level.SetDimensions(0);
            StackedVolumes.Clear();
            HoldPoint.ForgetAll();
            InputLease.ReleaseAll();
            CameraLease.ReleaseAll();
            Enemies.Clear();
            SpecialSlot.Local.Clear();
            Gear.ForgetToolSlotSentries();
        };
        // Before any dependent mod subscribes, so their own checkpoint handlers read the recalled slot.
        EventAPI.OnCheckpointReached += SpecialSlotHooks.CheckpointReached;
        EventAPI.OnCheckpointReloaded += SpecialSlotHooks.CheckpointReloaded;
        try
        {
            ItemSpawnHook.Start();
        }
        catch (Exception error) { Logger.Error("core-items-spawned-hook", "The Items.Spawned hook could not be put on; handlers of Items.Spawned will not run: " + error); }
        ReplicationMisses.Start(message => own.LogInfo(message));
        BorkenCells.Start();
        // After ForgeCore's own cleanup and recall, so a mod's GameEvents handler sees them done.
        GameEventSources.Start();
        try { StartPlayingCatchUp.Install(message => own.LogInfo(message)); }
        catch (Exception error) { Logger.Error("start-playing-hook-failed", "Late clients cannot recover an early StartPlaying: " + error); }
        try { HostLossWithBots.Install(message => own.LogInfo(message)); }
        catch (Exception error) { Logger.Error("host-timeout-hook-failed", "With a bot in the session, no new host is chosen after the host quits or crashes: " + error); }
        // The UI, audio and visual parts start after the core and before any package that depends on ForgeCore, in this order, under ForgeCore's
        // own settings file, log source and Harmony ID. The frame's clock and screen size are read first, so what the parts build at load sees real values.
        Frame.Stamp();
        timing?.Mark("ui");
        ForgeUI.Plugin.Notice = message => { if (ForgeCore.Log.Developer) own.LogInfo(message); };
        ForgeUI.Plugin.Load();
        timing?.Mark("audio");
        ForgeAudio.Plugin.Load();
        timing?.Mark("visual");
        ForgeVisual.Plugin.Notice = message => { if (ForgeCore.Log.Developer) own.LogInfo(message); };
        ForgeVisual.Plugin.Load();
        AddComponent<CoreDriver>();
        timing?.Complete();
    }

    public override bool Unload() => false;

    // ForgeDevelopment depends on Core and loads later.
    private static bool DevelopmentInstalled()
    {
        try { return Directory.EnumerateFiles(Paths.PluginPath, "ForgeDevelopment.Native.dll", SearchOption.AllDirectories).Any(); }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException) { return false; }
    }
}

/// <summary>The only injected type: it answers network handshakes, runs the enemy slow zones' passes, the landing work, the UI, audio and
/// visual parts' frame steps (direct calls, each failing alone) and then every mod's <see cref="Frame"/> callbacks. Nothing here allocates on an ordinary frame.</summary>
internal sealed class CoreDriver : MonoBehaviour
{
    public CoreDriver(IntPtr pointer) : base(pointer) { }

    private void Update()
    {
        Frame.Stamp();
        StartPlayingCatchUp.Update();
        try
        {
            Net.Node!.Tick(Frame.UnscaledTime);
            SoloDrop.Tick();
            Enemies.TickZones(Frame.GameTime);
            LandingWork.Tick();
        }
        catch (Exception error) { Failed("core", error); }
        try { ForgeUI.UIKitFrame.Update(); } catch (Exception error) { Failed("ui", error); }
        try { ForgeAudio.AudioDriver.Update(); } catch (Exception error) { Failed("audio", error); }
        try { ForgeVisual.VisualFrame.Update(); } catch (Exception error) { Failed("visual", error); }
        Frame.Updates.Run();
    }

    private void LateUpdate()
    {
        try { ForgeUI.UIKitFrame.LateUpdate(); } catch (Exception error) { Failed("ui late", error); }
        try { ForgeVisual.VisualFrame.LateUpdate(); } catch (Exception error) { Failed("visual late", error); }
        Frame.LateUpdates.Run();
    }

    private void FixedUpdate() => Frame.FixedUpdates.Run();

    private void OnDestroy()
    {
        try { ForgeAudio.AudioDriver.Shutdown(); } catch (Exception error) { Failed("audio quit", error); }
        Frame.Quits.Run();
        // After the mods' quit callbacks, which may still save: every value not yet on the disk is written before the game goes.
        try { Store.Flush(); } catch (Exception error) { Failed("store flush", error); }
    }

    private static void Failed(string part, Exception error) => Plugin.Logger.ErrorOnce("core-frame-update-failed", "ForgeCore frame update (" + part + ") failed: " + error);
}
