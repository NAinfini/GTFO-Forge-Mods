# ForgePerformance Developer Guide

`ForgePerformance` (`NAinfini.ForgePerformance`) is a standalone client-side optimization mod that reduces optional rendering, physics, particle, and crowd overhead in GTFO. It depends only on `BepInExPack_GTFO` and `GTFO_API` (no Forge package dependency) and exposes no public extension API.

When every optimization toggle is set to `false`, the plugin installs no gameplay hooks and creates no controller components.

## Build

```powershell
dotnet build ForgePerformance/ForgePerformance.csproj -c Release --artifacts-path artifacts/dotnet -p:GTFOBepInExPath="<profile>/BepInEx"
```

## Configuration (`BepInEx/config/NAinfini.ForgePerformance.cfg`)

All options under `[Performance]` are read once on startup (restart GTFO after edits; source of truth in `LoadShedding/SheddingSettings.cs`).

### Visual & Rendering Cuts (local only)

| Group | Key Switches | Effect & Defaults |
| --- | --- | --- |
| Corpses & Debris | `CorpseShadows`, `FastCorpseHide`, `CorpseLifetime` (`0.01 s`), `RagdollCap` (`4`), `CorpseRecycle` (`1 s`), `DecayCleanup`, `DebrisFreeze`, `RagdollNodeRefresh` | Disables corpse shadows, shrinks ragdoll/debris counts, clears dissolve FX, and fixes corpses vanishing across room portals (`RagdollNodeRefresh`). |
| Particles, Wind & Plants | `AmbientDustOff`, `AmbientParticles`, `ParticleFactor` (`0.01`), `ParticleHz` (`1`), `WindNearest`, `WindLimit` (`1`), `WindCapacityProtection`, `GardenShadows`, `IrfPhysicsHz` (`24`) | Thins ambient particles, caps instanced wind affectors to nearest (`64` buffer), and ticks foliage physics at `24 Hz`. |
| Decoration & Lighting | `DecorationShadows`, `DecorationCulling` (`10 m`), `DecorationLights` (`12`), `DecorationAnimation`, `IrfWorldCameraOnly`, `IrfOffscreenSkip`, `ShadowDistance` (`0.65x`), `ShadowProxyHold` | Culls distant/offscreen instanced decoration, shortens shadow distance (minimum `20 m`), and eliminates vanilla 1-second shadow flicker (`ShadowProxyHold`). |
| Effects & Cleanup | `CombatDecals` (`1`, `0.01 s`), `SoftParticlesOff`, `VisorLiquidOff`, `ShellEjection` (`6`), `DroppedMagazineCleanup` (`3 s`), `SpentFogRepellerCleanup`, `GuiMirrorOff`, `LowQualitySpitter`, `LeakCleanup`, `StackTraceTrim`, `TentacleLimitErrorFold` | Cleans up dropped magazines, exhausted fog repellers, visor splatter, and leaked level-exit allocations; folds repeated tentacle/stack spam. |
| Closed Doors | `ClosedDoorDepthLimit` (`true`), `ClosedDoorDepth` (`2`) | Restricts portal frustum culling behind intact closed doors to `N` rooms deep via `C_Camera.RunVisibilityOnPreCull` (restores original portal flags in a finalizer). |
| Main Thread & Voice | `JobWorkerLimit` (`0` = off), `VoiceRestartGuard`, `VoiceFrameSkipFilter` (`0.5 s`), `LightningPreload` | Preloads lightning curves at `Generating` instead of mid-combat and prevents Dissonance voice mic resets on brief frame hitches. |

### Gameplay-Affecting Defaults

Set any of these four switches to `false` to preserve strict vanilla visibility/timing:
- `FastCorpseHide` & `CorpseRecycle`: hidden/recycled corpses stop blocking shots sooner than vanilla.
- `ClosedDoorDepthLimit`: rooms beyond `ClosedDoorDepth` behind closed doors are not drawn through small cracks/windows until the door opens or breaks.
- `PathfindingIterations` (`50` vs. vanilla `100`): host spreads enemy path searches across more frames.

### Enemy Crowd Options

| Switch | Default | Scope | Behavior |
| --- | --- | --- | --- |
| `SetupRendererLookup`, `SpawnFrameDefer` | `true` | Local | Caches renderer lookups and defers periodic ticks on spawn frames. |
| `FarSkinQuality`, `FarSkinDistance` (`20 m`) | `true` | Local | Switches distant enemy skinning to 2-bone weights without motion vectors. |
| `ClientHiddenSyncThrottle`, `HiddenSyncDistance` (`30 m`), `HiddenSyncInterval` (`4`) | `false` | Client only | Throttles network transform updates for hidden distant enemies. |
| `UpdateBudgets`, `AvoidanceQuality`, `MeleePacketReuse` | `false` | Host / Local | Configures `EnemyUpdateManager` step budgets, crowd avoidance (`0`/`1`), or shared melee hit packet slots (experimental — keep `false` in public lobbies). |

## Profiling & Diagnostics

- Set `[Performance] SummaryLog = true` to log per-cut counters (`load_shedding`) at level exit.
- Set `[Performance] Probe = true` to write periodic frame/CPU/GC windows (`ForgePerformance_<utc>.log`) under `BepInEx/PerformanceLogs/` (newest 10 files kept). Optional native sampling/GPU timestamp capture builds from `tools/NativeProbe/` (`ForgePerformance.NativeProbe.dll`).
- Every `[HarmonyPatch]` entry passes prologue safety checks (`Crowd/EntryAdmission.cs`) before detouring; refused hooks are skipped cleanly and logged once as `perf_native_hook`.
