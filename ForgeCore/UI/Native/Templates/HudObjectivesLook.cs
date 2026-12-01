using System;
using UnityEngine;

namespace ForgeUI;

/// <summary>Which parts of the game's objectives a <see cref="HudObjectives"/> with a <see cref="HudObjectives.Look"/> draws, so one
/// look can place them apart: the list in the top left, the timer under the compass, the warden intel at the left middle.</summary>
[Flags]
public enum ObjectiveParts : byte { List = 1, Timer = 2, Intel = 4, All = List | Timer | Intel }

public sealed partial class HudObjectives
{
    /// <summary>A whole HUD style (<see cref="HudLook"/>): with one set, the objectives are a panel in the top left (the layer tag and
    /// zone, the objective, its steps), the timer a panel under the compass and the warden intel a panel at the left middle that comes
    /// and goes as the game flashes it; which of them this element draws is <see cref="Parts"/>. No objective text is cut: every line
    /// wraps and the panel grows to hold it. The tag is light text on a dark chip of the danger colour. The list and timer follow the
    /// game's Objective show and scale settings, the intel its Intel ones. The game's map prompt is not drawn. Null (default) draws the
    /// lines above.</summary>
    public HudLook? Look { get; set; }

    private HudLook? _laidLook;

    /// <summary>The parts drawn with a <see cref="Look"/>; default all.</summary>
    public ObjectiveParts Parts { get; set; } = ObjectiveParts.All;

    private const float ListWidth = 400f, ListPadL = 16f, ListPadR = 18f;
    private readonly LookSprite _intelIcon = new("icon_objective_maze");

    private void TickLook(HudElement hud, HudLook baseLook, float now)
    {
        var c = _canvas!;
        var showList = GameHudSettings.Show(HudPart.Objective);
        var look = baseLook.Scaled(GameHudSettings.Scale(HudPart.Objective));
        var intelLook = baseLook.Scaled(GameHudSettings.Scale(HudPart.Intel));
        HudLookDraw.Begin(c, look, look.Prose);
        var s = HudLookDraw.Stage(c, look);
        var u = c.Unit;
        var objectives = UIKit.Objectives;
        var (screenLeft, _, screenTop, _) = HudLookDraw.Screen(hud);
        var bare = look.Panel == HudPanelStyle.Bare;
        var hd = look.Bar == HudBarStyle.Hatched;
        if ((Parts & ObjectiveParts.List) != 0)
        {
            // The line model is the plain template's (its de-duplication of what the game repeats), laid in the look's sizes.
            // The type scale of the mockup: tag and title Meta (the Helldivers tag Body), the objective Em (Helldivers Body), steps Body.
            TextPx = (hd ? look.Body : look.Em) * look.Scale;
            SubPx = look.Body * look.Scale;
            HeaderPx = look.Meta * look.Scale;
            TagPx = (hd ? look.Body : look.Meta) * look.Scale;
            Width = (ListWidth - ListPadL - ListPadR) * look.Scale;
            Cut = false;
            TagSpace = bare || hd ? 12f : 34f;
            // Laid again for another look too: its fonts change the widths even where its sizes do not.
            if (objectives.Version != _version || _px != TextPx || _width != Width || _unit != u || !ReferenceEquals(_laidLook, look))
            {
                _unit = u;
                _laidLook = look;
                Lay(objectives, now, u);
            }
            if (showList) List(c, look, objectives, screenLeft + 80f * s, screenTop - 44f * s, s, bare, hd);
        }
        if (showList && (Parts & ObjectiveParts.Timer) != 0 && objectives.TimerActive && (objectives.TimerText.Length > 0 || objectives.TimerTitle.Length > 0))
            Timer(c, look, objectives, screenTop - look.TimerTop * s, s, bare, hd);
        if ((Parts & ObjectiveParts.Intel) != 0 && GameHudSettings.Show(HudPart.Intel))
        {
            var si = HudLookDraw.Stage(c, intelLook);
            c.Font = intelLook.Prose;
            Intel(c, intelLook, now, screenLeft + 80f * si, screenTop - 366f * si, si, bare, hd);
        }
        c.End();
    }

    private void List(HudCanvas c, HudLook look, GameObjectives objectives, float left, float top, float s, bool bare, bool hd)
    {
        if (_text.Count == 0) return;
        var width = ListWidth * s;
        var header = look.Meta * look.Scale;
        var main = (hd ? look.Body : look.Em) * look.Scale;
        var step = look.Body * look.Scale;
        // Heights first: tag row, objective lines, step lines.
        var height = (bare ? 0f : 12f + 14f) * s;
        for (var i = 0; i < _text.Count; i++) height += Height(_kind[i], look, s, i);
        if (!hd) HudLookDraw.Panel(c, look, left, top, width, height, s, true);
        else c.Plate(left + width / 2f, top - height / 2f, width, height, 0f, look.Plate);
        if (look.EdgeRule > 0f) c.Rect(left - look.EdgeRule * s, top - height / 2f, c.Unit, height, HudLookDraw.Faded(look.Text, 0.3f));
        var x = left + (bare ? 0f : ListPadL) * s;
        var y = top - (bare ? 0f : 12f) * s;
        var first = true;
        for (var i = 0; i < _text.Count; i++)
        {
            var kind = _kind[i];
            var line = Height(kind, look, s, i);
            var cy = y - line / 2f;
            if (kind is >= 1 and <= 3 || kind == 0)
            {
                var tx = x;
                c.Tracking = look.TitleTracking;
                if (_text[i].Length > 0 && kind != 0)
                {
                    c.Font = hd ? look.Name : look.Label;
                    var tagPx = hd ? look.Body * look.Scale : header;
                    var tw = c.TextWidth(_text[i], tagPx, true);
                    if (!bare && !hd)
                    {
                        // Light text on a dark chip of the danger colour: readable on a bright wall and on the dark plate.
                        c.Plate(tx + tw / 2f + 12f * s, cy, tw + 24f * s, line - 2f * s, 0f, TagChip(look));
                        c.Text(_text[i], tx + 12f * s, cy, tagPx, look.Text, HudAlign.Left, true);
                        tx += tw + 34f * s;
                    }
                    else tx += c.Text(_text[i], tx, cy, tagPx, look.Danger, HudAlign.Left, true) + 12f * s;
                    c.Font = look.Prose;
                }
                var suffix = kind == 0 ? _text[i] : _suffix[i];
                if (suffix.Length > 0) c.Text(suffix, tx, cy, header, look.Dim, HudAlign.Left, false);
                c.Tracking = 0f;
            }
            else if (kind == 4)
            {
                c.Font = look.Prose;
                c.Text(_text[i], x, cy, main, look.Text, HudAlign.Left, look.BoldText);
            }
            else
            {
                // A step: the current one leads with a short bar in the accent.
                if (first)
                {
                    if (hd) { HudLookDraw.Box(c, x + 6f * s, cy, 12f * s, 12f * s, 1.5f * s, look.Objective); c.Rect(x + 6f * s, cy, 6f * s, 6f * s, look.Objective); }
                    else c.Rect(x + 3f * s + 7f * s, cy, 14f * s, bare ? c.Unit : 4f * s, look.Accent);
                }
                c.Font = look.Face;
                c.Text(_text[i], x + 26f * s, cy, step, hd && first ? look.Objective : look.Text, HudAlign.Left, false);
                c.Font = look.Prose;
                first = false;
            }
            y -= line;
        }
    }

    private float Height(byte kind, HudLook look, float s, int index) => kind switch
    {
        0 or 1 or 2 or 3 => ((look.Bar == HudBarStyle.Hatched ? look.Body : look.Meta) + 10f) * s,
        4 => ((look.Bar == HudBarStyle.Hatched ? look.Body : look.Em) * 1.25f + (index > 0 && _kind[index - 1] != 4 ? 6f : 0f)) * s,
        _ => (look.Body + 8f + (index > 0 && _kind[index - 1] == 4 ? 6f : 0f)) * s,
    };

    /// <summary>The tag chip: the danger colour at a little over half its brightness, opaque (white on it reads at about 6:1).</summary>
    private static Color TagChip(HudLook look) => new(look.Danger.r * 0.55f, look.Danger.g * 0.55f, look.Danger.b * 0.55f, 1f);

    private void Timer(HudCanvas c, HudLook look, GameObjectives objectives, float cy, float s, bool bare, bool hd)
    {
        var meta = look.Meta * look.Scale;
        var big = look.Big * look.Scale;
        var title = objectives.TimerTitle;
        var value = objectives.TimerText;
        c.Font = look.Label;
        c.Tracking = look.TitleTracking;
        var tw = title.Length > 0 ? c.TextWidth(title, meta, false) : 0f;
        c.Font = hd ? look.Name : look.Face;
        c.Tracking = look.NameTracking;
        var vw = value.Length > 0 ? c.TextWidth(value, big, look.BoldFigures) : 0f;
        if (bare)
        {
            // Stacked and centred: the title over the value.
            c.Font = look.Label;
            c.Tracking = look.TitleTracking;
            if (tw > 0f) c.Text(title, 0f, cy + big * 0.5f * c.Unit, meta, look.Dim, HudAlign.Centre, false);
            c.Font = look.Face;
            c.Tracking = look.NameTracking;
            if (vw > 0f) c.Text(value, 0f, cy - meta * 0.3f * c.Unit, big, look.Warn, HudAlign.Centre, false);
            c.Tracking = 0f;
            return;
        }
        var height = (big / look.Scale * 1.1f + 6f) * s;
        var width = tw + vw + (tw > 0f && vw > 0f ? 14f * s : 0f) + (hd ? 28f : 44f) * s;
        var left = -width / 2f;
        HudLookDraw.Panel(c, look, left, cy + height / 2f, width, height, s, true);
        var x = left + (hd ? 14f : 22f) * s;
        c.Font = look.Label;
        c.Tracking = look.TitleTracking;
        if (tw > 0f) x += c.Text(title, x, cy, meta, look.Objective, HudAlign.Left, false) + 14f * s;
        c.Font = hd ? look.Name : look.Face;
        c.Tracking = look.NameTracking;
        if (vw > 0f) c.Text(value, x, cy, big, hd ? look.Warn : look.Text, HudAlign.Left, look.BoldFigures);
        c.Tracking = 0f;
        c.Font = look.Prose;
    }

    private void Intel(HudCanvas c, HudLook look, float now, float left, float top, float s, bool bare, bool hd)
    {
        var intel = UIKit.Intel;
        var em = look.Em * look.Scale;
        var meta = look.Meta * look.Scale;
        var width = ListWidth * s;
        if (intel.Version != _intelVersion || _intelUnit != c.Unit)
        {
            if (intel.Version != _intelVersion) { _intelUntil = now + Math.Max(1f, intel.Duration); _intelFrom = now; }
            _intelVersion = intel.Version;
            _intelUnit = c.Unit;
            var canvas = c;
            var u = c.Unit;
            TextWrap.Lines(RichText.Plain(RichText.StripTags(intel.Text)).Trim(), t => canvas.TextWidth(t, em, true) / u, (ListWidth - 34f) * look.Scale, 3, _intelLines);
        }
        if (now >= _intelUntil || _intelLines.Count == 0) return;
        var age = now - _intelFrom;
        var left2 = _intelUntil - now;
        c.Alpha = Ease.Clamp01(age / 0.3f) * Ease.Clamp01(left2 / 0.6f);
        var line = look.Em * 1.25f * s;
        var height = (bare ? 12f : 20f) * s + (look.Meta + 6f) * s + _intelLines.Count * line;
        if (bare)
        {
            var rule = HudLookDraw.Faded(look.Text, 0.5f);
            c.Rect(left + width / 2f, top, width, c.Unit, rule);
            c.Rect(left + width / 2f, top - height, width, c.Unit, rule);
        }
        else
        {
            c.Plate(left + width / 2f, top - height / 2f, width, height, 0f, look.Plate);
            if (hd) c.Rect(left + 2f * s, top - height / 2f, 4f * s, height, look.Text);
            else if (look.Brackets) HudLookDraw.Brackets(c, look.Text, left, top, width, height, s, 0f);
        }
        var x = left + (bare ? 0f : hd ? 16f : 16f) * s;
        var y = top - (bare ? 6f : 9f) * s - (look.Meta + 6f) * s / 2f;
        c.Font = hd ? look.Name : look.Label;
        var label = UIKit.Kit.Text("objectives.warden");
        var lx = x;
        if (_intelIcon.Get(look) is { } icon) { c.Icon(icon, lx + 9f * s, y, 18f * s, 18f * s, bare ? look.Dim : look.Objective); lx += 24f * s; }
        c.Tracking = look.TitleTracking;
        c.Text(label, lx, y, meta, bare ? look.Dim : hd ? look.Dim : look.Objective, HudAlign.Left, false);
        c.Tracking = 0f;
        c.Font = look.Prose;
        y -= (look.Meta + 6f) * s / 2f;
        foreach (var text in _intelLines)
        {
            y -= line / 2f;
            c.Text(text, x, y, em, look.Text, HudAlign.Left, look.BoldText);
            y -= line / 2f;
        }
        c.Alpha = 1f;
    }

    private float _intelFrom;
}
