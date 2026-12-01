using System;
using UnityEngine;

namespace ForgeUI;

public sealed partial class HudInteraction
{
    /// <summary>A whole HUD style (<see cref="HudLook"/>): with one set, the prompt is a box under the crosshair (its key, its text,
    /// the hold bar); a scan's line takes the prompt's place as the game writes it (its team marks, its share) over a thin bar in the
    /// game's scan colour, or the look's danger colour for an alarm scan; a warning line stands above the crosshair between two danger
    /// marks; other message lines follow the prompt. Null (default) draws the lines above.</summary>
    public HudLook? Look { get; set; }

    private string _lookMessage = "";
    private int _lookVersion = -1;

    private void TickLook(HudLook look)
    {
        var c = _canvas!;
        HudLookDraw.Begin(c, look, look.Prose);
        var s = HudLookDraw.Stage(c, look);
        var game = UIKit.Interaction;
        if (game.Version != _lookVersion)
        {
            _lookVersion = game.Version;
            _text = RichText.Plain(RichText.StripTags(game.Text)).Trim();
            _key = RichText.Plain(RichText.StripTags(game.Key)).Trim('[', ']', ' ');
            _lookMessage = game.MessageVisible ? game.Message.Trim() : "";
            _extra = RichText.Plain(RichText.StripTags(game.AdditionalText)).Trim();
        }
        var bare = look.Panel == HudPanelStyle.Bare;
        var hd = look.Bar == HudBarStyle.Hatched;
        var em = look.Em * look.Scale;
        var body = look.Body * look.Scale;
        var px = bare || hd ? body : em;
        var y = -50f * s;
        var style = game.MessageStyle;
        var scan = game.MessageVisible && style is InteractionStyle.Scan or InteractionStyle.ScanAlarm && (_lookMessage.Length > 0 || game.MessageProgress >= 0f);
        if (scan)
        {
            var colour = style == InteractionStyle.ScanAlarm ? look.Danger : look.Scan;
            Line(c, look, "", _lookMessage, colour, y, px, s, bare);
            Hold(c, look, y - (bare ? 18f : 22f) * s, game.MessageProgress, colour, look.ScanTrack, s, bare, hd);
            y -= 44f * s;
        }
        else if (game.Visible && (_text.Length > 0 || _key.Length > 0))
        {
            Line(c, look, _key, _text, game.Usable ? look.Text : look.Warn, y, px, s, bare);
            if (game.Progress >= 0f) Hold(c, look, y - (bare ? 18f : 22f) * s, game.Progress, bare || hd ? look.Text : look.Accent, look.Line, s, bare, hd);
            y -= 40f * s;
            if (_extra.Length > 0)
            {
                c.Text(_extra, 0f, y, look.Meta * look.Scale, look.Dim, HudAlign.Centre, false);
                y -= 22f * s;
            }
        }
        if (game.MessageVisible && !scan && _lookMessage.Length > 0)
        {
            if (style == InteractionStyle.Warning) Warning(c, look, _lookMessage, 236f * s, s, bare, hd);
            else c.Text(_lookMessage, 0f, y, body, look.Text, HudAlign.Centre, false);
        }
        c.End();
    }

    /// <summary>The prompt's box: the key, then the text, centred on the crosshair's column at <paramref name="y"/>.</summary>
    private static void Line(HudCanvas c, HudLook look, string key, string text, Color colour, float y, float px, float s, bool bare)
    {
        var keySize = (look.Keys == HudKeyStyle.Outline ? 26f : look.Keys == HudKeyStyle.Rounded ? 24f : 20f) * s;
        var keyWidth = key.Length > 0 ? HudLookDraw.Key(c, look, key, 0f, 0f, keySize, s, true, true) : 0f;
        // The bare look's prompt is set in its serif with its names' spacing.
        c.Tracking = bare ? look.NameTracking : 0f;
        var textWidth = text.Length > 0 ? c.TextWidth(text, px, look.BoldText) : 0f;
        var gap = keyWidth > 0f && textWidth > 0f ? 10f * s : 0f;
        var total = keyWidth + gap + textWidth;
        var padX = (look.Bar == HudBarStyle.Hatched ? 14f : 26f) * s;
        if (!bare && total > 0f) c.Plate(0f, y, total + 2f * padX, Math.Max(keySize, px * c.Unit * 1.25f) + 10f * s, 0f, look.Plate);
        var x = -total / 2f;
        if (keyWidth > 0f) { HudLookDraw.LightKey(c, look, key, x + keyWidth / 2f, y, keySize, s, look.Body * look.Scale); x += keyWidth + gap; }
        if (textWidth > 0f) c.Text(text, x, y, px, colour, HudAlign.Left, look.BoldText);
        c.Tracking = 0f;
    }

    /// <summary>A hold or scan bar centred under the line.</summary>
    private static void Hold(HudCanvas c, HudLook look, float y, float value, Color colour, Color track, float s, bool bare, bool hd)
    {
        if (value < 0f) return;
        var width = (bare ? 150f : hd ? 180f : 200f) * s;
        var height = (bare ? 1f : hd ? 3f : 4f) * s;
        value = Ease.Clamp01(value);
        var lean = look.Bar == HudBarStyle.Cells ? height * 0.36f : 0f;
        c.Skew(0f, y, width, height, -lean, track);
        if (value > 0f) c.Skew(-width / 2f + width * value / 2f, y, width * value, height, -lean * value, colour);
    }

    /// <summary>A warning line above the crosshair: in the danger colour between two danger bars (a plated look), between two danger
    /// rules (a bare look), or in the caution colour between two hazard-striped blocks.</summary>
    private static void Warning(HudCanvas c, HudLook look, string text, float y, float s, bool bare, bool hd)
    {
        var em = look.Em * look.Scale;
        var colour = hd ? look.Warn : look.Danger;
        if (bare) c.Font = look.Label;
        c.Tracking = look.AlarmTracking;
        var width = c.TextWidth(text, em, true);
        var padX = (hd ? 52f : bare ? 18f : 24f) * s;
        var height = em * c.Unit * 1.3f + 8f * s;
        var total = width + 2f * padX;
        if (bare)
        {
            c.Rect(0f, y + height / 2f, total, c.Unit, look.Danger);
            c.Rect(0f, y - height / 2f, total, c.Unit, look.Danger);
        }
        else
        {
            c.Plate(0f, y, total, height, 0f, hd ? new Color(20f / 255f, 22f / 255f, 24f / 255f, 1f) : look.Plate);
            if (hd)
            {
                // Two hazard-striped blocks at the ends: caution-coloured stripes leaning across a dark block.
                var block = 34f * s;
                for (var side = -1f; side <= 1f; side += 2f)
                {
                    var cx = side * (total / 2f - block / 2f);
                    c.Plate(cx, y, block, height, 0f, new Color(20f / 255f, 20f / 255f, 20f / 255f, 1f));
                    for (var k = 0; k < 4; k++) c.Skew(cx - block / 2f + 4.5f * s + k * 10f * s, y, 7f * s, height, -height, look.Warn);
                }
            }
            else
            {
                c.Rect(-total / 2f + 2.5f * s, y, 5f * s, height, look.Danger);
                c.Rect(total / 2f - 2.5f * s, y, 5f * s, height, look.Danger);
            }
        }
        c.Text(text, 0f, y, em, colour, HudAlign.Centre, true);
        c.Tracking = 0f;
        c.Font = look.Prose;
    }
}
