namespace ForgeUI;

/// <summary>The faces a HUD text can use. Every kit face falls back to the kit's ∞ (ForgeUI Symbols), then to a Chinese face, then to the
/// game's font and its own fallbacks; without the kit's font bundle every face draws as the game's font.</summary>
public enum UIKitFont : byte
{
    /// <summary>The game's own HUD font (the default).</summary>
    Game,
    /// <summary>The kit's narrow technical face: Rajdhani for Latin letters and digits, Glow Sans SC Condensed for Chinese, the game's
    /// font for anything else. The cockpit templates use it.</summary>
    Tech,
    /// <summary>Barlow: regular is Light (thin large figures), bold is Medium; Glow Sans SC Condensed for Chinese.</summary>
    Barlow,
    /// <summary>Noto Serif (Regular, bold SemiBold) with Noto Serif SC for Chinese: small spaced labels.</summary>
    Serif,
    /// <summary>Saira Semi Condensed (Medium, bold SemiBold) with Glow Sans SC Condensed for Chinese.</summary>
    Condensed,
    /// <summary>Saira Stencil One (one weight; bold is the same face) with Glow Sans SC Condensed Bold for Chinese: call signs and names.</summary>
    Stencil,
}
