# ForgeDevelopment Developer Guide

`ForgeDevelopment` (`ForgeDevelopment.Native.dll`, plugin GUID `NAinfini.ForgeDevelopment`) is an optional diagnostic and automated test-driver mod for GTFO map and mod authors. Players should never install it in normal play modpacks.

It depends only on `GTFOModding-GTFO_API` (`>= 0.6.1`) and `NAinfini-ForgeCore` (`>= 1.0.6`). It works on vanilla, MTFO, and Forge levels. When `ForgeEngine` is installed and running in `Authoring` mode, `ForgeDevelopment` can also call `ForgeEngine.Authoring.AuthorReads` at runtime by type name.

## Building

```powershell
dotnet build ForgeDevelopment/Native/ForgeDevelopment.Native.csproj -c Release --artifacts-path artifacts/dotnet -p:GTFOBepInExPath="<path-to-profile>/BepInEx"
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

## Network Simulation (`NetSim`)

Use the networking settings in the plugin configuration for solo testing.

## Recorder & Method Trace Probes

With `[Recorder] Enabled = true`, each recording writes to `BepInEx/ForgeReports/rec-*/`. The open segment is JSON Lines. Closed segments are gzip-compressed. A second human joining stops recording, tracing, and author commands. Bots are allowed.

- Trace definitions are read from `BepInEx/ForgeDevelopment/trace/`.
- `EnablePerformanceLogging = true` records loading measurements in `BepInEx/PerformanceLogs/`.
- Level build diagnostics (`FactoryProgressWatch`) emit `factory.progress` / `factory.no-progress` warnings during `LG_Factory` generation if a build stage stalls.
