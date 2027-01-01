# ForgeEngine Developer Guide

`ForgeEngine` (`ForgeEngine.dll`, plugin GUID `NAinfini.ForgeEngine`) is the BepInEx 6 IL2CPP runtime for custom GTFO Rundowns and content packs built with **GTFO Forge** (https://gtfo-forge.ca).

It loads compiled behaviour plans, custom `Geomorph` layouts, custom `DataBlock` entries, and scripted triggers/objectives at runtime, keeping host and clients synchronized over GTFO-API / SNet via `ForgeCore`. Without a Forge Rundown or content pack installed, vanilla GTFO levels remain unchanged.

## Dependencies

- `BepInExPack_GTFO` (3.2.4+)
- `GTFOModding-GTFO_API` (0.6.1+)
- `dakkhuza-MTFO` (4.6.3+)
- `NAinfini-ForgeCore-1.2.3` (`>= 1.0.6`)

For the unreleased build, compile ForgeCore and ForgeEngine from the same checkout. The published minimum above predates temporary progression registration. Keep the sibling folders (`ForgeCore/`, `Build/`, `Directory.Build.props`) together.

Forge reads the active MTFO startup table at launch. A conflicting menu declaration is excluded from map loading, bot assignments, and the lobby content list. Switching the MTFO startup table requires a game restart. A Forge reload can replace its own content only.

## Building from Source

Build the BepInEx plugin against an installed GTFO profile (requires generated `BepInEx/interop/` assemblies):

```powershell
dotnet build ForgeEngine/ForgeEngine.csproj -c Release -p:ForgeNativeSchemaSource="<schema.json>" -p:NativeResourceRuntimeProjection="<projection.json>" --artifacts-path artifacts/dotnet -p:GTFOBepInExPath="<path-to-profile>/BepInEx"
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

- See the [provider declaration](Framework/Authoring/ProviderDeclaration.cs) and [SDK contracts](Framework/Serialization/Contracts.cs) for registration and command handling.
- **Cross-mod services**: Resolve shared delegates/interfaces via `runtime.TryService<T>(out var service)` (such as `IPlayerDirectory` and `EnemyAgentResolver`).
- **Host migration**: During SNet host migration (`SNet_MasterManager`), the kernel buffers events, restores replicated snapshots across machines, and emits `WorldChanged` (`IsMigration = true`) so live `Geomorph`, door, `ChainedPuzzle`, and `EnemyAgent` handles keep running without resetting the level. The engine returns to the same moment as the buffer the game recalls (at most about a minute back, or the level start); when this machine holds no whole image of that buffer, the level goes on from its own state and one `host-migration-state-missing` warning names why. A Map table that stamps its rows with the world epoch registers its move beside the stamp with `WorldFollow.Register`, or explains on the field why it stays behind (`[WorldBound("reason")]`); the `MapNativeLayout` check fails on a stamp that does neither. A ledger only the host keeps goes to the next host through `HostCarriedRows`; when the clients have to act on it while the host stands (attribute bonuses, which each machine reads from its own table), the host calls `Changed` after every change and a client takes the rows with `TryFollow`.
- **Checkpoint reload**: the game does not rewind every local write. A state table that makes one keeps the first original in `NativeOriginals` and hands it back when the restored record no longer names the thing.
- **GTFO build guard**: If `GameAssembly.dll` does not match the supported Steam build hash, `Plugin.IsSuspended` is set (`startup-failed`) and domains do not hook. Check `BepInEx/LogOutput.log` and `BepInEx/forge-logs/*.jsonl` when diagnosing issues.
