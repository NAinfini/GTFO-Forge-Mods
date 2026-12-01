using System;
using System.Collections.Generic;
using UnityEngine;
using Object = UnityEngine.Object;

namespace ForgeVisual;

/// <summary>A look on the local player's body drawn the way the game draws that body in first person: the game turns the body's head
/// and arm parts off and leaves the chest, waist and legs, so looking down shows them, and the first-person arms are the only arms.
/// <see cref="Models.LeaveOutInFirstPerson"/> gives the look's renderer a copy of its mesh without the triangles skinned at least half to the
/// given bones and everything below them (the head with its hair, the upper arms down to the fingers); a vertex at the seam keeps its own
/// weights, so the shoulders and neck end where the cut runs. <see cref="Models.ShowOwnBody"/> puts the whole mesh back while it shows the
/// body from outside (a dance seen from behind) and the cut one after. The shadow is cast by what is drawn, as the game's is. The local body
/// stands a fifth taller than the eye, which is inside the look's chest: the cut also leaves out the reversed back copies of double-sided
/// surfaces and draws no toon outline hull, so from inside nothing shows, as nothing of the game's own body does.
/// <see cref="Dispose"/> puts the whole mesh back for good and destroys the copy.</summary>
public sealed class OwnBodyCut : IDisposable
{
    private static readonly List<OwnBodyCut> Live = new();
    private readonly SkinnedMeshRenderer _renderer;
    private static int _views; // own-body views showing: the looks are whole meanwhile
    private readonly Mesh _whole, _cut;

    private OwnBodyCut(SkinnedMeshRenderer renderer, Mesh whole, Mesh cut)
    {
        _renderer = renderer;
        _whole = whole;
        _cut = cut;
        if (_views == 0) Swap(_whole, _cut);
        Live.Add(this);
    }

    internal static OwnBodyCut? Make(SkinnedMeshRenderer renderer, IReadOnlyList<Transform> leftOut)
    {
        var source = renderer.sharedMesh;
        if (source == null) return null;
        var skin = renderer.bones;
        var off = new HashSet<IntPtr>();
        foreach (var bone in leftOut) if (bone != null) off.Add(bone.Pointer);
        var kept = new bool[skin.Length];
        for (var b = 0; b < skin.Length; b++)
        {
            kept[b] = true;
            for (var at = skin[b]; at != null; at = at.parent)
                if (off.Contains(at.Pointer)) { kept[b] = false; break; }
        }
        var native = ForgeCore.Il2CppArrays.ToManaged(source.boneWeights);
        var weights = new Weights4[native.Length];
        for (var v = 0; v < native.Length; v++)
        {
            var w = native[v];
            weights[v] = new Weights4 { I0 = w.boneIndex0, I1 = w.boneIndex1, I2 = w.boneIndex2, I3 = w.boneIndex3, W0 = w.weight0, W1 = w.weight1, W2 = w.weight2, W3 = w.weight3 };
        }
        var keep = MeshCut.KeepVertices(weights, kept);
        var vertices = ForgeCore.Il2CppArrays.ToManaged(source.vertices);
        var positions = new float[vertices.Length * 3];
        for (var v = 0; v < vertices.Length; v++) (positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]) = (vertices[v].x, vertices[v].y, vertices[v].z);
        var normalsIn = ForgeCore.Il2CppArrays.ToManaged(source.normals);
        var normals = new float[normalsIn.Length * 3];
        for (var v = 0; v < normalsIn.Length; v++) (normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]) = (normalsIn[v].x, normalsIn[v].y, normalsIn[v].z);
        var cut = Object.Instantiate(source);
        cut.name = source.name + ".first-person";
        for (var sub = 0; sub < source.subMeshCount; sub++)
        {
            var triangles = MeshCut.KeepTriangles(ForgeCore.Il2CppArrays.ToManaged(source.GetTriangles(sub)), keep);
            cut.SetTriangles(ForgeCore.Il2CppArrays.ToGame(MeshCut.WithoutBackCopies(triangles, positions, normals)), sub, true);
        }
        return new OwnBodyCut(renderer, source, cut);
    }

    // The renderer and the copies hung under it (a toon overlay) that draw `from`, drawn with `to`; while the cut is drawn, without the
    // toon outline hull: _OutlineWidth 0 in each material slot's own property block (Unity lets a slot's block override single values of
    // the renderer's, which stays whoever set it), and that slot block emptied again when the whole mesh is back, so each material
    // draws its own width. Only this class writes slot blocks (the game's Unity has no slot-block read, so they are written, never read).
    private void Swap(Mesh from, Mesh to)
    {
        if (_renderer == null || _renderer.WasCollected) return;
        foreach (var r in _renderer.GetComponentsInChildren<SkinnedMeshRenderer>(true))
        {
            if (r.sharedMesh == null || r.sharedMesh.Pointer != from.Pointer) continue;
            r.sharedMesh = to;
            Outline(r, to.Pointer != _cut.Pointer);
        }
    }

    private static void Outline(Renderer r, bool drawn)
    {
        for (var slot = 0; slot < r.sharedMaterials.Length; slot++) r.SetPropertyBlock(drawn ? Empty : NoOutline, slot);
    }

    /// <summary>A copy made under `renderer` after its look was cut (a toon overlay built again) draws without the outline as the cut does.</summary>
    internal static void Made(Renderer renderer, Renderer copy)
    {
        if (_views > 0) return;
        foreach (var c in Live)
            if (c._renderer != null && !c._renderer.WasCollected && c._renderer.Pointer == renderer.Pointer) Outline(copy, false);
    }

    private static readonly MaterialPropertyBlock Empty = new(), NoOutline = Blocked(); // Empty is never written

    private static MaterialPropertyBlock Blocked()
    {
        var block = new MaterialPropertyBlock();
        block.SetFloat(Shader.PropertyToID("_OutlineWidth"), 0f);
        return block;
    }

    // Models.ShowOwnBody: every cut look whole while a view shows the body from outside.
    internal static void ShowWhole(bool whole)
    {
        var was = _views > 0;
        _views = Math.Max(0, _views + (whole ? 1 : -1));
        if (was == _views > 0) return;
        Live.RemoveAll(c => c._renderer == null || c._renderer.WasCollected);
        foreach (var c in Live) c.Swap(was ? c._whole : c._cut, was ? c._cut : c._whole);
    }

    /// <summary>The whole mesh back for good; the copy destroyed.</summary>
    public void Dispose()
    {
        if (!Live.Remove(this)) return;
        if (_views == 0) Swap(_cut, _whole);
        if (_cut != null && !_cut.WasCollected) Object.Destroy(_cut);
    }
}
