# ForgeSkin

![The ForgeSkin editor: works, the 3D view and a part's livery layers](https://raw.githubusercontent.com/NAinfini/GTFO-Forge-Mods/main/ForgeSkin/docs/images/editor-overview.jpg)

Custom weapon and character skins for GTFO (`BepInEx 6 IL2CPP`), with a desktop editor for creating and exporting `.forgeskin` Thunderstore mods.

- **Desktop Skin Editor (Windows)**: Download `Setup.exe` or portable `.zip` from [Releases](https://github.com/NAinfini/GTFO-Forge-Mods/releases/latest) (中文下载同此链接).
- **Weapon skins & models**: Custom textures, whole-gun/part meshes, holo reticles, swinging charms, live ammo/kill screens, and event sounds.
- **Weapon inspect (`I` key)**: Animated first-person inspect motions for guns and melee weapons.
- **Character skins**: Custom humanoid models replacing your player body, lobby model, and first-person arms, with cloth/hair physics.
- **Multiplayer**: Everyone with the same skin mods sees each other's skins; players without a pack see vanilla gear cleanly. Host and clients must use matching versions of `ForgeSkin` and `ForgeCore`.

## Quick Start

- **Use skins**: Install skin mods from Thunderstore (`r2modman` installs `ForgeSkin` automatically) or drop `.forgeskin` files into `BepInEx/ForgeSkin/skins/`, then open **SKINS** in the lobby.
- **Make skins**: Open the ForgeSkin editor (built-in **Help** guide included) and use **Export -> Export as Thunderstore skin mod**.
- **Config**: `BepInEx/config/ForgeSkin.cfg` (or the gear icon in the lobby SKINS menu).

| Setting | Default | Purpose |
| --- | --- | --- |
| `Enabled` | `true` | Toggle all skins on/off. |
| `HologramShader`, `Toon`, `ClothPhysics`, `Charms`, `MovingParts` | `true` / `Deferred` | Visual toggles editable live from the lobby menu. |
| `Development` | `false` | Hot-reloads skin mods in `BepInEx/plugins` and logs to `BepInEx/ForgeSkin/forgeskin.log`. |

- **Source & Developer Guide**: [GitHub](https://github.com/NAinfini/GTFO-Forge-Mods) · [ForgeSkin/DEVELOPERS.md](https://github.com/NAinfini/GTFO-Forge-Mods/blob/main/ForgeSkin/DEVELOPERS.md) · Discord: **nainfini**

![Live ammo screen](https://raw.githubusercontent.com/NAinfini/GTFO-Forge-Mods/main/ForgeSkin/docs/images/gun-live-ammo-screen.jpg)
![Character skins in lobby](https://raw.githubusercontent.com/NAinfini/GTFO-Forge-Mods/main/ForgeSkin/docs/images/lobby-character-skins.jpg)
