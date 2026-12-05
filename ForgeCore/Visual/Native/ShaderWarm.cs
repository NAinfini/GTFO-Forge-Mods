using System;
using UnityEngine;
using Object = UnityEngine.Object;

namespace ForgeVisual;

/// <summary>
/// What the visual part makes ready once the elevator has stopped, so no first use pays for it in a fight: the shared surface marks, the
/// Forge effect bundle, and one off-screen draw of each of the library's shaders (the shared heavy blast is loaded by the packages that fire it, <see cref="HeavyBlast.Load"/>). Loading a shader does not create its GPU programs; only a
/// draw does, on the render thread, and the main thread then waits for it at the next present: on 10-28 the frame right after the first
/// beacon marker was drawn waited 119 ms there. ForgeCore's off-screen camera renders the library's unit quad with every material into a 16 x 16
/// texture; nothing is shown. Each is a step of ForgeCore <c>LandingWork</c>, one per frame, so none shares a frame with
/// another warm-up.
/// </summary>
internal static class ShaderWarm
{
    private const int Layer = 31;

    internal static void Queue()
    {
        ForgeCore.LandingWork.Add(Plugin.Id, "decal-marks", Decals.Prepare);
        ForgeCore.LandingWork.Add(Plugin.Id, "forge-effects", EffectBundle.Load);
        ForgeCore.LandingWork.Add(Plugin.Id, "shaders", Draw);
    }

    private static void Draw()
    {
        RenderTexture? target = null;
        Material? additive = null, alpha = null, procedural = null, proceduralHeld = null;
        try
        {
            var marker = Shaders.Marker();
            additive = Shaders.Make(SolidTextures.White, FxBlend.Additive, "ForgeVisual warm additive");
            alpha = Shaders.Make(SolidTextures.White, FxBlend.Alpha, "ForgeVisual warm alpha");
            // The procedural shader's two variants: in the world (also what a painter's UV layout runs) and through the item camera.
            procedural = Procedural.CreateMaterial(FxBlend.Additive, false, "ForgeVisual warm procedural");
            proceduralHeld = Procedural.CreateMaterial(FxBlend.Additive, true, "ForgeVisual warm procedural (first person)");
            if (marker == null || additive == null || alpha == null || procedural == null || proceduralHeld == null) return;
            target = RenderTexture.GetTemporary(16, 16, 16);
            var quad = Shaders.Quad();
            ForgeCore.OffscreenCamera.Render(target, camera =>
            {
                camera.orthographic = true;
                camera.orthographicSize = 1f;
                camera.nearClipPlane = 0.1f;
                camera.farClipPlane = 10f;
                camera.cullingMask = 1 << Layer;
                var place = new Vector3(0f, -10000f, 0f);
                camera.transform.SetPositionAndRotation(place, Quaternion.identity);
                var at = Matrix4x4.TRS(place + new Vector3(0f, 0f, 2f), Quaternion.Euler(0f, 180f, 0f), Vector3.one);
                foreach (var material in new[] { marker, additive, alpha, procedural, proceduralHeld })
                    Graphics.DrawMesh(quad, at, material, Layer, camera);
            });
        }
        catch (Exception error) { Plugin.Logger.Error("visual-shaders-could-not-be-drawn-ahead", "ForgeVisual shaders could not be drawn ahead of use (their first real draw pays for it): " + error); }
        finally
        {
            if (target != null) RenderTexture.ReleaseTemporary(target);
            if (additive != null) Object.Destroy(additive);
            if (alpha != null) Object.Destroy(alpha);
            if (procedural != null) Object.Destroy(procedural);
            if (proceduralHeld != null) Object.Destroy(proceduralHeld);
        }
    }
}
