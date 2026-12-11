using BepInEx;
using BepInEx.Configuration;
using BepInEx.Unity.IL2CPP;
using ForgeCore;

namespace ForgeHUD;

/// <summary>The HUD styles a player picks from (the game's HUD settings page).</summary>
internal enum HudStyle
{
    /// <summary>The game's own HUD, untouched.</summary>
    Vanilla,
    Tactical,
    Minimal,
    Helldivers,
}

[BepInPlugin(Id, "Forge HUD", Version)]
[BepInDependency("NAinfini.ForgeCore", ">=1.0.6")] // package-version: NAinfini-ForgeCore
internal sealed class Plugin : BasePlugin
{
    internal const string Id = "NAinfini.ForgeHUD", Version = "1.0.0"; // package-version: NAinfini-ForgeHUD

    internal static ModLog Logger { get; private set; } = null!;
    internal static ConfigEntry<HudStyle> Style = null!;

    public override void Load()
    {
        Logger = ForgeCore.Log.For(Id);
        Style = Config.Bind("Display", "Style", HudStyle.Tactical, "The HUD style: Vanilla (the game's own), Tactical, Minimal or Helldivers. Also on the game's HUD settings page.");
        HudStyles.Load();
        Frame.OnUpdate(Id, HudStyles.Update);
    }

    public override bool Unload() => false;
}
