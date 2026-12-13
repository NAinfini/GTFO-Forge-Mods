# ForgeReplay Developer Guide

`ForgeReplay` records GTFO expeditions into compact `.frpl` files (`ForgeCore.ChunkLog`) and plays them back inside GTFO with free, first-person, follow, overhead, and orbit cameras, live event timelines, statistics, and member ratings.

- `Core/` contains all Unity/GTFO-free logic (codec, chunk reader/writer, timeline analysis, statistics, radar scoring).
- `Native/` integrates with GTFO playback, puppets, cameras, and `ForgeUI` screens via `ForgeCore`.

## Building

```powershell
dotnet build ForgeReplay/ForgeReplay.csproj -c Release --disable-build-servers -m:1 -p:GTFOBepInExPath="<profile>/BepInEx"
```

## Recording Format (`.frpl`)

Recordings are saved beside the game executable at `replay/<yyyyMMdd-HHmmss>_<rundownId>-<tier><level>.frpl` using `ForgeCore.ChunkLog` (`ReplayHeader.FormatVersion = 13`, Brotli-compressed chunks with CRC-32 checksums).

- **Chunk 0 (Header)**: Written at level build. Stores game revision, installed plugin GUIDs/versions/SHA-256s, rundown/tier/level indices, build/host/session seeds, generation section hashes, initial player slots (`0–3` with gear JSON, vanity outfit, and `PlayerLooks` descriptions), installed content hashes, and rundown title.
- **Data Chunks (~2 s blocks, keyframes every 30 s & checkpoint reloads)**:
  - Compact delta-compressed poses (`PlayerRecorder` samples teammates up to 33 ms and local player every frame; `EnemyRecorder` samples hunting enemies every 50 ms, awake every 100 ms, sleeping every 1000 ms, plus immediate wakeup bursts).
  - Quantized 6-byte smallest-three quaternions and compact position deltas (`ForgeCore.Compact`).
  - Timeline events (`Event kind 2`), including door/scan/terminal/wave transitions and third-party mod notes.
- **Chunk 3 (Footer / `RunSummary`)**: Written on expedition end with outcome (`success`, `failed`, `left`), duration, per-slot combat totals, and recorder health counters (lost samples/events, queue depth, frame time histogram). Incomplete/crashed runs lack a footer and are indexed cleanly when opened in the replay list.

## Offline Report Export (`Core/RunReport.cs`)

`Analysis.Run` processes a recording in a single pass to produce `<recording>.stats.forge` (`schema: 1`), computing per-weapon and per-enemy damage lines, friendly fire, downs/revives, resupply usage, wave stats, tension curves, zone movement, and resource containers (explicitly flagging host-reconstructed estimates on client recordings).

## Public Control & Mod Events

### Mod Notes (`ForgeCore.Recording.Note`)
Any mod can emit timeline markers into active recordings without taking a compile-time dependency on `ForgeReplay` by calling `ForgeCore.Recording.Note(modId, kind, payload, mark)` (payload up to 1024 bytes). Marked notes appear on the replay timeline and in exported `.stats.forge` JSON under `notes`.

### Events & Scripting (`ForgeReplay`)
- `ForgeReplay.ReplayEvents`: Subscribe to `RecordingFinished(RecordingInfo)` when a recording closes cleanly and `OnNote(ReplayNote)` when playback passes a custom note.
- `ForgeReplay.ReplayControl`: Static main-thread automation interface (`List()`, `OpenList()`, `ListView(...)`, `Play(file)`, `State()`, `Jump(ms)`, `Pause()`, `Resume()`, `Watch(slot)`, `View(mode)`, `Auto(...)`, `HighlightList(n)`, `Assist(...)`, `DamageNumbers(...)`, `Film(...)`, `ExportStats(file)`, `Disk(limitMb)`, `Prune()`, `Recordings()`, `Exit()`).
- `ReplayProbe.Held()` compares visible equipment with the recording. `TraceStart()` requires active playback. `TraceStop()` returns sound events until collection stops or playback ends. Collect the result before starting another replay. Use `ReplayControl.Watch(slot)` to change the followed player.
- Enable ForgeCore developer logging before playback to run the main-thread stall monitor.

## Player Guide Summary

- Open **REPLAYS** from GTFO's main menu bar, pick a run, and click **PLAY**. Only players recording/watching need the mod installed.
- Pass `--forge-replay-no-recording` on launch to skip automatic recording for one game session.
- Legacy recordings from earlier formats are converted in the background when scanning the replay list.
