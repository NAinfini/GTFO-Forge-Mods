using System;
using UnityEngine;

namespace ForgeCore;

/// <summary>
/// The one camera every off-screen draw of the library uses (a picture of an item, a model or a shader drawn once ahead of use), kept
/// switched off and hidden for the whole session. The game's render pipeline (<c>RenderPipe.OnCameraPreCull</c>) keeps a record for every
/// camera that ever draws, with a render texture of its own, and never removes one: a new camera per draw would add a record each time.
/// <see cref="Render"/> sets the camera up from scratch (off, no target, nothing culled, solid clear, perspective, default planes, no HDR or
/// MSAA, no occlusion culling), lets the caller place and configure it, draws into the given texture and leaves it without a target.
/// Main thread only.
/// </summary>
internal static class OffscreenCamera
{
    private static Camera? _camera;

    /// <summary>Draws once into <paramref name="target"/>; <paramref name="setup"/> places the camera and sets what this draw needs (culling
    /// mask, clear colour, projection, planes).</summary>
    internal static void Render(RenderTexture target, Action<Camera> setup)
    {
        if (target == null) throw new ArgumentNullException(nameof(target));
        if (setup == null) throw new ArgumentNullException(nameof(setup));
        var camera = Get();
        camera.cullingMask = 0;
        camera.clearFlags = CameraClearFlags.SolidColor;
        camera.backgroundColor = Color.clear;
        camera.orthographic = false;
        camera.fieldOfView = 60f;
        camera.nearClipPlane = 0.3f;
        camera.farClipPlane = 1000f;
        camera.allowHDR = false;
        camera.allowMSAA = false;
        camera.useOcclusionCulling = false;
        setup(camera);
        camera.targetTexture = target;
        try { camera.Render(); }
        finally { camera.targetTexture = null; }
    }

    private static Camera Get()
    {
        if (!NativeObjects.Gone(_camera)) return _camera!;
        var holder = new GameObject("ForgeCore offscreen camera") { hideFlags = HideFlags.HideAndDontSave };
        UnityEngine.Object.DontDestroyOnLoad(holder);
        _camera = holder.AddComponent<Camera>();
        _camera.enabled = false;
        return _camera;
    }
}
