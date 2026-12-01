using System;
using UnityEngine;

namespace ForgeUI;

/// <summary>
/// The local player's own block in a <see cref="HudLook"/>: the name and the game's heart rate (its pulse picture and figure, beating
/// as the game's does once the rate is high), then the health figure, the health from the left and the infection from the right as a
/// pair of bars, and the infection share. A look with <see cref="HudVitalsPlace.BottomCentre"/> puts it in one line over the bars at
/// the bottom middle. Low health (below 35 %) turns the figure and bar to the danger colour; it follows the game's Statusbar show and
/// scale settings. Values come from the game (<see cref="UIKit.Vitals"/>). Make it with <see cref="UIKitMod.AddVitals"/>.
/// </summary>
public sealed class HudVitals : HudWidget
{
    private HudCanvas? _canvas, _shade;
    private readonly LookSprite _pulseIcon = new("heartbeat"), _cureIcon = new("icon_disinfectionpack");
    private string _name = "", _upper = "", _from = "";
    private float _nextName;

    internal HudVitals(HudLook look) { Look = look; }

    /// <summary>The style it draws in.</summary>
    public HudLook Look { get; set; }

    internal override void Build(HudElement hud)
    {
        _canvas = new HudCanvas(hud);
        // The corner shade on a canvas of its own far below every other HUD canvas, so it lies under every part.
        _shade = new HudCanvas(hud, layer: -8000);
    }

    internal override void Tick(HudElement hud, float now, float dt)
    {
        var c = _canvas;
        if (c == null || !c.Begin()) return;
        var look = Look;
        Shade(hud, look);
        var vitals = UIKit.Vitals;
        var local = ForgeCore.Players.Local;
        if (local == null || local.WasCollected || !GameHudSettings.Show(HudPart.Statusbar)) { c.End(); return; }
        look = look.Scaled(GameHudSettings.Scale(HudPart.Statusbar));
        HudLookDraw.Begin(c, look);
        var s = HudLookDraw.Stage(c, look);
        if (now >= _nextName) { _nextName = now + 1f; _name = local.PlayerName ?? ""; }
        var name = look.UpperNames ? Upper(_name) : _name;
        var colour = UIKit.PlayerColour(local.PlayerSlotIndex);
        var down = vitals.Downed || !vitals.Alive;
        var share = down ? 0f : vitals.Health;
        var health = (int)MathF.Round(share * 100f);
        var low = share < HudLookDraw.LowHealth;
        var hpColour = low ? look.Danger : look.Text;
        // The game's low-stamina warning tints the health bar (low health outranks it).
        var barColour = low ? look.Danger : vitals.LowStamina ? look.Warn : look.Text;
        var body = look.Body * look.Scale;
        var big = (look.Bar == HudBarStyle.Hatched ? look.Em : look.Big) * look.Scale;
        var infection = (int)MathF.Round(Ease.Clamp01(vitals.Infection) * 100f);
        var rate = vitals.HeartRate;
        // The game's own beat, once the rate is high enough for the game's figure to pulse visibly.
        var beat = vitals.HeartLevel >= 0.5f ? 1f - 0.55f * vitals.HeartPulse : 1f;
        var pulse = _pulseIcon.Get(look);
        var cure = _cureIcon.Get(look);
        var (screenLeft, _, _, screenBottom) = HudLookDraw.Screen(hud);
        if (look.VitalsAt == HudVitalsPlace.BottomCentre)
        {
            // One line (name, health figure, heart rate, infection at the right end) over the pair of bars.
            var width = look.VitalsWidth * s;
            var left = -width / 2f;
            var bottom = screenBottom + 48f * s;
            var barsH = 3f + 3f + 2f;
            var line = big;
            var y = bottom + (barsH + 5f) * s + line / 2f;
            HudLookDraw.Font(c, look, look.Label);
            var x = left + c.Text(name, left, y, body, look.Text) + 6f * s;
            HudLookDraw.Font(c, look, look.Face);
            x += c.Text(look.Figure(health), x, y, big, hpColour, HudAlign.Left, look.BoldFigures) + 10f * s;
            Rate(c, look, x, y, body, s, pulse, rate, beat, false);
            Cure(c, look, left + width, y, body, s, cure, infection);
            var hy = bottom + (2f + 3f + 1.5f) * s;
            HudLookDraw.Bar(c, look, left, hy, width, 3f * s, share, barColour, false, 20, s);
            HudTeammates.Infection(c, look, left, hy - 4f * s, width, 2f * s, vitals.Infection, s);
        }
        else
        {
            var width = look.VitalsWidth * s;
            var left = screenLeft + 80f * s;
            var bottom = screenBottom + 48f * s;
            var hd = look.Bar == HudBarStyle.Hatched;
            var padL = (look.Stripe > 0f ? 13f : 10f) * s;
            var padR = 10f * s;
            var row1 = 22f * s;
            var row2 = big;
            var height = 6f * s + row1 + 2f * s + row2 + (hd ? 8f : 7f) * s;
            var top = bottom + height;
            if (look.Panel == HudPanelStyle.Plate) c.Plate(left + width / 2f, bottom + height / 2f, width, height, 0f, look.Plate);
            if (look.Stripe > 0f) c.Rect(left + look.Stripe * s / 2f, bottom + height / 2f, look.Stripe * s, height, colour);
            if (look.EdgeRule > 0f) c.Rect(left - look.EdgeRule * s, bottom + height / 2f, c.Unit, height, HudLookDraw.Faded(look.Text, 0.3f));
            var y1 = top - 6f * s - row1 / 2f;
            HudLookDraw.Font(c, look, look.Name);
            c.Text(c.FitText(name, body, look.BoldText, width - padL - padR - 70f * s), left + padL, y1, body, look.NamesInColour ? UIKitColors.Readable(colour) : look.Text, HudAlign.Left, look.BoldText);
            HudLookDraw.Font(c, look, look.Face);
            Rate(c, look, left + width - padR, y1, body, s, pulse, rate, beat, true);
            var y2 = y1 - row1 / 2f - 2f * s - row2 / 2f;
            var digit = c.TextWidth(look.Figure(100), big, look.BoldFigures);
            c.Text(look.Figure(health), left + padL, y2, big, hpColour, HudAlign.Left, look.BoldFigures);
            var cureWidth = c.TextWidth(look.Percent(100), body, look.BoldFigures) + 22f * s;
            var barLeft = left + padL + digit + 8f * s;
            var barRight = left + width - padR - cureWidth - 8f * s;
            var barWidth = Math.Max(10f * s, barRight - barLeft);
            var healthH = (hd ? 6f : 6f) * s;
            var cureH = 3f * s;
            var by = y2 + (healthH + 2f * s + cureH) / 2f - healthH / 2f;
            if (hd)
            {
                // The pair is held between two upright rules.
                var frame = low ? look.Danger : look.Text;
                var span = healthH + 2f * s + cureH + 4f * s;
                c.Rect(barLeft - 1f * s, y2, 2f * s, span, frame);
                c.Rect(barLeft + barWidth + 1f * s, y2, 2f * s, span, frame);
                barLeft += 6f * s;
                barWidth -= 12f * s;
            }
            HudLookDraw.Bar(c, look, barLeft, by, barWidth, healthH, share, barColour, false, 10, s);
            HudTeammates.Infection(c, look, barLeft, by - healthH / 2f - 2f * s - cureH / 2f, barWidth, cureH, vitals.Infection, s);
            Cure(c, look, left + width - padR, y2, body, s, cure, infection);
        }
        c.End();
    }

    /// <summary>The look's corner shade (<see cref="HudLook.CornerShade"/>): soft dark ellipses centred on the screen's corners and its
    /// bottom middle, half dark at their centre and clear at 72 % of their radius, sized in stage pixels as the look's mockup.</summary>
    private void Shade(HudElement hud, HudLook look)
    {
        var c = _shade;
        if (c == null || !c.Begin()) return;
        if (look.CornerShade)
        {
            var s = HudLookDraw.Stage(c, look);
            var (l, r, t, b) = HudLookDraw.Screen(hud);
            var dark = new Color(0f, 0f, 0f, 0.5f);
            c.Sprite(UIKitSprites.Shade, l, t, 1120f * s, 660f * s, dark);
            c.Sprite(UIKitSprites.Shade, r, t, 960f * s, 1040f * s, dark);
            c.Sprite(UIKitSprites.Shade, l, b, 1040f * s, 440f * s, dark);
            c.Sprite(UIKitSprites.Shade, r, b, 1120f * s, 400f * s, dark);
            c.Sprite(UIKitSprites.Shade, 0f, b, 520f * s, 240f * s, new Color(0f, 0f, 0f, 0.45f));
        }
        c.End();
    }

    /// <summary>The pulse picture and the heart rate, ending at <paramref name="x"/> (or starting there).</summary>
    private static void Rate(HudCanvas c, HudLook look, float x, float y, float px, float s, Sprite? pulse, int rate, float beat, bool rightAligned)
    {
        var colour = HudLookDraw.Faded(look.Text, beat);
        var text = look.Figure(rate);
        if (rightAligned)
        {
            var w = c.Text(text, x, y, px, colour, HudAlign.Right, look.BoldFigures);
            if (pulse != null) c.Icon(pulse, x - w - 11f * s, y, 18f * s, 18f * s, colour);
        }
        else
        {
            if (pulse != null) { c.Icon(pulse, x + 8f * s, y, 18f * s, 18f * s, colour); x += 20f * s; }
            c.Text(text, x, y, px, colour, HudAlign.Left, look.BoldFigures);
        }
    }

    /// <summary>The infection picture and share, right-aligned at <paramref name="right"/>.</summary>
    private static void Cure(HudCanvas c, HudLook look, float right, float y, float px, float s, Sprite? icon, int infection)
    {
        var w = c.Text(look.Percent(infection), right, y, px, look.Infection, HudAlign.Right, look.BoldFigures);
        if (icon != null) c.Icon(icon, right - w - 11f * s, y, 18f * s, 18f * s, look.Infection);
    }

    private string Upper(string name)
    {
        if (!ReferenceEquals(name, _from)) { _from = name; _upper = name.ToUpperInvariant(); }
        return _upper;
    }
}
