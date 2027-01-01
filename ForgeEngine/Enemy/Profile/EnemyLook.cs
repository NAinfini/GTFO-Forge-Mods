using System;
using System.Collections.Generic;
using System.Globalization;

namespace ForgeEnemy.Profile;

/// <summary>
/// The per-type look the website authors beyond the region assembly: the material float properties
/// (`forge.eec.Model.Material.MaterialSets`, including the `full` set), the part looks (`forge.enemyAppearance.Looks`:
/// a colour and a fixed glow for the whole body, one body region, a tumour or an appendage), the glow pulses
/// (`forge.eec.Model.Glow.PulseEffects`), the propagated wake-up colour (`forge.eec.Model.Glow.PropagateWakeupColor`)
/// and the tag marker (`forge.eec.Model.Marker`: its icon, colour, size, the blinks and marking while hibernating).
/// Every member here is already checked: the reader refuses a value it cannot apply by name, so the native side only
/// decides what the game has.
/// </summary>
internal sealed class EnemyLookProfile
{
    internal IReadOnlyList<EnemyMaterialSetProfile> MaterialSets { get; set; } = Array.Empty<EnemyMaterialSetProfile>();
    internal IReadOnlyList<EnemyPartLook> PartLooks { get; set; } = Array.Empty<EnemyPartLook>();
    internal IReadOnlyList<EnemyPulseProfile> Pulses { get; set; } = Array.Empty<EnemyPulseProfile>();
    internal EnemyMarkerProfile? Marker { get; set; }
    /// <summary>`AllowMarkingOnHibernate`: the spawn clears the life's scanner sound index.</summary>
    internal bool AllowMarkingOnHibernate { get; set; }
    /// <summary>The colour this type's propagated wake-up fades to, in place of the game's one static colour.</summary>
    internal float[]? PropagateWakeupColor { get; set; }

    /// <summary>Whether the prefab pass has anything to write (the material float properties).</summary>
    internal bool HasMaterialPass => MaterialSets.Count > 0;

    /// <summary>Whether the instance part-look pass has anything to write.</summary>
    internal bool HasPartLooks => PartLooks.Count > 0;

    /// <summary>Whether a spawn has per-life state to keep for this look.</summary>
    internal bool HasLifeState => Pulses.Count != 0 || Marker != null || PropagateWakeupColor != null;

    /// <summary>Whether the kernel tick has anything to advance for a life of this look.</summary>
    internal bool IsTicked => Pulses.Count != 0 || Marker is { BlinkIn: true } or { Blink: not null };

    internal bool IsEmpty => !HasMaterialPass && !HasPartLooks && !HasLifeState && !AllowMarkingOnHibernate;
}

/// <summary>`forge.eec.Model.Marker`, checked: the icon, the marker colour, the icon size and the two blinks. A
/// member the author left out keeps the marker's own value: an unset size is not written at all.</summary>
internal sealed class EnemyMarkerProfile
{
    internal bool BlinkIn { get; set; }
    internal EnemyMarkerBlink? Blink { get; set; }
    /// <summary>`MarkerColor`: the colour the marker is set to (`NavMarker.SetColor`); null keeps the game's.</summary>
    internal float[]? Color { get; set; }
    /// <summary>`SpriteScale`: a multiple of the icon part's own scale (`NavMarker.m_enemySubObj`), so 1 is the
    /// vanilla size; null keeps it.</summary>
    internal float? SpriteScale { get; set; }
    /// <summary>`Icon`: which shape the icon takes; <see cref="EnemyMarkerIcon.Vanilla"/> keeps the game's.</summary>
    internal EnemyMarkerIcon Icon { get; set; }
}

/// <summary>`Marker.Blink`, checked by the reader: `0 &lt;= MinDelay &lt; MaxDelay` and a positive duration, in seconds.</summary>
internal sealed class EnemyMarkerBlink
{
    internal EnemyMarkerBlink(float duration, float minDelay, float maxDelay)
    { Duration = duration; MinDelay = minDelay; MaxDelay = maxDelay; }

    internal float Duration { get; }
    internal float MinDelay { get; }
    internal float MaxDelay { get; }
}

/// <summary>A colour written as text: `#RRGGBB`/`RRGGBB`/`#RRGGBBAA` (0..1 per channel), or three or four finite
/// numbers separated by commas, optionally wrapped in parentheses (`9,3.9,3,1` — the glow colours are HDR, so a
/// component above 1 is a real value). The field table types colours `string` and writes its defaults in the comma
/// form, which is why both spellings are one parser.</summary>
internal static class EnemyColorText
{
    internal static bool TryParse(string? text, out float[] color)
    {
        color = Array.Empty<float>();
        if (string.IsNullOrWhiteSpace(text)) return false;
        string trimmed = text.Trim();
        if (trimmed.IndexOf(',') >= 0)
        {
            if (trimmed.StartsWith("(", StringComparison.Ordinal) && trimmed.EndsWith(")", StringComparison.Ordinal))
                trimmed = trimmed[1..^1];
            var parts = trimmed.Split(',');
            if (parts.Length is not (3 or 4)) return false;
            var values = new float[parts.Length];
            for (int index = 0; index < parts.Length; index++)
            {
                if (!float.TryParse(parts[index].Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out float value)
                    || !float.IsFinite(value)) return false;
                values[index] = value;
            }
            color = values;
            return true;
        }
        string hex = trimmed.StartsWith("#", StringComparison.Ordinal) ? trimmed[1..] : trimmed;
        if (hex.Length is not (6 or 8)) return false;
        var parsed = new float[hex.Length == 8 ? 4 : 3];
        for (int index = 0; index < parsed.Length; index++)
        {
            if (!int.TryParse(hex.AsSpan(index * 2, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int value)) return false;
            parsed[index] = value / 255f;
        }
        color = parsed;
        return true;
    }
}

/// <summary>One `MaterialSets` entry's property writes, checked: the material it finds by name among the type's
/// material references (`From`, without the ` (Instance)` suffix, matched without case) — or, for the `full` region
/// set, every material that has the property — and the float properties it writes on each found material's
/// per-type copy. Colours are not written here: they are part looks (<see cref="EnemyPartLook"/>), which choose
/// the property by the shader.</summary>
internal sealed class EnemyMaterialSetProfile
{
    internal EnemyMaterialSetProfile(string from) { From = from; }

    internal string From { get; }

    /// <summary>The `full` region set: each property goes on every material of the type that has it.</summary>
    internal bool AllMaterials { get; set; }
    internal List<(string Name, float Value)> Floats { get; } = new();
}
