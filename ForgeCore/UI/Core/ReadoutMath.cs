namespace ForgeUI;

/// <summary>A teammate's ammunition as one fraction, from the game's synced ammo storage of that player.</summary>
internal static class TeammateAmmo
{
    /// <summary>(standard + special) / (standard cap + special cap), clamped to 0..1. A special weapon whose cap is not above zero
    /// (none carried) leaves only the main weapon in the sum; −1 when there is no cap to compare against.</summary>
    public static float Rel(float stdInPack, float stdMax, float spcInPack, float spcMax)
    {
        var hasSpecial = spcMax > 0f;
        var max = stdMax + (hasSpecial ? spcMax : 0f);
        if (!(max > 0f)) return -1f;
        var rel = (stdInPack + (hasSpecial ? spcInPack : 0f)) / max;
        if (float.IsNaN(rel)) return -1f;
        return rel < 0f ? 0f : rel > 1f ? 1f : rel;
    }
}

/// <summary>Which of an inventory slot's counts the game's own weapon list shows: a count its show flag leaves off is −1.</summary>
internal static class InventoryAmmo
{
    public static int Shown(bool show, int value) => show ? value : -1;

    public static float Shown(bool show, float value) => show ? value : -1f;
}

/// <summary>The game's heart rate figure (<see cref="GameVitals.HeartRate"/>) and its beat.</summary>
internal static class HeartBeat
{
    /// <summary>The figure the game prints (its randomised text, digits only), else the rate itself rounded; 0 when neither is a
    /// number.</summary>
    public static int Shown(string? text, float bpm)
    {
        var value = 0;
        var digits = false;
        if (text != null)
            foreach (var c in text)
            {
                if (c < '0' || c > '9') { if (digits) break; continue; }
                digits = true;
                value = value * 10 + (c - '0');
                if (value > 999) break;
            }
        if (digits) return value;
        return float.IsNaN(bpm) || bpm <= 0f ? 0 : (int)System.MathF.Round(bpm);
    }

    /// <summary>The beat wave's height, 0..1 (1 on the beat).</summary>
    public static float Pulse(float radians) => float.IsNaN(radians) ? 0f : (System.MathF.Sin(radians) + 1f) * 0.5f;

    /// <summary>The rate's place between the game's resting and highest rate, 0..1.</summary>
    public static float Level(float bpm, int min, int max)
    {
        if (max <= min || float.IsNaN(bpm)) return 0f;
        var level = (bpm - min) / (max - min);
        return level < 0f ? 0f : level > 1f ? 1f : level;
    }
}
