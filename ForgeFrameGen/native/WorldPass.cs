using System;
using ForgeCore;
using UnityEngine;
using UnityEngine.Rendering;

namespace ForgeFrameGen;

/// <summary>Upscaling and frame-generation pass driven through <see cref="IWorldSource"/> (the built-in <see cref="LocalWorldSource"/> for
/// single-player, or an external source registered with <see cref="WorldSource.Register"/>). Allocates the screen-size output and optional
/// HUD-measurement targets, advances Halton (2,3) jitter once per frame, evaluates DLSS/FSR via <see cref="DlssBridge"/>, and presents the
/// upscaled world through a stand-in or custom presenter camera.</summary>
internal static unsafe partial class WorldPass
{
    private static readonly Func<RenderTexture?> PresentedFrameStep = PresentedFrame;

    private static IWorldSource _source = LocalWorldSource.Instance;
    private static IWorldSource? _externalSource;
    private static string? _externalOwner;
    private static bool _sourceFailedLogged;

    private static CommandBuffer? _evaluate;
    private static Camera? _attachedCamera, _presenter;
    private static CameraEvent _attachedEvent = CameraEvent.AfterImageEffects;
    private static IntPtr _presenterPointer;
    private static IDisposable? _standIn, _preCull;
    private static UI_Apply? _standInTarget, _presentHud;
    private static Material? _copyMaterial;

    private static RenderTexture? _output, _presented, _hudOnBlack, _hudOnWhite;
    private static RenderTexture? _lastColor, _lastDepth, _lastMotion;
    private static IntPtr _outputPointer, _hudOnBlackPointer, _hudOnWhitePointer;
    private static TextureSlot _colorSlot, _depthSlot, _motionSlot;

    private static float _jitterScaleX, _jitterScaleY;
    private static bool _jitterMeasured, _reversedDepth, _linearColour;
    private static DlssMode _mode;
    private static int _renderWidth, _renderHeight, _outputWidth, _outputHeight, _phases = 8;
    private static int _preparedFrame = -1, _lastFrame = -1, _jitterIndex;
    private static FrameSetup _setup;
    private static bool _active, _reset, _presenting, _measureHud;
    private static float _signJitterX = 1f, _signJitterY = 1f, _signMotionX = 1f, _signMotionY = 1f;

    internal static bool Active => _active;
    internal static string? ExternalOwner => _externalOwner;

    private struct TextureSlot
    {
        private IntPtr _wrapper, _native;
        private int _width, _height;

        internal bool Resolve(RenderTexture texture, int expectedWidth, int expectedHeight, out IntPtr native)
        {
            int width = texture.width, height = texture.height;
            if (width != expectedWidth || height != expectedHeight)
            {
                native = IntPtr.Zero;
                return false;
            }
            var wrapper = texture.Pointer;
            if (wrapper != _wrapper || width != _width || height != _height || _native == IntPtr.Zero)
            {
                _wrapper = wrapper;
                _width = width;
                _height = height;
                _native = texture.GetNativeTexturePtr();
            }
            native = _native;
            return native != IntPtr.Zero;
        }

        internal void Invalidate()
        {
            _wrapper = _native = IntPtr.Zero;
            _width = _height = 0;
        }
    }

    private sealed class Registration : IDisposable
    {
        private readonly string _modId;
        private readonly IWorldSource _registered;
        private bool _disposed;

        internal Registration(string modId, IWorldSource registered)
        {
            _modId = modId;
            _registered = registered;
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            if (!ReferenceEquals(_externalSource, _registered)) return;
            Stop();
            _externalSource = null;
            _externalOwner = null;
            _source = LocalWorldSource.Instance;
            _sourceFailedLogged = false;
            _lastFrame = -1;
            _preparedFrame = -1;
            SyncPreCull();
        }
    }

    internal static void Load()
    {
        if (!DlssBridge.Loaded) return;
        Frame.OnLateUpdate(Plugin.Id, FollowWorldCamera);
        // Another upscaler: the pass stops (its next frame starts it again at the new upscaler's render size) and the bridge restarts.
        Plugin.Upscaler.SettingChanged += (_, _) =>
        {
            Stop();
            DlssBridge.Restart();
            SyncPreCull();
        };
        SyncPreCull();
        GameEvents.StateChanged += () =>
        {
            if (_active) MipBias.Apply(Bias());
            // One line per game state for whoever reads the log after a session: how many presents frame generation left out, and why.
            LogCounters();
        };
        Frame.OnQuit(Plugin.Id, LogCounters); // and once more at shutdown; the native lines on each switch carry them in between
    }

    internal static IDisposable RegisterExternal(string modId, IWorldSource source)
    {
        if (_externalSource != null)
            throw new InvalidOperationException("An external world source is already registered (" + _externalOwner + ").");
        Stop();
        _externalSource = source;
        _externalOwner = modId;
        _source = source;
        _sourceFailedLogged = false;
        _lastFrame = -1;
        _preparedFrame = -1;
        SyncPreCull();
        return new Registration(modId, source);
    }

    internal static void InvalidateSourceTextures()
    {
        _colorSlot.Invalidate();
        _depthSlot.Invalidate();
        _motionSlot.Invalidate();
    }

    internal static RenderTexture CreateTarget(int width, int height, int depth, RenderTextureFormat format, bool unordered, string name,
        RenderTextureReadWrite space = RenderTextureReadWrite.Linear)
    {
        var texture = new RenderTexture(width, height, depth, format, space) { name = name, enableRandomWrite = unordered, useMipMap = false };
        texture.Create();
        UnityEngine.Object.DontDestroyOnLoad(texture);
        return texture;
    }

    /// <summary>Frees the target's texture and destroys the object: <c>Release</c> alone leaves a <c>RenderTexture</c> behind for every resize.</summary>
    internal static void ReleaseTarget(ref RenderTexture? texture)
    {
        if (texture != null && !texture.WasCollected)
        {
            texture.Release();
            UnityEngine.Object.Destroy(texture);
        }
        texture = null;
    }

    private static void LogCounters()
    {
        if (ForgeCore.Log.Developer && DlssBridge.Bridged) Plugin.Info.LogInfo("Frame generation so far: " + DlssBridge.Counters());
    }

    /// <summary>Subscribes to the cameras' pre-cull while DLSS is on or still running, and not otherwise: every subscribed call makes the
    /// interop wrap its camera, for every camera of every frame, so with the upscaler Off and the pass stopped nothing is subscribed.</summary>
    private static void SyncPreCull()
    {
        bool wanted = Plugin.UpscalerOn || _active;
        if (wanted && _preCull == null) _preCull = Frame.OnPreCull(Plugin.Id, PreCull);
        else if (!wanted && _preCull != null)
        {
            _preCull.Dispose();
            _preCull = null;
        }
    }

    private static void FollowWorldCamera()
    {
        if (!_active) return;
        bool keepActive = false, showPresenter = false;
        try
        {
            _source.OnLateUpdate(out keepActive, out showPresenter);
            if (!keepActive)
            {
                Stop();
                return;
            }
            _source.OnAfterWorldRender();
        }
        catch (Exception error)
        {
            ReportSourceFailure(error);
            Stop();
            return;
        }
        if (showPresenter == _presenting || _presenter == null || _presenter.WasCollected) return;
        _presenter.enabled = _presenting = showPresenter;
    }

    /// <summary>One line of state for the development driver (<c>call static:ForgeFrameGen.WorldPass Readback</c>).</summary>
    internal static string Readback()
    {
        var local = LocalWorldSource.Instance;
        var camera = local.ActiveCamera != null && !local.ActiveCamera.WasCollected ? local.ActiveCamera : null;
        var clustered = ClusteredRendering.Current;
        return "status=" + DlssBridge.Status + " upscaler=" + DlssBridge.Upscaler().Why + " evaluations=" + DlssBridge.Evaluations + " active=" + _active
               + " source=" + (_externalOwner ?? "local") + " mode=" + Plugin.Mode.Value
               + " render=" + _renderWidth + "x" + _renderHeight + " output=" + _outputWidth + "x" + _outputHeight + " phases=" + _phases
               + " target=" + (camera?.targetTexture == null ? "screen" : camera.targetTexture.width + "x" + camera.targetTexture.height)
               + " pixels=" + (camera == null ? "none" : camera.pixelWidth + "x" + camera.pixelHeight)
               + " clusters=" + (clustered == null ? "none" : clustered.m_width + "x" + clustered.m_height)
               + " hudApply=" + (local.Hud == null || local.Hud.WasCollected ? "none" : local.Hud.enabled ? "on" : "off")
               + " hudMaterial=" + local.HasHudMaterial
               + " presenting=" + (_presentHud != null && !_presentHud.WasCollected && _presentHud.enabled && _presenter != null && _presenter.enabled)
               + " mipTextures=" + MipBias.Count + " fovLate=" + local.FovLate + "/" + local.FovFrames
               + " hdr=" + (camera != null && camera.allowHDR)
               + " stackAA=" + (local.Layer == null || local.Layer.WasCollected ? "none" : local.Layer.antialiasingMode.ToString())
               + " playerAA=" + local.LayerMode + " model=" + Plugin.Preset.Value + " exposure=" + Plugin.Exposure.Value
               + " hudMeasured=" + _measureHud + " focus=" + Frame.Focus;
    }

    /// <summary>Development driver: switch the mode at run time (written to the config like any setting).</summary>
    internal static string SetMode(string mode)
    {
        Plugin.Mode.Value = (DlssMode)Enum.Parse(typeof(DlssMode), mode);
        return Readback();
    }

    /// <summary>Development driver: sign multipliers (1 or −1) for the jitter and the motion vectors, to compare conventions in one session.</summary>
    internal static string Signs(float jitterX, float jitterY, float motionX, float motionY)
    {
        (_signJitterX, _signJitterY, _signMotionX, _signMotionY) = (jitterX, jitterY, motionX, motionY);
        _reset = true;
        return "signs=" + jitterX + "," + jitterY + "," + motionX + "," + motionY;
    }

    private static void PreCull(Camera camera)
    {
        var pointer = camera.Pointer;
        if (pointer == _presenterPointer)
        {
            try { _source.OnAfterWorldRender(); }
            catch (Exception error) { ReportSourceFailure(error); }
            return;
        }
        if (!Plugin.UpscalerOn)
        {
            if (_active) Stop();
            return;
        }

        WorldCameraRole role;
        try { role = _source.Classify(camera); }
        catch (Exception error)
        {
            ReportSourceFailure(error);
            Stop();
            return;
        }
        if (role == WorldCameraRole.Ignore) return;

        var status = DlssBridge.Status;
        if (status is not (DlssBridge.State.Idle or DlssBridge.State.Ready or DlssBridge.State.Running))
        {
            Stop();
            return;
        }
        if (status == DlssBridge.State.Idle)
        {
            DlssBridge.Initialize(Texture2D.whiteTexture); // NGX starts on the render thread; the pass begins once it reports ready
            return;
        }

        int now = Time.frameCount;
        bool bridged = DlssBridge.Bridged;
        if (now != _preparedFrame)
        {
            var mode = Plugin.Mode.Value;
            int outputWidth = Frame.ScreenWidth, outputHeight = Frame.ScreenHeight;
            bool measureHud = bridged && Plugin.FrameGenerationOn && Plugin.HudInGeneratedFrames.Value
                              && DlssBridge.FrameGenerationBackend == 1 && _source.SupportsHudMeasurement;
            if (!_active || mode != _mode || outputWidth != _outputWidth || outputHeight != _outputHeight || measureHud != _measureHud)
            {
                _measureHud = measureHud;
                (_renderWidth, _renderHeight) = DlssBridge.RenderSize(outputWidth, outputHeight, mode);
                (_mode, _outputWidth, _outputHeight) = (mode, outputWidth, outputHeight);
                float ratio = (float)_outputWidth / _renderWidth;
                _phases = Math.Max(8, (int)Math.Ceiling(8f * ratio * ratio - 1e-4f)); // DLSS guide: 8 phases times the output/render area ratio
                EnsureOutputTargets();
                if (_active) MipBias.Apply(Bias());
                _reset = true;
            }
            else if (!_output!.IsCreated())
            {
                ReleaseTargets();
                EnsureOutputTargets();
                _reset = true;
            }

            _jitterIndex = _jitterIndex % _phases + 1;
            float x = (Halton(_jitterIndex, 2) - 0.5f) * _signJitterX;
            float y = (Halton(_jitterIndex, 3) - 0.5f) * _signJitterY;
            _setup = new FrameSetup(_renderWidth, _renderHeight, _outputWidth, _outputHeight, x, y, Bias(),
                bridged && Plugin.FrameGenerationOn, _measureHud, now);
            _preparedFrame = now;
        }

        if ((role & WorldCameraRole.Prepare) != 0)
        {
            bool prepared;
            try { prepared = _source.OnPrepareCamera(camera, in _setup); }
            catch (Exception error)
            {
                ReportSourceFailure(error);
                Stop();
                return;
            }
            if (!prepared)
            {
                Stop();
                return;
            }
        }

        if ((role & WorldCameraRole.Evaluate) == 0) return;

        if (!_active && !StartPresenter())
        {
            Stop();
            return;
        }

        _evaluate ??= new CommandBuffer { name = "ForgeFrameGen DLSS" };
        var command = _evaluate;
        command.Clear();

        WorldFrame worldFrame;
        try
        {
            if (!_source.BuildFrame(camera, in _setup, command, out worldFrame)) return;
        }
        catch (Exception error)
        {
            ReportSourceFailure(error);
            Stop();
            return;
        }

        if (worldFrame.Color == null || worldFrame.Depth == null || worldFrame.Motion == null
            || !_colorSlot.Resolve(worldFrame.Color, _renderWidth, _renderHeight, out var colorPtr)
            || !_depthSlot.Resolve(worldFrame.Depth, _renderWidth, _renderHeight, out var depthPtr)
            || !_motionSlot.Resolve(worldFrame.Motion, _renderWidth, _renderHeight, out var motionPtr))
        {
            Plugin.Logger.ErrorOnce("framegen-source-texture-mismatch",
                "The world source returned missing or mismatched textures (expected " + _renderWidth + "x" + _renderHeight + "); skipping this frame.");
            return;
        }
        (_lastColor, _lastDepth, _lastMotion) = (worldFrame.Color, worldFrame.Depth, worldFrame.Motion);

        var projection = worldFrame.Projection.m11 != 0f ? worldFrame.Projection : FallbackProjection();
        if (!_jitterMeasured) MeasureJitter(projection);

        bool reset = _reset || worldFrame.Reset || now - _lastFrame > 1;
        _lastFrame = now;
        _reset = false;

        var frame = DlssBridge.NextFrame();
        frame->Color = colorPtr;
        frame->Depth = depthPtr;
        frame->Motion = motionPtr;
        frame->Output = _outputPointer;
        frame->RenderWidth = (uint)_renderWidth;
        frame->RenderHeight = (uint)_renderHeight;
        frame->OutputWidth = (uint)_outputWidth;
        frame->OutputHeight = (uint)_outputHeight;
        frame->JitterX = _setup.JitterX * _jitterScaleX;
        frame->JitterY = _setup.JitterY * _jitterScaleY;
        // Unity's motion texture holds current minus previous in UV units; DLSS wants previous minus current in render pixels.
        frame->MotionScaleX = -_renderWidth * _signMotionX;
        frame->MotionScaleY = -_renderHeight * _signMotionY;
        frame->Reset = reset ? 1 : 0;
        frame->Hdr = worldFrame.SrgbColour ? 0 : 1;
        frame->DepthInverted = _reversedDepth ? 1 : 0;
        frame->Quality = DlssBridge.Quality(_mode);
        frame->Exposure = (int)Plugin.Exposure.Value;
        frame->Preset = DlssBridge.Preset(Plugin.Preset.Value);
        (frame->CameraNear, frame->CameraFar, frame->CameraFov) = Planes(projection);

        command.IssuePluginEventAndData(DlssBridge.RenderEvent, DlssBridge.EventEvaluate, (IntPtr)frame);
        if (bridged)
        {
            var view = worldFrame.WorldToCamera.m33 != 0f ? worldFrame.WorldToCamera : Matrix4x4.identity;
            command.IssuePluginEventAndData(DlssBridge.RenderEvent, DlssBridge.EventFrameGeneration,
                (IntPtr)GenerationFrame(projection, view, frame->JitterX, frame->JitterY, reset, worldFrame.SuppressFrameGeneration,
                    worldFrame.SrgbColour, now));
        }

        var evaluateEvent = worldFrame.EvaluateEvent ?? CameraEvent.AfterImageEffects;
        if (_attachedCamera == null || _attachedCamera.WasCollected || _attachedCamera.Pointer != pointer || _attachedEvent != evaluateEvent)
        {
            if (_attachedCamera != null && !_attachedCamera.WasCollected) _attachedCamera.RemoveCommandBuffer(_attachedEvent, command);
            camera.AddCommandBuffer(evaluateEvent, command);
            _attachedCamera = camera;
            _attachedEvent = evaluateEvent;
        }

        if (_presenter != null && !_presenter.WasCollected)
        {
            _presenter.depth = worldFrame.PresenterDepth;
            _presenter.enabled = _presenting = true;
        }
    }

    private static Matrix4x4 FallbackProjection()
    {
        float fov = MathF.PI / 3f;
        float f = 1f / MathF.Tan(fov * 0.5f);
        float aspect = (float)_outputWidth / Math.Max(1, _outputHeight);
        const float near = 0.1f, far = 1000f;
        Matrix4x4 m = default;
        m.m00 = f / aspect;
        m.m11 = f;
        m.m22 = -(far + near) / (far - near);
        m.m23 = -2f * far * near / (far - near);
        m.m32 = -1f;
        return m;
    }

    /// <summary>What DLSS is told for a jitter of one render pixel each way, measured once a start on the GPU projection Unity uses for a
    /// render target (its Y flip on Direct3D included), as RiskOfRainUpscaling does (plan §4.2). A point's shift is linear in the
    /// projection's offset, so the two factors hold for every later frame.</summary>
    private static void MeasureJitter(Matrix4x4 projection)
    {
        var shifted = projection;
        shifted.m02 -= 2f / _renderWidth;
        shifted.m12 -= 2f / _renderHeight;
        var anchor = new Vector4(0f, 0f, -1f, 1f);
        Vector4 plain = GL.GetGPUProjectionMatrix(projection, true) * anchor, moved = GL.GetGPUProjectionMatrix(shifted, true) * anchor;
        _jitterScaleX = (moved.x / moved.w - plain.x / plain.w) * _renderWidth * 0.5f;
        _jitterScaleY = -(moved.y / moved.w - plain.y / plain.w) * _renderHeight * 0.5f;
        _jitterMeasured = true;
    }

    /// <summary>The frame the presenter's <c>UI_Apply</c> composites (ForgeCore stand-in): the DLSS output (or external HUD composite) in a
    /// frame the world pass rendered; the compositor then blits it to the presenter's destination, the screen.</summary>
    private static RenderTexture? PresentedFrame()
    {
        if (!_active || _lastFrame != Time.frameCount) return null;
        try
        {
            if (_measureHud && _hudOnBlack != null && _hudOnWhite != null) _source.MeasureHud(_hudOnBlack, _hudOnWhite);
            if (_standInTarget == null && _output != null)
            {
                EnsurePresentedTarget();
                if (_presented != null && _source.Present(_output, _presented)) return _presented;
            }
        }
        catch (Exception error)
        {
            ReportSourceFailure(error);
        }
        return _output;
    }

    private static bool StartPresenter()
    {
        if (_presenter == null || _presenter.WasCollected)
        {
            var holder = new GameObject("ForgeFrameGen presenter");
            UnityEngine.Object.DontDestroyOnLoad(holder);
            _presenter = holder.AddComponent<Camera>();
            _presenter.cullingMask = 0;
            _presenter.clearFlags = CameraClearFlags.Nothing;
            _presenter.allowHDR = false;
            _presenter.allowMSAA = false;
            _presenter.useOcclusionCulling = false;
            _presenter.renderingPath = RenderingPath.Forward;
            _presenterPointer = _presenter.Pointer;
        }
        _reversedDepth = SystemInfo.usesReversedZBuffer;
        _linearColour = QualitySettings.activeColorSpace == ColorSpace.Linear;
        _jitterMeasured = false;
        _presenter.enabled = _presenting = true;

        _standInTarget = _source.StandInHud;
        if (_standInTarget != null && !_standInTarget.WasCollected)
        {
            _standInTarget.enabled = false;
            _presentHud = _presenter.gameObject.AddComponent<UI_Apply>();
            _presentHud.m_UIBlitterMaterial = _standInTarget.m_UIBlitterMaterial;
            _presentHud.m_UIBlitterMaterial_Instance = _standInTarget.GetUIBlitterInstance();
            _presentHud.enabled = true;
            _standIn = Frame.StandInForHud(Plugin.Id, _standInTarget, _presentHud, PresentedFrameStep);
        }
        else
        {
            _standInTarget = null;
            if (_copyMaterial == null || _copyMaterial.WasCollected)
            {
                var shader = Shader.Find("Hidden/BlitCopy") ?? Shader.Find("Unlit/Texture");
                if (shader == null)
                {
                    Plugin.Logger.ErrorOnce("framegen-presenter-shader-missing",
                        "Neither Hidden/BlitCopy nor Unlit/Texture shader was found; cannot present upscaled frames for external world source.");
                    return false;
                }
                _copyMaterial = new Material(shader) { hideFlags = HideFlags.HideAndDontSave, name = "ForgeFrameGen present copy" };
            }
            EnsurePresentedTarget();
            _presentHud = _presenter.gameObject.AddComponent<UI_Apply>();
            _presentHud.m_UIBlitterMaterial = _copyMaterial;
            _presentHud.m_UIBlitterMaterial_Instance = _copyMaterial;
            _presentHud.enabled = true;
            _standIn = Frame.StandInForHud(Plugin.Id, _presentHud, _presentHud, PresentedFrameStep);
        }
        MipBias.Apply(Bias());
        _active = true;
        _reset = true;
        return true;
    }

    private static void Stop()
    {
        bool wasActive = _active;
        _active = false;
        _preparedFrame = -1;
        if (_evaluate != null && _attachedCamera != null && !_attachedCamera.WasCollected)
            _attachedCamera.RemoveCommandBuffer(_attachedEvent, _evaluate);
        _attachedCamera = null;
        try { _source.OnDetached(); }
        catch (Exception error) { ReportSourceFailure(error); }

        if (wasActive)
        {
            _standIn?.Dispose();
            _standIn = null;
            if (_standInTarget != null && !_standInTarget.WasCollected) _standInTarget.enabled = true;
            _standInTarget = null;
            if (_presenter != null && !_presenter.WasCollected) _presenter.enabled = false;
            _presenting = false;
            // The material instance belongs to the world camera's UI_Apply (or our cached _copyMaterial), never to _presentHud: clear
            // m_UIBlitterMaterial_Instance before Destroy so UI_Apply.OnDestroy does not destroy the borrowed material.
            if (_presentHud != null && !_presentHud.WasCollected)
            {
                _presentHud.enabled = false;
                _presentHud.m_UIBlitterMaterial = null;
                _presentHud.m_UIBlitterMaterial_Instance = null;
                UnityEngine.Object.Destroy(_presentHud);
            }
            _presentHud = null;
            MipBias.Restore();
        }

        ReleaseTargets(); // off, the pass holds no video memory; the next start makes them again
        DlssBridge.ReleaseFrameGeneration(); // and frame generation's shared inputs and resources go with it
        SyncPreCull();
    }

    private static void ReportSourceFailure(Exception error)
    {
        if (_externalSource == null) throw error;
        if (_sourceFailedLogged) return;
        _sourceFailedLogged = true;
        Plugin.Logger.ErrorOnce("framegen-source-failed",
            "External world source '" + _externalOwner + "' threw an exception: " + error);
    }

    private static float Bias() => _renderWidth >= _outputWidth ? 0f : Mathf.Log((float)_renderWidth / _outputWidth, 2f) - 1f;

    private static void EnsureOutputTargets()
    {
        if (_output == null || _output.width != _outputWidth || _output.height != _outputHeight)
        {
            ReleaseTarget(ref _output);
            _output = CreateTarget(_outputWidth, _outputHeight, 0, RenderTextureFormat.ARGBHalf, true, "ForgeFrameGen output");
            _outputPointer = _output.GetNativeTexturePtr();
        }
        if (_presented != null && (_presented.width != _outputWidth || _presented.height != _outputHeight))
            ReleaseTarget(ref _presented);
        if (!_measureHud || (_hudOnBlack != null && (_hudOnBlack.width != _outputWidth || _hudOnBlack.height != _outputHeight)))
        {
            ReleaseTarget(ref _hudOnBlack);
            ReleaseTarget(ref _hudOnWhite);
            _hudOnBlackPointer = _hudOnWhitePointer = IntPtr.Zero;
        }
        if (_measureHud && _hudOnBlack == null)
        {
            // Stored as the back buffer stores the picture (sRGB encoded, 8 bits a channel).
            _hudOnBlack = CreateTarget(_outputWidth, _outputHeight, 0, RenderTextureFormat.ARGB32, false, "ForgeFrameGen HUD on black", RenderTextureReadWrite.sRGB);
            _hudOnWhite = CreateTarget(_outputWidth, _outputHeight, 0, RenderTextureFormat.ARGB32, false, "ForgeFrameGen HUD on white", RenderTextureReadWrite.sRGB);
            (_hudOnBlackPointer, _hudOnWhitePointer) = (_hudOnBlack.GetNativeTexturePtr(), _hudOnWhite.GetNativeTexturePtr());
        }
    }

    private static void EnsurePresentedTarget()
    {
        if (_presented != null && _presented.width == _outputWidth && _presented.height == _outputHeight && _presented.IsCreated()) return;
        ReleaseTarget(ref _presented);
        _presented = CreateTarget(_outputWidth, _outputHeight, 0, RenderTextureFormat.ARGBHalf, false, "ForgeFrameGen presented");
    }

    private static void ReleaseTargets()
    {
        ReleaseTarget(ref _output);
        ReleaseTarget(ref _presented);
        ReleaseTarget(ref _hudOnBlack);
        ReleaseTarget(ref _hudOnWhite);
        _outputPointer = _hudOnBlackPointer = _hudOnWhitePointer = IntPtr.Zero;
        _lastColor = _lastDepth = _lastMotion = null;
        InvalidateSourceTextures();
    }

    private static float Halton(int index, int radix)
    {
        float result = 0f, fraction = 1f / radix;
        for (; index > 0; index /= radix, fraction /= radix) result += index % radix * fraction;
        return result;
    }
}
