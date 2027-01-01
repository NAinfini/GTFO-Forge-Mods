using System.IO;
using BepInEx;
using BepInEx.Configuration;
using BepInEx.Unity.IL2CPP;
using ForgeCore;

namespace ForgeFrameGen;

/// <summary>DLSS and FSR super resolution and DLSS and FSR frame generation for GTFO. The plugin ID, display name, native bridge file name and package
/// folder are all read from these constants. Every setting is also a row of the game's settings (<see cref="UpscaleMenu"/>).</summary>
[BepInPlugin(Id, DisplayName, Version)]
[BepInDependency("NAinfini.ForgeCore", ">=1.2.0")] // package-version: NAinfini-ForgeCore
internal sealed class Plugin : BasePlugin
{
    internal const string Id = PackageFiles.PluginId, DisplayName = "Forge FrameGen", Version = "1.2.0"; // package-version: NAinfini-ForgeFrameGen
    internal const string NativeFile = PackageFiles.NativeFile, DlssLibrary = "nvngx_dlss.dll", FsrLoader = "amd_fidelityfx_loader_dx12.dll";
    private const string InSettings = " Also in the game's settings (Video, Advanced Graphics), where a change applies at once.";

    /// <summary>The frame rate limits offered, in frames a second; 0 is no limit.</summary>
    internal static readonly int[] FrameLimits = { 0, 30, 40, 50, 60, 72, 90, 120, 144, 165, 240 };
    internal static readonly int[] XeFgTargets = { 0, 60, 90, 120, 144, 156, 165, 240, 300 };
    internal static readonly int[] XeFgLimits = { 0, 30, 40, 50, 60, 72, 90, 120, 144, 165, 240, 300 };

    internal static ModLog Logger { get; private set; } = null!;
    internal static BepInEx.Logging.ManualLogSource Info { get; private set; } = null!;
    internal static ConfigEntry<UpscalerMethod> Upscaler = null!;
    internal static ConfigEntry<DlssMode> Mode = null!;
    internal static ConfigEntry<DlssPreset> Preset = null!;
    internal static ConfigEntry<DlssExposure> Exposure = null!;
    internal static ConfigEntry<FrameGenerationMethod> FrameGeneration = null!;
    internal static ConfigEntry<int> DlssMultiplier = null!, FsrMultiplier = null!, TelemetryScale = null!, TelemetryBackgroundOpacity = null!;
    internal static readonly int[] TelemetryScales = { 25, 30, 35, 40, 45, 50, 60, 80, 100, 120, 150, 200 };
    internal static readonly int[] TelemetryOpacities = { 0, 10, 20, 24, 30, 40, 50, 60, 70, 80, 90, 100 };
    internal static bool FrameWarpAvailable { get; private set; }
    internal static bool FrameWarpOn => FrameWarpAvailable && UpscalerOn && ExperimentalFrameWarp.Value;
    internal static FrameGenerationMethod EffectiveGeneration => FrameWarpOn ? FrameGenerationMethod.Off : FrameGeneration.Value == FrameGenerationMethod.FSR && FsrMultiplier.Value > 2 ? FrameGenerationMethod.XeFG : FrameGeneration.Value;
    internal static ConfigEntry<XeFgLatencyMode> XeFgPacing = null!;
    internal static ConfigEntry<int> XeFgMultiplier = null!;
    internal static ConfigEntry<int> XeFgTarget = null!;
    internal static ConfigEntry<bool> XeFgCapTarget = null!;
    internal static ConfigEntry<int> XeFgLimit = null!;
    internal static ConfigEntry<XeFgVSync> XeFgSync = null!;
    internal static ConfigEntry<bool> HudInGeneratedFrames = null!;
    internal static ConfigEntry<bool> FrameGenerationOnMap = null!;
    internal static ConfigEntry<bool> ExperimentalFrameWarp = null!, WarpHistory = null!;
    internal static ConfigEntry<bool> ShowTelemetry = null!;
    internal static ConfigEntry<ReflexMode> Reflex = null!;
    internal static ConfigEntry<int> FrameLimit = null!;

    /// <summary>An upscaler is wanted (the Upscaler setting is not Off).</summary>
    internal static bool UpscalerOn => Upscaler.Value != UpscalerMethod.Off;

    /// <summary>Frame generation is not switched off.</summary>
    internal static bool FrameGenerationOn => EffectiveGeneration != FrameGenerationMethod.Off;

    /// <summary>The folder this plugin was loaded from: the native bridge and the packaged NVIDIA and AMD libraries sit beside the DLL, and
    /// the bridge loads DLSS and FSR only from here.</summary>
    internal static string Folder { get; private set; } = "";

    public override void Load()
    {
        Logger = ForgeCore.Log.For(Id);
        Info = Log;
        Folder = Path.GetDirectoryName(typeof(Plugin).Assembly.Location) ?? "";
        FrameWarpAvailable = UnityEngine.SystemInfo.graphicsDeviceVendorID == 0x10DE && File.Exists(Path.Combine(Folder, "nvngx_latewarp.dll"));
        // A config written before Off moved from the mode to the upscaler says "Mode = Off"; that no longer parses (it would fall back to
        // DLAA and turn upscaling on), so it is read here once and becomes "Upscaler = Off".
        bool modeWasOff = StoredModeOff(Config.ConfigFilePath);
        Upscaler = Config.Bind("DLSS", "Upscaler", UpscalerMethod.Auto,
            "Which upscaler runs the mode below. Auto: NVIDIA® DLSS on an NVIDIA RTX card, AMD FSR™ on every other card (FSR 4 on the AMD Radeon "
            + "cards AMD lists for it, RX 7000 and 9000 series; FSR 3.1 elsewhere). DLSS or FSR: that one; when this card cannot run it, Auto is used "
            + "and the settings row says so. Off: no upscaler and no frame generation; the game's own anti-aliasing runs. Frame generation has its "
            + "own setting." + InSettings + " This mod is not an NVIDIA or AMD product.");
        Mode = Config.Bind("DLSS", "Mode", DlssMode.DLAA,
            "The upscaling mode. DLAA: anti-aliasing at your screen resolution (FSR's Native AA), in place of the game's own anti-aliasing. Quality, "
            + "Balanced, Performance, UltraPerformance: the world renders at a lower resolution (about 67%, 58%, 50% and 33% of the screen's width "
            + "and height) and the upscaler brings it up to the screen's; the HUD stays at full resolution. Not used while the upscaler is Off." + InSettings
            + " DLSS needs an NVIDIA RTX graphics card: RTX 40 and 50 series supported, RTX 20 and 30 series untested. FSR runs on any DirectX 12 card.");
        Preset = Config.Bind("DLSS", "Model", DlssPreset.Auto,
            "The DLSS model. Auto: model M, and model L in the Ultra Performance mode. K, M, L: that model in every mode. K is the lightest on "
            + "the graphics card. M and L give a sharper, steadier picture with less ghosting and cost more, L the most; they run best on RTX 40 "
            + "and 50 series cards." + InSettings);
        Exposure = Config.Bind("DLSS", "Exposure", DlssExposure.Auto,
            "How the upscaler learns how bright the picture is. Auto: it measures it. Fixed: it is told the picture is already exposed; try it if dark "
            + "scenes ghost or flicker with Auto. By NVIDIA's guide only DLSS model K takes it; M and L measure the picture themselves." + InSettings);
        FrameGeneration = Config.Bind("Frame Generation", "Method", FrameGenerationMethod.Off,
            "A generated frame between every two rendered frames. Off; Auto: NVIDIA® DLSS Frame Generation with NVIDIA® Reflex on an RTX 40 or 50 "
            + "series card with Windows' hardware-accelerated GPU scheduling turned on, AMD FSR™ Frame Generation on every other DirectX 12 card; DLSS "
            + "or FSR: that one, with either upscaler. XeFG uses the optional MFG Unlocker provider and the Intel XeSS runtime. Changes apply at once, "
            + "while the game runs. Runs while the upscaler is not Off (any mode, DLAA included), in windowed or borderless mode only, and pauses while the "
            + "main menu is open or you use a terminal. The Tab map can keep frame generation active." + InSettings);
        DlssMultiplier = Config.Bind("Frame Generation", "DlssMultiplier", 2, new ConfigDescription("DLSS maximum output multiplier, limited by runtime capability.", new AcceptableValueRange<int>(2, 6)));
        FsrMultiplier = Config.Bind("Frame Generation", "FsrMultiplier", 2, new ConfigDescription("2X native FSR; 3–6X uses XeFG output.", new AcceptableValueRange<int>(2, 6)));
        TelemetryBackgroundOpacity = Config.Bind("Frame Generation", "TelemetryBackgroundOpacity", 24, new ConfigDescription("HUD background opacity percentage; 0 hides backgrounds.", new AcceptableValueList<int>(TelemetryOpacities)));
        TelemetryScale = Config.Bind("Frame Generation", "TelemetryScale", 100, new ConfigDescription("HUD size percent.", new AcceptableValueList<int>(TelemetryScales)));
        XeFgPacing = Config.Bind("XeFG", "LatencyMode", XeFgLatencyMode.XeLL, "XeFG low latency pacing. Reflex and Boost require NVIDIA; XeLL remains attached for FG timing and output cap.");
        XeFgMultiplier = Config.Bind("XeFG", "MaxMultiplier", 3, new ConfigDescription("Maximum XeFG output multiplier. Actual capacity is queried from the XeFG runtime.", new AcceptableValueRange<int>(2, 6)));
        XeFgTarget = Config.Bind("XeFG", "TargetFPS", 0, new ConfigDescription("Dynamic XeFG output target, zero selects fixed multiplier. Enable CapTarget to make this an output limit.", new AcceptableValueList<int>(XeFgTargets)));
        XeFgCapTarget = Config.Bind("XeFG", "CapTarget", false, "When Dynamic Target FPS is nonzero, use XeLL to limit output FPS to that target.");
        XeFgLimit = Config.Bind("XeFG", "OutputLimit", 0, new ConfigDescription("XeLL output FPS limit when dynamic target is not used as a cap.", new AcceptableValueList<int>(XeFgLimits)));
        XeFgSync = Config.Bind("XeFG", "VSync", XeFgVSync.Game, "XeFG display synchronization override.");
        WarpHistory = Config.Bind("Frame Generation", "WarpHistoryRepair", false, "Experimental two-frame edge disocclusion repair. Only geometrically verified edge samples are used.");
        ExperimentalFrameWarp = Config.Bind("Frame Generation", "ExperimentalFrameWarp", false, "Experimental NVIDIA Frame Warp on real frames when frame generation is disabled and output-resolution reconstructed depth/HUD are available.");
        ShowTelemetry = Config.Bind("Frame Generation", "ShowTelemetry", true, "Show frame generation telemetry in the upper-right HUD. Changes apply immediately." + InSettings);
        FrameGenerationOnMap = Config.Bind("Frame Generation", "MapFrameGeneration", true, "Keep frame generation active while the in-game Tab map is open. It still needs valid world, depth and motion inputs." + InSettings);
        HudInGeneratedFrames = Config.Bind("Frame Generation", "HudInGeneratedFrames", true,
            "Keeps the HUD and crosshair out of the interpolation: DLSS Frame Generation gets the HUD as its own layer and composites it, AMD FSR "
            + "Frame Generation gets the picture without the HUD. Turn it off if the HUD flickers or doubles while frame generation runs." + InSettings);
        Reflex = Config.Bind("Frame Generation", "Reflex", ReflexMode.On,
            "NVIDIA® Reflex low latency, which runs with DLSS Frame Generation (not with AMD FSR Frame Generation). On, or Boost (On + Boost: keeps the graphics card's clock up for a "
            + "little less delay at more power)." + InSettings);
        FrameLimit = Config.Bind("Frame Generation", "FrameLimit", 0, new ConfigDescription(
            "Reflex frame rate limit, in frames a second; 0 is no limit. Runs with DLSS Frame Generation." + InSettings,
            new AcceptableValueList<int>(FrameLimits)));
        if (modeWasOff)
        {
            Upscaler.Value = UpscalerMethod.Off; // saving the config writes the mode back as a valid one
            Log.LogWarning("The config's DLSS Mode was Off; the upscaler is now Off instead (Off moved from Mode to Upscaler).");
        }
        DlssBridge.Load();
        WorldPass.Load();
        UpscaleMenu.Load();
        FrameTelemetry.Load();
    }

    // BepInEx discovers patchers before plugins. A plugins-only copy installs the
    // bundled payload once, so the next launch can install the graphics hooks.
    /// <summary>The config file's [DLSS] section holds <c>Mode = Off</c>.</summary>
    private static bool StoredModeOff(string path)
    {
        if (!File.Exists(path)) return false;
        string section = "";
        foreach (var raw in File.ReadLines(path))
        {
            var line = raw.Trim();
            if (line.StartsWith("[") && line.EndsWith("]")) section = line[1..^1].Trim();
            else if (section == "DLSS" && line.StartsWith("Mode") && line[4..].TrimStart().StartsWith("="))
                return line[(line.IndexOf('=') + 1)..].Trim() == "Off";
        }
        return false;
    }

    public override bool Unload() => false;
}

/// <summary>The upscaler the player asks for; the native bridge's Method has the same numbers. Off: no upscaler and no frame generation;
/// the bridge is never started with it.</summary>
internal enum UpscalerMethod
{
    Auto,
    DLSS,
    FSR,
    Off,
}

/// <summary>The frame generation the player asks for; the native bridge's choice is this number less one (Auto 0, DLSS 1, FSR 2).</summary>
internal enum FrameGenerationMethod
{
    Off,
    Auto,
    DLSS,
    FSR,
    XeFG,
}

/// <summary>What the player picks; the NGX quality each one asks for is <see cref="DlssBridge.Quality"/> (FSR maps it to its own modes).</summary>
internal enum DlssMode
{
    DLAA,
    Quality,
    Balanced,
    Performance,
    UltraPerformance,
}

/// <summary>The DLSS model, lightest first; <see cref="DlssBridge.Preset"/> gives NGX's number.</summary>
internal enum DlssPreset
{
    Auto,
    K,
    M,
    L,
}

internal enum DlssExposure
{
    Auto,
    Fixed,
}

internal enum XeFgLatencyMode { XeLL, Reflex, ReflexBoost }

internal enum XeFgVSync { Game, Off, On }

internal enum ReflexMode
{
    On,
    Boost,
}
