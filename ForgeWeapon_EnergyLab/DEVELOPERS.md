# Forge Weapon Energy Lab Developer Guide

`ForgeWeapon_EnergyLab` (`NAinfini.ForgeWeaponEnergyLab`) ships eight custom energy weapons built on top of `ForgeCore` (`ForgeAudio`, `ForgeVisual`, `ForgeUI`, `Net`, `Combat`, `DataBlocks`) and GTFO's native firing/damage pipeline.

## Building

Set `FORGE_MODS_ROOT` to the directory containing `ForgeWeapon_EnergyLab/Assets/`. The local effects bundle is required for compilation.

```powershell
dotnet build ForgeWeapon_EnergyLab/ForgeWeaponEnergyLab.csproj -c Release --artifacts-path artifacts/dotnet -p:GTFOBepInExPath="<profile>/BepInEx"
```

## Architecture & Gameplay Rules

- **Native firing & damage**: Every shot fires through GTFO's standard weapon pipeline (preserving ammo consumption, hit-stop, back damage, weakspots, and armor). Instant energy guns (Beam, Chain Arc, Flamethrower) deal damage inside the firing frame; projectile guns (Charge Orb, Shock Orb, Blast Gun, Ricochet Disc, Gravity Core) launch during the fire call and simulate flight/explosions/bounces on the host via `ForgeCore.SweepQuery` / `ColliderQuery`.
- **Multiplayer sync**: Uses one `ForgeCore.Net` channel (`EnergyNetwork.cs`). Handshake checks compare registered weapon definitions, active tuning overrides, native IDs, and bundle hashes — mismatched clients are rejected cleanly per mod without breaking vanilla play.
- **Asset & sound lifetimes**: Gun model AssetBundles load lazily when a player equips that gun and unload when unused. Audio cues (`audio/cues.forge` + `.ogg`) run via `ForgeAudio.AudioKit`; VFX pools run via `ForgeVisual.Fx`.

## Extension API (`ForgeWeaponEnergyLab.Api`)

Third-party mods can register custom energy guns that reuse any of the eight `EnergyMode` behaviors with custom stats, slots, and Unity AssetBundle models:

1. Reference `ForgeWeaponEnergyLab.dll` (`Private="false"`) and add `[BepInDependency(EnergyLab.PluginId, ">=1.0.0")]`.
2. Call `EnergyLab.Register(WeaponDefinition definition, out string? error)` in your `BasePlugin.Load()` before game-data gear blocks initialize.
3. Read or clone existing presets with `EnergyLab.GetDefinition(id)`, `EnergyLab.GetTuning(id)`, and `EnergyLab.SetTuning(id, tuning)` (valid tuning types: `BeamTuning`, `ArcChainTuning`, `FlameTuning`, `PlasmaBlastTuning`, `PlasmaArcTuning`, `BlastTuning`, `DiscTuning`, `BlackHoleTuning`).

```csharp
using BepInEx;
using BepInEx.Unity.IL2CPP;
using ForgeWeaponEnergyLab.Api;

[BepInPlugin("example.energylab.extension", "Energy Lab API Example", "1.0.0")]
[BepInDependency(EnergyLab.PluginId, ">=1.0.0")]
public sealed class ExamplePlugin : BasePlugin
{
    public override void Load()
    {
        var defaults = (BeamTuning)EnergyLab.GetTuning("forge.energylab.beam");
        var bundle = System.IO.Path.Combine(Paths.PluginPath, "NAinfini-ForgeWeapon_EnergyLab", "ForgeEnergyLab", "forge-energy-model-beam.bundle");
        if (!EnergyLab.Register(new WeaponDefinition(
                "example.energylab.longbeam",
                "Example Long Beam",
                WeaponSlot.Special,
                EnergyMode.Beam,
                defaults with { Magazine = 24, AmmoPerRound = 4f, Interval = 0.2, Damage = 18f, Stagger = 0.25f, ReloadTime = 3.3f, AimTime = 0.35f },
                new WeaponModel("beam", bundle)), out var error))
        {
            Log.LogError(error);
        }
    }
}
```

### Custom Model Bundle Requirements
- Unity `2019.4.21f1` AssetBundle containing a `presentation-format` text asset (`5`), a `presentation-profile` JSON asset, and a prefab matching the model key.
- +Z forward, +Y up, origin at right-hand grip (`RightHand`, `Muzzle`, `SightLook`, plus parts `Receiver`, `Rail`, `Front`, `Stock`, `Magazine`, `Sight`).
- Stable lowercase dot-separated weapon IDs (3+ segments, e.g., `author.mod.weapon`) produce deterministic FNV-1a native IDs (`0x20000000 | (h & 0x1fffffff)` for gear/archetype, `0x8000 | (h & 0x7fff)` for category). Collisions are refused explicitly.

## Player Reference & Tuning

| Weapon | Slot | Magazine | Damage | Range | Area |
| --- | --- | ---: | --- | --- | --- |
| Beam | Main | 40 | 4.35 / tick | 1000 m | — |
| Chain Arc | Main | 7 | 15.9 (-20% / hop) | 16 m | Up to 3 hops (6 m) |
| Flamethrower | Main | 50 | 2.4 / tick | 8 m | Cone |
| Charge Orb | Special | 4 | 12–62.7 | 18–42 m | 1.5–2.5 m blast |
| Shock Orb | Special | 5 | 12–62.7 hit | 18–42 m | 2–3.5 m shock |
| Blast Gun | Special | 6 | 30.1 | 1000 m | 2.2 m blast |
| Ricochet Disc | Special | 16 | 23.95 | 1.6 s flight | Up to 4 wall bounces |
| Gravity Core | Special | 2 | up to 9 / pulse | 3 s flight | 5 m pull field |

Full defaults are dumped on launch to `BepInEx/config/ForgeWeapon_EnergyLab/tuning-defaults.forge`. Override individual fields without losing future defaults by editing `tuning-overrides.forge` in the same folder:

```json
{
  "weapons": {
    "forge.energylab.blast": { "damage": 40, "blastRadius": 3 }
  }
}
```

Everyone in the lobby must install identical extension packs and tuning overrides.
