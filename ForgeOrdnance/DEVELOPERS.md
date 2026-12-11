# Forge Ordnance Developer Guide

`ForgeOrdnance` (`NAinfini.ForgeOrdnance`) provides a directional call-in beacon platform (`Carrier/`) along with two bundled content modules: **Arsenal** (supply pods, sentry turrets, standing devices, strikes, heavy weapons) and **Exosuits** (`Frames/`, four powered exosuits with custom cockpits and special weapons).

## Package Architecture

| Module | Folder | Namespace | Responsibility |
| --- | --- | --- | --- |
| Carrier | `Carrier/` | `ForgeOrdnance` | Key entry, beacon physics, cooldowns/uses, network sync, drop pods, turret burrow shells, direct drops, `Item` & `Gear` payloads, and public `OrdnanceApi`. |
| Arsenal | `Arsenal/` | `ForgeOrdnance.Arsenal` | 30 call-in definitions, 3 turret looks, strikes (`arsenal.Strike`), standing devices (`arsenal.Deployable`), and heavy weapon loans (`arsenal.HeavyWeapon`). |
| Exosuits | `Frames/` | `ForgeOrdnance.Frames` | 4 exosuit definitions, boarding/exit rules, cockpit HUD, sprint heat, and mounted suit weapons. |

All rendering, HUD, and audio route through `ForgeCore` (`ForgeVisual`, `ForgeUI`, `ForgeAudio`, `Combat`, `Net`, `Gear.SpecialSlot`).

## Building from Source

```powershell
dotnet build ForgeOrdnance/ForgeOrdnance.csproj -c Release --artifacts-path artifacts/dotnet -p:GTFOBepInExPath="<profile>/BepInEx"
dotnet run --project ForgeOrdnance/tests/Core/OrdnanceCore.csproj -c Release
python ForgeOrdnance/tools/package_release.py --artifacts-path artifacts/dotnet --output <out-dir>
```

## Adding Content Packs (JSON Only)

Any plugin folder under `BepInEx/plugins/` containing a `ForgeOrdnance/` subfolder is scanned automatically for call-in definition files (`*.ordnance.forge`), localization files (`lang/en.forge`, `lang/zh.forge`), and icons (`<id>.png`).

### Built-In Payload Kinds
- `Item`: Spawns vanilla `ItemDataBlock` pickups (`ResourcePack`, consumables, carry items) inside the drop pod bays.
- `Gear`: Spawns a sentry turret (`GearIDRange` / `GearJSON`), optionally skinned with `"Look": "Pack:turret-look"` and optional `Lifetime`.
- `arsenal.Strike`, `arsenal.Deployable`, `arsenal.HeavyWeapon`, and `Exosuit` (custom content types registered by the bundled Arsenal/Frames modules).

### Level Rules (`Settings.forge` & `DeclareLevel`)
Rundown authors can restrict allowed call-ins per expedition, disable the lobby picker (`CallMenu: false`), adjust cooldowns/uses, or schedule automatic `LevelStart` / `Event` / `Place` drops directly from a Rundown content folder (`ForgeOrdnance/Settings.forge`) or in code via `OrdnanceApi.DeclareLevel(...)`.

## Code Extension API (`ForgeOrdnance`)

Reference `ForgeOrdnance.dll` (`Private="false"`) and declare `[BepInDependency("NAinfini.ForgeOrdnance")]` and `[BepInDependency("NAinfini.ForgeCore")]`. Register custom payload kinds, categories, and turret looks inside `BasePlugin.Load()`:

```csharp
using System.Text.Json;
using ForgeOrdnance;

OrdnanceApi.RegisterCategory("Drone", () => "Drones", 5, 0x40C8FF);
OrdnanceApi.RegisterPayload("author.DroneDrop", new MyDronePayload());

public sealed class MyDronePayload : IOrdnancePayload
{
    public object Parse(JsonElement payload) => new object(); // validate & parse payload fields
    public void Execute(OrdnanceExecution execution) { /* host only when beacon lands/opens */ }
    public void OnBeaconLanded(OrdnancePresentation p) { } // every peer
    public void OnArrived(OrdnancePresentation p)
    {
        var pod = OrdnanceDelivery.StartPod(p); // null for Direct arrivals
        if (pod == null) return;
        pod.Opened += () => { /* attach model to pod.WeaponBay / pod.Anchor(...) */ };
    }
    public bool HasOwnArrival => true;
    public bool SupportsDirect => true;
    public void OnData(OrdnancePayloadData data) { }
    public byte[] RefreshState(ulong summoner, uint throwId, byte tag, byte[] data) => data;
}
```

### Core Extension Primitives
- **`OrdnanceDelivery`**: `StartPod(p)`, `StartShell(p)` (burrowing turret/device base), `PodContentsDelay`, `ShellReadyDelay`, `HostAfter`, `HostWatchPickups`, `HostReportPodEmpty`.
- **In-pod / world claiming (`OrdnancePod.AddClaimable`, `OrdnanceDelivery.AddClaimable`)**: Handled aim prompt, server reservation, timeout (`8 s`), and host verification (`ClaimableSpec`).
- **Turret looks (`OrdnanceTurrets.RegisterLook`)**: Registers a `ForgeVisual.ModelHandle` with `base`, `yaw`, `head`, `muzzle`, and optional `barrel` nodes (`Deployed`, `Online`, `Expiring` events).
- **Custom pod geometry (`IOrdnancePayload.GetPodAppearance`)**: Returns `OrdnancePodAppearance` with animated door hinges and socket transforms.
- **State replication**: `OrdnanceApi.SendData` (one-shot bytes up to 192 B), `SendState` / `ClearState` (host-kept per-call state up to 256 entries, automatically synced to late joiners and refreshed via `RefreshState`), and `RefundCall` (restores unused calls with a short cooldown).
- **Blocking calls (`OrdnanceApi.BlockCalls(reason)`)**: Disposable lease suppressing call-in input (used while piloting exosuits or interacting with custom UI).

## Networking

All carrier, Arsenal, and Exosuit traffic rides one `ForgeCore.Net` channel (`NAinfini.ForgeOrdnance`). Handshake compares the schema fingerprint and content hash across all definitions and registered payload kinds; peers missing an extension pack or using modified definitions are refused cleanly on both sides.

## Player Reference

- Hold the call-in key (configurable under GTFO Controls -> Forge Ordnance), enter the directional code with arrow keys, and throw the beacon (`G` / throw key).
- Config lives in `BepInEx/config/NAinfini.ForgeOrdnance.cfg`.
- Everyone in the lobby must install matching versions and add-ons. Code is MIT licensed; bundled model/audio third-party credits ship in the package `NOTICE` and `LICENSE.forge` files.
