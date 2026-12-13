# Changelog

## Unreleased

- Expedition loading times now follow the performance logging setting.
- Return tools can check that the current floor's exit scans have stopped before unloading it.
- Recording, tracing, and author commands stop when another player joins. Commands are refused if the game cannot confirm a solo session.
- Failed startup and plugin shutdown now cancel pending network simulation and release its hooks.

## 1.0.4

Rebuilt alongside ForgeEngine 1.0.4. Cleaned up public developer documentation.

## 1.0.3

Rebuilt alongside ForgeEngine 1.0.3 against ForgeCore 1.1.2; no changes of its own. Ships inside the local map workshop 1.0.5.

## 1.0.2

Built against ForgeCore 1.1.0; no changes of its own. Ships inside the local map workshop 1.0.4.

## 1.0.1

- Changed: everything heavy is off until turned on. Every trace profile now ships with `enabledByDefault: false`, so `[Recorder] TraceEnabled` installs nothing until a profile is turned on in `[Trace Profiles]`; `[Recorder] WorldCaptureEnabled` now defaults to false. `run-drive-session.py` still turns on what it uses (recorder, world capture, tracing and its five profiles) for the session.
- Removed: the trace profiles `author-room-wall`, `author-start-exit-rooms`, `cov4-mine-foam`, `cov4-stamina`, `dimension-landings`, `h10-map-overrides`, `sound-isolation-signatures` and `everything`, with the recorder's stamina and mine-foam readbacks that served only the two `cov4` profiles.
- Removed: `[Recorder] TraceAllProfiles`; turn profiles on one by one in `[Trace Profiles]`.
- Removed: `[DropMeasurement] CaptureWorkEnabled`; with the recorder and performance logging off (the defaults) only drop timing runs.
- Removed: the command files `start-exit-rooms.forge` and `model-workshop-components.forge`, and the six H9 state readbacks in `capture-native-state.forge`.
- Removed: `ProceduralFpsProbe`, the one-off trial of ForgeCore's procedural shader on the held gun.

## 1.0.0

- Changed: Forge Development now needs only Forge Core. It works in any level, the game's own, an MTFO rundown or a Forge map, without Forge Engine installed and without Authoring mode. Turn it off with `[General] Enabled = false` in `NAinfini.ForgeDevelopment.cfg`.
- Changed: reads that only Forge maps have (reloading plans, level variables, generation progress, authored room lookup, model shots, bot slots) come from Forge Engine when it is installed and in Authoring mode; otherwise they answer `forge-engine-not-installed` or `forge-engine-not-authoring`.
- Changed: the drive tools enter a level by rundown and level (`run-drive-session.py start --rundown <id> --level A1`) without a map package, find the game through Steam when `--game` is left out, take `--profile` and `--lock`, and run from a folder outside the repository.
- Changed: `god on` now blocks every hit the player takes and every infection change a level event applies (disinfection too), through Forge Core. The recorder no longer copies Forge Engine's per-step behavior trace (removed `[Recorder] BehaviorTraceEnabled`); Forge Engine's own logs keep those codes. `[Logging] Level` is gone.
- Changed: the test console no longer lets a passing command stand for an effect. `call` answering False, an empty `--until` answer, a `fire` with no shot or no readback, a `reload` that changed nothing and a `throw` that threw nothing now fail; each script run starts and ends from a reset baseline, its `expect log` reads only its own run (with `ignore=<regex>` for known noise), and a failure names the expected and actual value, the command and its result folder. Scripts find rooms by name or `@prefab` and buttons by prompt text instead of generated ids.
- Added: `SignLayers SelfTest` (a correct and three deliberately broken materials through the same judgement), `drop.stall` and `drop.wait` log lines between drop stage markers, and `rec-query.py` reads a recording that is still being written.

- First release. Optional diagnostics for level and mod authors: generation and performance reports, a session recorder, snapshots and in-game experiments. Players never need it, and it only starts when Forge Engine runs in Authoring mode.
