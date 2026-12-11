# ForgeHUD Developer Guide

`ForgeHUD` provides three alternative HUD themes (`Tactical`, `Minimal`, `Helldivers`) rendered on top of `ForgeCore`'s `ForgeUI` templates (`Native/HudStyles.cs`). It holds layout styling and user preferences only; all UI widgets, teammate status readouts, and game-HUD hiding come from `ForgeCore` (`HideGameHud`, `MoveGameChat`).

## Build

```powershell
dotnet build ForgeHUD/ForgeHUD.csproj -c Release --artifacts-path artifacts/dotnet -p:GTFOBepInExPath="<profile>/BepInEx"
python ForgeHUD/tools/package_release.py --artifacts-path artifacts/dotnet --output <out-dir>
```

## Configuration

| Key | Description | Default |
| --- | --- | --- |
| `Display / Style` | `Vanilla` (restores default GTFO HUD), `Tactical`, `Minimal`, or `Helldivers`. Mirrors the in-game **Settings > HUD > HUD style** selector. | `Tactical` |

## Behaviour Details

- Moves weapons to top-right, game chat to bottom-right, and local health to bottom-left (bottom-center in `Minimal`), while keeping GTFO's native compass, crosshair, hit feedback, screen flashes, and stamina tint untouched.
- Shows teammates' primary, special, and tool ammo reserve bars, packs/uses, consumables, infection, heart rate, and packs applied to you.
- **GTFO networking limit**: Healing applied to you by a teammate's medi-pack is replicated by the game to the host only; ammo and tool packs appear on all machines.
