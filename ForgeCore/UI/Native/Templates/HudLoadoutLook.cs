using System;
using System.Collections.Generic;
using Player;
using UnityEngine;

namespace ForgeUI;

public sealed partial class HudLoadout
{
    /// <summary>A whole HUD style (<see cref="HudLook"/>): with one set, the list stands in the top right corner: the held slot first, a
    /// panel with its key, name and picture over the magazine count, the reserve rounds and a bar of the magazine (it never moves when the
    /// player switches) and, while the game reloads it, a reload bar under that; then every other slot in the game's slot order as a
    /// compact row (its key, its picture, its kind and what it has left: the reserve rounds of a gun, the share of a tool or pack, the
    /// count of a consumable, "–" for melee); the player's deployed sentry adds a row with its ammunition, a carried object a row with
    /// its name and the key that drops it. Follows the game's Inventory show and scale settings. Null (default) draws the cards above.</summary>
    public HudLook? Look { get; set; }

    /// <summary>The bottom of the last list a look drew (after its last row's gap), in 1080p pixels from the top of the screen; NaN
    /// before one was drawn, 0 while the game's Inventory setting hides it. The resupply feed stacks under it.</summary>
    internal static float LookListBottom { get; private set; } = float.NaN;

    private readonly LookSprite _carryIcon = new("symbol_carry_item"), _ammoIcon = new("symbol_ammo_bullet");

    private void TickLook(HudElement hud, HudLook look, float now)
    {
        var c = _canvas!;
        if (!GameHudSettings.Show(HudPart.Inventory)) { LookListBottom = 0f; c.End(); return; }
        look = look.Scaled(GameHudSettings.Scale(HudPart.Inventory));
        HudLookDraw.Begin(c, look);
        var s = HudLookDraw.Stage(c, look);
        var inventory = UIKit.Inventory;
        var count = Math.Min(inventory.Count, MaxRows);
        var (_, screenRight, screenTop, _) = HudLookDraw.Screen(hud);
        var right = screenRight - 80f * s;
        var y = screenTop - 44f * s;
        var listTop = y;
        var bare = look.Panel == HudPanelStyle.Bare;
        var hd = look.Bar == HudBarStyle.Hatched;
        var rowH = (bare ? 24f : hd ? 28f : 30f) * s;
        var gap = (bare ? 7f : hd ? 3f : 4f) * s;
        var reload = inventory.ReloadProgress;
        // The held slot on top, so its figures stay put; the other slots under it in the game's order.
        var held = -1;
        for (var i = 0; i < count && held < 0; i++) if (inventory.Row(i).Selected) held = i;
        if (held >= 0)
        {
            var h = HeldHeight(look, s, reload >= 0f);
            Held(c, look, RowOf(inventory, held), right, y, h, s, reload);
            y -= h + gap;
        }
        for (var i = 0; i < count; i++)
        {
            if (i == held) continue;
            y -= Row(c, look, RowOf(inventory, i), right, y, rowH, s) + gap;
        }
        if (look.EdgeRule > 0f && count > 0)
        {
            // The side rule runs the height the held panel and the rows took.
            var height = listTop - y;
            c.Rect(right + look.EdgeRule * s, listTop - height / 2f, c.Unit, height, HudLookDraw.Faded(look.Text, 0.3f));
        }
        if (inventory.SentryAmmo >= 0f)
        {
            Sprite? tool = null;
            for (var i = 0; i < count && tool == null; i++) if (inventory.Row(i).Slot == InventorySlot.GearClass) tool = inventory.Row(i).Icon;
            var value = look.Percent((int)MathF.Round(inventory.SentryAmmo * 100f));
            Extra(c, look, right, y - rowH / 2f, rowH, s, tool != null ? IconSilhouette.Of(tool) : null, 44f, look.Tool, UIKit.Kit.Text("loadout.sentry"), value, "", _ammoIcon.Get(look));
            y -= rowH + gap;
        }
        if (inventory.Carrying)
        {
            Extra(c, look, right, y - rowH / 2f, rowH, s, _carryIcon.Get(look), 22f, look.Objective, inventory.CarryName, UIKit.Kit.Text("loadout.drop"), inventory.CarryDropKey, null);
            y -= rowH + gap;
        }
        LookListBottom = (screenTop - y) / c.Unit;
        c.Alpha = 1f;
        c.End();
    }

    private static float HeldHeight(HudLook look, float s, bool reloading)
    {
        var bare = look.Panel == HudPanelStyle.Bare;
        var hd = look.Bar == HudBarStyle.Hatched;
        var top = bare ? 22f + 40f + 4f : hd ? 40f : 36f;
        var figures = look.Hero;
        var bar = hd ? 12f : bare ? 3f : 7f;
        var pad = bare ? 4f : hd ? 18f : 20f;
        return (pad + top + 2f + figures + (bare ? 10f : 7f) + bar + (reloading ? 6f + ReloadHeight(look) : 0f)) * s;
    }

    /// <summary>The reload bar's height in stage pixels: a hairline in a bare look.</summary>
    private static float ReloadHeight(HudLook look) => look.Panel == HudPanelStyle.Bare ? 1f : look.Bar == HudBarStyle.Hatched ? 3f : 4f;

    /// <summary>A row under the list centred on <paramref name="cy"/>, ending at <paramref name="right"/>: a picture
    /// <paramref name="iconWidth"/> wide in <paramref name="tint"/>, a label, and at the right end a value (after a small picture) or a
    /// key the player presses and what it does.</summary>
    private static void Extra(HudCanvas c, HudLook look, float right, float cy, float h, float s, Sprite? icon, float iconWidth, Color tint,
        string label, string value, string key, Sprite? valueIcon)
    {
        var bare = look.Panel == HudPanelStyle.Bare;
        var w = look.ExtraWidth * s;
        if (!bare) c.Plate(right - w / 2f, cy, w, h, 0f, look.PlateLight);
        else c.Rect(right - w / 2f, cy - h / 2f, w, c.Unit, look.Line);
        var body = look.Body * look.Scale;
        var x = right - w + (bare ? 0f : 10f) * s;
        if (icon != null) { c.Icon(icon, x + iconWidth * s / 2f, cy, iconWidth * s, h - 6f * s, tint); x += (iconWidth + 8f) * s; }
        var rx = right - (bare ? 0f : 12f) * s;
        if (value.Length > 0) rx -= c.Text(value, rx, cy, body, look.Text, HudAlign.Right, look.BoldFigures);
        if (valueIcon != null) { c.Icon(valueIcon, rx - 13f * s, cy, 18f * s, 18f * s, look.Dim); rx -= 22f * s; }
        if (key.Length > 0)
        {
            var size = 20f * s;
            var width = look.Keys == HudKeyStyle.Outline ? Math.Max(size, c.TextWidth(key, look.Meta * look.Scale, true) + 8f * s) : HudLookDraw.Key(c, look, key, 0f, 0f, size, s, false, true);
            HudLookDraw.LightKey(c, look, key, rx - 4f * s - width / 2f, cy, size, s, look.Meta * look.Scale);
            rx -= width + 4f * s;
        }
        HudLookDraw.Font(c, look, look.Label);
        var namePx = bare ? look.Meta * look.Scale : body;
        var room = rx - 8f * s - x;
        if (room > 10f * s) c.Text(c.FitText(label, namePx, false, room), x, cy, namePx, look.Dim, HudAlign.Left, false);
        HudLookDraw.Font(c, look, look.Face);
    }

    private readonly List<string> _nameLines = new();
    private string _wrappedName = "";
    private float _wrappedRoom = -1f, _wrappedPx = -1f;

    /// <summary>A compact row from its top at <paramref name="top"/>, ending at <paramref name="right"/>, at least <paramref name="h"/>
    /// high; returns its height. Its kind is never cut: a kind wider than its room (the game's "DEPLOYED" before a sentry's name) wraps
    /// and the row grows to hold it.</summary>
    private float Row(HudCanvas c, HudLook look, in InventoryRow r, float right, float top, float h, float s)
    {
        var bare = look.Panel == HudPanelStyle.Bare;
        var baseH = h;
        var w = look.SlotWidth * s;
        var left = right - w;
        var body = look.Body * look.Scale;
        var slot = (int)r.Slot;
        var locked = (uint)slot < SlotKinds && _locked[slot];
        var x = left + (bare ? 0f : 8f) * s;
        var keyX = x;
        if (!locked && r.Key.Length > 0) x += HudLookDraw.Key(c, look, r.Key, 0f, 0f, 20f * s, s, false, true) + 8f * s;
        // The pack's icon fills the picture column as a weapon's picture does: the row's height less 3 stage pixels each side.
        var iw = (bare ? 44f : 60f) * s;
        var picture = r.Slot == InventorySlot.ResourcePack || r.Icon != null && IconSilhouette.Of(r.Icon) != null;
        var iconX = x;
        if (picture) x += iw + 8f * s;
        var value = Value(look, r);
        var valueWidth = value.Length > 0 ? c.TextWidth(value, body, look.BoldFigures) : 0f;
        var name = r.Kind.Length > 0 ? r.Kind : r.Name;
        HudLookDraw.Font(c, look, look.Label);
        var room = right - (bare ? 0f : 12f) * s - valueWidth - 8f * s - x;
        // The name in the label face: Meta where that is the serif of the bare look (as its mockup), Body otherwise.
        var namePx = bare ? look.Meta * look.Scale : body;
        var lines = 1;
        if (room > 10f * s && c.TextWidth(name, namePx, false) > room)
        {
            if (!ReferenceEquals(name, _wrappedName) || room != _wrappedRoom || namePx != _wrappedPx)
            {
                _wrappedName = name;
                _wrappedRoom = room;
                _wrappedPx = namePx;
                _nameLines.Clear();
                c.Wrap(name, namePx, false, room, _nameLines);
            }
            lines = Math.Max(1, _nameLines.Count);
        }
        var lineH = namePx * 1.2f;
        h = Math.Max(h, lines * lineH + 6f * s);
        var cy = top - h / 2f;
        if (!bare) c.Plate(right - w / 2f, cy, w, h, 0f, look.PlateLight);
        else c.Rect(right - w / 2f, cy - h / 2f, w, c.Unit, look.Line);
        if (room > 10f * s)
        {
            if (lines == 1) c.Text(name, x, cy, namePx, look.Dim, HudAlign.Left, false);
            else
                for (var i = 0; i < lines; i++)
                    c.Text(_nameLines[i], x, cy + (lines - 1) * lineH / 2f - i * lineH, namePx, look.Dim, HudAlign.Left, false);
        }
        HudLookDraw.Font(c, look, look.Face);
        if (!locked && r.Key.Length > 0) HudLookDraw.Key(c, look, r.Key, keyX + 10f * s, cy, 20f * s, s, false);
        if (r.Slot == InventorySlot.ResourcePack) HudLookDraw.PackIcon(c, look, iconX + iw / 2f, cy, baseH - 6f * s, PackKind());
        else if (picture) c.Icon(IconSilhouette.Of(r.Icon!)!, iconX + iw / 2f, cy, iw, baseH - 6f * s, look.Text);
        if (value.Length > 0) c.Text(value, right - (bare ? 0f : 12f) * s, cy, body, KindColour(look, r.Slot), HudAlign.Right, look.BoldFigures);
        return h;
    }

    /// <summary>The held slot's panel from its top at <paramref name="top"/>, ending at <paramref name="right"/>.</summary>
    private void Held(HudCanvas c, HudLook look, in InventoryRow r, float right, float top, float h, float s, float reload)
    {
        var bare = look.Panel == HudPanelStyle.Bare;
        var hd = look.Bar == HudBarStyle.Hatched;
        var w = look.HeldWidth * s;
        var left = right - w;
        HudLookDraw.Panel(c, look, left, top, w, h, s, true);
        var padX = (bare ? 0f : 14f) * s;
        var padTop = (bare ? 0f : hd ? 8f : 9f) * s;
        var body = look.Body * look.Scale;
        var hero = look.Hero * look.Scale;
        var em = look.Em * look.Scale;
        var picture = r.Icon != null ? IconSilhouette.Of(r.Icon) : null;
        float figuresTop;
        if (bare)
        {
            // The picture on a row of its own at the right, then the key and name right-aligned.
            // A pack has no picture of the game's (its item picture comes out empty): its icon takes the picture's place.
            if (r.Slot == InventorySlot.ResourcePack) HudLookDraw.PackIcon(c, look, right - 20f * s, top - 20f * s, 40f * s, PackKind());
            else if (picture != null) c.Icon(picture, right - 80f * s, top - 20f * s, 160f * s, 40f * s, look.Text);
            var ny = top - 44f * s - 11f * s;
            var keyWidth = r.Key.Length > 0 ? HudLookDraw.Key(c, look, r.Key, 0f, 0f, 20f * s, s, true, true) : 0f;
            if (keyWidth > 0f) HudLookDraw.Key(c, look, r.Key, right - keyWidth / 2f, ny, 20f * s, s, true);
            HudLookDraw.Font(c, look, look.Label);
            var nameRight = right - keyWidth - 9f * s;
            c.Text(c.FitText(r.Name, body, true, w - keyWidth - 9f * s), nameRight, ny, body, look.Text, HudAlign.Right, true);
            HudLookDraw.Font(c, look, look.Face);
            figuresTop = ny - 11f * s - 2f * s;
        }
        else
        {
            var ty = top - padTop - (hd ? 20f : 18f) * s;
            var x = left + padX;
            if (r.Key.Length > 0) x += HudLookDraw.Key(c, look, r.Key, x + 10f * s, ty, 20f * s, s, true) + 10f * s;
            var pw = 80f * s;
            var ph = (hd ? 40f : 44f) * s;
            if (r.Slot == InventorySlot.ResourcePack) HudLookDraw.PackIcon(c, look, right - padX - ph / 2f, ty, ph, PackKind());
            else if (picture != null) c.Icon(picture, right - padX - pw / 2f, ty, pw, ph, look.Text);
            c.Text(c.FitText(r.Name, body, true, right - padX - pw - 10f * s - x), x, ty, body, look.Text, HudAlign.Left, true);
            figuresTop = top - padTop - (hd ? 40f : 36f) * s - 2f * s;
        }
        // The magazine (or the share, the count, the melee stamina) large, the reserve rounds after it.
        var share = Share(r);
        var tone = share >= 0f && share < 0.2f ? (bare ? look.Danger : look.Warn) : look.Text;
        var big = Big(look, r);
        var fy = figuresTop - hero / 2f;
        var reserve = r.Clip >= 0 && r.Reserve >= 0 && !r.Infinite ? look.Figure(r.Reserve) : "";
        var ammo = _ammoIcon.Get(look);
        if (bare)
        {
            var rx = right;
            if (reserve.Length > 0)
            {
                rx -= c.Text(reserve, rx, fy - hero * 0.18f, em, look.Text, HudAlign.Right, false) + 4f * s;
                if (ammo != null) { c.Icon(ammo, rx - 9f * s, fy - hero * 0.18f, 18f * s, 18f * s, look.Dim); rx -= 22f * s; }
                rx -= 12f * s;
            }
            if (big.Length > 0) c.Text(big, rx, fy, hero, tone, HudAlign.Right, look.BoldFigures);
        }
        else
        {
            var x = left + padX;
            if (big.Length > 0) x += c.Text(big, x, fy, hero, tone, HudAlign.Left, look.BoldFigures) + 12f * s;
            if (reserve.Length > 0)
            {
                var ry = fy - hero * 0.16f;
                if (hd) x += c.Text("×", x, ry, look.Meta * look.Scale, HudLookDraw.Faded(look.Text, 0.7f), HudAlign.Left, false);
                else if (ammo != null) { c.Icon(ammo, x + 9f * s, ry, 18f * s, 18f * s, look.Dim); x += 22f * s; }
                c.Text(reserve, x, ry, em, hd ? look.Text : look.Dim, HudAlign.Left, true);
            }
        }
        // A bar of the magazine (or of the share) along the bottom.
        var barTop = fy - hero / 2f - (bare ? 10f : 7f) * s;
        var barWidth = w - 2f * padX;
        if (reload >= 0f)
        {
            // The game's reload under the magazine bar: a faint track filling as the reload runs.
            var rh = ReloadHeight(look) * s;
            var ry = barTop - (hd ? 12f : bare ? 3f : 7f) * s - 6f * s - rh / 2f;
            c.Rect(left + padX + barWidth / 2f, ry, barWidth, rh, new Color(1f, 1f, 1f, 0.18f));
            if (reload > 0f) c.Rect(left + padX + barWidth * reload / 2f, ry, barWidth * reload, rh, bare || hd ? look.Text : look.Accent);
        }
        if (share < 0f) return;
        if (hd)
        {
            // Hatched-look magazine: one narrow upright cell per round (up to 30).
            var n = r.ClipSize > 0 && r.Clip >= 0 ? Math.Min(r.ClipSize, 30) : 10;
            var cell = 4f * s;
            var step = 7f * s;
            var lit = (int)MathF.Round(share * n);
            for (var k = 0; k < n && left + padX + k * step + cell <= right - padX; k++)
                c.Rect(left + padX + k * step + cell / 2f, barTop - 6f * s, cell, 12f * s, k < lit ? look.Text : HudLookDraw.Faded(look.Text, 0.16f));
            return;
        }
        var cells = r.ClipSize > 0 && r.Clip >= 0 ? Math.Min(r.ClipSize, 30) : 10;
        var height = (bare ? 3f : 7f) * s;
        HudLookDraw.Bar(c, look, left + padX, barTop - height / 2f, barWidth, height, share, look.Text, false, cells, s);
    }

    /// <summary>The held slot's share for its bar: the magazine of a gun, the reserve share of a tool or pack, the melee stamina; −1 for none.</summary>
    private static float Share(in InventoryRow r)
    {
        if (r.Slot == InventorySlot.GearMelee) return r.Stamina;
        if (r.Infinite) return 1f;
        if (r.ClipSize > 0 && r.Clip >= 0) return Ease.Clamp01(r.Clip / (float)r.ClipSize);
        return r.ReserveRel >= 0f ? Ease.Clamp01(r.ReserveRel) : -1f;
    }

    /// <summary>The held slot's large figure.</summary>
    private static string Big(HudLook look, in InventoryRow r)
    {
        // A melee weapon has no count: its panel shows the name and the stamina bar only.
        if (r.Slot == InventorySlot.GearMelee) return "";
        if (r.Infinite) return "∞";
        if (r.Slot is InventorySlot.Consumable or InventorySlot.ConsumableHeavy or InventorySlot.InPocket or InventorySlot.Pickup)
            return r.Reserve >= 0 ? look.Times(r.Reserve) : r.Clip >= 0 ? look.Times(r.Clip) : "";
        if (r.Clip >= 0) return look.Figure(r.Clip);
        if (r.ReserveRel >= 0f) return look.Percent((int)MathF.Round(r.ReserveRel * 100f));
        return "";
    }

    /// <summary>A compact row's value: a gun's reserve rounds, a tool's or pack's share, a consumable's count.</summary>
    private static string Value(HudLook look, in InventoryRow r)
    {
        if (r.Slot == InventorySlot.GearMelee) return "–";
        if (r.Infinite) return "∞";
        switch (r.Slot)
        {
            case InventorySlot.GearClass:
            case InventorySlot.ResourcePack:
                return r.ReserveRel >= 0f ? look.Percent((int)MathF.Round(r.ReserveRel * 100f)) : "";
            case InventorySlot.Consumable:
            case InventorySlot.ConsumableHeavy:
            case InventorySlot.InPocket:
            case InventorySlot.Pickup:
                return r.Reserve >= 0 ? look.Times(r.Reserve) : r.Clip >= 0 ? look.Times(r.Clip) : "";
            default:
                return r.Reserve >= 0 ? look.Figure(r.Reserve) : r.Clip >= 0 ? look.Figure(r.Clip) : "";
        }
    }

    private static Color KindColour(HudLook look, InventorySlot slot) => slot switch
    {
        InventorySlot.GearClass => look.Tool,
        InventorySlot.GearStandard or InventorySlot.GearSpecial => look.Dim,
        _ => look.Text,
    };

    private int _packVersion = -1;
    private ResourcePackKind _packKind;

    /// <summary>The local pack's kind: the game's pack type of the carried pack item, read again only when the list changes.</summary>
    private ResourcePackKind PackKind()
    {
        var version = UIKit.Inventory.Version;
        if (version != _packVersion) { _packVersion = version; _packKind = ReadPackKind(); }
        return _packKind;
    }

    private static ResourcePackKind ReadPackKind()
    {
        try
        {
            var pack = PlayerBackpackManager.LocalBackpack;
            if (pack != null && pack.TryGetBackpackItem(InventorySlot.ResourcePack, out var item) && item?.Instance?.TryCast<Gear.ResourcePackFirstPerson>() is { } first)
                return TeammateGearReading.KindOf(first.m_packType);
        }
        catch (Exception error) { Plugin.Error("ui-loadout-pack-kind-unreadable", "The held resource pack's kind could not be read; it is drawn without its icon: " + error); }
        return ResourcePackKind.None;
    }
}
