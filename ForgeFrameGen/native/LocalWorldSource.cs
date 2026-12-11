using System;
using ForgeCore;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.PostProcessing;

namespace ForgeFrameGen;

/// <summary>ForgeFrameGen's built-in <see cref="IWorldSource"/> for the local player's <c>FPSCamera</c>.</summary>
internal sealed class LocalWorldSource : IWorldSource
{
    private const DepthTextureMode InputTextures = DepthTextureMode.Depth | DepthTextureMode.MotionVectors;

    private static readonly int DepthTextureId = Shader.PropertyToID("_CameraDepthTexture");
    private static readonly int MotionTextureId = Shader.PropertyToID("_CameraMotionVectorsTexture");
    private static readonly RenderTargetIdentifier CameraTargetId = new(BuiltinRenderTextureType.CameraTarget);

    internal static readonly LocalWorldSource Instance = new();

    private Camera? _camera;
    private IntPtr _cameraPointer;
    private PostProcessLayer? _layer;
    private PostProcessLayer.Antialiasing _layerMode;
    private UI_Apply? _hud;
    private Material? _hudMaterial;
    private RenderTexture? _world, _color, _depth, _motion;
    private RenderTargetIdentifier _colorId, _depthId, _motionId;
    private Matrix4x4 _projection;
    private bool _jittered, _localReset, _fovPending;
    private int _lastPreparedFrame = -1, _fovFrames, _fovLate;
    private float _fovAtPreCull;

    private LocalWorldSource() { }

    internal RenderTexture? WorldTexture => _world;
    internal Camera? ActiveCamera => _camera;
    internal UI_Apply? Hud => _hud;
    internal bool HasHudMaterial => _hudMaterial != null;
    internal PostProcessLayer? Layer => _layer;
    internal PostProcessLayer.Antialiasing LayerMode => _layerMode;
    internal int FovLate => _fovLate;
    internal int FovFrames => _fovFrames;

    internal static Camera? WorldCamera()
    {
        var fps = Players.Local?.FPSCamera;
        return fps == null || fps.WasCollected ? null : fps.m_camera;
    }

    public WorldCameraRole Classify(Camera camera)
    {
        if (_cameraPointer != IntPtr.Zero)
            return camera.Pointer == _cameraPointer ? WorldCameraRole.PrepareAndEvaluate : WorldCameraRole.Ignore;
        var world = WorldCamera();
        return world != null && world.Pointer == camera.Pointer ? WorldCameraRole.PrepareAndEvaluate : WorldCameraRole.Ignore;
    }

    public bool OnPrepareCamera(Camera camera, in FrameSetup setup)
    {
        // One read of the camera's target a frame; "not set" is the wrapper being null, which needs no call into the game.
        var target = camera.targetTexture;
        if (target is not null && (_world is null || target.Pointer != _world.Pointer))
        {
            Plugin.Logger.ErrorOnce("framegen-camera-target", "The world camera already renders into " + target.name + " (not the screen); DLSS stays off while it does.");
            return false;
        }
        bool boundNow = _cameraPointer == IntPtr.Zero;
        if (boundNow)
        {
            var hud = camera.GetComponent<UI_Apply>();
            if (hud == null)
            {
                Plugin.Logger.ErrorOnce("framegen-hud-missing", "The world camera has no UI_Apply, through which the DLSS image is presented; DLSS stays off.");
                return false;
            }
            _camera = camera;
            _cameraPointer = camera.Pointer;
            _hud = hud;
            _hudMaterial = hud.GetUIBlitterInstance(); // the game's own getter: makes the instance when there is none or it was destroyed
            camera.useJitteredProjectionMatrixForTransparentRendering = true;

            var adapter = Players.Local?.FPSCamera?.postProcessing;
            _layer = adapter == null || adapter.WasCollected ? null : adapter.m_ppLayer;
            if (_layer == null || adapter!.m_useOldStack)
                Plugin.Logger.ErrorOnce("framegen-postprocess-missing", "The world camera has no post-processing v2 layer to take TAA off; DLSS runs, but the game's own anti-aliasing may run on top of it.");
            else
                _layerMode = _layer.antialiasingMode;
        }

        bool made = EnsureTargets(setup.RenderWidth, setup.RenderHeight);
        if (made) _localReset = true;
        if (made || target is null) camera.targetTexture = _world;
        ScreenSpace.Route(camera, setup.RenderWidth, setup.RenderHeight, setup.OutputWidth, setup.OutputHeight);
        var clustered = ClusteredRendering.Current;
        if (clustered != null && (clustered.m_width != setup.RenderWidth || clustered.m_height != setup.RenderHeight))
            clustered.OnResolutionchange(setup.RenderWidth, setup.RenderHeight);

        KeepStackAntiAliasingOff();
        var textures = camera.depthTextureMode;
        if ((textures & InputTextures) != InputTextures) camera.depthTextureMode = textures | InputTextures;
        if (ForgeCore.Log.Developer)
        {
            _fovAtPreCull = camera.fieldOfView;
            _fovPending = true;
        }
        _lastPreparedFrame = setup.FrameNumber;

        camera.ResetProjectionMatrix();
        _projection = camera.projectionMatrix;
        camera.nonJitteredProjectionMatrix = _projection;
        camera.projectionMatrix = WorldSource.ApplyJitter(_projection, setup.RenderWidth, setup.RenderHeight, setup.JitterX, setup.JitterY);
        _jittered = true;
        return true;
    }

    public bool BuildFrame(Camera camera, in FrameSetup setup, CommandBuffer command, out WorldFrame frame)
    {
        command.Blit(CameraTargetId, _colorId);
        CopyGlobal(command, DepthTextureId, _depthId);
        CopyGlobal(command, MotionTextureId, _motionId);
        frame = new WorldFrame
        {
            Color = _color,
            Depth = _depth,
            Motion = _motion,
            Projection = _projection,
            WorldToCamera = camera.worldToCameraMatrix,
            EvaluateEvent = CameraEvent.AfterImageEffects,
            PresenterDepth = camera.depth + 0.001f,
            Reset = _localReset,
            SuppressFrameGeneration = false,
            SrgbColour = false,
        };
        _localReset = false;
        return true;
    }

    public void OnAfterWorldRender()
    {
        if (_jittered)
        {
            _jittered = false;
            if (!NativeObjects.Gone(_camera)) _camera!.ResetProjectionMatrix();
        }
        if (ForgeCore.Log.Developer && _fovPending && _lastPreparedFrame == Time.frameCount && !NativeObjects.Gone(_camera))
        {
            _fovPending = false;
            _fovFrames++;
            if (_camera!.fieldOfView != _fovAtPreCull) _fovLate++;
        }
    }

    public void OnLateUpdate(out bool keepActive, out bool showPresenter)
    {
        if (NativeObjects.Gone(_camera))
        {
            keepActive = false;
            showPresenter = false;
            return;
        }
        keepActive = true;
        showPresenter = _camera!.isActiveAndEnabled;
    }

    public UI_Apply? StandInHud => _hud;

    public bool SupportsHudMeasurement => true;

    public void MeasureHud(RenderTexture onBlack, RenderTexture onWhite)
    {
        if (_hudMaterial == null) return;
        var active = RenderTexture.active;
        Graphics.Blit(Texture2D.blackTexture, onBlack, _hudMaterial);
        Graphics.Blit(Texture2D.whiteTexture, onWhite, _hudMaterial);
        RenderTexture.active = active;
    }

    public void OnDetached()
    {
        _cameraPointer = IntPtr.Zero;
        if (_camera != null && !_camera.WasCollected)
        {
            if (_world != null && _camera.targetTexture != null && _camera.targetTexture.Pointer == _world.Pointer)
                _camera.targetTexture = null;
            _camera.ResetProjectionMatrix();
            _camera.useJitteredProjectionMatrixForTransparentRendering = false;
        }
        _jittered = false;
        _fovPending = false;
        _camera = null;

        var clustered = ClusteredRendering.Current;
        if (clustered != null) clustered.OnResolutionchange(Math.Max(16, Screen.width), Math.Max(16, Screen.height));
        _hud = null;
        _hudMaterial = null;
        if (_layer != null && !_layer.WasCollected) _layer.antialiasingMode = _layerMode;
        _layer = null;
        ScreenSpace.Clear();
        ReleaseTargets();
    }

    private bool EnsureTargets(int renderWidth, int renderHeight)
    {
        bool sizeChanged = _world == null || _world.width != renderWidth || _world.height != renderHeight;
        bool lost = !sizeChanged && !_world!.IsCreated();
        if (!sizeChanged && !lost) return false;

        if (_world != null && _camera != null && !_camera.WasCollected && _camera.targetTexture != null && _camera.targetTexture.Pointer == _world.Pointer)
            _camera.targetTexture = null;
        ReleaseTargets();
        _world = WorldPass.CreateTarget(renderWidth, renderHeight, 24, RenderTextureFormat.ARGBHalf, false, "ForgeFrameGen world");
        _color = WorldPass.CreateTarget(renderWidth, renderHeight, 0, RenderTextureFormat.ARGBHalf, false, "ForgeFrameGen colour");
        _depth = WorldPass.CreateTarget(renderWidth, renderHeight, 0, RenderTextureFormat.RFloat, false, "ForgeFrameGen depth");
        _motion = WorldPass.CreateTarget(renderWidth, renderHeight, 0, RenderTextureFormat.RGHalf, false, "ForgeFrameGen motion");
        (_colorId, _depthId, _motionId) = (new RenderTargetIdentifier(_color), new RenderTargetIdentifier(_depth), new RenderTargetIdentifier(_motion));
        return true;
    }

    private void ReleaseTargets()
    {
        if (_world != null && _camera != null && !_camera.WasCollected && _camera.targetTexture != null && _camera.targetTexture.Pointer == _world.Pointer)
            _camera.targetTexture = null;
        WorldPass.ReleaseTarget(ref _world);
        WorldPass.ReleaseTarget(ref _color);
        WorldPass.ReleaseTarget(ref _depth);
        WorldPass.ReleaseTarget(ref _motion);
    }

    private void KeepStackAntiAliasingOff()
    {
        if (_layer is null) return;
        var mode = _layer.antialiasingMode;
        if (mode == PostProcessLayer.Antialiasing.None) return;
        _layerMode = mode;
        _layer.antialiasingMode = PostProcessLayer.Antialiasing.None;
    }

    private static void CopyGlobal(CommandBuffer command, int property, RenderTargetIdentifier target)
    {
        var texture = Shader.GetGlobalTexture(property);
        if (texture is not null) command.Blit(texture, target);
        else Plugin.Logger.ErrorOnce("framegen-input-missing", "The camera's depth or motion texture is not set; DLSS runs without it this frame.");
    }
}
