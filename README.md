# GTFO Forge Mods

Source code and releases for **GTFO Forge** mods (BepInEx 6 IL2CPP) and the GTFO Forge web editor.

- **Web Editor**: https://gtfo-forge.ca
- **Releases & Downloads**: [GitHub Releases](https://github.com/NAinfini/GTFO-Forge-Mods/releases/tag/ForgeEngine-v1.0.4) (contains packaged mod zips and the reworked 9-level demo Rundown `NAinfini-Forge_V1_Rundown`)

## Packages

| Package | Version | What it does | Download / Docs |
| --- | --- | --- | --- |
| [ForgeEngine](ForgeEngine/README.md) | 1.0.4 | Runtime mod for custom Rundowns built with https://gtfo-forge.ca (custom Geomorphs, Warden objectives, enemies, scout waves, weapons, triggers, multiplayer sync). | [Release](https://github.com/NAinfini/GTFO-Forge-Mods/releases/tag/ForgeEngine-v1.0.4) · [Dev Guide](ForgeEngine/DEVELOPERS.md) |
| [ForgeCore](ForgeCore/README.md) | 1.1.2 | Shared foundation library (network handshake/channels, UI layouts, spatial audio, weapon mounts, VFX pools). | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgeCore/) · [Dev Guide](ForgeCore/DEVELOPERS.md) |
| [ForgeSkin](ForgeSkin/README.md) | 1.0.9 | Weapon & character skins, live ammo/status screens, weapon inspect (`I`), plus the Windows desktop skin editor. | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgeSkin/) · [Dev Guide](ForgeSkin/DEVELOPERS.md) |
| [ForgeOrdnance](ForgeOrdnance/README.md) | 1.0.3 | Directional beacon call-in system: 30 Arsenal call-ins (supply pods, turrets, strikes, heavy weapons) and 4 exosuits. | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgeOrdnance/) · [Dev Guide](ForgeOrdnance/DEVELOPERS.md) |
| [ForgeWeapon_EnergyLab](ForgeWeapon_EnergyLab/README.md) | 1.0.4 | Eight standalone energy weapons (beam, chain arc, flamethrower, charge/shock orbs, blast gun, ricochet disc, gravity core). | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgeWeapon_EnergyLab/) · [Dev Guide](ForgeWeapon_EnergyLab/DEVELOPERS.md) |
| [ForgeReplay](ForgeReplay/README.md) | 1.0.6 | Records expeditions to `.frpl` and replays them in-game with free/FP/follow cameras, timeline events, and run stats. | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgeReplay/) · [Dev Guide](ForgeReplay/DEVELOPERS.md) |
| [ForgeEmote](ForgeEmote/README.md) | 1.0.4 | In-level action wheel (`H`): tactical callouts, gestures, dances with audio, and paired teammate emotes. | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgeEmote/) · [Dev Guide](ForgeEmote/DEVELOPERS.md) |
| [ForgeFrameGen](ForgeFrameGen/README.md) | 1.1.0 | Client-side NVIDIA DLSS / AMD FSR upscaling and Frame Generation (+ Reflex). | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgeFrameGen/) · [Dev Guide](ForgeFrameGen/DEVELOPERS.md) |
| [ForgeHUD](ForgeHUD/README.md) | 1.0.0 | Three client-side HUD themes (`Tactical`, `Minimal`, `Helldivers`) showing teammate ammo bars, packs, and infection. | [Release](https://github.com/NAinfini/GTFO-Forge-Mods/releases/tag/ForgeEngine-v1.0.4) · [Dev Guide](ForgeHUD/DEVELOPERS.md) |
| [ForgePerformance](ForgePerformance/README.md) | 1.0.3 | Client-side visual & crowd FPS optimization toggles (`NAinfini.ForgePerformance.cfg`). | [Thunderstore](https://thunderstore.io/c/gtfo/p/NAinfini/ForgePerformance/) · [Dev Guide](ForgePerformance/DEVELOPERS.md) |
| [ForgeDevelopment](ForgeDevelopment/README.md) | 1.0.4 | Author-only diagnostic, trace probe, and CLI test-driver plugin (not for player modpacks). | [Release](https://github.com/NAinfini/GTFO-Forge-Mods/releases/tag/ForgeEngine-v1.0.4) · [Dev Guide](ForgeDevelopment/DEVELOPERS.md) |

## Repository Layout

Why multiple languages appear in this repository:
- **C# (`Forge*/`)**: BepInEx 6 IL2CPP plugins and shared `Directory.Build.props` / `Build/` / `Testing/` projects.
- **C++ (`ForgeFrameGen/native/`)**: DirectX 12 bridge integrating NVIDIA Streamline/DLSS and AMD FidelityFX FSR SDKs.
- **TypeScript / Electron (`ForgeSkin/Editor/`, `Desktop/`, `Web/`)**: Windows desktop skin editor and shared UI helpers.
- **Unity / HLSL (`Tools/Vfx/ForgeVfx/`)**: Unity 2019.4.21f1 shader and VFX bundle generator for `ForgeCore`.
- **Python / PowerShell (`Build/`, `Tools/`, `Release/`)**: Mod zip packagers, identity/hash checks, and release verification scripts.

## Building Plugins

Keep package folders side by side (`Directory.Build.props` resolves relative paths), install GTFO + BepInEx 6 IL2CPP (run the game once to generate `BepInEx/interop/`), then build any plugin:

```powershell
dotnet build ForgeEngine/ForgeEngine.csproj -c Release -p:GTFOBepInExPath="<profile>/BepInEx"
```

- **Bug Reports**: [GitHub Issues](https://github.com/NAinfini/GTFO-Forge-Mods/issues) · **Discord**: **nainfini**
- **Licenses**: Per-package `LICENSE` / `NOTICE` files (code is MIT unless noted otherwise; VFX Unity source is CC0).

---

## 中文说明

**GTFO Forge** 系列模组的公开源码与打包发布仓库（含网页关卡编辑器 https://gtfo-forge.ca 的运行时 `ForgeEngine`、`ForgeCore`、`ForgeSkin` 皮肤与桌面编辑器、`ForgeOrdnance`、`ForgeReplay`、`ForgeFrameGen`、`ForgeHUD` 等共 11 个模组）。所有打包 zip 与新版 9 关展示合集 `NAinfini-Forge_V1_Rundown` 可直接在上方 Releases 下载。
