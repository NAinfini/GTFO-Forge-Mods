using System;
using UnityEngine;
using UnityEngine.Rendering;

namespace ForgeFrameGen;

/// <summary>What role a <see cref="Camera"/> plays in the active <see cref="IWorldSource"/> for the current frame.</summary>
[Flags]
public enum WorldCameraRole
{
    /// <summary>This camera is not part of the upscaled world pass.</summary>
    Ignore = 0,

    /// <summary>Runs <see cref="IWorldSource.OnPrepareCamera"/> before the camera culls (apply jitter, bind targets, resize).</summary>
    Prepare = 1,

    /// <summary>Runs <see cref="IWorldSource.BuildFrame"/> and schedules upscaling / frame generation on this camera.</summary>
    Evaluate = 2,

    /// <summary>Both prepares and evaluates on the same camera (the standard single-camera path).</summary>
    PrepareAndEvaluate = Prepare | Evaluate,
}

/// <summary>Per-frame upscaler geometry, jitter and state handed to an <see cref="IWorldSource"/>.</summary>
public readonly struct FrameSetup
{
    internal FrameSetup(
        int renderWidth,
        int renderHeight,
        int outputWidth,
        int outputHeight,
        float jitterX,
        float jitterY,
        float mipBias,
        bool frameGenerationActive,
        bool measureHud,
        int frameNumber)
    {
        RenderWidth = renderWidth;
        RenderHeight = renderHeight;
        OutputWidth = outputWidth;
        OutputHeight = outputHeight;
        JitterX = jitterX;
        JitterY = jitterY;
        MipBias = mipBias;
        FrameGenerationActive = frameGenerationActive;
        MeasureHud = measureHud;
        FrameNumber = frameNumber;
    }

    /// <summary>Target world render width in pixels.</summary>
    public int RenderWidth { get; }

    /// <summary>Target world render height in pixels.</summary>
    public int RenderHeight { get; }

    /// <summary>Target upscaled output width in screen pixels.</summary>
    public int OutputWidth { get; }

    /// <summary>Target upscaled output height in screen pixels.</summary>
    public int OutputHeight { get; }

    /// <summary>Halton sub-pixel jitter along X in render pixels (signed according to the bridge convention).</summary>
    public float JitterX { get; }

    /// <summary>Halton sub-pixel jitter along Y in render pixels (signed according to the bridge convention).</summary>
    public float JitterY { get; }

    /// <summary>Recommended texture mip-map LOD bias for the active render/output ratio (0 at native resolution).</summary>
    public float MipBias { get; }

    /// <summary>True when a frame-generation swap chain is active and enabled this frame.</summary>
    public bool FrameGenerationActive { get; }

    /// <summary>True when DLSS Frame Generation expects HUD measurement callbacks this frame.</summary>
    public bool MeasureHud { get; }

    /// <summary>Unity <see cref="Time.frameCount"/> for this frame.</summary>
    public int FrameNumber { get; }
}

/// <summary>World textures and camera constants handed back to ForgeFrameGen by an <see cref="IWorldSource"/>.</summary>
public struct WorldFrame
{
    /// <summary>Render-size colour input (<see cref="FrameSetup.RenderWidth"/> × <see cref="FrameSetup.RenderHeight"/>).</summary>
    public RenderTexture? Color;

    /// <summary>Render-size depth input (<see cref="FrameSetup.RenderWidth"/> × <see cref="FrameSetup.RenderHeight"/>).</summary>
    public RenderTexture? Depth;

    /// <summary>Render-size motion vectors in Unity UV delta units (<see cref="FrameSetup.RenderWidth"/> × <see cref="FrameSetup.RenderHeight"/>).</summary>
    public RenderTexture? Motion;

    /// <summary>Unjittered camera projection matrix (defaults to a 60° perspective matrix when left zero).</summary>
    public Matrix4x4 Projection;

    /// <summary>World-to-camera view matrix (defaults to identity when left zero).</summary>
    public Matrix4x4 WorldToCamera;

    /// <summary>Camera event where evaluation runs; null defaults to <see cref="CameraEvent.AfterImageEffects"/>.</summary>
    public CameraEvent? EvaluateEvent;

    /// <summary>Depth assigned to ForgeFrameGen's presenter camera so it runs after the world cameras.</summary>
    public float PresenterDepth;

    /// <summary>True when temporal history must be discarded this frame (cut, teleport, layout or target change).</summary>
    public bool Reset;

    /// <summary>True to leave this frame out of frame-generation interpolation (for example in a full-screen overlay).</summary>
    public bool SuppressFrameGeneration;

    /// <summary>True if <see cref="Color"/> holds sRGB-encoded colour instead of linear HDR values.</summary>
    public bool SrgbColour;
}

/// <summary>Supplies the world picture, camera constants and HUD presentation to ForgeFrameGen.</summary>
public interface IWorldSource
{
    /// <summary>Classifies a camera during pre-cull. Called for every rendering camera while the upscaler is enabled.</summary>
    WorldCameraRole Classify(Camera camera);

    /// <summary>Called during pre-cull for cameras classified with <see cref="WorldCameraRole.Prepare"/>. Returning false stops the pass.</summary>
    bool OnPrepareCamera(Camera camera, in FrameSetup setup);

    /// <summary>Populates <paramref name="command"/> (if needed) and outputs the <see cref="WorldFrame"/> inputs for the <see cref="WorldCameraRole.Evaluate"/> camera. Returning false skips upscaling this frame.</summary>
    bool BuildFrame(Camera camera, in FrameSetup setup, CommandBuffer command, out WorldFrame frame);

    /// <summary>Called once the presenter begins or in LateUpdate so temporary camera changes (such as jittered projections) can be restored.</summary>
    void OnAfterWorldRender();

    /// <summary>Called once per frame in LateUpdate while active to report whether the pass should stay running and whether the presenter camera should draw.</summary>
    void OnLateUpdate(out bool keepActive, out bool showPresenter);

    /// <summary>Optional existing <see cref="UI_Apply"/> component to stand in for when presenting; return null to use <see cref="Present"/> instead.</summary>
    UI_Apply? StandInHud => null;

    /// <summary>Composites HUD onto <paramref name="upscaledWorld"/> into <paramref name="destination"/> when <see cref="StandInHud"/> is null. Return true if <paramref name="destination"/> was written.</summary>
    bool Present(RenderTexture upscaledWorld, RenderTexture destination) => false;

    /// <summary>True if this source implements <see cref="MeasureHud"/> for DLSS Frame Generation HUD separation.</summary>
    bool SupportsHudMeasurement => false;

    /// <summary>Draws the HUD over black and white backgrounds into <paramref name="onBlack"/> and <paramref name="onWhite"/> when <see cref="SupportsHudMeasurement"/> is true.</summary>
    void MeasureHud(RenderTexture onBlack, RenderTexture onWhite) { }

    /// <summary>Called when the pass stops or this source is unregistered so owned targets and camera edits can be released.</summary>
    void OnDetached();
}

/// <summary>Entry point for external mods to provide the world colour, depth, motion and HUD presentation to ForgeFrameGen.</summary>
public static class WorldSource
{
    /// <summary>True while ForgeFrameGen's upscaling pass is actively running.</summary>
    public static bool Active => WorldPass.Active;

    /// <summary>The mod ID of the currently registered external world source, or null when using ForgeFrameGen's built-in local camera path.</summary>
    public static string? Owner => WorldPass.ExternalOwner;

    /// <summary>Registers <paramref name="source"/> as the active world source for <paramref name="modId"/>. Dispose the returned handle to restore the built-in path.</summary>
    /// <exception cref="ArgumentException">Thrown when <paramref name="modId"/> is empty or whitespace.</exception>
    /// <exception cref="ArgumentNullException">Thrown when <paramref name="source"/> is null.</exception>
    /// <exception cref="InvalidOperationException">Thrown when another external world source is already registered.</exception>
    public static IDisposable Register(string modId, IWorldSource source)
    {
        if (string.IsNullOrWhiteSpace(modId)) throw new ArgumentException("Name the mod (its plugin GUID).", nameof(modId));
        if (source == null) throw new ArgumentNullException(nameof(source));
        return WorldPass.RegisterExternal(modId, source);
    }

    /// <summary>Clears cached native texture pointers so recreated source <see cref="RenderTexture"/> handles are re-queried on the next frame.</summary>
    public static void InvalidateTextures() => WorldPass.InvalidateSourceTextures();

    /// <summary>Returns <paramref name="projection"/> offset by (<paramref name="jitterX"/>, <paramref name="jitterY"/>) render pixels at (<paramref name="renderWidth"/>, <paramref name="renderHeight"/>).</summary>
    public static Matrix4x4 ApplyJitter(Matrix4x4 projection, int renderWidth, int renderHeight, float jitterX, float jitterY)
    {
        if (renderWidth <= 0 || renderHeight <= 0) return projection;
        var jittered = projection;
        jittered.m02 -= 2f * jitterX / renderWidth;
        jittered.m12 -= 2f * jitterY / renderHeight;
        return jittered;
    }
}
