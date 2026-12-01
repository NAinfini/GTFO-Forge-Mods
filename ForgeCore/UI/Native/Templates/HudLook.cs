using System;
using UnityEngine;

namespace ForgeUI;

/// <summary>How a look backs its panels (<see cref="HudLook.Panel"/>).</summary>
public enum HudPanelStyle : byte
{
    /// <summary>A dark plate behind each panel.</summary>
    Plate,
    /// <summary>No plate: texts carry their own outline, rules are thin lines.</summary>
    Bare,
}

/// <summary>How a look draws its bars (<see cref="HudLook.Bar"/>).</summary>
public enum HudBarStyle : byte
{
    /// <summary>Slanted cells.</summary>
    Cells,
    /// <summary>A hairline track with a thin solid fill.</summary>
    Hairline,
    /// <summary>A solid fill over a hatched track.</summary>
    Hatched,
}

/// <summary>How a look draws key caps (<see cref="HudLook.Keys"/>).</summary>
public enum HudKeyStyle : byte
{
    /// <summary>A thin outlined square; the selected one filled with the accent.</summary>
    Outline,
    /// <summary>A dark filled square; the selected one light.</summary>
    Dark,
    /// <summary>A light outlined, slightly rounded square.</summary>
    Rounded,
}

/// <summary>Where a look puts the local player's own health block (<see cref="HudLook.VitalsAt"/>).</summary>
public enum HudVitalsPlace : byte { BottomLeft, BottomCentre }

/// <summary>
/// A whole HUD style that the kit's readout templates draw with when it is set on them (<see cref="HudTeammates.Look"/>,
/// <see cref="HudLoadout.Look"/>, <see cref="HudObjectives.Look"/>, <see cref="HudInteraction.Look"/>, <see cref="HudSubtitles.Look"/>,
/// <see cref="HudVitals"/>, <see cref="HudResupply"/>): faces, a five-step type scale, the palette, how panels, bars and keys are drawn,
/// the thin dark outline round texts and how far each part fades while nothing happens. Positions follow a 1600 x 900 layout stage
/// scaled to the screen by <see cref="Scale"/> per 1080p pixel; left and right parts keep to their screen edge on any aspect. A template
/// with a look draws in the screen's free region (<see cref="HudRegion.World"/>) at the look's places. One look may be shared by every
/// template; change it only between frames.
/// </summary>
public sealed class HudLook
{
    /// <summary>1080p pixels per layout stage pixel; the stage is 1600 x 900, so 1.2 fills a 1920 x 1080 screen.</summary>
    public float Scale { get; set; } = 1.2f;

    /// <summary>The face of texts and figures.</summary>
    public UIKitFont Face { get; set; } = UIKitFont.Tech;
    /// <summary>The face of sentences: objectives, intel, prompts.</summary>
    public UIKitFont Prose { get; set; } = UIKitFont.Tech;
    /// <summary>The face of small labels (a layer tag, a timer title, names in the chat).</summary>
    public UIKitFont Label { get; set; } = UIKitFont.Tech;
    /// <summary>The face of player names and the timer.</summary>
    public UIKitFont Name { get; set; } = UIKitFont.Tech;
    /// <summary>Large figures (health, magazine) in the face's bold cut; false uses its regular (light) cut.</summary>
    public bool BoldFigures { get; set; } = true;
    /// <summary>Texts other than figures in the face's bold cut.</summary>
    public bool BoldText { get; set; } = true;
    /// <summary>Player names in capitals.</summary>
    public bool UpperNames { get; set; }
    /// <summary>Player names in the player's colour (otherwise in <see cref="Text"/>).</summary>
    public bool NamesInColour { get; set; }
    /// <summary>A small dot in the player's colour before each teammate's name.</summary>
    public bool NameDot { get; set; }
    /// <summary>Fixed-width digits for faces whose digits are not (an em share per digit; 0 leaves the face's own digits).</summary>
    public float FigureSpace
    {
        get => _figureSpace;
        set { if (value != _figureSpace) { _figureSpace = value; Array.Clear(_figures, 0, _figures.Length); Array.Clear(_times, 0, _times.Length); Array.Clear(_percents, 0, _percents.Length); } }
    }
    private float _figureSpace = 0.55f;
    private readonly string?[] _figures = new string?[1000], _times = new string?[100], _percents = new string?[101];

    /// <summary>The type scale in stage pixels: small labels, body text, emphasis, big figures, the magazine count.</summary>
    public float Meta { get; set; } = 14f;
    public float Body { get; set; } = 16f;
    public float Em { get; set; } = 20f;
    public float Big { get; set; } = 28f;
    public float Hero { get; set; } = 48f;

    public Color Text { get; set; } = Hex(0xeef3f5);
    /// <summary>Secondary text, a fixed lighter tone (not a faded <see cref="Text"/>).</summary>
    public Color Dim { get; set; } = Hex(0xa8b4b9);
    /// <summary>What is selected or in progress (the held slot, the objective tag, a hold bar).</summary>
    public Color Accent { get; set; } = Hex(0xff8a3d);
    /// <summary>Text on the accent or on a light key.</summary>
    public Color Ink { get; set; } = Hex(0x0b0f11);
    /// <summary>Objective lines (warm white in a bare look, the accent otherwise).</summary>
    public Color Objective { get; set; } = Hex(0xff8a3d);
    public Color Danger { get; set; } = Hex(0xff4d42);
    public Color Warn { get; set; } = Hex(0xffd23f);
    public Color Ok { get; set; } = Hex(0x45c97a);
    public Color Infection { get; set; } = Hex(0xb4e23c);
    public Color Tool { get; set; } = Hex(0x58b9e0);
    /// <summary>A normal scan's prompt: the game's own bioscan colour.</summary>
    public Color Scan { get; set; } = Hex(0x1da9c5);
    /// <summary>The empty part of a scan's bar: the game's own grey.</summary>
    public Color ScanTrack { get; set; } = new(62f / 255f, 62f / 255f, 62f / 255f, 0.75f);
    /// <summary>The panels' plate and the lighter plate of compact rows.</summary>
    public Color Plate { get; set; } = new(10f / 255f, 14f / 255f, 16f / 255f, 1f);
    public Color PlateLight { get; set; } = new(10f / 255f, 14f / 255f, 16f / 255f, 1f);
    /// <summary>Rules and empty bar parts.</summary>
    public Color Line { get; set; } = new(238f / 255f, 243f / 255f, 245f / 255f, 0.2f);
    /// <summary>The backing and outline of an item cell.</summary>
    public Color CellBacking { get; set; } = new(238f / 255f, 243f / 255f, 245f / 255f, 0.07f);
    public Color CellLine { get; set; } = new(238f / 255f, 243f / 255f, 245f / 255f, 0.14f);

    public HudPanelStyle Panel { get; set; } = HudPanelStyle.Plate;
    /// <summary>Square brackets on the outer corners of system panels (objectives, timer, intel, the held slot).</summary>
    public bool Brackets { get; set; } = true;
    /// <summary>A bar in the player's colour down a player's card, own block, chat line and subtitle (5 stage pixels; 0 draws none).</summary>
    public float Stripe { get; set; } = 5f;
    /// <summary>A thin rule beside the outer edge of side panels, in stage pixels from the panel (0 draws none).</summary>
    public float EdgeRule { get; set; }
    public HudBarStyle Bar { get; set; } = HudBarStyle.Cells;
    public HudKeyStyle Keys { get; set; } = HudKeyStyle.Outline;
    /// <summary>The alarm message's sides: false draws two danger bars, true two hazard-striped blocks in <see cref="Warn"/>.</summary>
    public bool HazardAlarm { get; set; }
    public HudVitalsPlace VitalsAt { get; set; } = HudVitalsPlace.BottomLeft;
    /// <summary>Where the teammate cards' bottom edge is, in stage pixels from the bottom.</summary>
    public float MatesBottom { get; set; } = 120f;
    /// <summary>The own block's width in stage pixels.</summary>
    public float VitalsWidth { get; set; } = 255f;
    /// <summary>The weapon list's width (compact rows, then the held slot) in stage pixels.</summary>
    public float SlotWidth { get; set; } = 300f;
    public float HeldWidth { get; set; } = 300f;
    /// <summary>The subtitles' bottom edge in stage pixels from the bottom.</summary>
    public float SubtitlesBottom { get; set; } = 120f;
    /// <summary>The timer's centre in stage pixels from the top.</summary>
    public float TimerTop { get; set; } = 112f;

    /// <summary>The thin dark outline round texts on no plate of their own (a share of the glyph's distance field; 0 draws none).</summary>
    public float Outline { get; set; } = 0.3f;
    public Color OutlineColour { get; set; } = new(0f, 0f, 0f, 0.9f);

    /// <summary>Letter spacing in ems (<see cref="HudCanvas.Tracking"/>): of small titles (the objectives' layer line, the timer's and
    /// the intel's titles), of player names and the short labels in <see cref="Name"/> or <see cref="Label"/> (names, a slot's kind, the
    /// timer's figures), and of the warning line above the crosshair.</summary>
    public float TitleTracking { get; set; }
    public float NameTracking { get; set; }
    public float AlarmTracking { get; set; }

    /// <summary>Soft dark shades in the screen's four corners and at the bottom middle, under every part of the HUD: they keep the texts
    /// of a look without plates legible on a bright scene.</summary>
    public bool CornerShade { get; set; }

    /// <summary>The width of the rows under the weapon list (the deployed sentry, the carried object), in stage pixels.</summary>
    public float ExtraWidth { get; set; } = 300f;


    /// <summary>The resource pack colours (the game's pack models): pack icons are tinted in these, lifted to read as text.</summary>
    public static readonly Color MediPack = Hex(0xc2402f), AmmoPack = Hex(0x5b6b2e), ToolPack = Hex(0x24779a);

    /// <summary>The colour of an ammunition share: <see cref="Ok"/> at 60 % or more, <see cref="Warn"/> below, <see cref="Danger"/> below 30 %.</summary>
    public Color AmmoColour(float share) => share >= 0.6f ? Ok : share >= 0.3f ? Warn : Danger;

    /// <summary>The solid colour of a pack kind; clear for none.</summary>
    public static Color PackColour(ResourcePackKind kind) => kind switch
    {
        ResourcePackKind.Medi => MediPack,
        ResourcePackKind.Ammo => AmmoPack,
        ResourcePackKind.Tool => ToolPack,
        _ => Color.clear,
    };

    /// <summary><paramref name="n"/> as figures of one width (made once per value up to 999).</summary>
    public string Figure(int n)
    {
        if ((uint)n >= (uint)_figures.Length) return Wrap(n.ToString());
        return _figures[n] ??= Wrap(n.ToString());
    }

    /// <summary>"×3".</summary>
    public string Times(int n) => (uint)n < (uint)_times.Length ? _times[n] ??= "×" + Figure(n) : "×" + Figure(n);

    /// <summary>"46%" for 0..100 (clamped).</summary>
    public string Percent(int n)
    {
        n = Math.Clamp(n, 0, 100);
        return _percents[n] ??= Figure(n) + "%";
    }

    private string Wrap(string digits) => _figureSpace > 0f ? "<mspace=" + _figureSpace.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture) + "em>" + digits + "</mspace>" : digits;

    private readonly System.Collections.Generic.Dictionary<string, (Sprite? Sprite, float Since)> _sprites = new(StringComparer.Ordinal);

    /// <summary>The game's own sprite of this name (a white marker picture the looks tint), kept once found; a name the game has not
    /// loaded is asked for again for half a minute (the level may still be loading it), then given up on with one logged line.</summary>
    internal Sprite? Sprite(string name)
    {
        var now = ForgeCore.Frame.UnscaledTime;
        if (_sprites.TryGetValue(name, out var known))
        {
            if (known.Sprite != null && !known.Sprite.WasCollected) return known.Sprite;
            if (known.Since < 0f) return null;
            if (now - known.Since > 30f)
            {
                _sprites[name] = (null, -1f);
                Plugin.Error("ui-hud-look-game-sprite-missing", "The game has no sprite '" + name + "'; the HUD draws that place without its picture.");
                return null;
            }
        }
        var sprite = UIKit.GameSprite(name);
        _sprites[name] = (sprite, known.Sprite == null && known.Since > 0f ? known.Since : now);
        return sprite;
    }

    internal static Color Hex(int rgb) => new(((rgb >> 16) & 255) / 255f, ((rgb >> 8) & 255) / 255f, (rgb & 255) / 255f, 1f);

    private System.Collections.Generic.Dictionary<float, HudLook>? _scaled;

    /// <summary>This look drawn <paramref name="k"/> times as large (the game's own scale setting of a HUD part): a copy sharing every
    /// value but <see cref="Scale"/>, made once per factor.</summary>
    internal HudLook Scaled(float k)
    {
        if (k == 1f) return this;
        _scaled ??= new();
        if (_scaled.TryGetValue(k, out var made)) return made;
        made = (HudLook)MemberwiseClone();
        made._scaled = null;
        made.Scale = Scale * k;
        _scaled[k] = made;
        return made;
    }
}

/// <summary>A game sprite a template draws every frame, kept in a field (<see cref="HudLook.Sprite"/> looks it up by name once found).</summary>
internal sealed class LookSprite
{
    private readonly string _name;
    private Sprite? _sprite;
    private HudLook? _look;

    internal LookSprite(string name) => _name = name;

    internal Sprite? Get(HudLook look)
    {
        if (ReferenceEquals(look, _look) && _sprite != null && !_sprite.WasCollected) return _sprite;
        _look = look;
        return _sprite = look.Sprite(_name);
    }
}

/// <summary>The parts of the game's HUD whose show and scale settings (the game's HUD settings page) the looks follow.</summary>
internal enum HudPart : byte { Inventory, Statusbar, Objective, Intel, Subtitles }

/// <summary>
/// The game's own HUD settings the looks follow: each part's show toggle and scale (the weapon list follows Inventory, the own block and
/// teammate cards Statusbar, the objectives and timer Objective, subtitles Subtitles; the warden intel has only a scale, Intel). Read
/// when the game's state changes and when a menu screen closes. The whole-HUD opacity, skewing and pixel effects are not read here: the
/// looks draw into the game's HUD layer, which the game lays over the scene with them, as it does its own HUD. Logged once for developers.
/// </summary>
internal static class GameHudSettings
{
    // The intel has no show setting on the game's HUD page (its HUD_PUI_WIntel_Show id is not a setting the game reads): always shown.
    private static readonly eCellSettingID?[] Shows =
    {
        eCellSettingID.HUD_PUI_Inventory_Show, eCellSettingID.HUD_PUI_Statusbar_Show, eCellSettingID.HUD_PUI_WObjective_Show,
        null, eCellSettingID.HUD_PUI_Subtitles_Show,
    };
    private static readonly eCellSettingID[] Scales =
    {
        eCellSettingID.HUD_PUI_Inventory_Scale, eCellSettingID.HUD_PUI_Statusbar_Scale, eCellSettingID.HUD_PUI_WObjective_Scale,
        eCellSettingID.HUD_PUI_WIntel_Scale, eCellSettingID.HUD_PUI_Subtitles_Scale,
    };
    private static readonly bool[] Shown = { true, true, true, true, true };
    private static readonly float[] Scaled = { 1f, 1f, 1f, 1f, 1f };
    private static bool _dirty = true, _away, _subscribed, _noticed, _failed;

    internal static bool Show(HudPart part) { Read(); return Shown[(int)part]; }

    internal static float Scale(HudPart part) { Read(); return Scaled[(int)part]; }

    private static void Read()
    {
        // Read again only when the settings can have changed: when the game's state changes (a level starts) and when a menu
        // screen (the settings page among them) closes.
        if (!_subscribed) { _subscribed = true; ForgeCore.GameEvents.StateChanged += static () => _dirty = true; }
        var away = HudFocus.Away;
        if (_away && !away) _dirty = true;
        _away = away;
        if (!_dirty || _failed) return;
        _dirty = false;
        try
        {
            for (var i = 0; i < Shows.Length; i++)
            {
                if (Shows[i] is { } show) Shown[i] = CellSettingsManager.GetBoolValue(show);
                var k = CellSettingsManager.GetFloatValue(Scales[i]);
                Scaled[i] = float.IsFinite(k) && k > 0f ? MathF.Round(k, 2) : 1f;
            }
            if (!_noticed)
            {
                _noticed = true;
                Plugin.Notice("HUD looks follow the game's show and scale settings of the inventory, status bar, objective, intel and subtitles; "
                    + "the game lays them over the scene with its HUD opacity (" + ForgeCore.Log.Num(CellSettingsManager.GetFloatValue(eCellSettingID.HUD_Player_Opacity))
                    + "), skewing (" + ForgeCore.Log.Num(CellSettingsManager.GetFloatValue(eCellSettingID.HUD_Player_Skewing))
                    + ") and pixel effects (" + ForgeCore.Log.Num(CellSettingsManager.GetFloatValue(eCellSettingID.HUD_Player_PixelEffects))
                    + "), as its own HUD; the looks do not compensate for them.");
            }
        }
        catch (Exception error)
        {
            Plugin.Error("ui-hud-game-settings-unreadable", "The game's HUD settings could not be read; the looks draw every part at full scale: " + error);
            _failed = true;
        }
    }
}

/// <summary>The drawing pieces the look-driven templates share: panels, brackets, bars, key caps, chips and item cells.</summary>
internal static class HudLookDraw
{
    /// <summary>Stage pixels to element units.</summary>
    internal static float Stage(HudCanvas canvas, HudLook look) => canvas.Unit * look.Scale;

    /// <summary>The element's left and right screen edge and top and bottom, in element units (the element sits in the free region,
    /// centred on the screen).</summary>
    internal static (float Left, float Right, float Top, float Bottom) Screen(HudElement hud) => (-hud.HalfWidth, hud.HalfWidth, hud.HalfHeight, -hud.HalfHeight);

    /// <summary>The share of health below which a player counts as low: the figure and the lit health cells turn the danger colour.</summary>
    internal const float LowHealth = 0.35f;

    /// <summary>Begins drawing with the look's face and text outline: the wide-margin faces leave room for the outline.</summary>
    internal static void Begin(HudCanvas c, HudLook look, UIKitFont? face = null)
    {
        c.WideFaces = true;
        c.CapFace = look.Face;
        c.Shadowed = look.Panel == HudPanelStyle.Bare;
        c.Font = face ?? look.Face;
        c.Outline = look.Outline;
        c.OutlineColour = look.OutlineColour;
        c.Alpha = 1f;
        c.Tracking = 0f;
    }

    /// <summary>Draws in <paramref name="font"/> from now on, with the look's name spacing in its <see cref="HudLook.Name"/> face and none
    /// in another (sentences set in the same face as names take <see cref="HudCanvas.Font"/> directly).</summary>
    internal static void Font(HudCanvas c, HudLook look, UIKitFont font)
    {
        c.Font = font;
        c.Tracking = font == look.Name ? look.NameTracking : 0f;
    }

    /// <summary>A panel from its top left: the plate of a plated look, and the brackets of a system panel.</summary>
    internal static void Panel(HudCanvas c, HudLook look, float left, float top, float width, float height, float s, bool system, bool light = false, float bracketInset = -6f)
    {
        if (look.Panel == HudPanelStyle.Plate) c.Plate(left + width / 2f, top - height / 2f, width, height, 0f, light ? look.PlateLight : look.Plate);
        if (system && look.Brackets) Brackets(c, look.Text, left, top, width, height, s, bracketInset);
    }

    /// <summary>Two square brackets on the top left and bottom right corners, 12 stage pixels long and 2 thick, set
    /// <paramref name="inset"/> outside the box (negative: outside).</summary>
    internal static void Brackets(HudCanvas c, Color colour, float left, float top, float width, float height, float s, float inset)
    {
        var arm = 12f * s;
        var t = 2f * s;
        var l = left + inset * s;
        var tp = top - inset * s;
        var r = left + width - inset * s;
        var b = top - height + inset * s;
        c.Rect(l + arm / 2f, tp - t / 2f, arm, t, colour);
        c.Rect(l + t / 2f, tp - arm / 2f, t, arm, colour);
        c.Rect(r - arm / 2f, b + t / 2f, arm, t, colour);
        c.Rect(r - t / 2f, b + arm / 2f, t, arm, colour);
    }

    /// <summary>A bar from its left edge, <paramref name="value"/> filled from the left (or from the right with
    /// <paramref name="fromRight"/>), in the look's bar style; <paramref name="cells"/> is the cell count of a cell bar. The unlit cells
    /// and the plain track are <paramref name="track"/> when given (a neutral track for a bar whose empty state is normal), otherwise the
    /// fill colour at a fifth of its opacity.</summary>
    internal static void Bar(HudCanvas c, HudLook look, float left, float y, float width, float height, float value, Color colour, bool fromRight, int cells, float s, Color? track = null)
    {
        value = Ease.Clamp01(value);
        switch (look.Bar)
        {
            case HudBarStyle.Cells:
                {
                    var gap = 2f * s;
                    var n = Math.Max(1, cells);
                    var cell = (width - gap * (n - 1)) / n;
                    if (cell <= 0f) goto case HudBarStyle.Hairline;
                    var lean = height * 0.36f;
                    // A living share lights at least one cell: a sliver of health must not read as none.
                    var on = value > 0f ? Math.Max(1, (int)MathF.Round(value * n)) : 0;
                    for (var i = 0; i < n; i++)
                    {
                        var x = left + i * (cell + gap) + cell / 2f;
                        var lit = fromRight ? i >= n - on : i < on;
                        c.Skew(x, y, cell, height, -lean, lit ? colour : track ?? Faded(colour, 0.2f));
                    }
                    return;
                }
            case HudBarStyle.Hairline:
                c.Rect(left + width / 2f, y, width, Math.Max(c.Unit, s), look.Line);
                if (value > 0f) c.Rect(fromRight ? left + width - width * value / 2f : left + width * value / 2f, y, width * value, height, colour);
                return;
            default:
                {
                    // The track: 45° hatching across the bar's missing part, 4 stage pixels apart, as one tiled piece.
                    var filled = width * value;
                    var from = fromRight ? left : left + filled;
                    var to = fromRight ? left + width - filled : left + width;
                    c.Tiled(UIKitSprites.Hatch, (from + to) / 2f, y, to - from, height, 4f * s, Faded(look.Text, 0.45f));
                    if (value > 0f) c.Rect(fromRight ? left + width - filled / 2f : left + filled / 2f, y, filled, height, colour);
                    return;
                }
        }
    }

    /// <summary>A key cap centred on (<paramref name="x"/>, <paramref name="y"/>), <paramref name="size"/> tall and at least as wide;
    /// returns its width.</summary>
    internal static float Key(HudCanvas c, HudLook look, string key, float x, float y, float size, float s, bool selected, bool measureOnly = false)
    {
        var px = look.Meta * look.Scale;
        var width = Math.Max(size, c.TextWidth(key, px, true) + 8f * s);
        if (measureOnly) return width;
        var outline = c.Outline;
        c.Outline = 0f;
        switch (look.Keys)
        {
            case HudKeyStyle.Outline:
                if (selected) c.Plate(x, y, width, size, 0f, look.Accent);
                else Box(c, x, y, width, size, s, Faded(look.Text, 0.35f));
                c.Text(key, x, y, px, selected ? look.Ink : look.Dim, HudAlign.Centre, true);
                break;
            case HudKeyStyle.Dark:
                c.Plate(x, y, width, size, 2f * s, selected ? look.Text : new Color(0f, 0f, 0f, 0.72f));
                c.Text(key, x, y, px, selected ? look.Ink : look.Text, HudAlign.Centre, false);
                break;
            default:
                Box(c, x, y, width, size, s * 1.5f, look.Text);
                c.Text(key, x, y, px, look.Text, HudAlign.Centre, false);
                break;
        }
        c.Outline = outline;
        return width;
    }

    /// <summary>A key the player presses now (a prompt's, the carried object's drop): a light filled cap in an outlined look, the look's
    /// own cap otherwise; returns its width.</summary>
    internal static float LightKey(HudCanvas c, HudLook look, string key, float x, float y, float size, float s, float px)
    {
        if (look.Keys != HudKeyStyle.Outline) return Key(c, look, key, x, y, size, s, false);
        var width = Math.Max(size, c.TextWidth(key, px, true) + 8f * s);
        c.Plate(x, y, width, size, 0f, look.Text);
        var outline = c.Outline;
        c.Outline = 0f;
        c.Text(key, x, y, px, look.Ink, HudAlign.Centre, true);
        c.Outline = outline;
        return width;
    }

    /// <summary>A rectangle outline <paramref name="t"/> thick centred on (<paramref name="x"/>, <paramref name="y"/>).</summary>
    internal static void Box(HudCanvas c, float x, float y, float width, float height, float t, Color colour)
    {
        c.Rect(x, y + height / 2f - t / 2f, width, t, colour);
        c.Rect(x, y - height / 2f + t / 2f, width, t, colour);
        c.Rect(x - width / 2f + t / 2f, y, t, height - 2f * t, colour);
        c.Rect(x + width / 2f - t / 2f, y, t, height - 2f * t, colour);
    }

    // The game's own white pack icons, by ResourcePackKind (None has none).
    private static readonly LookSprite?[] PackIcons =
        { null, new("icon_medicalpack"), new("icon_ammunitionpack"), new("icon_toolrefillpack"), new("icon_disinfectionpack") };

    // The pack colours lifted as names are (UIKitColors.Readable), so the olive ammunition icon reads on a dark plate as text does.
    private static readonly Color MediTint = UIKitColors.Readable(HudLook.MediPack), AmmoTint = UIKitColors.Readable(HudLook.AmmoPack),
        ToolTint = UIKitColors.Readable(HudLook.ToolPack);

    /// <summary>A resource pack's icon: the game's white icon of its kind, <paramref name="size"/> square, centred on
    /// (<paramref name="x"/>, <paramref name="y"/>), in the pack's colour lifted to read as text (a disinfection pack in the look's
    /// infection colour). Nothing for <see cref="ResourcePackKind.None"/>.</summary>
    internal static void PackIcon(HudCanvas c, HudLook look, float x, float y, float size, ResourcePackKind kind)
    {
        if (PackIcons[(int)kind]?.Get(look) is not { } icon) return;
        var tint = kind switch
        {
            ResourcePackKind.Medi => MediTint,
            ResourcePackKind.Ammo => AmmoTint,
            ResourcePackKind.Tool => ToolTint,
            _ => UIKitColors.Readable(look.Infection),
        };
        c.Icon(icon, x, y, size, size, tint);
    }

    /// <summary>An item cell from its left edge: the backing and outline, the item's picture, and (with a share of 0 or more) a 4 stage
    /// pixel ammunition bar along its bottom in the share's colour, full and followed by ∞ for an item that needs none.</summary>
    internal static void Cell(HudCanvas c, HudLook look, float left, float y, float width, float height, Sprite? icon, float share, bool infinite, float s)
    {
        var cx = left + width / 2f;
        if (look.CellBacking.a > 0f) c.Plate(cx, y, width, height, 0f, look.CellBacking);
        Box(c, cx, y, width, height, c.Unit, look.CellLine);
        var faded = !infinite && share >= 0f && share <= 0.001f;
        if (icon != null && IconSilhouette.Of(icon) is { } picture) c.Icon(picture, cx, y, width - 6f * s, height - 6f * s, Faded(look.Text, faded ? 0.45f : 0.95f));
        if (!infinite && share < 0f) return;
        var value = infinite ? 1f : Ease.Clamp01(share);
        var colour = infinite ? look.Ok : look.AmmoColour(value);
        var by = y - height / 2f - 4f * s;
        var barWidth = infinite ? width - 10f * s : width;
        c.Rect(left + barWidth / 2f, by, barWidth, 4f * s, Faded(colour, 0.25f));
        if (value > 0f) c.Rect(left + barWidth * value / 2f, by, barWidth * value, 4f * s, colour);
        if (infinite) c.Text("∞", left + width - 4f * s, by, look.Meta * look.Scale, colour, HudAlign.Centre, true);
    }

    internal static Color Faded(Color colour, float alpha) => new(colour.r, colour.g, colour.b, colour.a * alpha);
}
