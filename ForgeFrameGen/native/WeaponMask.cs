using System;
using System.Collections.Generic;
using ForgeCore;
using ForgeVisual;
using UnityEngine;
using UnityEngine.Rendering;
using Object = UnityEngine.Object;

namespace ForgeFrameGen;

/// <summary>Rasterizes the actual local weapon and hand meshes with the item camera, independently of scene depth.</summary>
internal static class WeaponMask
{
    private static RenderTexture? _target;
    private static Material? _material;
    private static IntPtr _pointer;
    private static readonly HashSet<IntPtr> Seen = new();
    private static readonly List<Renderer> Renderers = new();
    private static IntPtr _lastItem, _lastArms;
    private static int _refreshFrame;
    private static bool _logged;

    internal static IntPtr Draw(CommandBuffer commands, Camera world, int width, int height)
    {
        if (!Plugin.FrameWarpOn || Frame.Focus != eFocusState.FPS) return IntPtr.Zero;
        var holder = Players.Local?.FPItemHolder;
        var item = holder?.WieldedItem;
        var arms = holder?.FPSArms;
        var camera = holder?.m_ItemLayerCamera;
        if (camera == null || camera.WasCollected || !camera.gameObject.activeInHierarchy) return IntPtr.Zero;
        if (_material == null)
        {
            var shader = Shader.Find("Unlit/Color");
            if (shader == null || !shader.isSupported) return IntPtr.Zero;
            _material = new Material(shader) { name = "ForgeFrameGen object mask", color = Color.white };
        }
        if (_target == null || _target.width != width || _target.height != height || !_target.IsCreated())
        {
            WorldPass.ReleaseTarget(ref _target);
            _target = WorldPass.CreateTarget(width, height, 24, RenderTextureFormat.ARGB32, false, "ForgeFrameGen weapon silhouette");
            _pointer = _target.GetNativeTexturePtr();
        }
        IntPtr itemId = item == null ? IntPtr.Zero : item.Pointer;
        IntPtr armsId = arms == null ? IntPtr.Zero : arms.Pointer;
        if (itemId != _lastItem || armsId != _lastArms || Time.frameCount >= _refreshFrame)
        {
            _lastItem = itemId; _lastArms = armsId; _refreshFrame = Time.frameCount + 20;
            Seen.Clear(); Renderers.Clear();
            if (item != null) Add(item.gameObject);
            if (arms != null && arms.m_gfxArms != null)
                foreach (var root in arms.m_gfxArms) if (root != null) Add(root);
        }
        if (Renderers.Count == 0) return IntPtr.Zero;
        commands.SetRenderTarget(new RenderTargetIdentifier(_target));
        commands.ClearRenderTarget(true, true, Color.clear);
        commands.SetViewProjectionMatrices(camera.worldToCameraMatrix, camera.projectionMatrix);
        int drawn = 0;
        foreach (var renderer in Renderers)
        {
            if (renderer == null || renderer.WasCollected || !renderer.enabled || !renderer.gameObject.activeInHierarchy || renderer.forceRenderingOff) continue;
            if ((camera.cullingMask & (1 << renderer.gameObject.layer)) == 0) continue;
            var materials = renderer.sharedMaterials;
            for (int i = 0; i < materials.Length; ++i) commands.DrawRenderer(renderer, _material, i, 0);
            ++drawn;
        }
        commands.SetViewProjectionMatrices(world.worldToCameraMatrix, world.projectionMatrix);
        commands.SetRenderTarget(BuiltinRenderTextureType.CameraTarget);
        if (drawn == 0) return IntPtr.Zero;
        if (!_logged) { _logged = true; Plugin.Info.LogInfo($"Frame Warp: object weapon mask drawn from {drawn} meshes using first-person item camera."); }
        return _pointer;
    }

    private static void Add(GameObject root)
    {
        foreach (var renderer in root.GetComponentsInChildren<Renderer>(true))
            if (renderer != null && Models.IsMesh(renderer) && Seen.Add(renderer.Pointer)) Renderers.Add(renderer);
    }

    internal static void Release()
    {
        WorldPass.ReleaseTarget(ref _target); _pointer = IntPtr.Zero;
        if (_material != null) Object.Destroy(_material);
        _material = null; Seen.Clear(); Renderers.Clear(); _lastItem = _lastArms = IntPtr.Zero; _refreshFrame = 0; _logged = false;
    }
}
