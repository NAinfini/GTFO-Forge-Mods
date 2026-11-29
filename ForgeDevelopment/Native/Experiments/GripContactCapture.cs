using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using Player;
using UnityEngine;

namespace ForgeDevelopment.Native;

/// <summary>
/// Where the local player's fingers are on what they hold, for the finger fit of a worn character (ForgeCore <c>FingerFit</c>),
/// read as the frame stands (<c>drive_cli.py call static:ForgeDevelopment.Native.GripContactCapture ...</c>; <c>tools/grip_contact.py</c>
/// measures the files): <c>First &lt;file.json&gt;</c> the first-person arms the player sees (a worn character's, <c>FirstPersonWear</c>),
/// the game's own arms beneath them (posed the same, hidden while worn) and the held item; <c>Third &lt;file.json&gt; &lt;picture.png&gt;</c>
/// the player's own third-person body shown from outside for the moment (<c>Models.ShowOwnBody</c>), what it wears and holds, and a picture
/// of its right hand from a camera of its own. Each mesh is written in world metres: its vertices (a skinned one as posed), its triangles,
/// and per vertex the bone holding most of it with that bone's parent (a worn model's bone hangs on the game's).
/// </summary>
internal static class GripContactCapture
{
    internal static string First(string file)
    {
        var agent = PlayerManager.GetLocalPlayerAgent();
        var holder = agent != null ? agent.FPItemHolder : null;
        var arms = holder != null ? holder.FPSArms : null;
        if (arms == null) return "grip: no first-person arms";
        var text = new StringBuilder("{\"frame\":").Append(Time.frameCount).Append(",\"view\":\"first\"");
        var wear = ForgeVisual.FirstPersonWear.VisibleArms(arms);
        text.Append(",\"wear\":[");
        if (wear != null) Skinned(text, wear.Renderer);
        text.Append("],\"game\":[");
        var first = true;
        foreach (var renderer in arms.GetComponentsInChildren<SkinnedMeshRenderer>(true))
        {
            if (wear != null && renderer.Pointer == wear.Renderer.Pointer) continue;
            if (!first) text.Append(',');
            first = false;
            Skinned(text, renderer);
        }
        text.Append("],\"held\":[");
        Held(text, holder!.WieldedItem != null ? holder.WieldedItem.transform : null);
        text.Append("]}");
        File.WriteAllText(file, text.ToString());
        return $"grip first: {(wear != null ? "worn " + wear.Renderer.name : "game arms")}, item {(holder.WieldedItem != null ? holder.WieldedItem.name : "none")} -> {file}";
    }

    internal static string Third(string file, string picture)
    {
        var agent = PlayerManager.GetLocalPlayerAgent();
        var body = agent != null ? agent.AnimatorBody : null;
        if (body == null) return "grip: no third-person body";
        var hand = body.GetBoneTransform(HumanBodyBones.RightHand);
        var holder = new GameObject("ForgeDevelopment.GripCamera");
        var camera = holder.AddComponent<Camera>();
        camera.enabled = false;
        using var shown = ForgeVisual.Models.ShowOwnBody(agent!, new ForgeVisual.OwnBodyOptions { Camera = camera });
        var text = new StringBuilder("{\"frame\":").Append(Time.frameCount).Append(",\"view\":\"third\",\"worn\":[");
        var first = true;
        foreach (var renderer in body.GetComponentsInChildren<SkinnedMeshRenderer>(true))
        {
            if (!renderer.enabled || !renderer.gameObject.activeInHierarchy || renderer.forceRenderingOff) continue;
            if (!first) text.Append(',');
            first = false;
            Skinned(text, renderer);
        }
        text.Append("],\"held\":[");
        // The held item hangs in the model's hand socket while a character is worn (ForgeCore carries it there): every mesh under the body's
        // and the model's right hands.
        var model = agent!.PlayerSyncModel;
        Held(text, model != null && model.ItemAlign != null ? model.ItemAlign : hand);
        text.Append("]}");
        File.WriteAllText(file, text.ToString());
        string said = "no picture";
        if (hand != null)
        {
            var target = new RenderTexture(1280, 960, 24);
            try
            {
                var up = agent.transform.up;
                var at = hand.position;
                // (In front of the hand and out to its right, below the hair a long-haired model hangs beside it.)
                camera.transform.position = at + agent.transform.right * 0.3f + agent.transform.forward * 0.4f - up * 0.08f;
                camera.transform.LookAt(at, up);
                camera.fieldOfView = 40f;
                camera.nearClipPlane = 0.02f;
                camera.targetTexture = target;
                camera.Render();
                var was = RenderTexture.active;
                RenderTexture.active = target;
                var image = new Texture2D(1280, 960, TextureFormat.RGB24, false);
                image.ReadPixels(new Rect(0, 0, 1280, 960), 0, 0, false);
                image.Apply();
                RenderTexture.active = was;
                File.WriteAllBytes(picture, ImageConversion.EncodeToPNG(image));
                UnityEngine.Object.Destroy(image);
                said = picture;
            }
            finally
            {
                camera.targetTexture = null;
                target.Release();
                UnityEngine.Object.Destroy(target);
            }
        }
        UnityEngine.Object.Destroy(holder);
        return $"grip third -> {file}, {said}";
    }

    static void Held(StringBuilder text, Transform? root)
    {
        if (root == null) return;
        var first = true;
        foreach (var renderer in root.GetComponentsInChildren<Renderer>(true))
        {
            if (!renderer.enabled || !renderer.gameObject.activeInHierarchy) continue;
            var skinned = renderer.TryCast<SkinnedMeshRenderer>();
            var filter = skinned == null ? renderer.GetComponent<MeshFilter>() : null;
            if (skinned == null && (filter == null || filter.sharedMesh == null)) continue;
            if (!first) text.Append(',');
            first = false;
            if (skinned != null) Skinned(text, skinned);
            else Still(text, renderer, filter!.sharedMesh);
        }
    }

    static void Skinned(StringBuilder text, SkinnedMeshRenderer renderer)
    {
        var mesh = renderer.sharedMesh;
        text.Append("{\"name\":").Append(Quote(renderer.name)).Append(",\"mesh\":").Append(Quote(mesh != null ? mesh.name : ""));
        if (mesh == null) { text.Append('}'); return; }
        var baked = new Mesh();
        try
        {
            renderer.BakeMesh(baked);
            // (A baked mesh already carries its renderer's scale.)
            var t = renderer.transform;
            Points(text, baked.vertices, Matrix4x4.TRS(t.position, t.rotation, Vector3.one));
            Triangles(text, baked);
            var bones = renderer.bones;
            text.Append(",\"bones\":[");
            for (var b = 0; b < bones.Length; b++)
            {
                if (b > 0) text.Append(',');
                var bone = bones[b];
                text.Append('[').Append(Quote(bone != null ? bone.name : "")).Append(',').Append(Quote(bone != null && bone.parent != null ? bone.parent.name : "")).Append(']');
            }
            text.Append("],\"bone\":[");
            if (mesh.isReadable)
            {
                var weights = mesh.boneWeights;
                for (var v = 0; v < weights.Length; v++)
                {
                    if (v > 0) text.Append(',');
                    var w = weights[v];
                    var (i, most) = (w.boneIndex0, w.weight0);
                    if (w.weight1 > most) (i, most) = (w.boneIndex1, w.weight1);
                    if (w.weight2 > most) (i, most) = (w.boneIndex2, w.weight2);
                    if (w.weight3 > most) (i, most) = (w.boneIndex3, w.weight3);
                    text.Append(i);
                }
            }
            text.Append("]}");
        }
        catch (Exception error) { text.Append(",\"error\":").Append(Quote(error.Message)).Append('}'); }
        finally { UnityEngine.Object.Destroy(baked); }
    }

    static void Still(StringBuilder text, Renderer renderer, Mesh mesh)
    {
        text.Append("{\"name\":").Append(Quote(renderer.name)).Append(",\"mesh\":").Append(Quote(mesh.name)).Append(",\"readable\":").Append(mesh.isReadable ? "true" : "false");
        if (mesh.isReadable)
        {
            Points(text, mesh.vertices, renderer.transform.localToWorldMatrix);
            Triangles(text, mesh);
        }
        else
        {
            // No vertices on the CPU: where the mesh is (its own space to world) and its own box, for its geometry from elsewhere
            // (the ForgeSkin editor's preview meshes, matched by name and box).
            var m = renderer.transform.localToWorldMatrix;
            var b = mesh.bounds;
            text.Append(",\"toWorld\":[");
            for (var r = 0; r < 3; r++)
                for (var c = 0; c < 4; c++)
                    text.Append(r + c > 0 ? "," : "").Append(F(m[r, c]));
            text.Append("],\"lo\":[").Append(F(b.min.x)).Append(',').Append(F(b.min.y)).Append(',').Append(F(b.min.z))
                .Append("],\"hi\":[").Append(F(b.max.x)).Append(',').Append(F(b.max.y)).Append(',').Append(F(b.max.z)).Append(']');
        }
        text.Append('}');
    }

    static void Points(StringBuilder text, Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray<Vector3> points, Matrix4x4 toWorld)
    {
        text.Append(",\"vertices\":[");
        for (var v = 0; v < points.Length; v++)
        {
            if (v > 0) text.Append(',');
            var p = toWorld.MultiplyPoint3x4(points[v]);
            text.Append(F(p.x)).Append(',').Append(F(p.y)).Append(',').Append(F(p.z));
        }
        text.Append(']');
    }

    static void Triangles(StringBuilder text, Mesh mesh)
    {
        text.Append(",\"triangles\":[");
        var triangles = mesh.triangles;
        for (var i = 0; i < triangles.Length; i++)
        {
            if (i > 0) text.Append(',');
            text.Append(triangles[i]);
        }
        text.Append(']');
    }

    static string F(float value) => value.ToString("0.#####", CultureInfo.InvariantCulture);

    static string Quote(string value) => System.Text.Json.JsonSerializer.Serialize(value);
}
