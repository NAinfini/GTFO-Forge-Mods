# GTFO Forge Mods

Source snapshots for the **GTFO Forge** plugins for BepInEx 6 IL2CPP. The versions below identify the source in this repository. Store availability may differ.

[Website](https://gtfo-forge.ca) · [Desktop downloads](https://github.com/NAinfini/GTFO-Forge-Mods/releases) · [Source map](docs/MAP.md)

## Packages

| Package | Version | What it does | Download / Docs |
| --- | --- | --- | --- |
| [ForgeEngine](ForgeEngine/README.md) | 1.1.0 | Runtime mod for custom Rundowns built with https://gtfo-forge.ca (custom Geomorphs, Warden objectives, enemies, scout waves, weapons, triggers, multiplayer sync). | [Dev Guide](ForgeEngine/DEVELOPERS.md) |
| [ForgeCore](ForgeCore/README.md) | 1.2.3 | Shared foundation library (network handshake/channels, UI layouts, spatial audio, weapon mounts, VFX pools). | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgeCore/) · [Dev Guide](ForgeCore/DEVELOPERS.md) |
| [ForgeSkin](ForgeSkin/README.md) | 1.1.2 | Weapon & character skins, live ammo/status screens, weapon inspect (`I`), with a separate [Windows editor](https://github.com/NAinfini/GTFO-Forge-Mods/releases/latest). | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgeSkin/) · [Dev Guide](ForgeSkin/DEVELOPERS.md) |
| [ForgeOrdnance](ForgeOrdnance/README.md) | 1.1.0 | Directional beacon call-in system: 30 Arsenal call-ins (supply pods, turrets, strikes, heavy weapons) and 4 exosuits. | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgeOrdnance/) · [Dev Guide](ForgeOrdnance/DEVELOPERS.md) |
| [ForgeWeapon_EnergyLab](ForgeWeapon_EnergyLab/README.md) | 1.1.0 | Eight standalone energy weapons (beam, chain arc, flamethrower, charge/shock orbs, blast gun, ricochet disc, gravity core). | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgeWeapon_EnergyLab/) · [Dev Guide](ForgeWeapon_EnergyLab/DEVELOPERS.md) |
| [ForgeReplay](ForgeReplay/README.md) | 1.1.0 | Records expeditions to `.frpl` and replays them in-game with free/FP/follow cameras, timeline events, and run stats. | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgeReplay/) · [Dev Guide](ForgeReplay/DEVELOPERS.md) |
| [ForgeEmote](ForgeEmote/README.md) | 1.1.0 | In-level action wheel (`H`): tactical callouts, gestures, dances with audio, and paired teammate emotes. | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgeEmote/) · [Dev Guide](ForgeEmote/DEVELOPERS.md) |
| [ForgeFrameGen](ForgeFrameGen/README.md) | 1.2.0 | Client-side NVIDIA DLSS / AMD FSR upscaling and Frame Generation (+ Reflex). | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgeFrameGen/) · [Dev Guide](ForgeFrameGen/DEVELOPERS.md) |
| [ForgePerformance](ForgePerformance/README.md) | 1.1.0 | Client-side visual & crowd FPS optimization toggles (`NAinfini.ForgePerformance.cfg`). | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgePerformance/) · [Dev Guide](ForgePerformance/DEVELOPERS.md) |
| [ForgeDevelopment](ForgeDevelopment/README.md) | 1.0.5 | Optional author diagnostics for local testing. | [Dev Guide](ForgeDevelopment/DEVELOPERS.md) |

## Map workshop

[Desktop/workshop](Desktop/workshop) 1.0.10 is the Windows program for building maps, rooms, enemies and weapons. It ships with ForgeEngine. Its editor pages are in `Web/src` and `Web/locales`. This source is for reading: models, textures and the website server are not included, so the program cannot be built from here alone. Download it from [Releases](https://github.com/NAinfini/GTFO-Forge-Mods/releases/tag/ForgeWorkshop-v1.0.10).

## Building plugins

Keep the package folders together. Run GTFO once with BepInEx to generate the interop assemblies. From the repository root, build a standalone plugin with the path to your profile.

```powershell
dotnet build ForgePerformance/ForgePerformance.csproj -c Release -p:GTFOBepInExPath="<profile>/BepInEx"
```

See the [source map](docs/MAP.md) for additional build inputs. Each package carries its own licence and attribution. Report problems through [GitHub Issues](https://github.com/NAinfini/GTFO-Forge-Mods/issues).

---

## 中文说明

这里收录 8 个玩家模组、2 个作者工具和地图工坊的源码。表格标注源码版本。安装玩家模组时先装 ForgeCore，ForgePerformance 可独立安装。地图工坊源码供阅读，不含模型、贴图和网站服务端，不能单独构建；要用请下载桌面程序。

[网站](https://gtfo-forge.ca) · [桌面程序下载](https://github.com/NAinfini/GTFO-Forge-Mods/releases) · [源码和构建说明](docs/MAP.md)
