using ForgeCore;
using ForgeSkin.Format;
using ForgeVisual;
using Player;
using System.Text.Json;
using UnityEngine;
using NQuaternion = System.Numerics.Quaternion;
using NVector3 = System.Numerics.Vector3;

namespace ForgeSkin.Plugin;

static partial class Inspect
{
    static readonly JsonSerializerOptions CaptureJson = new() { IncludeFields = true };
    static StreamWriter? _captureRows;
    static string? _captureFolder, _captureClip;
    static float _captureRequested;
    static uint _captureGear;
    static int _captureRow, _captureFrame, _captureHolderFrame, _captureHolderFrames, _captureRendererFrames;
    static bool _captureStarted;
    static float _captureMaxFovError, _captureMaxProjectionError, _captureMaxPlacement;
    static InspectLive _captureBefore;
    static InspectReplaySample? _captureInput;
    static Transform[] _captureBones = [];
    static Renderer[] _captureMeshes = [];
    static string[] _captureRelaxers = [];
    static StreamWriter? _captureResetRows;
    static InspectParts? _captureResetParts;
    static int _captureResetRow, _captureResetFrame;
    static readonly int FpsWeight = Shader.PropertyToID("_FPSWeight"), SupportsFps = Shader.PropertyToID("_SupportsFPSRendering");

    static readonly int FpsVp = Shader.PropertyToID("_FPS_VP"), FpsStableVp = Shader.PropertyToID("_FPS_NonJitteredVP");
    readonly record struct RenderLens(Camera Item, float Fov, Matrix4x4 Lens, NVector3 Placement, bool Reset);

    static RenderLens? BeforeRender(FPS_Render renderer)
    {
        var item = renderer.m_fpsReferenceCamera;
        if (_clip == null)
            return _captureResetRows != null && _captureStarted && item != null
                ? new RenderLens(item, item.fieldOfView, item.projectionMatrix, default, true) : null;
        if (_camera == null || _camera.WasCollected || _gameFov < 0f) return null;
        if (item == null || item.Pointer != _camera.Pointer) return null;
        if (_captureClip == _clip.Id) _captureRendererFrames++;

        var native = MathF.Tan(_gameFov * MathF.PI / 360f);
        var (tan, shift) = InspectPlayback.View(_clip, _time, _weight, native);
        var fov = 2f * MathF.Atan(tan) * 180f / MathF.PI;
        item.fieldOfView = fov;
        return new RenderLens(item, fov, _captureRows != null ? item.projectionMatrix : default, shift, false);
    }

    static void AfterRender(FPS_Render renderer, RenderLens? lens, bool ran)
    {
        if (lens is not { } state || !ran) return;
        if (state.Reset)
        {
            try { CaptureReset(renderer, state.Item); }
            catch (Exception problem) { EndCapture("reset frame write failed: " + problem.Message); }
            return;
        }
        var capture = _captureRows != null && _clip?.Id == _captureClip && _captureFrame != Frame.Count &&
            _captureHolderFrame == Frame.Count && _captureInput != null && _item != null;
        if ((!capture && state.Placement == NVector3.Zero) || renderer.m_fpsCamera?.postProcessing == null) return;
        var worldToItem = state.Item.worldToCameraMatrix;
        var itemToWorld = worldToItem.inverse;
        var offset = Matrix4x4.Translate(U(state.Placement));
        // TAA can rebuild the lens from FOV instead of reading camera.projectionMatrix. Compose once with
        // the matrices the game just generated, including the renderer's state for the previous frame.
        if (state.Placement != NVector3.Zero)
        {
            var worldOffset = itemToWorld * offset * worldToItem;
            renderer.m_fpsMatrixJittered *= worldOffset;
            renderer.m_fpsMatrix *= worldOffset;
            Shader.SetGlobalMatrix(FpsVp, renderer.m_fpsMatrixJittered);
            Shader.SetGlobalMatrix(FpsStableVp, renderer.m_fpsMatrix);
        }

        if (!capture || _captureInput is not { } input) return;
        try
        {
            var fpsVp = Shader.GetGlobalMatrix(FpsVp);
            var stableVp = Shader.GetGlobalMatrix(FpsStableVp);
            var expected = GL.GetGPUProjectionMatrix(state.Lens, true) * offset;
            var gpuProjection = fpsVp * itemToWorld;
            var error = MathF.Max(MatrixError(expected, stableVp * itemToWorld),
                MatrixError(expected, gpuProjection, allowJitter: true));
            _captureMaxProjectionError = MathF.Max(_captureMaxProjectionError, error);
            _captureMaxFovError = MathF.Max(_captureMaxFovError, MathF.Abs(state.Fov - state.Item.fieldOfView));
            _captureMaxPlacement = MathF.Max(_captureMaxPlacement, state.Placement.Length());
            CaptureFrame(renderer, state, input, worldToItem, fpsVp, stableVp, gpuProjection, error);
        }
        catch (Exception problem) { EndCapture("frame write failed: " + problem.Message); }
    }

    // Author-mode take, consumed by tools/inspect_compare.py. The configured
    // driver handles equipment, movement and game lifetime outside this method.
    public static string DevRecord(string motion, string folder) => Record(motion, folder, throughReset: false);

    public static string DevRecordThroughReset(string motion, string folder) => Record(motion, folder, throughReset: true);

    public static string DevInterrupt()
    {
        if (!ForgeSkinPlugin.Development.Value) return "refused: Development is off in ForgeSkin.cfg";
        if (_clip == null) return "refused: no inspect is playing";
        Stop();
        return "inspect interruption requested";
    }

    static string Record(string motion, string folder, bool throughReset)
    {
        if (!ForgeSkinPlugin.Development.Value) return "refused: Development is off in ForgeSkin.cfg";
        if (Set.Find(motion) == null) return "refused: no motion " + motion;
        if (_captureRows != null) return "refused: a take is already open";
        var path = Path.GetFullPath(folder);
        Directory.CreateDirectory(path);
        var rows = new FileStream(Path.Combine(path, "frames.jsonl"), FileMode.CreateNew, FileAccess.Write, FileShare.Read);
        try
        {
            _captureRows = new StreamWriter(rows) { AutoFlush = true };
            if (throughReset)
                _captureResetRows = new StreamWriter(new FileStream(Path.Combine(path, "settlement.jsonl"),
                    FileMode.CreateNew, FileAccess.Write, FileShare.Read))
                { AutoFlush = true };
            _captureFolder = path;
            _captureClip = motion;
            _captureRequested = Frame.GameTime;
            (_captureFrame, _captureHolderFrame) = (-1, -1);
            (_captureRow, _captureHolderFrames, _captureRendererFrames) = (0, 0, 0);
            (_captureResetRow, _captureResetFrame) = (0, -1);
            (_captureMaxProjectionError, _captureMaxFovError, _captureMaxPlacement) = (0f, 0f, 0f);
            _captureStarted = false;
            return DevPlay(motion);
        }
        catch (Exception problem)
        {
            rows.Dispose();
            EndCapture("capture setup failed: " + problem.Message);
            throw;
        }
    }

    public static string DevEndRecord()
    {
        if (!ForgeSkinPlugin.Development.Value) return "refused: Development is off in ForgeSkin.cfg";
        EndCapture("stopped by DevEndRecord");
        return "inspect capture ended";
    }

    static void StartCapture(Setting setup, InspectClip clip)
    {
        if (_captureClip != clip.Id) return;
        _captureStarted = true;
        _captureGear = setup.Gear;
        if (_captureResetRows != null) _captureResetParts = _parts;
        var animator = setup.Arms.m_anim;
        _captureMeshes = setup.Meshes.Select(x => x.Mesh).ToArray();
        _captureRelaxers = setup.Arms.GetComponentsInChildren<RootMotion.FinalIK.TwistRelaxer>(true)
            .Where(relaxer => relaxer != null && relaxer.isActiveAndEnabled).Select(relaxer => relaxer.transform.name).ToArray();
        _captureBones = animator == null ? [] : animator.GetComponentsInChildren<Transform>()
            .GroupBy(x => x.name, StringComparer.Ordinal).Select(g => g.First()).ToArray();
    }

    static void CaptureTick()
    {
        if (_captureRows == null) return;
        if (_captureStarted && _clip?.Id != _captureClip && _captureResetRows == null) EndCapture("motion ended");
        else if (!_captureStarted && Frame.GameTime - _captureRequested > PressWait + 1f) EndCapture(_why ?? "motion did not start");
    }

    static void CaptureReset(FPS_Render renderer, Camera camera)
    {
        if (_captureResetRows == null || _captureResetFrame == Frame.Count) return;
        _captureResetFrame = Frame.Count;
        var local = Players.Local;
        var holder = local is { WasCollected: false } ? local.FPItemHolder : null;
        var item = holder?.WieldedItem;
        var arms = holder?.FPSArms;
        var view = camera.transform;
        var toView = NQuaternion.Inverse(Turn(view));
        object? PoseOf(Transform? t) => t == null || t.WasCollected ? null : new
        {
            at = N(view.InverseTransformPoint(t.position)),
            rot = NQuaternion.Normalize(toView * Turn(t)),
        };
        object Limb(RootMotion.FinalIK.LimbIK? ik, Transform? holderTarget)
        {
            var solver = ik == null ? null : ik.solver;
            return new
            {
                holderTarget = PoseOf(holderTarget),
                solverTarget = PoseOf(solver?.target),
                elbowGoal = PoseOf(solver?.bendGoal),
                bend = solver?.bendModifier.ToString(),
                bendWeight = solver?.bendModifierWeight,
                posWeight = solver?.IKPositionWeight,
                turnWeight = solver?.IKRotationWeight,
                maintainRotation = solver?.maintainRotationWeight,
                grip = PoseOf(solver?.bone3?.transform),
                elbow = PoseOf(solver?.bone2?.transform),
                targetName = solver?.target?.name,
                elbowGoalName = solver?.bendGoal?.name
            };
        }
        var gear = item != null ? Gear(item) : 0;
        var wear = arms != null ? FirstPersonWear.VisibleArms(arms) : null;
        var itemToWorld = camera.worldToCameraMatrix.inverse;
        var shot = $"reset-{_captureResetRow++:D5}.png";
        _captureResetRows.WriteLine(JsonSerializer.Serialize(new
        {
            shot,
            frame = Frame.Count,
            elapsed = Frame.GameTime - _captureRequested,
            gear,
            takeGear = _captureGear,
            gun = PoseOf(item?.transform),
            switchReturn = _switchReturn != null,
            switchOffsetApplied = _switchPose != null,
            aim = holder?.ItemAimTrigger,
            busy = holder?.ItemIsBusy,
            fov = camera.fieldOfView,
            grip = Limb(arms?.m_rightHandIK, arms?.m_rightHandIKTarget),
            off = Limb(arms?.m_leftHandIK, arms?.m_leftHandIKTarget),
            parts = _captureResetParts?.Restoration(),
            fingers = new { grip = InspectFingers.Applied(true), off = InspectFingers.Applied(false) },
            skinRender = wear != null ? Surface(wear.Renderer) : null,
            fpsGpuProjection = Matrix(Shader.GetGlobalMatrix(FpsVp) * itemToWorld),
        }, CaptureJson));
        ScreenCapture.CaptureScreenshot(Path.Combine(_captureFolder!, shot));
    }

    static void CaptureFrame(FPS_Render renderer, RenderLens state, InspectReplaySample input, Matrix4x4 view,
        Matrix4x4 fpsVp, Matrix4x4 stableVp, Matrix4x4 gpuProjection, float projectionError)
    {
        _captureFrame = Frame.Count;
        var camera = state.Item;
        _viewTurn = Turn(camera.transform);
        var applied = SampleHands(ReadGun());
        // Applied reports solve-time grip/goal in the frame that drove native IK.
        // Gun and part poses below are their final render-time transforms.
        if (_gripBend.Goal != null) applied.GripElbow = N(camera.transform.InverseTransformPoint(_gripBend.Goal.position));
        if (_offBend.Goal != null) applied.OffElbow = N(camera.transform.InverseTransformPoint(_offBend.Goal.position));
        input = input with
        {
            GripFingersApplied = InspectFingers.Applied(true),
            OffFingersApplied = InspectFingers.Applied(false),
            Applied = applied,
            GripForeNormalInUpper = ForeNormal(_gripBend),
            OffForeNormalInUpper = ForeNormal(_offBend)
        };
        var toView = NQuaternion.Inverse(_viewTurn);
        object PoseOf(Transform t) => new
        {
            at = N(camera.transform.InverseTransformPoint(t.position)),
            rot = NQuaternion.Normalize(toView * Turn(t)),
        };
        var wear = _displayBody != null ? FirstPersonWear.VisibleArms(_displayBody) : null;
        var shot = $"{_captureRow:D5}.png";
        var projection = camera.projectionMatrix;
        _captureRows!.WriteLine(JsonSerializer.Serialize(new
        {
            input,
            shot,
            frame = Frame.Count,
            phase = _stopped >= 0f ? "interrupt-fade" : "inspect",
            gun = PoseOf(_item!),
            nativeFov = _gameFov,
            fov = camera.fieldOfView,
            camera.aspect,
            near = camera.nearClipPlane,
            projection = Matrix(projection),
            expectedProjection = Matrix(state.Lens),
            expectedFov = state.Fov,
            projectionChanged = MatrixError(state.Lens, projection) > 1e-5f,
            renderCamera = renderer.name,
            itemCamera = camera.name,
            placement = state.Placement,
            fpsVp = Matrix(fpsVp),
            fpsNonJitteredVp = Matrix(stableVp),
            fpsView = Matrix(view),
            fpsGpuProjection = Matrix(gpuProjection),
            projectionError,
            parts = _parts?.Readback(camera, _bind),
            firstPersonWear = wear?.Renderer.name,
            twistRelaxers = _captureRelaxers,
            skinRender = wear != null ? Surface(wear.Renderer) : null,
            bones = _captureBones.Where(t => t != null && !t.WasCollected).ToDictionary(t => t.name, PoseOf),
            meshes = _captureMeshes.Select(mesh => mesh != null && !mesh.WasCollected ? PoseOf(mesh.transform) : null).ToArray()
        }, CaptureJson));
        if (_captureRow++ == 0)
            ForgeSkinPlugin.Note($"inspect capture {_captureClip}: first frame source=FPS_Render.OnPreCull main={renderer.name} item={camera.name} shader=_FPS_VP");
        ScreenCapture.CaptureScreenshot(Path.Combine(_captureFolder!, shot));
    }

    static object Surface(Renderer renderer)
    {
        var block = new MaterialPropertyBlock();
        renderer.GetPropertyBlock(block);
        var rendererWeight = block.GetFloat(FpsWeight);
        return new
        {
            layer = renderer.gameObject.layer,
            rendererWeight,
            quality = renderer.TryCast<SkinnedMeshRenderer>()?.quality.ToString(),
            slots = renderer.sharedMaterials.Select((material, index) =>
        {
            if (material == null) return null;
            renderer.GetPropertyBlock(block, index);
            return new
            {
                index,
                material = material.name,
                shader = material.shader.name,
                fps = LitMaterial.IsFirstPerson(material),
                supports = material.HasProperty(SupportsFps) ? material.GetFloat(SupportsFps) : (float?)null,
                slotBlock = !block.isEmpty,
                slotWeight = block.GetFloat(FpsWeight),
                materialWeight = material.HasProperty(FpsWeight) ? material.GetFloat(FpsWeight) : (float?)null
            };
        }).ToArray()
        };
    }

    static float[] Matrix(Matrix4x4 m) =>
        [m.m00, m.m01, m.m02, m.m03, m.m10, m.m11, m.m12, m.m13, m.m20, m.m21, m.m22, m.m23, m.m30, m.m31, m.m32, m.m33];

    static float MatrixError(Matrix4x4 a, Matrix4x4 b, bool allowJitter = false)
    {
        var max = 0f;
        for (var col = 0; col < 4; col++)
            for (var row = 0; row < 4; row++)
                if (!allowJitter || col != 2 || row > 1)
                    max = MathF.Max(max, MathF.Abs(a[row, col] - b[row, col]));
        return max;
    }

    static void EndCapture(string reason)
    {
        if (_captureRows == null) return;
        if (_captureRow == 0)
        {
            if (_captureStarted)
                reason += _captureHolderFrames == 0 ? "; no first-person holder pose"
                    : _captureRendererFrames == 0 ? "; no matching FPS_Render on the main camera"
                    : "; no render frame with both a holder pose and shader readback";
            ForgeSkinPlugin.Note($"inspect capture {_captureClip}: no frames ({reason}; holder={_captureHolderFrames} render={_captureRendererFrames})");
        }
        else ForgeSkinPlugin.Note(FormattableString.Invariant(
            $"inspect capture {_captureClip}: frames={_captureRow} settlement={_captureResetRow} holder={_captureHolderFrames} render={_captureRendererFrames} maxFovError={_captureMaxFovError:G5} maxProjectionError={_captureMaxProjectionError:G5} maxPlacementM={_captureMaxPlacement:G5} ({reason})"));
        var rows = _captureRows;
        var resetRows = _captureResetRows;
        _captureRows = null;
        _captureResetRows = null;
        _captureResetParts = null;
        _captureInput = null;
        _captureClip = _captureFolder = null;
        _captureMeshes = [];
        _captureBones = [];
        try { rows.Dispose(); resetRows?.Dispose(); }
        catch (Exception problem) { ForgeSkinPlugin.Note("inspect capture: closing the frame file failed (" + problem.Message + ")"); }
    }
}
