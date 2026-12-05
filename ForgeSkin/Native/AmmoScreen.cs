using Player;
using ForgeSkin.Format;
using UnityEngine;

namespace ForgeSkin.Plugin;

// A screen in the attachment's local XY plane, centred on its origin, visible face toward local -Z:
// border frame (a ring BorderWidth wide inside the edges), panel quad inside it, and one cell per digit whose mesh is
// swapped between the pack's glyph meshes (Screen.Glyphs, real stroke geometry) when the value changes, then a '%' cell
// for percentages; or, styled as a bar, one quad filling from the left that is scaled in X. Everything is opaque gear
// shader (it has no transparency): the colour as albedo, plus the same colour as emission when it glows in game.
sealed class AmmoScreen
{
    const int Blank = 10, Percent = 12;
    const float Step = 0.0002f; // metres between the stacked quads, toward the viewer
    static readonly int[] Pow10 = { 1, 10, 100, 1000, 10000, 100000, 1000000 };

    readonly ScreenSource _source;
    readonly bool _pad;
    readonly MeshFilter[] _cells;
    readonly Mesh?[] _glyphs = new Mesh?[Format.Screen.Glyphs.Length];
    readonly int _digits; // digit cells; a percentage has one '%' cell after them
    readonly Transform? _bar; // the bar style's quad, pivot on its left edge
    readonly float _barWidth;
    readonly Material? _text, _border;
    readonly Material _template;
    readonly Format.Hologram? _hologram; // every surface a hologram, glowing even with GlowInGame off
    readonly float[] _textColor;
    readonly float[]? _lowColor;
    readonly float _gain; // emission multiplier of text and border; 0: not emissive
    readonly float _lowFraction;
    readonly bool _gradient; // blend the low colour in as the clip approaches the threshold
    readonly float _gradientStart; // clip fraction where the blend begins
    readonly bool _hasLow;
    readonly SkinnedGear _gear;
    PlayerAmmoStorage? _storage; // looked up again while the local player has none yet
    AmmoType _ammoType;
    int _clipSize;
    int _value = int.MinValue;
    readonly string _label;
    public readonly List<Material> Surfaces = new(); // border and panel, for attachment Flash
    bool _low;
    float _mix; // 0 = text colour, 1 = low colour
    readonly float[] _mixed = new float[3];

    public AmmoScreen(SkinnedGear gear, Skin skin, Format.Screen s, Material template, GameObject root, Format.Hologram? hologram)
    {
        _hologram = hologram;
        _source = s.Source;
        _gear = gear;
        _label = gear.Label;
        _pad = s.PadZero;
        _template = template;
        _gain = s.GlowInGame ? s.Glow * (hologram != null ? Holograms.PerGlow : ForgeVisual.ColourSpace.EmissionPerUnit) : 0f;
        _textColor = s.TextColor;
        float w = s.Size[0], h = s.Size[1], bw = Math.Min(s.BorderWidth, Math.Min(w, h) * 0.5f);
        // A styled border is a traced mesh, height 1 and as wide as the screen's aspect. The panel takes the border's
        // outline (a notched border's octagon), inset by the border width, so no corner of the panel shows outside it.
        Mesh? styled = s.BorderColor[3] > 0.01f && s.BorderMesh != null ? skin.Mesh(s.BorderMesh) : null;
        if (styled != null)
            gear.Child(root, "border", styled, _border = Surface(gear, s.BorderColor, _gain), -Step).transform.localScale = new Vector3(h, h, 1);
        else if (s.BorderColor[3] > 0.01f && bw > 0)
            gear.Child(root, "border", gear.Own(Frame(w, h, bw)), _border = Surface(gear, s.BorderColor, _gain), -Step);
        if (s.PanelColor[3] > 0.01f)
            gear.Child(root, "panel", gear.Own((styled != null ? Inset(styled, w, h, bw, gear.Label) : null) ?? Quad(w - 2 * bw, h - 2 * bw)), Surface(gear, s.PanelColor, s.GlowInGame ? ForgeVisual.ColourSpace.EmissionPerUnit : 0f), 0f);

        _text = Surface(gear, s.TextColor, _gain);
        Surfaces.Remove(_text);
        _hasLow = s.LowAmmoColor != null && s.Source.IsAmmo();
        _lowColor = _hasLow ? s.LowAmmoColor : null;
        _lowFraction = s.LowAmmoFraction;
        _gradient = s.LowAmmoGradient;
        _gradientStart = s.LowAmmoGradientStart;
        // Glyph meshes are in cell units (height 1): a cell is scaled by the text height, shrunk until the text fits.
        float inner = (w - 2 * bw) * 0.95f, dh = h * s.TextScale;
        _cells = Array.Empty<MeshFilter>();

        if (s.Source == ScreenSource.Static)
        {
            if (s.TextMesh == null) return;
            dh *= Math.Min(1f, inner / (dh * s.TextAspect));
            gear.Child(root, "text", skin.Mesh(s.TextMesh), _text, -2 * Step).transform.localScale = new Vector3(dh, dh, 1);
            return;
        }
        if (s.Source.IsAmmo()) _storage = gear.Storage(out _ammoType, out _clipSize);
        if (s.Style == ScreenStyle.Bar && s.Source.Bounded())
        {
            // Fills the inside of the border from its left edge, as high as the text; scaled to the fraction in Update.
            _barWidth = w - 2 * bw;
            _bar = gear.Child(root, "bar", gear.Own(Quad(1, Math.Min(dh, h - 2 * bw), fromLeft: true)), _text, -2 * Step).transform;
            _bar.localPosition = new Vector3(-_barWidth * 0.5f, 0, -2 * Step);
            _bar.localScale = new Vector3(0, 1, 1);
            return;
        }
        if (s.GlyphMeshes == null) return;
        // Packs baked before the strip had '%' carry 12 glyphs: their percentages show no '%'.
        for (int g = 0; g < Math.Min(_glyphs.Length, s.GlyphMeshes.Length); g++) _glyphs[g] = s.GlyphMeshes[g] is { } path ? skin.Mesh(path) : null;
        // Automatic width: the digits of the largest value the source can show; counts have no maximum and grow (kills up
        // to 4 digits, damage up to 6); percentages 3. Without the storage yet (or in the menu preview, which shows no
        // value) 3, which fits the game's ammo counts.
        _grow = s.Digits == 0 && !s.Source.Bounded();
        _digits = s.Digits > 0 ? s.Digits : _grow ? (s.Source == ScreenSource.Kills ? 4 : 6) : _storage != null ? DigitCount(Max()) : 3;
        int width = _digits + (s.Source.IsPercent() && _glyphs[Percent] != null ? 1 : 0);
        _dw = dh * s.GlyphAspect;
        float fit = inner / (_dw * width);
        if (fit < 1) { _dw *= fit; dh *= fit; }

        _cells = new MeshFilter[width];
        for (int i = 0; i < _cells.Length; i++)
        {
            _cells[i] = gear.Child(root, "digit" + i, i < _digits ? _glyphs[Blank] : _glyphs[Percent], _text, -2 * Step);
            _cells[i].transform.localScale = new Vector3(dh, dh, 1);
        }
        Place(width);
    }

    readonly bool _grow; // automatic counts: as many cells shown as the value has digits, centred
    readonly float _dw;
    int _shown;

    static int DigitCount(int n)
    {
        int count = 1;
        for (n = Math.Max(0, n); n >= 10; n /= 10) count++;
        return Math.Min(count, Pow10.Length - 1);
    }

    // Centres the first `shown` cells.
    void Place(int shown)
    {
        if (shown == _shown) return;
        _shown = shown;
        for (int i = 0; i < shown; i++) _cells[i].transform.localPosition = new Vector3(_dw * (i + 0.5f - shown * 0.5f), 0, -2 * Step);
    }

    // The largest value an ammo source can show (needs _storage).
    int Max() => _source switch
    {
        ScreenSource.AmmoClip => _clipSize,
        ScreenSource.AmmoReserve => _storage!.GetBulletMaxCap(_ammoType),
        _ => _clipSize + _storage!.GetBulletMaxCap(_ammoType),
    };

    // Opaque gear-shader surface in one colour: the colour as albedo (a 1x1 texture; the shader has no colour
    // property) and, with gain > 0, the same colour times gain as emission. The panel uses the shader's unit (its colour
    // as itself, no bloom); text and border the glow.
    Material Surface(SkinnedGear gear, float[] c, float gain)
    {
        if (_hologram != null)
        {
            var holo = Holograms.Surface(gear, _template, null, new Color(c[0], c[1], c[2]), (gain > 0 ? gain : Holograms.Glow) * _hologram.Opacity);
            Surfaces.Add(holo);
            return holo;
        }
        var m = gear.Own(new Material(_template) { name = "ForgeSkin screen" });
        Surfaces.Add(m);
        m.SetTexture(SkinnedGear.MetallicGlossMap, ForgeVisual.SolidTextures.Black);
        m.SetTexture(SkinnedGear.BumpMap, null);
        m.SetTexture(SkinnedGear.EmissiveMap, ForgeVisual.SolidTextures.White);
        m.SetTexture(SkinnedGear.MainTex, gear.Own(new Texture2D(1, 1, TextureFormat.RGBA32, false) { name = "ForgeSkin screen colour" }));
        Paint(m, c, gain);
        return m;
    }

    void Paint(Material m, float[] c, float gain)
    {
        var colour = new Color(c[0], c[1], c[2]);
        if (Holograms.Is(m))
        {
            Holograms.Paint(m, colour, (gain > 0 ? gain : Holograms.Glow) * (_hologram?.Opacity ?? 1));
            return;
        }
        var albedo = m.GetTexture(SkinnedGear.MainTex).Cast<Texture2D>();
        albedo.SetPixel(0, 0, colour);
        albedo.Apply(false, false);
        if (gain > 0) SkinnedGear.SetEmission(m, colour, gain);
        else
        {
            ForgeVisual.Glow.SetColour(m, Color.black);
            SkinnedGear.SetEmissive(m, false);
        }
    }

    // Centred, or with fromLeft its left edge on the origin.
    static Mesh Quad(float w, float h, bool fromLeft = false)
    {
        float l = fromLeft ? 0 : -w * 0.5f, r = l + w, y = h * 0.5f;
        var mesh = new Mesh { name = "ForgeSkin quad" };
        mesh.vertices = new[] { new Vector3(l, -y, 0), new Vector3(r, -y, 0), new Vector3(l, y, 0), new Vector3(r, y, 0) };
        mesh.uv = new[] { new Vector2(0, 0), new Vector2(1, 0), new Vector2(0, 1), new Vector2(1, 1) };
        mesh.normals = new[] { Vector3.back, Vector3.back, Vector3.back, Vector3.back };
        mesh.triangles = new[] { 0, 2, 3, 0, 3, 1 }; // clockwise seen from -Z
        mesh.RecalculateTangents();
        mesh.RecalculateBounds();
        return mesh;
    }

    // The traced border's outline (its vertices' convex hull, the mesh scaled by h) with every edge moved bw inward, as one
    // convex fan, clockwise seen from -Z. Null (the caller keeps the rectangle) when the mesh keeps no readable vertices or
    // no area is left; said once per screen.
    static Mesh? Inset(Mesh border, float w, float h, float bw, string label)
    {
        if (!border.isReadable) { ForgeSkinPlugin.Info($"{label}: screen border mesh {border.name} is not readable; panel kept rectangular"); return null; }
        var src = border.vertices;
        var pts = new List<Vector2>(src.Length);
        for (int i = 0; i < src.Length; i++) pts.Add(new Vector2(src[i].x * h, src[i].y * h));
        pts.Sort((a, b) => a.x != b.x ? a.x.CompareTo(b.x) : a.y.CompareTo(b.y));
        static float Cross(Vector2 o, Vector2 a, Vector2 b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
        // Andrew's monotone chain, counter-clockwise (X right, Y up); a turn under 1 degree counts as straight (pixel steps
        // of the trace), so every kept edge has a real direction change at both ends.
        float straight = Mathf.Sin(Mathf.Deg2Rad);
        var hull = new List<Vector2>();
        bool Turns(Vector2 o, Vector2 a, Vector2 b) => Cross(o, a, b) > straight * (a - o).magnitude * (b - a).magnitude;
        for (int pass = 0; pass < 2; pass++)
        {
            int start = hull.Count;
            for (int i = 0; i < pts.Count; i++)
            {
                var p = pts[pass == 0 ? i : pts.Count - 1 - i];
                while (hull.Count >= start + 2 && !Turns(hull[hull.Count - 2], hull[hull.Count - 1], p)) hull.RemoveAt(hull.Count - 1);
                hull.Add(p);
            }
            hull.RemoveAt(hull.Count - 1);
        }
        // Each pass drops straight turns only within itself: at the seam between the passes and at the wrap back to hull[0] a
        // collinear or coincident neighbour can stay, whose parallel edges give the inset corner no intersection (inf/NaN).
        for (bool dropped = true; dropped && hull.Count >= 3;)
        {
            dropped = false;
            for (int i = 0; i < hull.Count && hull.Count >= 3; i++)
                if (!Turns(hull[(i + hull.Count - 1) % hull.Count], hull[i], hull[(i + 1) % hull.Count])) { hull.RemoveAt(i); dropped = true; i--; }
        }
        int n = hull.Count;
        if (n < 3) { ForgeSkinPlugin.Info($"{label}: screen border outline has {n} corners; panel kept rectangular"); return null; }
        // Edge i runs hull[i] -> hull[i+1]; its inward normal (left of a counter-clockwise edge) and the line n.x = n.p + bw.
        var normal = new Vector2[n];
        var c = new float[n];
        for (int i = 0; i < n; i++)
        {
            var d = (hull[(i + 1) % n] - hull[i]).normalized;
            normal[i] = new Vector2(-d.y, d.x);
            c[i] = Vector2.Dot(normal[i], hull[i]) + bw;
        }
        var v3 = new Vector3[n];
        for (int i = 0; i < n; i++)
        {
            int j = (i + n - 1) % n; // the edges before and after corner i
            Vector2 a = normal[j], b = normal[i];
            float det = a.x * b.y - a.y * b.x;
            var q = new Vector2((c[j] * b.y - a.y * c[i]) / det, (a.x * c[i] - c[j] * b.x) / det);
            v3[i] = new Vector3(q.x, q.y, 0);
        }
        foreach (var v in v3)
            if (!float.IsFinite(v.x) || !float.IsFinite(v.y) || !float.IsFinite(v.z)) { ForgeSkinPlugin.Info($"{label}: screen border outline gives an inset corner that is not finite; panel kept rectangular"); return null; }
        // Still convex and counter-clockwise, or the border is too thick for its outline.
        for (int i = 0; i < n; i++)
            if (Cross(v3[i], v3[(i + 1) % n], v3[(i + 2) % n]) <= 0) { ForgeSkinPlugin.Info($"{label}: screen border too thick for its outline; panel kept rectangular"); return null; }
        var uv = new Vector2[n];
        var normals = new Vector3[n];
        for (int i = 0; i < n; i++) (uv[i], normals[i]) = (new Vector2(v3[i].x / w + 0.5f, v3[i].y / h + 0.5f), Vector3.back);
        var tris = new int[(n - 2) * 3];
        for (int i = 1; i < n - 1; i++) (tris[(i - 1) * 3], tris[(i - 1) * 3 + 1], tris[(i - 1) * 3 + 2]) = (0, i + 1, i); // clockwise seen from -Z
        var mesh = new Mesh { name = "ForgeSkin panel", vertices = v3, uv = uv, normals = normals, triangles = tris };
        mesh.RecalculateTangents();
        mesh.RecalculateBounds();
        return mesh;
    }

    // The ring between the outer edges and the edges inset by bw: four strips, clockwise seen from -Z.
    static Mesh Frame(float w, float h, float bw)
    {
        float x = w * 0.5f, y = h * 0.5f, ix = x - bw, iy = y - bw;
        var v = new[]
        {
            new Vector3(-x, -y, 0), new Vector3(x, -y, 0), new Vector3(x, y, 0), new Vector3(-x, y, 0),
            new Vector3(-ix, -iy, 0), new Vector3(ix, -iy, 0), new Vector3(ix, iy, 0), new Vector3(-ix, iy, 0),
        };
        var uv = new Vector2[8];
        var normals = new Vector3[8];
        for (int i = 0; i < 8; i++) (uv[i], normals[i]) = (new Vector2(v[i].x / w + 0.5f, v[i].y / h + 0.5f), Vector3.back);
        var tris = new int[24];
        for (int k = 0; k < 4; k++)
        {
            int o0 = k, o1 = (k + 1) % 4, i0 = 4 + k, i1 = 4 + (k + 1) % 4;
            (tris[k * 6], tris[k * 6 + 1], tris[k * 6 + 2]) = (o0, i0, i1);
            (tris[k * 6 + 3], tris[k * 6 + 4], tris[k * 6 + 5]) = (o0, i1, o1);
        }
        var mesh = new Mesh { name = "ForgeSkin frame", vertices = v, uv = uv, normals = normals, triangles = tris };
        mesh.RecalculateTangents();
        mesh.RecalculateBounds();
        return mesh;
    }

    // What the screen really shows, for checking against the editor in one in-game run.
    public string Describe()
    {
        static string M(Material? m) => m == null ? "none" :
            $"albedo {m.GetTexture(SkinnedGear.MainTex)?.TryCast<Texture2D>()?.GetPixel(0, 0).ToString() ?? "?"}, " +
            $"_EmissiveColor {(m.HasProperty(SkinnedGear.EmissiveColor) ? m.GetColor(SkinnedGear.EmissiveColor).ToString() : "-")}, " +
            $"_EnableEmissive {(m.HasProperty(SkinnedGear.EnableEmissive) ? m.GetFloat(SkinnedGear.EnableEmissive) : -1)}, ENABLE_EMISSIVE {m.IsKeywordEnabled("ENABLE_EMISSIVE")}";
        return $"emission gain {_gain}, text [{M(_text)}]{(_low ? " (low)" : "")}, border [{M(_border)}], " +
               $"template {_template.name} / {_template.shader.name} keywords [{string.Join(" ", _template.shaderKeywords)}]";
    }

    public void Update(int clip)
    {
        if ((_cells.Length == 0 && _bar == null) || _source == ScreenSource.Static) return;
        int value;
        if (_source.IsAmmo())
        {
            if (_storage == null && (_storage = _gear.Storage(out _ammoType, out _clipSize)) == null) return;
            int reserve = _source == ScreenSource.AmmoClip ? 0 : _storage.GetBulletsInPack(_ammoType);
            value = _source switch { ScreenSource.AmmoClip => clip, ScreenSource.AmmoReserve => reserve, _ => clip + reserve };
        }
        else value = _source switch
        {
            ScreenSource.Kills => _gear.Kills,
            ScreenSource.DamageDealt => (int)_gear.Damage,
            ScreenSource.DamageDealtAll => (int)SkinnedGear.DamageAll,
            ScreenSource.DamageTaken => (int)SkinnedGear.DamageTaken,
            ScreenSource.Accuracy => _gear.Shots > 0 ? _gear.ShotHits * 100 / _gear.Shots : 0,
            ScreenSource.Health => Mathf.RoundToInt(SkinnedGear.Health),
            _ => Mathf.RoundToInt(SkinnedGear.Infection),
        };
        if (value == _value) return;
        bool first = _value == int.MinValue;
        if (first) ForgeSkinPlugin.Info($"{_label}: screen {_source} first value {value}");
        _value = value;

        // Ammo against its maximum, percentages against 100.
        int max = _source.IsAmmo() ? Max() : 100;
        if (_bar != null) _bar.localScale = new Vector3(max > 0 ? _barWidth * Mathf.Clamp01((float)value / max) : 0, 1, 1);
        else Show(value);

        if (_hasLow) SetMix(Tint(value, max), value, max, first);
    }

    // The digits of value in the digit cells (the '%' cell keeps its glyph).
    void Show(int value)
    {
        int v = Math.Min(Math.Max(0, value), Pow10[_digits] - 1);
        int shown = _grow ? DigitCount(v) : _digits;
        Place(_grow ? shown : _cells.Length); // counts that grow have no '%' cell
        for (int i = _digits - 1; i >= 0; i--)
        {
            if (i >= shown) { _cells[i].sharedMesh = _glyphs[Blank]; continue; }
            int digit = v % 10;
            v /= 10;
            bool blank = !_pad && i != shown - 1 && digit == 0 && v == 0;
            _cells[i].sharedMesh = _glyphs[blank ? Blank : digit];
        }
    }

    // 0: text colour, 1: low colour. With the gradient on, the tint starts as the clip falls below the gradient start
    // and reaches the low colour at the threshold; off, it switches at the threshold.
    float Tint(int value, int max)
    {
        if (max <= 0) return 0f; // limit unknown: keep the text colour, as the editor preview does
        float fraction = Math.Min(1f, (float)value / max);
        float from = _gradient ? Math.Max(_lowFraction, _gradientStart) : _lowFraction;
        return from <= _lowFraction
            ? fraction <= _lowFraction ? 1f : 0f
            : Mathf.Clamp01((from - fraction) / (from - _lowFraction));
    }

    void SetMix(float mix, int value, int max, bool first)
    {
        if (first && mix == 0f) return; // the text already has its colour
        if (!first && mix == _mix) return;
        bool wasLow = _low;
        bool wasTinted = _mix > 0f;
        _mix = mix;
        _low = mix >= 1f;
        for (int i = 0; i < 3; i++) _mixed[i] = Mathf.Lerp(_textColor[i], _lowColor![i], mix);
        Paint(_text!, _mixed, _gain);
        if (wasLow != _low)
            ForgeSkinPlugin.Info($"{_label}: screen {(_low ? "low" : "normal")} colour at {value}/{max} (tint {mix.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture)}): {Describe()}");
        else if (!wasTinted && mix > 0f)
            ForgeSkinPlugin.Info($"{_label}: screen low-ammo tint starts at {value}/{max}");
    }
}
