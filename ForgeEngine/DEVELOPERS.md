# ForgeEngine Developer Guide

`ForgeEngine` (`ForgeEngine.dll`, plugin GUID `NAinfini.ForgeEngine`) is the BepInEx 6 IL2CPP runtime for custom GTFO Rundowns and content packs built with **GTFO Forge** (https://gtfo-forge.ca).

It loads compiled behaviour plans, custom `Geomorph` layouts, custom `DataBlock` entries, and scripted triggers/objectives at runtime, keeping host and clients synchronized over GTFO-API / SNet via `ForgeCore`. Without a Forge Rundown or content pack installed, vanilla GTFO levels remain unchanged.

## Dependencies

- `BepInExPack_GTFO` (3.2.4+)
- `GTFOModding-GTFO_API` (0.6.1+)
- `dakkhuza-MTFO` (4.6.3+)
- `NAinfini-ForgeCore-1.0.6` (`>= 1.0.6`)

Keep sibling folders (`ForgeCore/`, `Build/`, `Directory.Build.props`) side by side when compiling from source.

## Building from Source

Build the BepInEx plugin against an installed GTFO profile (requires generated `BepInEx/interop/` assemblies):

```powershell
dotnet build ForgeEngine/ForgeEngine.csproj -c Release --artifacts-path artifacts/dotnet -p:GTFOBepInExPath="<path-to-profile>/BepInEx"
```

Build the Unity/GTFO-free core SDK and plan loader offline:

```powershell
dotnet build ForgeEngine/Framework/ForgeEngine.Framework.csproj -c Release --artifacts-path artifacts/dotnet
```

## Configuration (`BepInEx/config/NAinfini.ForgeEngine.cfg`)

Settings apply on startup (restart GTFO after editing):

| Key | Default | Values |
| --- | --- | --- |
| `[Runtime] Mode` | `Play` | `Play` (normal runtime), `Authoring` (enables `AuthorReads` console hooks), `Off` (disabled). |
| `[Logging] Level` | `error` | `off`, `error`, or `info` for `BepInEx/forge-logs/*.jsonl`. |
| `[Rundowns] UnlockAllLevels` | `false` | Unlocks all tiers/expeditions on the Rundown screen for testing. |

## Content Pack Layout (`BepInEx/plugins/<Author>-<Pack>/`)

- `forge/plans/*.plan.forge`: Compiled trigger/action graphs indexed at startup and loaded per expedition based on `attachments` (`level`, `player`, `map-object`, `enemy-type`, `gear-block`).
- `forge/content/`: Custom `EnemyDataBlock` profiles, `GearIDRange` weapon definitions, and custom content entries.
- `forge/resources/<sha256>.(fmesh|png|ogg|resource.forge)`: Content-addressed custom meshes, textures, Ogg Vorbis audio clips, and area fields resolved across declared Thunderstore dependencies.
- `scout-waves.json`: Four-level scout wave overrides (`fixed scout > zone > EnemyDataBlock type > level default`).

## Extending ForgeEngine from Another Plugin

1. Add `[BepInDependency(ForgeEngine.Plugin.PluginGuid, ">=1.0.4")]`.
2. In `BasePlugin.Load()`, verify `!Plugin.IsSuspended` and acquire `Plugin.Runtime` (`IForgeEngine?`). Register your `RuntimeModule` before the first `FixedUpdate` closes registration.

```csharp
using ForgeEngine;
using ForgeEngine.Framework;

public override void Load()
{
    if (Plugin.IsSuspended || Plugin.Runtime is not { } runtime) return;
    var handle = runtime.RegisterModule(myModule, RuntimeLogLevel.Error);
    handle.ObserveTrigger("forge.module.gtfo.map.binding.door_open", view => { /* read-only hook */ });
}
```

- **SDK Reference**: See [Framework/README.md](Framework/README.md) for `RuntimeModule`, `ProviderDeclaration`, `CommandHandler`, and a minimal compiling provider + `.plan.forge` example.
- **Cross-mod services**: Resolve shared delegates/interfaces via `runtime.TryService<T>(out var service)` (such as `IPlayerDirectory` and `EnemyAgentResolver`).
- **Host migration**: During SNet host migration (`SNet_MasterManager`), the kernel buffers events, restores replicated snapshots across machines, and emits `WorldChanged` (`IsMigration = true`) so live `Geomorph`, door, `ChainedPuzzle`, and `EnemyAgent` handles keep running without resetting the level.
- **GTFO build guard**: If `GameAssembly.dll` does not match the supported Steam build hash, `Plugin.IsSuspended` is set (`startup-failed`) and domains do not hook. Check `BepInEx/LogOutput.log` and `BepInEx/forge-logs/*.jsonl` when diagnosing issues.
