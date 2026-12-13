using ForgeSkin.Format;
using UnityEngine;
using NVector3 = System.Numerics.Vector3;

namespace ForgeSkin.Plugin;

static partial class Inspect
{
    static readonly int FpsVp = Shader.PropertyToID("_FPS_VP"), FpsStableVp = Shader.PropertyToID("_FPS_NonJitteredVP");
    readonly record struct LensShift(Camera Item, NVector3 Placement);

    static LensShift? BeforeRender(FPS_Render renderer)
    {
        if (_clip == null || _camera == null || _camera.WasCollected || _gameFov < 0f) return null;
        var item = renderer.m_fpsReferenceCamera;
        if (item == null || item.Pointer != _camera.Pointer) return null;
        RenderForearms();

        var native = MathF.Tan(_gameFov * MathF.PI / 360f);
        var (tan, shift) = InspectPlayback.View(_clip, _time, _weight, native);
        var fov = 2f * MathF.Atan(tan) * 180f / MathF.PI;
        item.fieldOfView = fov;
        ViewReady(item, fov, shift);
        return new LensShift(item, shift);
    }

    static void AfterRender(FPS_Render renderer, LensShift? lens, bool ran)
    {
        if (lens is not { } state || !ran) return;
        if (state.Placement != NVector3.Zero && renderer.m_fpsCamera?.postProcessing != null)
        {
            // The renderer rebuilds both projections from FOV during the camera callback.
            var view = state.Item.worldToCameraMatrix;
            var worldOffset = view.inverse * Matrix4x4.Translate(U(state.Placement)) * view;
            renderer.m_fpsMatrixJittered *= worldOffset;
            renderer.m_fpsMatrix *= worldOffset;
            Shader.SetGlobalMatrix(FpsVp, renderer.m_fpsMatrixJittered);
            Shader.SetGlobalMatrix(FpsStableVp, renderer.m_fpsMatrix);
        }
        ViewApplied(renderer);
    }

    static partial void ViewReady(Camera item, float fov, NVector3 shift);
    static partial void ViewApplied(FPS_Render renderer);
}
