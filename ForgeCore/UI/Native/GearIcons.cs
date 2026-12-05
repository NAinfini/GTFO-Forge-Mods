using System;
using System.Collections.Generic;
using System.IO;
using Gear;
using UnityEngine;

namespace ForgeUI;

/// <summary>What a mod answers each frame while the picture of a gear it supplies waits for its model: the model to photograph, nothing yet
/// (<paramref name="failure"/> stays null: asked again next frame), or nothing with a <paramref name="failure"/> text (the picture is drawn
/// empty and the text is logged).</summary>
public delegate GameObject? GearIconModel(GearIDRange gear, out string? failure);

/// <summary>
/// Weapon icons of a mod's own gear, drawn by the game's own icon renderer (<c>GearIconRendering</c>): the same camera, the
/// "Hidden/GearIconShading" pass of the gear shader lit by the menu light, the icon post material and the framing by the model's bounds
/// that every vanilla gun gets, for any frame size the lobby or the cockpit asks for. The renderer works one job at a time and, when a
/// job's turn comes, would assemble the donor gun for the mod's gear; <see cref="Supply"/> takes that load over: the job gets the results
/// the game's load makes and the mod's own model as its loaded gear, and the renderer does the rest. The model may load in the
/// background; the job waits for it, and a model that cannot be had completes the job with an empty picture and one logged error,
/// never the donor gun. Loading the model stays with the mod: this takes over the job, not the model.
/// </summary>
public static class GearIcons
{
    private const float GiveUpSeconds = 20f;
    private sealed class Waiting
    {
        internal GearIconRendering.IconRenderJob Job = null!;
        internal uint Category;
        internal GearIconModel Model = null!;
        internal float Since;
    }
    private static readonly Dictionary<uint, GearIconModel> Supplied = new();
    private static readonly List<Waiting> Jobs = new();
    private static readonly HashSet<uint> Cleared = new();

    /// <summary>Takes over the icon jobs of every gear of <paramref name="category"/> (the gear category's persistent ID): while such a job
    /// waits, <paramref name="model"/> is asked once a frame for the model to photograph. A category another mod supplied is refused
    /// (logged); the same category from the same provider again keeps the first.</summary>
    /// <example><c>GearIcons.Supply(categoryId, (GearIDRange gear, out string? failure) => Models.Of(gear, out failure));</c></example>
    public static void Supply(uint category, GearIconModel model)
    {
        if (model == null) throw new ArgumentNullException(nameof(model));
        if (Supplied.TryGetValue(category, out var existing))
        {
            if (existing != model) Plugin.Error("ui-gear-icons-category-not-supplied-another", "Gear icons of category " + category + " not supplied: another provider already supplies them.");
            return;
        }
        Supplied[category] = model;
    }

    /// <summary>The game keeps each drawn icon as a file named by the gun's checksum and never draws it again; a picture drawn from an older
    /// model, or an empty one after a failure, must not outlive the session. Call this with a supplied gear's packet before its first
    /// request: the file is removed once per run for each checksum.</summary>
    public static void ClearCached(GearIDRange range)
    {
        var checksum = range.GetChecksum();
        if (Cleared.Add(checksum)) DeleteFile(checksum);
    }

    /// <summary>Draws the icons of <paramref name="range"/> (any gear, vanilla too) again, for a gear whose look a mod changed after the game
    /// drew them: the game's posted jobs, sprites, icon textures and the file of that one checksum are dropped and its jobs posted again.
    /// Needs the game's gear manager (false while it is missing); the icon renderer, which removes itself whenever it has no job left, is
    /// made again by the posting.</summary>
    public static bool Redraw(GearIDRange range)
    {
        if (GearManager.Current == null) return false;
        var checksum = range.GetChecksum();
        GearManager.m_allGearWithPostedIconJobs?.Remove(checksum);
        GearIconRendering.s_cachedSprites?.Remove(checksum);
        var perKey = GearManager.Current.m_allGearIconTexturesPerInstanceKey;
        if (perKey != null)
            foreach (var textures in perKey) textures?.Remove(checksum);
        DeleteFile(checksum);
        GearManager.PostIconJobs(range);
        return true;
    }

    /// <summary>The game's icon of the gear with <paramref name="checksum"/> once the game has drawn it: its kept sprite, else the sprite
    /// read from the game's icon file. False while neither exists (not drawn yet, or dropped by <see cref="Redraw"/> and not drawn again);
    /// the game's own read is not called then, so nothing is logged, and a later call finds the icon when the game has drawn it.</summary>
    public static bool TryGetDrawn(uint checksum, out Sprite? icon)
    {
        icon = null;
        // The interop's Dictionary.TryGetValue builds its out value as `new TValue(pointer)`, which throws MissingMethodException for a
        // reference value; ContainsKey and the indexer read the same entry.
        var kept = GearIconRendering.s_cachedSprites;
        if (kept != null && kept.ContainsKey(checksum))
        {
            var cached = kept[checksum];
            if (cached != null) { icon = cached; return true; }
        }
        if (!GearIconRendering.TryGetGearIconFilePath(checksum, out _)) return false;
        // The game's read loads the file into a new texture on every call and keeps nothing: each checksum is read once here.
        if (Read.TryGetValue(checksum, out var read) && read != null) { icon = read; return true; }
        if (Unreadable.Contains(checksum)) return false;
        if (!GearIconRendering.TryGetGearIconSprite(checksum, out var sprite) || sprite == null)
        {
            Unreadable.Add(checksum);
            Plugin.Error("ui-gear-icon-file-unreadable", "The game's icon file of gear " + checksum + " could not be read; that gear is shown without its icon.");
            return false;
        }
        Read[checksum] = sprite;
        icon = sprite;
        return true;
    }

    /// <summary>Sprites read from the game's icon files by <see cref="TryGetDrawn"/>, and checksums whose file could not be read.</summary>
    private static readonly Dictionary<uint, Sprite> Read = new();
    private static readonly HashSet<uint> Unreadable = new();

    private static readonly List<GameObject> Decorations = new();

    /// <summary>Leaves <paramref name="root"/> and everything under it out of the framing of the icons the game draws of the gear it hangs
    /// on: the renderer frames a gear by every renderer under it, so a mod's addition (a charm, a screen, a hologram) would shrink the gear
    /// in its icon, or the icon would frame empty space where an addition the icon shading does not draw sits. The addition is still drawn
    /// where the gear's own framing shows it.</summary>
    public static void Unframed(GameObject root)
    {
        if (root == null) throw new ArgumentNullException(nameof(root));
        Decorations.RemoveAll(d => d == null);
        Decorations.Add(root);
    }

    /// <summary>The renderer framed <paramref name="job"/>'s gear by all its renderers (<paramref name="bounds"/>): framed again by those
    /// outside every <see cref="Unframed"/> addition, the same way.</summary>
    internal static void Frame(GearIconRendering.IconRenderJob job, ref Bounds bounds)
    {
        if (Decorations.Count == 0 || job?.loadedGearGO == null) return;
        Decorations.RemoveAll(d => d == null);
        var gear = job.loadedGearGO.transform;
        var mine = new List<Transform>();
        foreach (var d in Decorations) if (d.transform.IsChildOf(gear)) mine.Add(d.transform);
        if (mine.Count == 0) return;
        var framed = false;
        var result = default(Bounds);
        foreach (var renderer in job.loadedGearGO.GetComponentsInChildren<Renderer>(false))
        {
            if (renderer == null) continue;
            var t = renderer.transform;
            var decoration = false;
            foreach (var d in mine) if (t.IsChildOf(d)) { decoration = true; break; }
            if (decoration) continue;
            if (framed) result.Encapsulate(renderer.bounds);
            else (result, framed) = (renderer.bounds, true);
        }
        if (framed) bounds = result;
    }

    private static IntPtr _hiddenGear;

    /// <summary>The renderer builds the gear it draws at the world origin, on the gear's own view layer, and keeps it there until the job is
    /// cleaned up; it draws it through its own command buffer, which reads no layer. <paramref name="gear"/> and everything under it go on
    /// a layer no camera draws: the icon is drawn the same and no camera in the lobby or a level shows the gear. Asked every frame of a job;
    /// only a gear not hidden yet is worked on (<see cref="HideNew"/>), once. The gun the game built for the job is no longer followed.</summary>
    internal static void Hide(GameObject? gear)
    {
        if (gear == null || gear.Pointer == _hiddenGear) return;
        _hiddenGear = gear.Pointer;
        _built = null;
        _builtHolder = IntPtr.Zero;
        HideNew(gear);
    }

    /// <summary>True while the game's load of a job it builds itself runs (<c>GearIconRendering.LoadGearForIconJob</c>, whose
    /// <c>GearBuilder.AssembleGearAsync</c> spawns the gun's item at the world origin before it returns).</summary>
    internal static bool Building;
    // The gun the game is building for the current icon job, from its item spawn until the job holds it (Hide), and its part holder.
    private static ItemEquippable? _built;
    private static IntPtr _builtHolder;

    /// <summary>Follows the guns the game builds for its icons from their first frame: the item is spawned inside the job's load, and its
    /// parts come one per frame after it (<c>GearPartSpawner.SpawnAllParts</c>), each on the part's own layer, for a dozen frames before
    /// the job holds the gun. Started with the icon hooks.</summary>
    internal static void FollowBuilds()
    {
        ForgeCore.GameHooks.ItemSpawned.After(Spawned);
        ForgeCore.Patches.Ensure(ForgeCore.Modules.GearParts, typeof(ForgeCore.GearPartsStartedHook));
    }

    // The item the job's load spawned is the gun: hidden at once, before its first part.
    private static void Spawned(ForgeCore.ItemSpawn spawn, bool ran)
    {
        if (!Building || spawn.Item == null) return;
        Building = false;
        _built = spawn.Item.TryCast<ItemEquippable>();
        _builtHolder = IntPtr.Zero;
        if (_built == null)
        {
            Plugin.Error("ui-gear-icon-build-not-gear", "The item the game spawned for a weapon picture is no gear; it is not followed and its parts stay visible at the world origin while they are built.");
            return;
        }
        HideNew(_built.gameObject);
    }

    /// <summary>The game's part spawner of <paramref name="spawner"/> took a step (a part spawned, or, at its last step, the gun finished
    /// and handed to the job): when it builds the icon job's gun, the gun with every part under it is hidden again before any camera
    /// draws this frame.</summary>
    internal static void PartsStepped(GearPartSpawner spawner)
    {
        var built = BuiltHolder();
        if (built != IntPtr.Zero && spawner.m_holder?.Pointer == built) HideNew(_built!.gameObject);
    }

    /// <summary>True while <paramref name="holder"/> is the part holder of the gun the game's icon renderer is building, from the gun's
    /// spawn until the renderer draws it: that exact gun, never another gun of the same checksum built meanwhile.</summary>
    public static bool IsBuilding(GearPartHolder holder)
    {
        if (holder == null) return false;
        var built = BuiltHolder();
        return built != IntPtr.Zero && holder.Pointer == built;
    }

    // The part holder of the gun being built for the current icon job, or zero; read from the gun once it has one.
    private static IntPtr BuiltHolder()
    {
        if (_built == null) return IntPtr.Zero;
        if (_builtHolder != IntPtr.Zero) return _builtHolder;
        var holder = _built.GearPartHolder;
        if (holder == null)
        {
            Plugin.Error("ui-gear-icon-build-no-holder", "The gun the game builds for a weapon picture has no part holder; its parts are not followed and stay visible at the world origin until the picture is drawn.");
            _built = null;
            return IntPtr.Zero;
        }
        return _builtHolder = holder.Pointer;
    }

    /// <summary>Chooses the layer for this gear and puts the gear with every part under it there: once per icon gear the job holds, and
    /// at each step of the gun's build, whose parts spawn on their own layers.</summary>
    private static void HideNew(GameObject gear)
    {
        var layer = ForgeCore.SpareLayers.Unseen();
        if (layer < 0)
        {
            Plugin.Error("ui-gear-icon-no-spare-layer", "No layer is left that no camera draws; the gun the game builds for each weapon picture stays visible at the world origin while it is drawn.");
            return;
        }
        foreach (var part in gear.GetComponentsInChildren<Transform>(true)) part.gameObject.layer = layer;
    }

    // The game's own icon cache, at the path the game gives (under its persistent data folder): TryGetGearIconSprite reads the file when
    // there is one, and a new render overwrites it only when the job finishes, so the old picture is dropped here. Registered as a
    // write-root exception in validate-dependencies for this file only.
    /// <summary>Removes the game's icon file of <paramref name="checksum"/> and forgets what <see cref="TryGetDrawn"/> read from it.</summary>
    private static void DeleteFile(uint checksum)
    {
        Read.Remove(checksum);
        Unreadable.Remove(checksum);
        try
        {
            if (GearIconRendering.TryGetGearIconFilePath(checksum, out var path) && File.Exists(path)) File.Delete(path);
        }
        catch (Exception error) { Plugin.Error("ui-gear-icon-file", "Gear icon file could not be cleared: " + error); }
    }

    /// <summary>The renderer is about to load the gear of <paramref name="job"/>: a supplied category's job is loaded here (true), any other
    /// gear's is left to the game (false).</summary>
    internal static bool Load(GearIconRendering.IconRenderJob job)
    {
        var gear = job.gearToRender;
        if (gear == null) return false;
        var category = gear.GetCompID(eGearComponent.Category);
        if (!Supplied.TryGetValue(category, out var model)) return false;
        IconJobLoad.Begin(job);
        Jobs.Add(new Waiting { Job = job, Category = category, Model = model, Since = Time.realtimeSinceStartup });
        return true;
    }

    internal static bool Pending => Jobs.Count != 0;

    /// <summary>Once a frame while a job waits: completes every job whose model is ready, failed or timed out.</summary>
    internal static void Update()
    {
        if (Jobs.Count != 0) Tick(Time.realtimeSinceStartup);
    }

    internal static void Tick(float now)
    {
        for (var i = 0; i < Jobs.Count;)
        {
            var waiting = Jobs[i];
            GameObject? model = null;
            string? failure = null;
            try { model = waiting.Model(waiting.Job.gearToRender, out failure); }
            catch (Exception error) { failure = error.ToString(); }
            if (model == null && failure == null)
            {
                if (now - waiting.Since < GiveUpSeconds) { i++; continue; }
                failure = "the model did not load in " + GiveUpSeconds + " s";
            }
            if (failure != null)
            {
                Plugin.Error("ui-gear-icon-category-empty", "Gear icon of category " + waiting.Category + " is empty: " + failure);
                model = new GameObject("Gear icon (no model)");
            }
            // Hidden as it becomes the job's gear, before any camera of this frame draws it.
            Hide(model);
            IconJobLoad.Complete(waiting.Job, model!);
            Jobs.RemoveAt(i);
        }
    }
}
