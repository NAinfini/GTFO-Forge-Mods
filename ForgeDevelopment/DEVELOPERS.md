# ForgeDevelopment Developer Guide

`ForgeDevelopment` (`ForgeDevelopment.Native.dll`, plugin GUID `NAinfini.ForgeDevelopment`) is an optional diagnostic and automated test-driver mod for GTFO map and mod authors. Players should never install it in normal play modpacks.

It depends only on `GTFOModding-GTFO_API` (`>= 0.6.1`) and `NAinfini-ForgeCore` (`>= 1.2.3`). It works on vanilla, MTFO, and Forge levels. When `ForgeEngine` is installed and running in `Authoring` mode, `ForgeDevelopment` can also call `ForgeEngine.Authoring.AuthorReads` at runtime by type name.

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
- **Hotkeys (when recorder/authoring is enabled)**: `F5` toggles the in-game experiment panel, `F6` adds a timeline bookmark, `F7` captures a full native state snapshot, `F8` takes a screenshot, `F9` writes a performance checkpoint (needs `EnablePerformanceLogging`), `F10` exports the generation report to `BepInEx/ForgeReports/`, `F3` exports loaded enemy ability definitions, and `F11` toggles combat sampling.

## Network Simulation (`NetSim`)

The `[Network Simulation]` settings delay or drop what this machine sends from the first frame, in solo and in multiplayer tests. A simulation turned on by a command ends when a second player joins.

## Driving a Game from the Command Line

`tools/run-drive-session.py start` launches the test profile into a level and stays running; `tools/drive_cli.py --session <work dir>/session.forge` sends it commands (`run <script>.test`, `install <zip>`, `checkpoint`, `expect`, `screenshot`, `quit`). A script run answers `"result": "PASS"` or `"FAIL"`, exits 0 or 1 and writes `run.md`. The session is silent (`--with-sound` keeps the sound) and renders at 1920×1080. `screenshot "title"` names a picture; a run with pictures also writes `contact-sheet.jpg`. For a picture, `call static:ForgeDevelopment.Native.Screenshot Light 0.5` lights the surroundings and `… Screenshot Gun 90 0 0.85` (yaw, pitch, share of the frame) holds the gun before the camera, and `… Screenshot HideHands` takes the hands and what they hold out of the picture; `… Screenshot Restore` or the end of the script gives all of it back.

## Recorder & Method Trace Probes

With `[Recorder] Enabled = true`, each recording writes to `BepInEx/ForgeReports/rec-*/`. The open segment is JSON Lines. Closed segments are gzip-compressed. A second human joining stops recording, tracing, and author commands. Bots are allowed.

- Trace definitions are read from `BepInEx/ForgeDevelopment/trace/*.forge`, commands from `BepInEx/ForgeDevelopment/commands/`. At startup the packaged `probes/` files are mirrored into both: a copy you did not touch follows the package on upgrade, an edited one stays, your own file names are never touched.
- `ReportsMaxGiB` is a hard cap, checked every minute while recording: the oldest runs go first, then the finished parts of the running recording. The part being written is never deleted; a part is at most `BudgetGiB` or `ReportsMaxGiB`, whichever is smaller.
- What a command left on (player protection, held input, a command's network simulation) is given back when a second player joins.
- `EnablePerformanceLogging = true` records loading measurements in `BepInEx/PerformanceLogs/`.
- While diagnostics are active, `FactoryProgressWatch` logs `factory.progress` during `LG_Factory` generation and warns `factory.no-progress` when a build stage stalls.
