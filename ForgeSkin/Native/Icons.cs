using ForgeSkin.Format;
using Gear;

namespace ForgeSkin.Plugin;

// Gear icons (lobby loadout, inventory) are rendered by the game from a gear it builds for the render job and kept in
// memory and on disk by the gear's checksum, which a skin does not change. The job's gear is skinned the moment its parts spawn
// (ForgeUI GearIcons.IsBuilding), and the look each drawn icon shows is kept in ForgeSkin.icons.json: at launch the game's
// cached icons whose look is still the one wanted show at once, and only a gear whose look changed (another skin, a rebuilt
// pack, other colours, back to vanilla, the Charms or MovingParts setting) has its icons dropped and drawn again.
static class Icons
{
    static string _file = "";
    static Dictionary<string, string> _drawn = new(); // target key -> the look its cached icon shows (none: the game's own)
    static bool _dirty;
    static readonly Dictionary<string, string?> Posted = new(); // target key -> the look its icon was last asked to be drawn with this run
    static readonly HashSet<string> Due = new(); // target keys whose icons are to be rendered again
    static bool _deferred; // the due icons were held back for the level (said once per level)

    /// <summary>Reads the looks the game's cached icons show (BepInEx/config/ForgeSkin.icons.json).</summary>
    public static void Load(string file)
    {
        _file = file;
        var read = ForgeCore.Store.Read<Dictionary<string, string>>(ForgeSkinPlugin.Guid, file);
        if (read.Status == ForgeCore.StoreStatus.Read) _drawn = read.Value!;
        // A file that cannot be read is logged by the store and left as it is.
        else if (read.Status == ForgeCore.StoreStatus.Missing)
            ForgeSkinPlugin.Info($"icons: {Path.GetFileName(file)} not found; every skinned gear icon is drawn again once");
    }

    // What a target's icon shows: its skin's look and the attachments the player's settings leave off; null: the game's own icon.
    static string? Look(string key)
    {
        if (!Skins.Targets.TryGetValue(key, out var id)) return null;
        var look = Skins.LookOf(id);
        if (Skins.ById.TryGetValue(id, out var skin))
            foreach (var setting in skin.Doc.Attachments.Where(a => a.Visible).Select(a => SkinnedGear.OffBySetting(skin.Doc, a)).OfType<string>().Distinct())
                look += $"|{setting} off";
        return look;
    }

    /// <summary>After the skins were read, a pick or a setting: notes every target whose icon shows another look than the one now wanted.</summary>
    public static void SkinsChanged()
    {
        foreach (var key in Skins.Targets.Keys.Union(_drawn.Keys).Union(Posted.Keys).ToList())
        {
            var look = Look(key);
            var shows = Posted.TryGetValue(key, out var posted) ? posted : _drawn.GetValueOrDefault(key);
            if (look == shows) continue;
            Due.Add(key);
            Posted[key] = look;
        }
    }

    /// <summary>True when the game's cached icon of this target shows the game's own look and no other is asked for: only then is it a
    /// picture of the original look.</summary>
    public static bool ShowsOwn(string key) => !_drawn.ContainsKey(key) && !Posted.ContainsKey(key);

    /// <summary>The game is drawing the icon of this target from its gear dressed now (<paramref name="dressed"/>: with its skin, else as the game's own).</summary>
    public static void Drawn(string key, bool dressed)
    {
        Posted.Remove(key);
        var look = dressed ? Look(key) : null;
        if (look == _drawn.GetValueOrDefault(key)) return;
        if (look == null) _drawn.Remove(key);
        else _drawn[key] = look;
        _dirty = true;
    }

    static readonly HashSet<string> Early = new(); // target keys whose icon was rendered while their skins were still loading

    // Its skins are loaded now (else they are asked for): its icon is due again.
    static bool Loaded(string key)
    {
        if (!Skins.Ready(Skins.Own(key), ForgeCore.Frame.UnscaledTime)) return false;
        Due.Add(key);
        return true;
    }

    /// <summary>The icon of this target was rendered before its skins were loaded: it is rendered again once they are.</summary>
    public static void RenderedWithout(string key)
    {
        Early.Add(key);
        Drawn(key, false);
    }

    /// <summary>Re-renders the icons noted, each once its skin is loaded (the skins of all of them load side by side), once the game
    /// has its gear (its icon renderer, gone whenever idle, is made by the redraw), never while a level runs.</summary>
    public static void Tick()
    {
        if (Early.Count > 0) Early.RemoveWhere(Loaded);
        if (_dirty)
        {
            _dirty = false;
            ForgeCore.Store.Write(ForgeSkinPlugin.Guid, _file, _drawn);
        }
        if (Due.Count == 0) return;
        // Not while a level runs: the game builds the gear for each picture in the scene, and the level's own icons are drawn at its
        // gear spawn. The icons stay due (the inventory shows the cached picture meanwhile) and are drawn back out of the level.
        if (Skins.InLevel)
        {
            if (!_deferred) ForgeSkinPlugin.Info($"icons: {Due.Count} gear icons to draw again wait until the level is left");
            _deferred = true;
            return;
        }
        _deferred = false;
        if (GearManager.Current == null) return;
        var now = ForgeCore.Frame.UnscaledTime;
        int rendered = 0, loading = 0;
        foreach (var slot in SkinnedGear.GearSlots)
        {
            var all = GearManager.GetAllGearForSlot(slot);
            if (all == null) continue;
            foreach (var range in all)
            {
                if (range == null || SkinnedGear.Offline(range.PlayfabItemInstanceId) is not { } id) continue;
                // Only the icons of a gear whose shown skin changed; a gear whose icons another
                // package supplies (ForgeUI GearIcons.Supply) is drawn again by that package's own model.
                var key = SkinTarget.GearKey(id);
                if (!Due.Contains(key)) continue;
                // Drawn once its skin is there, so the icon is drawn once, with it; the cached icon stays until then.
                if (!Skins.Ready(Skins.Own(key), now)) { loading++; continue; }
                Due.Remove(key);
                if (ForgeUI.GearIcons.Redraw(range)) rendered++;
            }
        }
        if (loading == 0) Due.Clear(); // the rest names no gear in the game's lists (an item target): it has no gear icon
        if (rendered > 0) ForgeSkinPlugin.Info($"icons: rendering {rendered} gear icons again for their skins{(loading > 0 ? $", {loading} more once their skins are loaded" : "")}");
    }
}
