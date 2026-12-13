# ForgeEmote Developer Guide

`ForgeEmote` adds an action wheel (`H` key by default) for tactical signals, gestures, dances, and paired teammate interactions. It depends on `BepInExPack_GTFO` and `ForgeCore` (`ForgeVisual` plays body/first-person `JointClip`s, `ForgeUI` draws the wheel and player markers, `ForgeAudio` plays cues, and `ForgeCore` handles player state sync).

## Building from Source

```powershell
dotnet build ForgeEmote/ForgeEmote.csproj -c Release --artifacts-path artifacts/dotnet -p:GTFOBepInExPath="<profile>/BepInEx"
```

Local media (`Assets/Clips/*.glb`, `Assets/Audio/*.ogg`, icons) are packaged alongside the plugin DLL under `ForgeEmote/`.

For local builds, set `FORGE_MODS_ROOT` to the directory containing `ForgeEmote/Assets/`. Keep the original clip licences with the media.

## Adding Custom Actions

Any `*.emote.forge` file placed inside a `ForgeEmote` folder under `BepInEx/plugins/` is loaded automatically, or plugins can register actions in code before entering a lobby by calling `ForgeEmote.Api.Emotes.Register(EmoteDefinition definition, out string? error)`.

### `*.emote.forge` / `EmoteDefinition` Fields

| Field | Description | Default |
| --- | --- | --- |
| `Id` | Unique `pack:entry` identifier (FNV-1a hashed on the wire; never rename after publishing). | required |
| `Name` | Localization key read from `lang/<language>.forge`. | required |
| `Icon` | `pack:entry` icon registered via `UIKitMod.Icons`. | none |
| `Page` | Wheel page (`tactical`, `gesture`, `dance`, or custom page keyed by `page.<id>`). | required |
| `Slot` | Slot index on the page (`0`–`7`). | `0` |
| `Clip` | Animation `.glb` clip played on the third-person body. | required |
| `FirstPersonClip` | First-person arm clip (arms stay hidden when omitted). | none |
| `Body` | `left-arm`, `right-arm`, `arms`, `upper`, or `full`. | by `Page` |
| `Pair` | Two-player offer/accept handshake (within `1.5 m`, waits up to `15 s`, clasps for `1.5 s`). | `false` |
| `PairHold` | Seconds into `Clip` where hands wait for a partner (`< clip length`). | `0` |
| `PairClasp` | Set to `false` to play up to the waiting pose and continue once when paired. A handshake uses the default held motion. | `true` |
| `Loop` | Repeats until cancelled. | `true` for `dance` |
| `FadeIn`, `FadeOut` | Blend times in seconds. | `0.15`, `0.2` |
| `View` | `first-person` or `third-person`. | `third-person` for `dance` |
| `Move` | `free` or `locked`. | `free` for `tactical` |
| `HideHeld` | Hides held gear during the animation. | `gesture`, `dance` |
| `CancelOnHit` | Cancels immediately on damage. | `dance` |
| `Crude` | Hidden for viewers with `Display.CrudeGestures = false`. | `false` |
| `Comms` | Vanilla comms line ID spoken at action start (`0` = none). | `0` |
| `Ping` | Places a ping marker at the player's crosshair. | `false` |
| `Sound` | Cue in the adjacent `audio/` folder (`cues.forge` + `.ogg`). | none |

Peers compare loaded actions by wire ID and clip hash during handshake; actions missing or modified on a client are skipped cleanly without desyncing other players.

## Wheel Ordering (`BepInEx/config/ForgeEmote/wheel.forge`)

Players can customize wheel slot ordering by listing action IDs per page (up to 8 per page):

```json
{
  "gesture": ["ForgeEmote:wave", "ForgeEmote:cheer"]
}
```

## Scripting API & Configuration

- `ForgeEmote.EmoteControl` exposes static main-thread helpers (`List`, `Play`, `Stop`, `State`, `Favourite`, `Favourites`, `Highlight`).
  During a two-player action, `State()` includes `phase=Offering`, `phase=Accepting` or `phase=Paired`.
- Player configuration lives in `BepInEx/config/NAinfini.ForgeEmote.cfg` (`View.ThirdPerson`, `View.ThirdPersonGestures`, `View.Distance`, `View.Shoulder`, `View.Height`, `View.BlendSeconds`, `View.Orbit`, `Display.CrudeGestures`). Favourites persist in `BepInEx/ForgeCore/Store/NAinfini.ForgeEmote.forge`.
