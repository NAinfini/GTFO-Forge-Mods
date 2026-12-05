using CullingSystem;
using LevelGeneration;
using UnityEngine;
using Object = UnityEngine.Object;

namespace ForgeSkin.Plugin;

// One count line per drop in forgeskin.log, a few seconds after the level is entered: the level's lights (how many the game has, how
// many are on), the Unity lights, the culling system's light lists, the cameras and the game render pipeline's per-camera table, and the
// skinned gear alive. A report of level lights going dark from the second drop on is told apart by comparing the lines of two drops.
static class LevelLights
{
    const float Delay = 10f; // seconds after entering the level: the lights' first culling and the zone light settings have run
    static float _due = -1f;
    static int _drop;

    public static void Entered(float now)
    {
        _drop++;
        _due = now + Delay;
    }

    public static void Tick(float now, int skinnedGear)
    {
        if (_due < 0f || now < _due) return;
        _due = -1f;
        if (!Skins.InLevel) { ForgeSkinPlugin.Note($"level lights, drop {_drop} of this session: not counted, the level was left within {Delay} s"); return; }
        try { ForgeSkinPlugin.Note(Count(skinnedGear)); }
        catch (Exception e) { ForgeSkinPlugin.Fail("skin-level-lights-uncounted", $"level lights of drop {_drop} not counted", e); }
    }

    static string Count(int skinnedGear)
    {
        int level = 0, available = 0, disabled = 0, lit = 0;
        foreach (var light in Object.FindObjectsOfType<LG_Light>())
        {
            if (light == null) continue;
            level++;
            if (light.AvailableInLevel) available++;
            if (light.DisabledFromSettings) disabled++;
            if (light.GetIntensity() > 0f) lit++;
        }
        int unity = 0, unityOn = 0;
        foreach (var light in Object.FindObjectsOfType<Light>())
        {
            if (light == null) continue;
            unity++;
            if (light.enabled && light.gameObject.activeInHierarchy) unityOn++;
        }
        var cameras = new List<string>();
        foreach (var camera in Camera.allCameras)
            if (camera != null) cameras.Add($"{camera.name} (depth {camera.depth}, target {(camera.targetTexture == null ? "screen" : camera.targetTexture.name)})");
        var cameraData = RenderPipe.s_cameraData;
        return $"level lights, drop {_drop} of this session: LG_Light {level} (available {available}, disabled by settings {disabled}, intensity above 0 {lit}); " +
               $"Unity Light {unity} (on {unityOn}); culling {(C_CullingManager.CullingEnabled ? "on" : "off")}, point lights wanting to show {C_CullingManager.PointLights_WantsToShow.Count}, visible {C_CullingManager.VisiblePointLights.Count}, " +
               $"spot lights wanting to show {C_CullingManager.SpotLights_WantsToShow.Count}, visible {C_CullingManager.VisibleSpotLights.Count}; " +
               $"cameras {Camera.allCamerasCount} [{string.Join(", ", cameras)}], render pipeline camera table {(cameraData == null ? "none" : cameraData.Count.ToString())}; skinned gear {skinnedGear}";
    }
}
