# ForgeCore Developer Guide

`ForgeCore` (`ForgeCore.dll`, plugin GUID `NAinfini.ForgeCore`, package `NAinfini-ForgeCore-1.2.3`) is the shared foundation library for GTFO Forge mods. It provides vanilla-game bindings, networking, settings, persistence, UI, audio, and world visuals in four namespaces:

- `ForgeCore` — asset bundles, logging, config, object pools, per-frame cached reads, networking, input leases, local storage, enemy/collider queries, combat calls, and data block helpers.
- `ForgeUI` — shared HUD regions, lobby buttons, loadout pickers, top menu bar pages, action wheel, key bindings, settings rows, and multi-language string tables.
- `ForgeAudio` — Ogg Vorbis cue libraries, positioned voices, wall occlusion, shared volume buses, and local footstep/weapon sound claims.
- `ForgeVisual` — asset bundles, weapon mounts and optics, imported `.fmesh` models, character outfit followers, cloth/chain physics, effects, beams, trails, outlines, and toon materials.

All public entry points are main-thread unless documented otherwise. Within 1.x, public members are additive only.

## Dependencies

- `BepInEx-BepInExPack_GTFO` (3.2.4+)
- `GTFOModding-GTFO_API` (0.6.1+)

`ForgeCore` has zero gameplay rules of its own and never depends on higher-level mods (`ForgeEngine` or standalone mods).

## Building

Run from the repository root against an installed GTFO BepInEx profile:

```powershell
dotnet build ForgeCore/ForgeCore.csproj -c Release --artifacts-path artifacts/dotnet --disable-build-servers -m:1 -p:GTFOBepInExPath="<profile>/BepInEx"
```

## Quick Start

Declare `NAinfini-ForgeCore-1.2.3` in your `manifest.json` and `[BepInDependency("NAinfini.ForgeCore")]` on your `BasePlugin`. Reference `ForgeCore.dll` with `Private="false"` (never bundle a copy inside your mod zip):

```xml
<ItemGroup>
  <Reference Include="$(GTFOBepInExPath)/plugins/NAinfini-ForgeCore/ForgeCore.dll" Private="false" />
  <Reference Include="$(GTFOBepInExPath)/core/BepInEx.Core.dll" Private="false" />
  <Reference Include="$(GTFOBepInExPath)/core/BepInEx.Unity.IL2CPP.dll" Private="false" />
  <Reference Include="$(GTFOBepInExPath)/core/Il2CppInterop.Runtime.dll" Private="false" />
  <Reference Include="$(GTFOBepInExPath)/interop/Il2Cppmscorlib.dll" Private="false" />
  <Reference Include="$(GTFOBepInExPath)/interop/Modules-ASM.dll" Private="false" />
  <Reference Include="$(GTFOBepInExPath)/interop/UnityEngine.CoreModule.dll" Private="false" />
  <Reference Include="$(GTFOBepInExPath)/interop/Unity.TextMeshPro.dll" Private="false" />
  <Reference Include="$(GTFOBepInExPath)/interop/UnityEngine.UI.dll" Private="false" />
</ItemGroup>
```

Minimal plugin opening a ForgeCore network channel:

```csharp
using System.Runtime.InteropServices;
using BepInEx;
using BepInEx.Unity.IL2CPP;
using ForgeCore;

[BepInPlugin(Id, "My Mod", "1.0.0")]
[BepInDependency("NAinfini.ForgeCore")]
internal sealed class Plugin : BasePlugin
{
    internal const string Id = "me.mymod";
    private static NetChannel _net = null!;
    private static NetEvent<Ping> _ping = null!;

    public override void Load()
    {
        _net = Net.Open(Id);
        _ping = _net.Event<Ping>("ping", (sender, ping) => Log.For(Id).ErrorOnce($"ping:{ping.Value}"));
    }

    internal static void Tick() => _ping.Broadcast(new Ping { Value = 1 });
}

[StructLayout(LayoutKind.Sequential, Pack = 1)]
internal struct Ping { public int Value; }
```

## Folder Layout

Core handles an early `StartPlaying` on clients still landing, including in MTFO rooms without ForgeEngine. Subscribe to `GameEvents.StateChanged` for the resulting state. Developer logs pair `start-playing-deferred` with `start-playing-replayed` or `start-playing-discarded`.

Core also lets a session with bots choose a new host after the host quit or crashed without a goodbye; the game alone waits for the bots for good. `GameEvents.MasterChanged` and `GameEvents.MasterMigrated` follow as after any other host migration. It works when every remaining player has ForgeCore. Developer logs write `host-timeout-bots-skipped`.

- `Core/` & `Once/` — Unity-free core logic (logging, pools, JSON store, chunk log, FNV/SHA-256, data block ledger, deterministic random).
- `Native/` & `Net/` — GTFO interop layer, centralized `Frame` driver, `GameHooks` / `GameEvents`, and `Net` handshake/channel transport.
- `UI/`, `Audio/`, `Visual/` — Subsystems, each split into `Core/` (Unity-free) and `Native/` (game-side).
- `lang/` — UI localization tables (`en.forge`, `zh.forge`).

## Core Subsystems (`ForgeCore`)

- **Local progression**. For your own non-MTFO Rundown, keep the handle returned by `Progression.SupplyWhileLoaded(id)` and dispose it on unload or rollback. A null result leaves the game in control. Releasing the last handle cancels any pending reply and preserves the save. `SuppliedByMod(id)` registers for the whole process. Never register vanilla or MTFO Rundowns.
- **Leaving a floor**. On the host, call `ExitScanSettleGate.Begin()` once and poll `ReadyToQuit()` on the main thread before requesting a return. The gate belongs to that floor. `ExitScanSettleException` carries the `exit-scan.*` code. `GameFloor.ResetScanner` stops the native scan routines and can restart them after moving a live scan.
- **Networking (`Net`, `NetChannel`)**: One `Forge/hello` handshake per peer verifies channel schemas (`NetChannel.Format`) and content fingerprints (`Content` / `ContentDetail`). Incompatible peers are refused cleanly per mod (`PeerState.Refused`) without breaking other mods or vanilla play. Supports reliable/unreliable events, receipted requests (`NetRequest`, `NetAsk`, `NetAnswer`), host-owned tables (`NetTable`), per-player state slots (`NetLobbyValue`, `PlayerStateSlot`), checkpoint snapshots (`NetCheckpointCopy`), and chunked byte transfers (`NetBytes`). All packets stamp `Net.World` (`NetWorld`) and drop stale-epoch traffic automatically. The handshake is read from the moment a player is in the session; every other message waits while the game restores a state and, for a player who joins a level under way, until they start playing. `NetChannel.Receiving` is false meanwhile, so do not ask again for something that has not come. A table write that would make the whole table larger than one message takes (1 MiB unless registered otherwise) throws `ArgumentException` with `core-net-table-full`; remove old rows before writing when a rewrite could pass the limit on the way.
- **Frame & Native Safety (`Frame`, `NativeObjects`, `EngineCalls`, `Vec`)**: Centralized `OnUpdate`, `OnLateUpdate`, `OnFixedUpdate`, and `OnQuit` callbacks with cached per-frame values (`GameTime`, `DeltaTime`, `UnscaledTime`, `Focus`, `ScreenWidth`/`Height`). `NativeObjects.Gone`, `Is<T>`, `Same`, `Identity`, `FieldOffset<T>`, and `Zeroed<T>` prevent Il2CppInterop wrapper identity bugs and zero-cost frame leaks.
- **Storage, Config & Logging (`Settings`, `Store`, `ChunkLog`, `Log`)**: `Settings.Adopt` / `Bind` maps mod settings into `BepInEx/config/<modId>.cfg`. `Store` writes atomic JSON progress files without clobbering damaged files. `ChunkLog` (`Compact`, `ChunkWriter`, `ChunkReader`) provides Brotli-compressed CRC-32 crash-safe recordings.
- **Assets & Images (`Assets`, `BundleLoad`, `Images`)**: `Assets.LoadAsync` with an expected digest hashes on a worker before loading, so a changed bundle is reported when `IsDone` is polled. `Images.Queue` decodes only the next few queued PNGs ahead of their uploads.
- **Gameplay & Queries (`Enemies`, `ColliderQuery`, `SweepQuery`, `StaticColliders`, `Combat`, `DataBlocks`, `Gear`, `InputLease`, `SoloDrop`, `Level`)**: Allocation-free reusable physics buffers (`ColliderQuery`, `SweepQuery`), safe `NativeDataBlockTables` add/replace transactions, `SpecialSlot` weapon lending, `HoldPoint` interactions, and `SoloDrop` scripted expedition entry/rejoin. A `SlowZone` whose `admit` callback throws is logged and skips its own pass only.
- **Recording Port (`Recording`)**: Lightweight observation bridge allowing mods (such as replay recorders) to attach `IRecordingProvider` listeners without hard cross-mod dependencies.

## UI (`ForgeUI`)

- **Lobby & Menus**: `LobbyButton` / `LobbyStrip` add buttons under `APPAREL` or beside player panels without overlapping other Forge mods. `PickerPanel` / `PickerSource` provide searchable loadout-style selection windows. `MenuBarButton` / `MenuScreen` add top-bar tabs.
- **HUD & Cockpit**: `HudCanvas` / `HudElement` / `HudRegion` coordinate shared screen regions, banners (`HudBanner`), corner notices (`HudNotices`), hit feedback (`HitFeedback`), enemy health bars (`EnemyHealthBar`), action wheels (`HudWheel`), and modular cockpit/HUD templates (`HudLoadout`, `HudTeammates`, `HudObjectives`, `HudVitals`, `Visor`).
- **Keys, Settings & Localization**: `UIKitKeys` registers rebindable keys directly in GTFO's Controls screen (`KeyAction`). `SettingsPages` binds switches, choices, and sliders (`SettingsToggle`, `SettingsChoice`, `SettingsSlider`) in-game. `UIKit` loads `lang/<lang>.forge` string tables and switches languages live. A key binding file that cannot be read at startup is left untouched: changes made in that session are not saved.
  Use `KeyAction.Find("modId/name")` to resolve a registered action. IDs are case-sensitive. Unknown IDs return `null`.

## Audio (`ForgeAudio`)

- **Libraries & Cues (`AudioKit`, `AudioLibrary`, `AudioCue`, `AudioVoice`)**: Loads Ogg Vorbis assets via `NVorbis` on background threads and mixes spatial/flat voices through GTFO's volume sliders (`MOD AUDIO`, `AudioVolumes`, `VolumeControl`), honoring voice limits (64 real voices / 256 logical states), distance bands, and wall/door occlusion. A layered cue that cannot be mixed or uploaded is reported and left out; the rest of the library loads.
- **Local Sound Overrides (`BodySoundClaim`, `WeaponActionClaim`)**: Lets equipment/exosuit mods silence or swap local footsteps and weapon action audio without touching other players.

## Visuals (`ForgeVisual`)

- **Asset Bundles & Models (`Bundles`, `Models`, `ImportedModels`, `MeshArrays`)**: Shared bundle loader (`Pack:item` naming) with `Assets.Keep` lifetime tracking and runtime `.fmesh` imported model loading (`ImportedModel`, `CameraFacing`, `InstancedMeshBatches`).
- **Weapon Mounting (`GunMount`, `GunHold`, `GunSights`, `SightLenses`, `HeldSettings`)**: Attaches custom first- and third-person gun models, solves hand placement (`GunHold.Solve`), attaches modular optics (`red-dot`, `holo`, `scope-2x`), and configures per-item ADS zoom FOV.
- **Characters, Chains & IK (`PlayerLooks`, `Persons`, `FirstPersonWear`, `BodyClip`, `LimbReach`, `ChainBinding`)**: Renders custom character outfits/bodies, hides vanilla body parts, drives joint clips (`JointClip`, `JointPlayback`), solves two-bone limbs, and simulates secondary spring chains (charms, hair, cloth).
- **World Effects (`Fx`, `Beams`, `Trails`, `GroundMarker`, `Decals`, `PointLights`, `Outlines`, `Glow`, `CameraShake`, `Toon`)**: Pooled GPU/particle effects, beams, trails, ground call-in rings, wall outlines, HDR emissive swaps (`Glow`), and cel/toon shading.

## Public API Index

### `ForgeCore`
`AgentModifiers`, `AnchorKind`, `Assets`, `BackpackDeploy`, `BlastLine`, `Bracket`, `BulletHitCall`, `BundleLoad`, `CameraLease`, `CarrySlot`, `Checkpoint`, `ChunkInfo`, `ChunkLog`, `ChunkLogFormatException`, `ChunkReader`, `ChunkWriter`, `ColliderQuery`, `Colours`, `Combat`, `Comms`, `CommsEntry`, `Compact`, `ContentFolders`, `ContentMatch`, `ContentDifferences`, `ContentPrint`, `DamageSettlement`, `DataBlockResult`, `DataBlocks`, `DeterministicRandom`, `Enemies`, `EnemyAlert`, `EnemyAlerts`, `EnemyDamageCall`, `EnemyLimb`, `EnemyPuppet`, `EnemySpawn`, `EngineCalls`, `ExpeditionClear`, `ExpeditionFailedCheck`, `ExpeditionProgress`, `ExpeditionSuccessResult`, `FactoryEvents`, `FileHashes`, `Fnv`, `Frame`, `GameAssets`, `GameEventPost`, `GameEvents`, `GameFloor`, `GameHooks`, `GameShardState`, `Gear`, `GearAssetReading`, `GearAssetStatus`, `GenerationFingerprint`, `GunPose`, `Hash`, `HitState`, `HoldPoint`, `HookPart`, `Hooks`, `IRecordingProvider`, `IShownObserver`, `Il2CppArrays`, `ImageJob`, `Images`, `InputButtonState`, `InputLease`, `InstalledPlugins`, `IntelMessage`, `InteractionSwitch`, `ItemSpawn`, `ItemSpawnRefusal`, `Items`, `LazyPatches`, `Level`, `LevelId`, `LevelSeeds`, `LoanedGun`, `LocalItemGate`, `Log`, `MarkerSpawn`, `ModLog`, `ModifierReading`, `ModifierTable`, `NativeDataBlockAuditException`, `NativeDataBlockConflictException`, `NativeDataBlockRegistration`, `NativeDataBlockTables`, `NativeObjects`, `NavMarkers`, `Net`, `NetAnswer`, `NetAsk`, `NetBytes`, `NetChannel`, `NetCheckpointCopy`, `NetEvent`, `NetLobbyValue`, `NetManifest`, `NetRequest`, `NetTable`, `NetTraffic`, `NetWorld`, `NoCall`, `NoiseCheckCall`, `OwnHitAttribution`, `OwnHitCorrection`, `OwnHitPrediction`, `OwnHitSettlement`, `OwnSpecialWeapon`, `PackItem`, `Patches`, `PeerState`, `PlayerHits`, `PlayerInfo`, `PlayerMotion`, `PlayerNoise`, `PlayerNoiseLease`, `PlayerPuppet`, `PlayerReceive`, `PlayerReceiveKind`, `PlayerStateSlot`, `PlayerStats`, `Players`, `PluginPrint`, `Png`, `Pool`, `PrefabBuild`, `Progression`, `PuppetMotion`, `Puppets`, `RayBracket`, `ReactorMessageCall`, `Recording`, `RecordingNames`, `RecordingNote`, `SentryCall`, `SentryStep`, `Session`, `SessionPlayer`, `Settings`, `SharedNativeBodies`, `ShownAnchor`, `ShownEffect`, `ShownKind`, `ShownModel`, `ShownModelKind`, `ShownPlace`, `ShownPose`, `ShownPoseKind`, `ShownSound`, `SlowLease`, `SlowZoneLease`, `SoloDrop`, `SoloDropRefusal`, `SoloDropState`, `SpawnRefusal`, `SpecialSlot`, `SpecialSlotLease`, `StackedVolumes`, `StartupOperationTiming`, `StartupTiming`, `StaticColliders`, `Store`, `StoreRead`, `StoreStatus`, `StrictJson`, `StrictJsonException`, `SupplyGift`, `SupplyKind`, `SurvivalWaveStart`, `SweepQuery`, `Vec`, `WarpMode`, `WarpRefusal`, `WarpResult`, `WieldedSlotGate`, `WorldEventCall`, `WorldStates`.

### `ForgeUI`
`ArcSide`, `ArrowDirection`, `BootMessageBeats`, `BootMessageLook`, `BootMessageWords`, `ChatLook`, `CommandItem`, `CommandListMode`, `CommandState`, `CompassPoint`, `CompassPointKind`, `ConfirmAnswer`, `ConfirmTicket`, `CrosshairAttachment`, `Ease`, `EnemyHealthBar`, `EnemyHealthBarStyle`, `GameBoosters`, `GameChatMove`, `GameCompass`, `GameHudClaims`, `GameHudHide`, `GameHudPart`, `GameHudRelease`, `GameIcon`, `GameIcons`, `GameInteraction`, `GameInventory`, `GameLocation`, `GameObjectives`, `GamePickups`, `GameResupplies`, `GameScan`, `GameSubtitles`, `GameTeammates`, `GameText`, `GameVitals`, `GameWardenIntel`, `GaugeMath`, `GearIcons`, `HeldMagazine`, `HintPart`, `HintRow`, `HitEdge`, `HitFeedback`, `HitFeedbackStyle`, `HitKind`, `HudAlign`, `HudAnchor`, `HudArcGauge`, `HudBanner`, `HudBarStyle`, `HudBearingArc`, `HudBootMessage`, `HudBox`, `HudCanvas`, `HudClock`, `HudColour`, `HudCommandList`, `HudDraw`, `HudElement`, `HudFringeSettings`, `HudGlowSettings`, `HudHintLine`, `HudInteraction`, `HudKeyGuide`, `HudKeyHint`, `HudKeyStyle`, `HudLabel`, `HudLoadout`, `HudLook`, `HudNotices`, `HudObjectives`, `HudPanelStyle`, `HudPlaced`, `HudPlacedKind`, `HudPlacedText`, `HudPlacement`, `HudPointer`, `HudRegion`, `HudRegions`, `HudResupply`, `HudReveal`, `HudSegmentBar`, `HudSequence`, `HudShape`, `HudShapeKind`, `HudSilhouette`, `HudSkillSlot`, `HudSlot`, `HudSubtitles`, `HudTable`, `HudTeammates`, `HudTimeline`, `HudVitals`, `HudVitalsPlace`, `HudWaypoints`, `HudWheel`, `HudWidget`, `IconEntry`, `IconPack`, `InteractPrompt`, `InteractionProgress`, `InteractionStyle`, `InventoryRow`, `ItemModelIcons`, `KeyAction`, `KeyChord`, `KeyGuideGroup`, `KeyGuideRow`, `KeyMode`, `KeyModes`, `KeyMods`, `LayoutState`, `LoadoutAmmo`, `LobbyArea`, `LobbyButton`, `LobbyStrip`, `LobbyStripItem`, `LobbyWidth`, `MenuBarButton`, `MenuBarPage`, `MenuScreen`, `MenuScreenWindow`, `MenuText`, `MenuTone`, `MeterPulse`, `MeterTone`, `NavMarkerHandle`, `NoticeQueue`, `NoticeTone`, `NumberText`, `ObjectiveLayer`, `ObjectiveLine`, `ObjectiveParts`, `ObjectiveStatus`, `ObjectiveTier`, `PickerCard`, `PickerClick`, `PickerInfo`, `PickerLayout`, `PickerPanel`, `PickerReadout`, `PickerScheme`, `PickerSource`, `PickerStat`, `PlayerHold`, `PlayerName`, `PointerHold`, `PointerToggle`, `PopupScope`, `PowerOnRhythm`, `PowerOnSpec`, `PowerOnTimeline`, `ProgressGauge`, `ProgressMode`, `ResourcePackKind`, `Resupply`, `ResupplyKind`, `ScanRequirement`, `ScreenChannel`, `ScreenCorner`, `ScreenEffect`, `ScreenEffectSpec`, `ScreenMath`, `ScreenMessage`, `ScreenPowerOn`, `ScreenProgress`, `ScreenStatus`, `ScreenTextLostException`, `ScreenTextRefusal`, `ScreenTimer`, `SettingsBlock`, `SettingsChoice`, `SettingsPages`, `SettingsRow`, `SettingsSlider`, `SettingsToggle`, `SlotFacts`, `TableCell`, `TapOrHold`, `TeammateGear`, `TeammateItem`, `TeammateState`, `TeammateTag`, `TeammateTagPlace`, `TeammateTagSource`, `TimelineMark`, `TimelineMath`, `TimelineShape`, `TimelineSpan`, `UIChoice`, `UIControl`, `UIKit`, `UIKitColors`, `UIKitFont`, `UIKitKeys`, `UIKitMod`, `UIKitSprites`, `UIPick`, `UISlider`, `UISwatches`, `UIText`, `UITexts`, `UIToggle`, `Visor`, `VisorMath`, `VisorState`, `Waypoint`, `WaypointId`, `WeaponListLine`, `WheelItem`, `WheelPage`.

### `ForgeAudio`
`AudioCue`, `AudioError`, `AudioFailure`, `AudioHandle`, `AudioKit`, `AudioLibrary`, `AudioSustain`, `AudioVoice`, `AudioVolumes`, `BodySound`, `BodySoundClaim`, `EndReason`, `GameSoundHandle`, `PlayOptions`, `PlayResult`, `PlayStatus`, `PlaybackState`, `VolumeControl`, `WeaponAction`, `WeaponActionClaim`.

### `ForgeVisual`
`Ambient`, `AmbientLease`, `AmbientValues`, `ArmDrive`, `ArmJoint`, `AttachedFx`, `Beam`, `BeamStyle`, `Beams`, `BodyBone`, `BodyClip`, `BodyClipOptions`, `BodyClipRig`, `BodyMeasure`, `BodyPart`, `BodyParts`, `BundleHandle`, `Bundles`, `CameraFacing`, `CameraShake`, `ChainBinding`, `ChainCapsule`, `ChainLimit`, `ChainLimitKind`, `ChainShape`, `ChainSpec`, `ChainState`, `Chains`, `ClipFingers`, `ClipRig`, `ColourSpace`, `Dds`, `DecalRing`, `Decals`, `DressOptions`, `Dressed`, `EnemyOutline`, `EnemyOutlineStyle`, `EnemyOutlineTracker`, `Facing`, `FieldReceipt`, `FingerBend`, `FingerFit`, `FirstPersonArms`, `FirstPersonWear`, `FirstPersonWearOptions`, `Fx`, `FxBlend`, `FxField`, `FxHandle`, `FxInstance`, `FxInstancePool`, `FxOptions`, `FxResult`, `FxSlots`, `Glow`, `GlowHandle`, `GlowMode`, `GlowSpot`, `GroundMarker`, `GroundMarkerStyle`, `GunFrame`, `GunGrip`, `GunGripEntry`, `GunGrips`, `GunHandAdjust`, `GunHold`, `GunHoldInput`, `GunHoldPreset`, `GunHoldResult`, `GunHoldRules`, `GunMount`, `GunMountOptions`, `GunNodes`, `GunPartMount`, `GunPartPoint`, `GunPartPoints`, `GunReach`, `GunSightFit`, `GunSights`, `GunSockets`, `HeavyBlast`, `HeldHiding`, `HeldMirror`, `HeldSettings`, `HeldSurfaces`, `HumanRig`, `ILookDress`, `IPlayerLookProvider`, `ImageBoard`, `ImageTextures`, `ImpactLook`, `Impacts`, `ImportedBone`, `ImportedCollisionShape`, `ImportedFacingPart`, `ImportedMaterial`, `ImportedModel`, `ImportedModelCodes`, `ImportedModelDescriptor`, `ImportedModelFailure`, `ImportedModelPart`, `ImportedModelResult`, `ImportedModels`, `ImportedSubmesh`, `ImportedTexture`, `InstancedDraw`, `InstancedMeshBatches`, `JointClip`, `JointMask`, `JointPlayback`, `JointPlayer`, `JointTrack`, `LimbReach`, `LitMaterial`, `LookText`, `MeshArrays`, `ModelHandle`, `Models`, `OutlineColor`, `OutlineHandle`, `OutlineNormals`, `Outlines`, `OwnBodyCut`, `OwnBodyOptions`, `OwnBodyView`, `ParticleChannel`, `ParticlePool`, `PersonHide`, `PersonHideOptions`, `Persons`, `PlayerLook`, `PlayerLookProvision`, `PlayerLooks`, `PointLightResult`, `PointLightSpec`, `PointLights`, `PoseCopy`, `PoseFingers`, `PoseLink`, `PoseReach`, `PoseTarget`, `Procedural`, `ProceduralCatalog`, `ProceduralColour`, `ProceduralLabel`, `ProceduralLook`, `ProceduralPainter`, `ProceduralParam`, `ProceduralProgram`, `ProjectileLooks`, `RigMap`, `RigShape`, `Shaders`, `ShakeSpec`, `SightKind`, `SightLensState`, `SightLensTemplate`, `SightLenses`, `SignBoard`, `SkinRebind`, `SkinRebindResult`, `SolidTextures`, `Sprite`, `SpriteFace`, `SpritePool`, `SpriteSheet`, `SpriteSpawn`, `SurfaceAppearance`, `SurfaceLook`, `SurfaceSlot`, `SurfaceSplit`, `Thrown`, `Toon`, `ToonDress`, `ToonLighting`, `Trail`, `TrailPuff`, `TrailStyle`, `Trails`, `WearBone`, `WorldBackdrop`, `WorldText`, `WorldTextStyle`, `ZoneLook`, `ZoneShape`, `ZoneStyle`, `ZoneVolume`.

*(Plus nested `NetChannel.Format`, `UIKit.GearName`/`GearText`, etc. exposed via static entry points above.)*
