using System.Text;
using ForgePerformance.LoadShedding;

namespace ForgePerformance.Crowd;

internal static partial class CrowdSwitches
{
    internal static bool SetupRendererLookup, SpawnFrameDefer, FarSkinQuality,
        ClientHiddenSyncThrottle, UpdateBudgets, AvoidanceQuality, PathfindingIterations;
    internal static int HiddenSyncInterval = 4, AvoidanceType = 1, PathfindingIterationsPerFrame = 100;

    internal static void Configure(SheddingSettings settings)
    {
        SetupRendererLookup = settings.SetupRendererLookup;
        SpawnFrameDefer = settings.SpawnFrameDefer;
        FarSkinQuality = settings.FarSkinQuality;
        ClientHiddenSyncThrottle = settings.ClientHiddenSyncThrottle;
        UpdateBudgets = settings.UpdateBudgets;
        AvoidanceQuality = settings.AvoidanceQuality;
        PathfindingIterations = settings.PathfindingIterations;
        HiddenSyncInterval = settings.HiddenSyncInterval;
        AvoidanceType = settings.AvoidanceType;
        PathfindingIterationsPerFrame = settings.PathfindingIterationsPerFrame;
    }

    internal static string Describe()
    {
        var text = new StringBuilder(160);
        void Add(string name, bool on) { if (on) text.Append(text.Length == 0 ? "" : ",").Append(name); }
        Add("SetupRendererLookup", SetupRendererLookup); Add("SpawnFrameDefer", SpawnFrameDefer);
        Add("FarSkinQuality", FarSkinQuality); Add("ClientHiddenSyncThrottle", ClientHiddenSyncThrottle);
        Add("UpdateBudgets", UpdateBudgets); Add("AvoidanceQuality=" + AvoidanceType, AvoidanceQuality);
        Add("PathfindingIterations=" + PathfindingIterationsPerFrame, PathfindingIterations);
        Add("IrfPhysicsHz=" + IrfCulling.PhysicsHz, IrfCulling.PhysicsRateOn); Add("ShadowProxyHold", ShadowProxyHold.Enabled); Add("VoiceFrameSkipFilter", VoiceRestartGuard.FrameSkipFilter); Add("TentacleLimitErrorFold", TentacleErrorFold.Enabled);
        return text.Length == 0 ? "none" : text.ToString();
    }
}
