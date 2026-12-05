using System;
using System.Collections.Generic;
using GameData;
using UnityEngine;
using UnityEngine.Rendering;
using Il2CppArrays = ForgeCore.Il2CppArrays;

namespace ForgeUI;

/// <summary>
/// A picture of any item taken from the item's own game model: the model's meshes are copied onto a private stage, each drawn with a
/// standard-shader stand-in of its material that carries the material's own colour, normal and metal maps,
/// photographed twice by ForgeCore's off-screen camera (over black and over white, so the item's edge and colours come out without depending on what
/// alpha the game's shaders write) into one transparent picture, and kept per item type, so each type is rendered once and every later
/// call costs a lookup. Nothing is shipped: the model is whatever the game (or a mod's own item) built. The picture is in the item's
/// colours, like the game's weapon icons, and goes through the same white-with-shading copy on the HUD (<see cref="IconSilhouette"/>).
/// </summary>
public static class ItemModelIcons
{
    // 192 : 62 is the shape the HUD card draws its picture in, so the picture is not stretched.
    private const int Width = 496, Height = 160, Samples = 4, Layer = 31;
    private const float Margin = 1.1f;
    private static readonly Vector3 Stage = new(4000f, 4000f, 4000f);
    private static readonly Dictionary<uint, Sprite?> Made = new();
    // Item types whose model was not there yet, and since when: the picture waits for it instead of being given up on the first ask.
    private static readonly Dictionary<uint, float> Waits = new();
    private const float ModelWaitSeconds = 10f;

    /// <summary>The picture of <paramref name="item"/>'s model, or null when it cannot be had: null while the item is not ready (try again
    /// later), null with one logged error when it has no drawable model or the render failed (that type is not tried again). An item
    /// whose model is still not built after a wait gets its type's picture (<see cref="Of(ItemDataBlock)"/>).</summary>
    public static Sprite? Of(Item? item)
    {
        if (item == null || item.WasCollected) return null;
        var block = item.ItemDataBlock;
        if (block == null) return null;
        var id = block.persistentID;
        if (Made.TryGetValue(id, out var cached) && (cached == null || cached.texture != null)) return cached;
        var name = block.publicName ?? block.name ?? id.ToString();
        // The game builds an item's model into its holder when it needs it (a consumable still in a backpack may not have one
        // yet): wait for it, then take the picture of the item's type from the type's own pickup model (kept with the per-type
        // pictures), which waits in turn while the game has not set its item prefabs up.
        if (!HasModel(item))
        {
            if (!Waits.TryGetValue(id, out var since)) Waits[id] = since = Time.unscaledTime;
            if (Time.unscaledTime - since < ModelWaitSeconds) return null;
            Waits.Remove(id);
            return Of(block);
        }
        Sprite? sprite;
        try { sprite = Build(item, name); }
        catch (Exception error)
        {
            Plugin.Error("ui-item-model-icon", "Item model icon of '" + name + "' could not be rendered and is not drawn: " + error + " (" + Renderers(item) + ")");
            sprite = null;
        }
        Waits.Remove(id);
        Made[id] = sprite;
        return sprite;
    }

    /// <summary>True while an item's model is not there yet (no renderer under its holder and no model prefab to take the picture
    /// from): the asker asks again on its next quiet rebuild.</summary>
    public static bool Waiting(Item? item)
    {
        if (item == null || item.WasCollected || item.ItemDataBlock == null) return false;
        return !Made.ContainsKey(item.ItemDataBlock.persistentID) && !HasModel(item);
    }

    private static bool HasModel(Item item)
    {
        var holder = item.m_itemModelHolder != null ? item.m_itemModelHolder : item.transform;
        return HasRenderers(holder) || item.BaseModel != null && item.BaseModel.Prefab != null;
    }

    private static bool HasRenderers(Transform root)
    {
        foreach (var renderer in root.GetComponentsInChildren<Renderer>(true)) if (renderer != null) return true;
        return false;
    }

    /// <summary>What sits under the item's model holder, for the failure line only: each renderer kind with how many are enabled and how
    /// many have a mesh, and the holder's child count. Tells a skinned model, a model not built yet and an empty export apart.</summary>
    private static string Renderers(Item item)
    {
        try
        {
            var holder = item.m_itemModelHolder != null ? item.m_itemModelHolder : item.transform;
            var counts = new SortedDictionary<string, int[]>(StringComparer.Ordinal);
            foreach (var renderer in holder.GetComponentsInChildren<Renderer>(true))
            {
                if (renderer == null) continue;
                var skinned = renderer.TryCast<SkinnedMeshRenderer>();
                var kind = skinned != null ? "SkinnedMeshRenderer" : renderer.TryCast<MeshRenderer>() != null ? "MeshRenderer" : "other";
                if (!counts.TryGetValue(kind, out var row)) counts[kind] = row = new int[3];
                row[0]++;
                if (renderer.enabled) row[1]++;
                var filter = renderer.GetComponent<MeshFilter>();
                if (skinned != null ? skinned.sharedMesh != null : filter != null && filter.sharedMesh != null) row[2]++;
            }
            var parts = new List<string>();
            foreach (var pair in counts) parts.Add(pair.Key + " total " + pair.Value[0] + " enabled " + pair.Value[1] + " with mesh " + pair.Value[2]);
            return "holder " + (item.m_itemModelHolder != null ? "model" : "item") + ", children " + holder.childCount + ", renderers "
                + (parts.Count == 0 ? "none" : string.Join(", ", parts));
        }
        catch (Exception error) { return "renderers unreadable: " + error.GetType().Name; }
    }

    /// <summary>The picture of the item type <paramref name="block"/>, for a list that names item types with no item of them built (the
    /// lobby's loadout): taken from the game's own model of the type as it lies in the world (its pickup prefabs: the item's root and the
    /// models the game puts on it, such as a carried cell's), the same way as
    /// <see cref="Of(Item)"/> and kept with it per type. Null while the game has not set its item prefabs up yet (try again later; after a
    /// wait it is logged once), null with one logged error when the type has no drawable model or the render failed.</summary>
    public static Sprite? Of(ItemDataBlock? block)
    {
        if (block == null) return null;
        var id = block.persistentID;
        if (Made.TryGetValue(id, out var cached) && (cached == null || cached.texture != null)) return cached;
        var name = block.publicName ?? block.name ?? id.ToString();
        var prefabs = new List<GameObject>();
        if (ItemSpawnManager.ItemHasMode(id, ItemMode.Pickup) && ItemSpawnManager.GetItemPrefabs(id, ItemMode.Pickup) is { } list)
            foreach (var prefab in list) if (prefab != null) prefabs.Add(prefab);
        if (prefabs.Count == 0)
        {
            if (!Waits.TryGetValue(id, out var since)) Waits[id] = since = Time.unscaledTime;
            if (Time.unscaledTime - since < ModelWaitSeconds) return null;
        }
        Sprite? sprite;
        try { sprite = prefabs.Count != 0 ? FromPrefabs(prefabs, name) : throw new InvalidOperationException("the game has no pickup model of this item type"); }
        catch (Exception error)
        {
            Plugin.Error("ui-item-model-icon", "Item model icon of '" + name + "' could not be rendered and is not drawn: " + error);
            sprite = null;
        }
        Waits.Remove(id);
        Made[id] = sprite;
        return sprite;
    }

    private static Sprite Build(Item item, string name)
    {
        var holder = item.m_itemModelHolder != null ? item.m_itemModelHolder : item.transform;
        // A model the item holds not built yet (a consumable in a backpack before it is equipped): its own model prefab is the same model.
        if (!HasRenderers(holder) && item.BaseModel != null && item.BaseModel.Prefab != null) return FromPrefabs(new List<GameObject> { item.BaseModel.Prefab }, name);
        return FromModel(holder, name);
    }

    /// <summary>Photographs copies of <paramref name="prefabs"/> together, made under an inactive hold: no script of a copy wakes (Awake,
    /// OnEnable and OnDestroy run only for objects that were active), and the copies go with the hold.</summary>
    private static Sprite FromPrefabs(List<GameObject> prefabs, string name)
    {
        var hold = new GameObject("ForgeUI item icon hold") { hideFlags = HideFlags.HideAndDontSave };
        hold.SetActive(false);
        try
        {
            var model = new GameObject("ForgeUI item icon model " + name);
            model.transform.SetParent(hold.transform, false);
            foreach (var prefab in prefabs) UnityEngine.Object.Instantiate(prefab, model.transform);
            return FromModel(model.transform, name);
        }
        finally { UnityEngine.Object.DestroyImmediate(hold); }
    }

    /// <summary>Copies the meshes and materials under <paramref name="root"/> onto a private stage, in <paramref name="root"/>'s own
    /// frame, and photographs them.</summary>
    private static Sprite FromModel(Transform root, string name)
    {
        var stage = new GameObject("ForgeUI item icon stage") { hideFlags = HideFlags.HideAndDontSave };
        try
        {
            stage.transform.position = Stage;
            var toStage = root.worldToLocalMatrix;
            var bounds = default(Bounds);
            var parts = 0;
            int shadowOnly = 0, hidden = 0, unfinished = 0;
            foreach (var source in root.GetComponentsInChildren<MeshRenderer>(true))
            {
                if (source == null || !source.enabled) continue;
                if (source.shadowCastingMode == ShadowCastingMode.ShadowsOnly) { shadowOnly++; continue; }
                if (!ActiveUnder(source.transform, root)) { hidden++; continue; }
                var filter = source.GetComponent<MeshFilter>();
                var mesh = filter != null ? filter.sharedMesh : null;
                if (mesh == null || source.sharedMaterial == null) { unfinished++; continue; }
                var part = new GameObject("part") { layer = Layer, hideFlags = HideFlags.HideAndDontSave };
                var local = toStage * source.transform.localToWorldMatrix;
                var t = part.transform;
                t.SetParent(stage.transform, false);
                t.localPosition = local.GetColumn(3);
                t.localRotation = local.rotation;
                t.localScale = local.lossyScale;
                part.AddComponent<MeshFilter>().sharedMesh = mesh;
                var copy = part.AddComponent<MeshRenderer>();
                copy.sharedMaterials = source.sharedMaterials;
                copy.shadowCastingMode = ShadowCastingMode.Off;
                copy.receiveShadows = false;
                if (parts++ == 0) bounds = copy.bounds; else bounds.Encapsulate(copy.bounds);
            }
            if (parts == 0) throw new InvalidOperationException("the item's model has no visible mesh (shadow-only " + shadowOnly + ", switched off " + hidden + ", no mesh or material " + unfinished + ")");
            // Drawn with standard-shader stand-ins of the materials, carrying their own maps: the game's gear shader draws only with a
            // level's renderer set up (in the lobby the camera drew nothing of a pack, and only the crystal of a carried projector), and
            // one look in the lobby and in a level keeps a type's picture the same wherever it was first made.
            var standIns = StandIns(stage);
            try { return Photograph(stage, bounds, name) ?? throw new InvalidOperationException("the camera drew nothing of the item's model (an empty picture)"); }
            finally { foreach (var material in standIns) UnityEngine.Object.DestroyImmediate(material); }
        }
        finally { UnityEngine.Object.DestroyImmediate(stage); }
    }

    private static Shader? _standard;
    private static readonly int[] StandInMaps = { Shader.PropertyToID("_MainTex"), Shader.PropertyToID("_BumpMap"), Shader.PropertyToID("_MetallicGlossMap") };

    /// <summary>Gives every part on <paramref name="stage"/> a standard-shader copy of each of its materials carrying the material's colour,
    /// normal and metal maps; returns the copies, which the caller destroys.</summary>
    private static List<Material> StandIns(GameObject stage)
    {
        if (_standard == null) _standard = Shader.Find("Standard");
        if (_standard == null) throw new InvalidOperationException("Unity's standard shader is not loaded to draw the item's model with");
        var made = new Dictionary<IntPtr, Material>();
        foreach (var renderer in stage.GetComponentsInChildren<MeshRenderer>(true))
        {
            var materials = renderer.sharedMaterials;
            for (var i = 0; i < materials.Length; i++)
            {
                var source = materials[i];
                if (source == null) continue;
                if (!made.TryGetValue(source.Pointer, out var standIn))
                {
                    standIn = new Material(_standard) { name = "ForgeUI item icon stand-in " + source.name, hideFlags = HideFlags.HideAndDontSave };
                    foreach (var map in StandInMaps)
                        if (source.HasProperty(map)) standIn.SetTexture(map, source.GetTexture(map));
                    made[source.Pointer] = standIn;
                }
                materials[i] = standIn;
            }
            renderer.sharedMaterials = materials;
        }
        return new List<Material>(made.Values);
    }

    private static bool ActiveUnder(Transform t, Transform holder)
    {
        // The holder and everything above it carry the game's wield state (an item not in hand has its model switched off; a prefab copy
        // sits under an inactive hold), not a hidden part, so only the objects between the part and the root decide.
        for (var node = t; node != null && node != holder; node = node.parent)
            if (!node.gameObject.activeSelf) return false;
        return true;
    }

    private static Sprite? Photograph(GameObject stage, Bounds bounds, string name)
    {
        var rig = new GameObject("ForgeUI item icon rig") { hideFlags = HideFlags.HideAndDontSave };
        RenderTexture? target = null;
        var previous = RenderTexture.active;
        try
        {
            var mask = 1 << Layer;
            var key = new GameObject("key") { layer = Layer };
            key.transform.SetParent(rig.transform, false);
            var keyLight = key.AddComponent<Light>();
            keyLight.type = LightType.Directional;
            keyLight.shadows = LightShadows.None;
            keyLight.cullingMask = mask;
            keyLight.intensity = 1.1f;
            var fill = new GameObject("fill") { layer = Layer };
            fill.transform.SetParent(rig.transform, false);
            var fillLight = fill.AddComponent<Light>();
            fillLight.type = LightType.Directional;
            fillLight.shadows = LightShadows.None;
            fillLight.cullingMask = mask;
            fillLight.intensity = 0.45f;

            // The view is placed on the rig and copied onto ForgeCore's off-screen camera for each shot.
            // Look along the item's thinnest direction with its longest one across the picture, a little from above and the side.
            var e = bounds.extents;
            var axes = new[] { Vector3.right, Vector3.up, Vector3.forward };
            var order = new[] { 0, 1, 2 };
            Array.Sort(order, (a, b) => e[a].CompareTo(e[b]));
            Vector3 thin = axes[order[0]], mid = axes[order[1]], wide = axes[order[2]];
            var view = (thin + mid * 0.45f - wide * 0.35f).normalized;
            var centre = bounds.center;
            var tr = rig.transform;
            tr.position = centre + view * 20f;
            tr.rotation = Quaternion.LookRotation(-view, mid);
            key.transform.rotation = Quaternion.LookRotation(tr.forward + tr.up * -0.5f + tr.right * 0.6f, tr.up);
            fill.transform.rotation = Quaternion.LookRotation(tr.forward + tr.up * 0.2f - tr.right * 0.8f, tr.up);

            float hx = 0f, hy = 0f;
            for (var i = 0; i < 8; i++)
            {
                var corner = bounds.min + Vector3.Scale(bounds.size, new Vector3(i & 1, (i >> 1) & 1, (i >> 2) & 1)) - centre;
                hx = Math.Max(hx, Math.Abs(Vector3.Dot(corner, tr.right)));
                hy = Math.Max(hy, Math.Abs(Vector3.Dot(corner, tr.up)));
            }
            var size = Math.Max(hy, hx * Height / Width) * Margin;

            target = RenderTexture.GetTemporary(Width, Height, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB, Samples);
            var onBlack = Shot(tr, size, mask, target, Color.black);
            var onWhite = Shot(tr, size, mask, target, Color.white);
            var pixels = new Color32[onBlack.Length];
            var covered = 0;
            for (var i = 0; i < pixels.Length; i++)
            {
                Color32 a = onBlack[i], b = onWhite[i];
                var coverage = Math.Clamp(1f - ((b.r - a.r) + (b.g - a.g) + (b.b - a.b)) / 765f, 0f, 1f);
                if (coverage < 0.02f) continue;
                covered++;
                pixels[i] = new Color32(Channel(a.r, coverage), Channel(a.g, coverage), Channel(a.b, coverage), (byte)Math.Round(coverage * 255f));
            }
            // A render the camera drew nothing into is not a picture: said once (by the caller) instead of an invisible one.
            if (covered == 0) return null;
            var picture = new Texture2D(Width, Height, TextureFormat.RGBA32, false) { name = "ForgeUI item " + name, hideFlags = HideFlags.HideAndDontSave };
            Il2CppArrays.Upload(picture, pixels);
            picture.Apply(false, true);
            var sprite = Sprite.Create(picture, new Rect(0, 0, Width, Height), new Vector2(0.5f, 0.5f), 100f);
            sprite.name = picture.name;
            sprite.hideFlags = HideFlags.HideAndDontSave;
            return sprite;
        }
        finally
        {
            RenderTexture.active = previous;
            if (target != null) RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(rig);
        }
    }

    private static byte Channel(byte value, float coverage) => (byte)Math.Min(255f, Math.Round(value / coverage));

    private static Color32[] Shot(Transform view, float size, int mask, RenderTexture target, Color background)
    {
        ForgeCore.OffscreenCamera.Render(target, cam =>
        {
            cam.cullingMask = mask;
            cam.orthographic = true;
            cam.orthographicSize = size;
            cam.nearClipPlane = 0.01f;
            cam.farClipPlane = 100f;
            cam.backgroundColor = background;
            cam.transform.SetPositionAndRotation(view.position, view.rotation);
        });
        RenderTexture.active = target;
        var read = new Texture2D(Width, Height, TextureFormat.RGBA32, false) { hideFlags = HideFlags.HideAndDontSave };
        try
        {
            read.ReadPixels(new Rect(0, 0, Width, Height), 0, 0, false);
            return Il2CppArrays.ToManaged(read.GetPixels32());
        }
        finally { UnityEngine.Object.DestroyImmediate(read); }
    }
}
