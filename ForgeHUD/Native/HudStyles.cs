using System;
using ForgeUI;
using UnityEngine;

namespace ForgeHUD;

/// <summary>
/// The three styles as ForgeCore looks (<see cref="HudLook"/>) on the kit's readout templates, the game's own HUD hidden behind them
/// (the compass, world markers, crosshair and its hit feedback stay the game's) and the game's chat docked in the bottom right. This
/// package holds only the looks' values and the style setting; every piece is ForgeCore's. Vanilla removes nothing and draws nothing.
/// </summary>
internal static class HudStyles
{
    private const GameHudPart Keep = GameHudClaims.DefaultKeep | GameHudPart.Compass | GameHudPart.Crosshair | GameHudPart.ScreenFlash
        | GameHudPart.GlassShatter | GameHudPart.Stamina | GameHudPart.Watermark;

    private static readonly HudLook Tactical = MakeTactical(), Minimal = MakeMinimal(), Helldivers = MakeHelldivers();
    private static GameHudHide? _hide;
    private static GameChatMove? _chat;
    private static HudLoadout? _loadout;
    private static HudTeammates? _mates;
    private static HudObjectives? _objectives;
    private static HudInteraction? _prompt;
    private static HudSubtitles? _subtitles;
    private static HudVitals? _vitals;
    private static HudResupply? _resupply;
    private static HudStyle _applied = (HudStyle)(-1);
    private static bool _shown;

    internal static void Load()
    {
        var ui = UIKit.Mod(Plugin.Id);
        var free = new HudSlot(HudRegion.World);
        _hide = ui.HideGameHud("Game", Keep);
        _chat = ui.MoveGameChat("Chat", HudRegion.BottomRight, 0, 420f * 1.2f, 6);
        _loadout = ui.AddLoadout("Loadout", free);
        _mates = ui.AddTeammates("Teammates", free);
        _objectives = ui.AddObjectives("Objectives", free);
        _prompt = ui.AddInteraction("Prompt");
        _subtitles = ui.AddSubtitles("Subtitles");
        _vitals = ui.AddVitals("Vitals", Tactical);
        _resupply = ui.AddResupply("Resupply", Tactical);
        foreach (var widget in new HudWidget?[] { _loadout, _mates, _objectives, _prompt, _subtitles, _vitals, _resupply })
            if (widget != null)
            {
                widget.HudElement.Effects = false;
                widget.Visible = false;
            }
        var styles = Enum.GetValues<HudStyle>();
        ui.AddSettings("Style", SettingsBlock.Hud, new SettingsRow[]
        {
            new SettingsChoice(UIText.Key("style.title"), Array.ConvertAll(styles, style => UIText.Key("style." + style)),
                () => Array.IndexOf(styles, Plugin.Style.Value), index => Plugin.Style.Value = styles[index], null, () => UIText.Key("style.hint")),
        }, () => Plugin.Style.Value = HudStyle.Tactical);
    }

    /// <summary>Every frame: the chosen style's look on every piece, and the game's HUD hidden while a style is shown in a level.</summary>
    internal static void Update()
    {
        try
        {
            var style = Plugin.Style.Value;
            if (style != _applied) Apply(style);
            var want = style != HudStyle.Vanilla && GameHudHide.CanHold;
            if (_hide != null && want && !_hide.Active) _hide.Active = true;
            if (_hide != null && !want && _hide.Active) _hide.Active = false;
            if (_chat != null && _chat.Active != (want && _hide?.Active == true)) _chat.Active = want && _hide?.Active == true;
            // The pieces show only while the game's HUD is hidden behind them (ForgeCore lets the hide go when the player dies).
            var shown = want && _hide?.Active == true;
            if (shown != _shown)
            {
                _shown = shown;
                foreach (var widget in new HudWidget?[] { _loadout, _mates, _objectives, _prompt, _subtitles, _vitals, _resupply })
                    if (widget != null) widget.Visible = shown;
            }
        }
        catch (Exception error) { Plugin.Logger.ErrorOnce("hud-style-update-failed", "The HUD style could not be kept up: " + error); }
    }

    private static void Apply(HudStyle style)
    {
        _applied = style;
        var look = style switch { HudStyle.Minimal => Minimal, HudStyle.Helldivers => Helldivers, _ => Tactical };
        if (_loadout != null) _loadout.Look = look;
        if (_mates != null) _mates.Look = look;
        if (_objectives != null) _objectives.Look = look;
        if (_prompt != null) _prompt.Look = look;
        if (_subtitles != null) _subtitles.Look = look;
        if (_vitals != null) _vitals.Look = look;
        if (_resupply != null) _resupply.Look = look;
        if (_chat != null) _chat.Look = Chat(look);
    }

    // The HUD never fades while idle: the chat's lines stay at full opacity until the game fades them itself.
    private static ChatLook Chat(HudLook look) => new()
    {
        Font = look.Face,
        TextPx = look.Body * look.Scale,
        InputPx = look.Body * look.Scale,
        Text = look.Text,
        Alert = look.Danger,
        Input = look.Text,
        Caret = look.Text,
        IdleSeconds = float.PositiveInfinity,
        IdleOpacity = 1f,
        Stripe = look.Stripe * look.Scale,
    };

    private static HudLook MakeTactical() => new()
    {
        Face = UIKitFont.Tech,
        Label = UIKitFont.Tech,
        Name = UIKitFont.Tech,
        Prose = UIKitFont.Tech,
        Meta = 14f,
        Body = 16f,
        Em = 20f,
        Big = 28f,
        Hero = 48f,
        FigureSpace = 0.55f,
        Text = Hex(0xeef3f5),
        Dim = Hex(0xa8b4b9),
        Accent = Hex(0xff8a3d),
        Ink = Hex(0x0b0f11),
        Objective = Hex(0xff8a3d),
        Danger = Hex(0xff4d42),
        Warn = Hex(0xffd23f),
        Ok = Hex(0x45c97a),
        Infection = Hex(0xb4e23c),
        Tool = Hex(0x58b9e0),
        Plate = new Color(10f / 255f, 14f / 255f, 16f / 255f, 1f),
        PlateLight = new Color(10f / 255f, 14f / 255f, 16f / 255f, 1f),
        Line = new Color(238f / 255f, 243f / 255f, 245f / 255f, 0.2f),
        CellBacking = new Color(238f / 255f, 243f / 255f, 245f / 255f, 0.07f),
        CellLine = new Color(238f / 255f, 243f / 255f, 245f / 255f, 0.14f),
        Panel = HudPanelStyle.Plate,
        Brackets = true,
        Stripe = 5f,
        Bar = HudBarStyle.Cells,
        Keys = HudKeyStyle.Outline,
        VitalsAt = HudVitalsPlace.BottomLeft,
        VitalsWidth = 255f,
        MatesBottom = 120f,
        SlotWidth = 300f,
        HeldWidth = 300f,
        SubtitlesBottom = 120f,
        TimerTop = 112f,
        Outline = 0.3f,
        OutlineColour = new Color(0f, 0f, 0f, 0.9f),
        TitleTracking = 0.12f,
        AlarmTracking = 0.08f,
        ExtraWidth = 300f,
    };

    private static HudLook MakeMinimal() => new()
    {
        Face = UIKitFont.Barlow,
        Label = UIKitFont.Serif,
        Name = UIKitFont.Serif,
        Prose = UIKitFont.Serif,
        Meta = 14f,
        Body = 16f,
        Em = 20f,
        Big = 30f,
        Hero = 52f,
        FigureSpace = 0f,
        BoldFigures = false,
        Text = Hex(0xf3efe6),
        Dim = Hex(0xcfc9bc),
        Accent = Hex(0xf3efe6),
        Ink = Hex(0x111111),
        Objective = Hex(0xf3efe6),
        Danger = Hex(0xff5f4f),
        Warn = Hex(0xf0cf5a),
        Ok = Hex(0x7cc98f),
        Infection = Hex(0xb9d96a),
        Tool = Hex(0x7fc1dd),
        Line = new Color(243f / 255f, 239f / 255f, 230f / 255f, 0.32f),
        CellBacking = Color.clear,
        CellLine = new Color(243f / 255f, 239f / 255f, 230f / 255f, 0.22f),
        Panel = HudPanelStyle.Bare,
        Brackets = false,
        Stripe = 0f,
        NameDot = true,
        Bar = HudBarStyle.Hairline,
        Keys = HudKeyStyle.Dark,
        VitalsAt = HudVitalsPlace.BottomCentre,
        VitalsWidth = 260f,
        MatesBottom = 48f,
        SlotWidth = 260f,
        HeldWidth = 300f,
        SubtitlesBottom = 190f,
        TimerTop = 112f,
        Outline = 0.3f,
        OutlineColour = new Color(0f, 0f, 0f, 0.9f),
        TitleTracking = 0.3f,
        NameTracking = 0.06f,
        AlarmTracking = 0.3f,
        CornerShade = true,
        ExtraWidth = 260f,
    };

    private static HudLook MakeHelldivers() => new()
    {
        Face = UIKitFont.Condensed,
        Label = UIKitFont.Condensed,
        Name = UIKitFont.Stencil,
        Prose = UIKitFont.Condensed,
        Meta = 14f,
        Body = 16f,
        Em = 20f,
        Big = 28f,
        Hero = 40f,
        FigureSpace = 0.6f,
        UpperNames = true,
        NamesInColour = true,
        Text = Hex(0xe9ebe6),
        Dim = Hex(0xa9ada6),
        Accent = Hex(0xe9ebe6),
        Ink = Hex(0x141414),
        Objective = Hex(0xffe14a),
        Danger = Hex(0xff4b3a),
        Warn = Hex(0xffe14a),
        Ok = Hex(0x5fcf85),
        Infection = Hex(0x9be25a),
        Tool = Hex(0x5cb8ff),
        Plate = new Color(30f / 255f, 34f / 255f, 37f / 255f, 1f),
        PlateLight = new Color(30f / 255f, 34f / 255f, 37f / 255f, 1f),
        Line = new Color(233f / 255f, 235f / 255f, 230f / 255f, 0.25f),
        CellBacking = new Color(18f / 255f, 21f / 255f, 23f / 255f, 0.5f),
        CellLine = new Color(233f / 255f, 235f / 255f, 230f / 255f, 0.2f),
        Panel = HudPanelStyle.Plate,
        Brackets = false,
        Stripe = 0f,
        EdgeRule = 26f,
        Bar = HudBarStyle.Hatched,
        Keys = HudKeyStyle.Rounded,
        HazardAlarm = true,
        VitalsAt = HudVitalsPlace.BottomLeft,
        VitalsWidth = 252f,
        MatesBottom = 117f,
        SlotWidth = 280f,
        HeldWidth = 360f,
        SubtitlesBottom = 120f,
        TimerTop = 118f,
        Outline = 0.3f,
        OutlineColour = new Color(0f, 0f, 0f, 0.9f),
        TitleTracking = 0.04f,
        NameTracking = 0.04f,
        AlarmTracking = 0.08f,
        ExtraWidth = 280f,
    };

    private static Color Hex(int rgb) => new(((rgb >> 16) & 255) / 255f, ((rgb >> 8) & 255) / 255f, (rgb & 255) / 255f, 1f);
}
