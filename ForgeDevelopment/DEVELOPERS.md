# ForgeDevelopment Developer Guide

`ForgeDevelopment` (`ForgeDevelopment.Native.dll`, plugin GUID `NAinfini.ForgeDevelopment`) is an optional diagnostic and automated test-driver mod for GTFO map and mod authors. Players should never install it in normal play modpacks.

It depends only on `GTFOModding-GTFO_API` (`>= 0.6.1`) and `NAinfini-ForgeCore` (`>= 1.0.6`). It works on vanilla, MTFO, and Forge levels. When `ForgeEngine` is installed and running in `Authoring` mode, `ForgeDevelopment` can also call `ForgeEngine.Authoring.AuthorReads` at runtime by type name.

## Building & Verifying

```powershell
dotnet build ForgeDevelopment/Native/ForgeDevelopment.Native.csproj -c Release --artifacts-path artifacts/dotnet -p:GTFOBepInExPath="<path-to-profile>/BepInEx"
```

After extracting the release ZIP, validate probe assets and install default probe configs into a profile:

```powershell
python -B tools/verify-probe-package.py
python -B tools/install-probes.py --bepinex-root "$env:GTFO_BEPINEX_PATH" --apply
python -B tools/install-probes.py --bepinex-root "$env:GTFO_BEPINEX_PATH" --check
```

## Configuration (`BepInEx/config/NAinfini.ForgeDevelopment.cfg`)

All capture, trace, performance, and network simulation features default to **off**:

```ini
[General]
Enabled = true

[Authoring]
ExportReportKey = F10
ExportEnemyAbilityKey = F3
InspectionBudgetMilliseconds = 2

[Recorder]
Enabled = false
WorldCaptureEnabled = false
BudgetGiB = 2
SegmentMiB = 8
TraceEnabled = false
PopulationBudgetEnabled = false

[Performance Diagnostics]
EnablePerformanceLogging = false
ManualSnapshotKey = F9

[Network Simulation]
DelayMs = 0
JitterMs = 0
LossPercent = 0
```

- **[General] Enabled**: Set `false` to skip hook installation and recording completely.
- **Multiplayer safety**: The recorder and native trace hooks automatically refuse or stop whenever more than one human player is in the session (solo with bots is allowed).
- **Hotkeys (when recorder/authoring is enabled)**: `F5` toggles the in-game experiment panel, `F6` adds a timeline bookmark, `F7` captures a full native state snapshot, `F8` takes a screenshot, `F9` writes a performance checkpoint, `F10` exports the generation report to `BepInEx/ForgeReports/`, `F3` exports loaded enemy ability definitions, and `F11` toggles combat sampling.

## Automated Game Driver (`drive_cli.py`)

`tools/run-drive-session.py` launches an isolated test session against an r2modman profile, and `tools/drive_cli.py` sends single commands or runs `.test` scripts (`scripts/*.test`).

```powershell
python ForgeDevelopment/tools/run-drive-session.py start --package NAinfini-Forge_V1_Rundown --level A1 --work-dir <work-dir>
python ForgeDevelopment/tools/drive_cli.py --session <work-dir>/session.forge status
python ForgeDevelopment/tools/drive_cli.py --session <work-dir>/session.forge run ForgeDevelopment/scripts/combat-basics.test
python ForgeDevelopment/tools/drive_cli.py --session <work-dir>/session.forge quit
```

### Common CLI Commands & Script Verbs

| Category | Verbs / Subcommands |
| --- | --- |
| Session | `status`, `lobby`, `drop <rundown> <tier> <ordinal> [--bots JSON]`, `level`, `leave`, `reenter`, `quit` |
| Movement | `teleport <x y z>`, `teleport room=<name> <x y z>`, `teleport near=<label>`, `look <x y z>`, `move forward\|back\|left\|right <sec>`, `move to <x y z>` |
| Combat & Gear | `fire [N\|Ns] [at=name]`, `melee`, `wield <slot\|weapon>`, `reload`, `throw`, `jump`, `crouch`, `stand`, `god on\|off`, `give <item>`, `ammo fill` |
| Interaction | `interact [x y z] [name=<label>] [radius=N]`, `terminal type "<cmd>"`, `terminal read [lines]`, `terminal exit`, `door read\|open` |
| Enemies & World | `spawn <enemy> [count] [at=front:8]`, `enemies [radius]`, `clear enemies\|groups`, `checkpoint save\|restore\|confirm\|wipe`, `alarms [all]` |
| Inspection | `read <target> <member...>`, `call <static:Type> <Method> [args...]`, `state ammo\|stamina\|fog\|intel\|hud\|lifecycle\|variables`, `screenshot`, `log [--tail N]` |
| Script Flow | `expect <expr> <op> <value>`, `wait <n>s\|<n>f`, `wait until <expr> <op> <value> timeout=<n>s`, `stop-on-fail`, `as=<var>` |

Results for scripted `run` invocations are written to `<work-dir>/console/<timestamp>-<script>/` (`commands.jsonl`, `run.json`, `run.md`). Exit codes: `0` pass, `1` assertion/command failure, `2` syntax or missing session error.

## Network Simulation (`NetSim`)

For local packet delay/jitter/loss testing, either set `[Network Simulation]` values in `NAinfini.ForgeDevelopment.cfg` or invoke the `probes/commands/net-sim.forge` commands in solo sessions (`net-sim-250`, `net-sim-250-jitter-loss`, `net-sim-report`, `net-sim-off`). Outgoing packets on `SNet_Core_STEAM.SendBytes` are delayed per setting while preserving reliable-channel ordering.

## Recorder & Method Trace Probes

When `[Recorder] Enabled = true`, game state, snapshots, and optional method traces write to bounded ChunkLog segments (`BepInEx/ForgeDevelopment/`).

- Trace probe definitions live in `probes/trace/` and sync to `BepInEx/ForgeDevelopment/trace/*.json`. See [probes/trace/README.md](probes/trace/README.md) for adding new traced methods safely.
- Performance logs (`EnablePerformanceLogging = true`) share the `forgeperformance-2` format written to `BepInEx/PerformanceLogs/` and can be summarized with `tools/analyze_performance.py`.
- Level build diagnostics (`FactoryProgressWatch`) emit `factory.progress` / `factory.no-progress` warnings during `LG_Factory` generation if a build stage stalls.
