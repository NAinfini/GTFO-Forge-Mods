# Method Trace Probe Configuration (`probes/trace/`)

Trace JSON files in `BepInEx/ForgeDevelopment/trace/*.json` configure `RecTracer` without recompiling `ForgeDevelopment.Native.dll`.

## Configuration Rules

- **Use exact IL2CPP interop type names**: Global-namespace types (`GameStateManager`, `ItemEquippable`, `Interact_*`, `SurvivalWave`, `CellSound`) must be written without prefixes; namespaced types require full qualification (`LevelGeneration.LG_SecurityDoor`, `Enemies.EnemyAgent`, `SNetwork.SNet_Packet`, `ChainedPuzzles.CP_*`).
- **Skip open generics & frame loops**: Generic type definitions (such as ``SNet_Packet`1``) cannot be patched. `Update`, `LateUpdate`, `FixedUpdate`, and `OnGUI` are blocked by default; use `"record": "count"` with `"maxPerSecond"` on hot methods.
- **Supported `record` modes**: `count`, `args`, `args+result`, `changes`.
- **`instance` field paths**: Dot-separated field paths (including private fields, e.g., `m_sync.m_stateReplicator.State`). Unreachable fields record `null` safely.
- **Disabled by default**: All shipped profiles start with `"enabledByDefault": false`. Enable `[Recorder] TraceEnabled = true` and toggle individual profiles under `[Trace Profiles]` in `NAinfini.ForgeDevelopment.cfg`.

Example entry:

```json
{
  "type": "LevelGeneration.LG_SomeType",
  "methods": ["SomeMethod"],
  "record": "args+result",
  "instance": ["m_field"],
  "maxPerSecond": 20,
  "onOverflow": "count"
}
```

## Shipped Profiles

| Profile | Coverage |
| --- | --- |
| `level` | `GameStateManager`, `RundownManager`, `WardenObjectiveManager`, `CheckpointManager`, `Dimension`, `LG_Factory`, chained puzzles |
| `door-terminal` | Security doors, weak doors/locks, door buttons, terminals (`EvaluateInput`, `AddOutput`, `ReadLog`), HSU, resource containers |
| `objects` | Generators, pickups, `Interact_*`, player deployment markers, spawner pods |
| `player` | `PlayerAgent`, damage bases, backpack/ammo, locomotion states, chat/voice, revives, modifiers |
| `weapon` | Guns, melee, sentries, mines, c-foam, bio-tracker, projectiles, gear pools |
| `enemy` | `EnemyAgent`, `EnemyAI`, `ES_*` state transitions, detection, scout feelers/screams, locomotion, abilities, spawn pools |
| `damage` | `Dam_EnemyDamageBase`, `Dam_PlayerDamageBase`, limbs, `SurvivalWave`, `Mastermind` |
| `gui` | `GuiManager`, `NavMarker`, `PlayerGuiLayer`, `PUI_*`, `CM_*`, `WardenIntel` |
| `environment` | `EnvironmentStateManager`, `LG_Light`, fog/fog spheres, repellers, `CellSound` (count-only by default) |
| `net` | `SNet_Packet`, replicators, `SNet_SyncManager`, `SNet_Capture`, `SNet_Player` |
| `author-door-size-clearance` | Door frame bounds, gate traversability, and navmesh obstacle baking |
| `author-y15-layer-fields` | `LG_Layer.CreateZone`, bulkhead controller generation, artifact pickups |

## Safety Exclusions & Wrapper Fallbacks

- Methods whose IL2CPP native prologues cannot be safely detoured (such as shared/short bodies or `RundownManager.MainLayerCompleted`) or whose native bodies intentionally throw exceptions (`EnemyAppearance.InterpolateGlow`) are excluded or observed read-only via generated CLR wrappers (`managed-wrapper`).
- Patch installation coverage, skips, and refusal reasons are written to `trace-coverage.json` per capture session.
