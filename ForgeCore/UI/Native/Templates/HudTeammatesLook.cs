using System;
using UnityEngine;

namespace ForgeUI;

public sealed partial class HudTeammates
{
    /// <summary>A whole HUD style (<see cref="HudLook"/>): with one set, the players are cards stacked up from the bottom left, each
    /// three rows: the name and health; the health from the left and the infection from the right as a pair of bars; the primary,
    /// special and tool items as cells (the game's own gear picture over a bar of the ammunition left in the backpack, green, yellow
    /// then red, full with ∞ for an item that needs none), the resource pack as the game's icon of it in its colour with its uses, and the consumable.
    /// A downed player reads 0 with an empty bar in the danger colour; a grabbed player's health bar flashes; a low player's figure and lit
    /// health cells are in the danger colour. Follows the game's Statusbar show and scale settings. Null (default) draws the rows above.</summary>
    public HudLook? Look { get; set; }

    // Stage pixels of a card's columns (cells, pack chip, its count, the consumable) and rows.
    private const float CellW = 44f, CellH = 20f, CellBar = 4f, ConsumableW = 32f, ChipSize = 22f, CountW = 22.5f, Gap = 5f;

    private void TickLook(HudElement hud, HudLook look, float now)
    {
        var c = _canvas!;
        if (!GameHudSettings.Show(HudPart.Statusbar)) { c.End(); return; }
        look = look.Scaled(GameHudSettings.Scale(HudPart.Statusbar));
        HudLookDraw.Begin(c, look);
        var s = HudLookDraw.Stage(c, look);
        var mates = UIKit.Teammates;
        var count = Math.Min(mates.Count, MaxRows);
        if (count == 0) { c.End(); return; }
        var bare = look.Panel == HudPanelStyle.Bare;
        var hd = look.Bar == HudBarStyle.Hatched;
        var cellW = (bare ? 40f : CellW) * s;
        var cellH = (bare ? 18f : CellH) * s;
        var consW = (bare ? 30f : ConsumableW) * s;
        var chip = (bare ? 18f : ChipSize) * s;
        var gap = (bare ? 4f : Gap) * s;
        var padL = (bare ? 0f : look.Stripe > 0f ? 13f : 10f) * s;
        var padR = (bare ? 0f : 10f) * s;
        var row = 3f * cellW + chip + 3f * s + CountW * s + consW + 5f * gap;
        var width = padL + row + padR;
        var nameLine = 18f * s;
        var pairH = 4f + 3f + (bare ? 1f : 2f) + 1f;
        var cardH = (bare ? 0f : 8f) * s + nameLine + 2f * s + pairH * s + 3f * s + cellH + CellBar * s + 2f * s;
        var step = cardH + (bare ? 6f : hd ? 0f : 3f) * s;
        var (screenLeft, _, _, screenBottom) = HudLookDraw.Screen(hud);
        var left = screenLeft + 80f * s;
        var bottom = screenBottom + look.MatesBottom * s;
        var total = count * step - (step - cardH);
        if (hd)
        {
            // One plate behind every card, with a hairline between cards and a rule beside its outer edge.
            c.Plate(left + width / 2f, bottom + total / 2f + 4.5f * s, width, total + 9f * s, 0f, look.Plate);
            if (look.EdgeRule > 0f) c.Rect(left - look.EdgeRule * s, bottom + total / 2f, c.Unit, total + 9f * s, HudLookDraw.Faded(look.Text, 0.3f));
        }
        var flash = ((int)(now / 0.2f) & 1) == 0;
        var body = look.Body * look.Scale;
        var meta = look.Meta * look.Scale;
        for (var i = 0; i < count; i++)
        {
            var mate = mates.Get(i);
            var gear = mate.Gear;
            var top = bottom + total - i * step;
            var down = mate.Downed || !mate.Alive;
            var grabbed = mate.Held == PlayerHold.Grabbed;
            var low = !down && mate.Health < HudLookDraw.LowHealth;
            var colour = UIKit.PlayerColour(mate.Slot);
            if (!bare && !hd) c.Plate(left + width / 2f, top - cardH / 2f, width, cardH, 0f, look.Plate);
            if (!bare && look.Stripe > 0f) c.Rect(left + look.Stripe * s / 2f, top - cardH / 2f, look.Stripe * s, cardH, colour);
            if (hd && i > 0) c.Rect(left + width / 2f, top + (step - cardH) / 2f, width - 20f * s, c.Unit, HudLookDraw.Faded(look.Text, 0.12f));
            var x = left + padL;
            var y = top - (bare ? 0f : 3f * s) - nameLine / 2f;
            // Row 1: the name (a dot before it, or in the player's colour), then the health.
            if (look.NameDot)
            {
                c.Plate(x + 3f * s, y, 6f * s, 6f * s, 1.8f * s, colour);
                x += 12f * s;
            }
            var health = down ? 0 : (int)MathF.Round(Ease.Clamp01(mate.Health) * 100f);
            var healthText = look.Figure(health);
            var healthWidth = Math.Max(28f * s, c.TextWidth(healthText, body, look.BoldFigures));
            var nameRoom = (bare ? 130f : left + width - padR - healthWidth - 8f * s - x) * 1f;
            var name = Name(mate.Name, look, i);
            HudLookDraw.Font(c, look, look.Name);
            var shownName = c.FitText(name, body, look.BoldText, Math.Min(nameRoom, 130f * s));
            var nameWidth = c.Text(shownName, x, y, body, look.NamesInColour ? UIKitColors.Readable(colour) : look.Text, HudAlign.Left, look.BoldText);
            HudLookDraw.Font(c, look, look.Face);
            var healthColour = down || low ? look.Danger : look.Text;
            if (bare) c.Text(healthText, x + Math.Max(nameWidth, 58f * s) + 8f * s, y, body, healthColour, HudAlign.Left, look.BoldFigures);
            else c.Text(healthText, left + width - padR, y, body, healthColour, HudAlign.Right, look.BoldFigures);
            // Row 2: the pair of bars over the card's width.
            var barLeft = left + padL;
            var barWidth = row;
            var hy = y - nameLine / 2f - 2f * s - 2f * s;
            var normal = look.Text;
            var barColour = down || low ? look.Danger : grabbed && flash ? look.Danger : normal;
            HudLookDraw.Bar(c, look, barLeft, hy, barWidth, (bare ? 3f : 4f) * s, down ? 0f : mate.Health, barColour, false, 10, s);
            var iy = hy - (bare ? 3f : 4f) * s - 0.5f * s;
            if (mate.Infection >= 0f) Infection(c, look, barLeft, iy, barWidth, 3f * s, mate.Infection, s);
            // Row 3: the item cells, the pack chip and its uses, the consumable.
            var cy = iy - 3.5f * s - cellH / 2f;
            var cx = barLeft;
            Item(c, look, gear.Primary, cx, cy, cellW, cellH, s); cx += cellW + gap;
            Item(c, look, gear.Special, cx, cy, cellW, cellH, s); cx += cellW + gap;
            Item(c, look, gear.Tool, cx, cy, cellW, cellH, s); cx += cellW + gap;
            if (gear.Pack != ResourcePackKind.None)
            {
                HudLookDraw.PackIcon(c, look, cx + chip / 2f, cy, chip, gear.Pack);
                c.Text(look.Times(gear.PackUses), cx + chip + 3f * s, cy, meta, look.Text, HudAlign.Left, look.BoldFigures);
            }
            cx += chip + 3f * s + CountW * s + gap;
            if (gear.Consumable != null || gear.Consumables > 0)
                HudLookDraw.Cell(c, look, cx, cy, consW, cellH, gear.Consumable, -1f, false, s);
        }
        c.End();
    }

    private static void Item(HudCanvas c, HudLook look, TeammateItem item, float left, float y, float width, float height, float s)
    {
        if (!item.Present) { HudLookDraw.Cell(c, look, left, y, width, height, null, -1f, false, s); return; }
        HudLookDraw.Cell(c, look, left, y, width, height, item.Icon, item.Ammo, item.Infinite, s);
    }

    /// <summary>The infection bar, filled from the right: cells in a cell look, otherwise a plain bar. Its track is the neutral
    /// <see cref="HudLook.Line"/>, so no infection does not read as a second full bar.</summary>
    internal static void Infection(HudCanvas c, HudLook look, float left, float y, float width, float height, float value, float s)
    {
        if (look.Bar == HudBarStyle.Cells) { HudLookDraw.Bar(c, look, left, y, width, height, value, look.Infection, true, 10, s, look.Line); return; }
        value = Ease.Clamp01(value);
        c.Rect(left + width / 2f, y, width, height, look.Line);
        if (value > 0f) c.Rect(left + width - width * value / 2f, y, width * value, height, look.Infection);
    }

    private readonly string[] _upperOf = new string[MaxRows], _upperFrom = new string[MaxRows];

    private string Name(string name, HudLook look, int row)
    {
        if (!look.UpperNames) return name;
        if (!ReferenceEquals(_upperFrom[row], name)) { _upperFrom[row] = name; _upperOf[row] = name.ToUpperInvariant(); }
        return _upperOf[row];
    }
}
