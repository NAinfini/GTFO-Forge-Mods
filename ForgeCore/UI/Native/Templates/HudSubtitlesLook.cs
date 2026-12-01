using System;
using UnityEngine;

namespace ForgeUI;

public sealed partial class HudSubtitles
{
    /// <summary>A whole HUD style (<see cref="HudLook"/>): with one set, the speaker's name leads the line in the speaker's player colour
    /// and the line is broken to 680 layout stage pixels, low in the middle of the screen (on a plate with the speaker's colour bar in a
    /// plated look). Null (default) draws the block above.</summary>
    public HudLook? Look { get; set; }

    // The game's four prisoners, in character slot order: a subtitle's speaker is one of them.
    private static readonly string[] Prisoners = { "woods", "dauda", "hackett", "bishop" };
    private int _speakerSlot = -1;
    private string _speakerFrom = "";

    private void TickLook(HudElement hud, HudLook look, float now)
    {
        var c = _canvas!;
        if (!GameHudSettings.Show(HudPart.Subtitles)) { c.End(); return; }
        look = look.Scaled(GameHudSettings.Scale(HudPart.Subtitles));
        HudLookDraw.Begin(c, look);
        var s = HudLookDraw.Stage(c, look);
        var game = UIKit.Subtitles;
        var em = look.Em * look.Scale;
        var meta = look.Meta * look.Scale;
        var width = 680f * look.Scale;
        if (game.Version != _version || _width != width)
        {
            if (game.Version != _version) _shownAt = now;
            _version = game.Version;
            _width = width;
            _speaker = RichText.Plain(RichText.StripTags(game.Speaker)).Trim();
            var u = c.Unit;
            TextWrap.Lines(RichText.Plain(RichText.StripTags(game.Text)), t => c.TextWidth(t, em, false) / u, width - 40f * look.Scale, 4, _lines);
        }
        if (!ReferenceEquals(_speakerFrom, _speaker))
        {
            _speakerFrom = _speaker;
            _speakerSlot = Array.IndexOf(Prisoners, _speaker.ToLowerInvariant());
        }
        var visible = game.Visible;
        if (_wasVisible && !visible) _endedAt = now;
        _wasVisible = visible;
        var fade = visible ? 1f : 1f - Ease.Clamp01((now - _endedAt) / OutSeconds);
        if (fade <= 0f || _lines.Count == 0) { c.End(); return; }
        c.Alpha = fade * Ease.Clamp01((now - _shownAt) / InSeconds);
        var bare = look.Panel == HudPanelStyle.Bare;
        var colour = _speakerSlot >= 0 ? UIKit.PlayerColour(_speakerSlot) : look.Accent;
        var line = em * c.Unit * 1.3f;
        var (_, _, _, screenBottom) = HudLookDraw.Screen(hud);
        var bottom = screenBottom + look.SubtitlesBottom * s;
        var speakerPx = bare ? meta : em;
        HudLookDraw.Font(c, look, bare ? look.Label : look.Face);
        var speakerWidth = _speaker.Length > 0 ? c.TextWidth(_speaker, speakerPx, !bare) + 8f * s : 0f;
        HudLookDraw.Font(c, look, look.Face);
        var widest = 0f;
        for (var i = 0; i < _lines.Count; i++) widest = Math.Max(widest, c.TextWidth(_lines[i], em, false) + (i == 0 ? speakerWidth : 0f));
        var height = _lines.Count * line + (bare ? 0f : 12f * s);
        var padL = (bare ? 0f : look.Stripe > 0f ? 18f : 10f) * s;
        var boxWidth = widest + padL + (bare ? 0f : 20f) * s;
        if (!bare)
        {
            c.Plate(0f, bottom + height / 2f, boxWidth, height, 0f, look.Stripe > 0f ? look.Plate : look.PlateLight);
            if (look.Stripe > 0f) c.Rect(-boxWidth / 2f + look.Stripe * s / 2f, bottom + height / 2f, look.Stripe * s, height, colour);
        }
        var y = bottom + height - (bare ? 0f : 6f) * s - line / 2f;
        for (var i = 0; i < _lines.Count; i++, y -= line)
        {
            var lineWidth = c.TextWidth(_lines[i], em, false) + (i == 0 ? speakerWidth : 0f);
            var x = -boxWidth / 2f + padL + (widest - lineWidth) / 2f;
            if (i == 0 && _speaker.Length > 0)
            {
                HudLookDraw.Font(c, look, bare ? look.Label : look.Face);
                c.Text(_speaker, x, y, speakerPx, UIKitColors.Readable(colour), HudAlign.Left, !bare);
                HudLookDraw.Font(c, look, look.Face);
                x += speakerWidth;
            }
            c.Text(_lines[i], x, y, em, look.Text, HudAlign.Left, false);
        }
        c.Alpha = 1f;
        c.End();
    }
}
