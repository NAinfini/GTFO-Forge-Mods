using System;
using UnityEngine;

namespace ForgeUI;

/// <summary>
/// The resource packs applied to the local player in a <see cref="HudLook"/>, one line each stacked under the weapon list a look drew
/// (<see cref="HudLoadout.Look"/>; at <see cref="Top"/> when there is none) for a few seconds:
/// the game's icon of the pack in its colour, what it gave and the share, and who applied it (the player's own pack reads "you"; a giver the game
/// does not say is left out). Only ammunition, health and tool refills are listed (<see cref="UIKit.Resupplies"/>). Make it with
/// <see cref="UIKitMod.AddResupply"/>.
/// </summary>
public sealed class HudResupply : HudWidget
{
    private const float InSeconds = 0.3f, OutSeconds = 1f;
    private HudCanvas? _canvas;
    private readonly string?[] _amounts = new string?[101];

    internal HudResupply(HudLook look) { Look = look; }

    /// <summary>The style it draws in.</summary>
    public HudLook Look { get; set; }

    /// <summary>The top of the list when no look draws the weapon list, in layout stage pixels from the top of the screen.</summary>
    public float Top { get; set; } = 430f;

    internal override void Build(HudElement hud) => _canvas = new HudCanvas(hud);

    internal override void Tick(HudElement hud, float now, float dt)
    {
        var c = _canvas;
        if (c == null || !c.Begin()) return;
        var look = Look;
        var feed = UIKit.Resupplies;
        var count = feed.Count;
        if (count == 0) { c.End(); return; }
        look = look.Scaled(GameHudSettings.Scale(HudPart.Inventory));
        HudLookDraw.Begin(c, look);
        var s = HudLookDraw.Stage(c, look);
        var (_, screenRight, screenTop, _) = HudLookDraw.Screen(hud);
        var right = screenRight - 80f * s;
        var body = look.Body * look.Scale;
        var meta = look.Meta * look.Scale;
        var chip = (look.Panel == HudPanelStyle.Bare ? 18f : 22f) * s;
        var line = 26f * s;
        var listBottom = HudLoadout.LookListBottom;
        var y = (float.IsNaN(listBottom) ? screenTop - Top * s : screenTop - listBottom * c.Unit - 6f * s) - line / 2f;
        var clock = ForgeCore.Frame.UnscaledTime;
        for (var i = 0; i < count; i++, y -= line + 5f * s)
        {
            var entry = feed.Get(i);
            var age = clock - entry.At;
            var into = Ease.OutCubic(Ease.Clamp01(age / InSeconds));
            var fade = Ease.Clamp01((GameResupplies.Keep - age) / OutSeconds);
            c.Alpha = into * fade;
            var shift = (1f - into) * 20f * s;
            var label = entry.Kind switch { ResupplyKind.Ammo => Word(Ammo, "resupply.ammo"), ResupplyKind.Medi => Word(Medi, "resupply.medi"), _ => Word(Tool, "resupply.tool") };
            var amount = Amount(entry.Amount);
            var self = entry.GiverIsLocal;
            var giver = entry.Giver == null ? "" : self ? Word(Self, "resupply.self") : entry.GiverName;
            var giverColour = self || entry.Giver == null ? look.Dim : UIKitColors.Readable(entry.GiverColour);
            HudLookDraw.Font(c, look, look.Label);
            var labelWidth = c.TextWidth(label, body, look.BoldText);
            HudLookDraw.Font(c, look, look.Face);
            var amountWidth = c.TextWidth(amount, body, look.BoldFigures);
            var giverWidth = giver.Length > 0 ? c.TextWidth(giver, meta, false) : 0f;
            var width = 3f * s + chip + 8f * s + labelWidth + 8f * s + amountWidth + (giverWidth > 0f ? 8f * s + giverWidth : 0f) + 10f * s;
            var left = right - width + shift;
            if (look.Panel == HudPanelStyle.Plate) c.Plate(left + width / 2f, y, width, line, 0f, look.PlateLight);
            var x = left + 3f * s;
            HudLookDraw.PackIcon(c, look, x + chip / 2f, y, chip, entry.Kind switch { ResupplyKind.Ammo => ResourcePackKind.Ammo, ResupplyKind.Medi => ResourcePackKind.Medi, _ => ResourcePackKind.Tool });
            x += chip + 8f * s;
            HudLookDraw.Font(c, look, look.Label);
            x += c.Text(label, x, y, body, look.Text, HudAlign.Left, look.BoldText) + 8f * s;
            HudLookDraw.Font(c, look, look.Face);
            x += c.Text(amount, x, y, body, look.Text, HudAlign.Left, look.BoldFigures) + 8f * s;
            if (giver.Length > 0) c.Text(giver, x, y, meta, giverColour, HudAlign.Left, false);
        }
        c.Alpha = 1f;
        c.End();
    }

    /// <summary>The words; null (default) uses the kit's own (zh / en).</summary>
    public UIText? Ammo { get; set; }
    public UIText? Medi { get; set; }
    public UIText? Tool { get; set; }
    public UIText? Self { get; set; }

    private string Word(UIText? text, string key) => text != null ? Show(text) : UIKit.Kit.Text(key);

    private string Amount(float share)
    {
        var n = Math.Clamp((int)MathF.Round(share * 100f), 0, 100);
        return _amounts[n] ??= "+" + Look.Percent(n);
    }
}
