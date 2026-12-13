# ForgeSkin

Custom weapon and character skins for GTFO (`BepInEx 6 IL2CPP`), with a desktop editor for creating and exporting `.forgeskin` Thunderstore mods.

- **Desktop Skin Editor (Windows)**: Download `Setup.exe` or portable `.zip` from [Releases](https://github.com/NAinfini/GTFO-Forge-Mods/releases/latest) (中文下载同此链接).
- **Editing a weapon skin** — Undo and redo apply to the open weapon skin. If you switch skins while a picture loads, choose the picture again in the new skin.
- **Wear counters** — A confirmed kill counts once per skin and item, even if several materials use it. If two items hit before the first result arrives, the game can still credit the later item.
- **Weapon skins & models**: Custom textures, whole-gun/part meshes, holo reticles, swinging charms, live ammo/kill screens, and event sounds.
- **Inspect** — Press `I` to start. A looping motion continues until you aim or another action interrupts it.
- **Character skins**: Custom humanoid models replacing your player body, lobby model, and first-person arms, with cloth/hair physics.
- **Multiplayer** — Players with matching skin packs see each other's skins. A missing or different pack leaves that item in its original look. Host and clients must use matching versions of `ForgeSkin` and `ForgeCore`.

## Quick Start

- **Use skins**: Install skin mods from Thunderstore (`r2modman` installs `ForgeSkin` automatically) or drop `.forgeskin` files into `BepInEx/ForgeSkin/skins/`, then open **SKINS** in the lobby.
- **Choosing a skin** — If your saved skin is missing or now belongs to another item, ForgeSkin tries the editor selection, then the first matching mod skin. Choose **ORIGINAL LOOK** to keep the default look.
- **Make skins**: Open the ForgeSkin editor (built-in **Help** guide included) and use **Export -> Export as Thunderstore skin mod**.
- **Try a skin** — The footer shows when your work is saved. Select a profile and choose **Apply** to install the color variant on screen. For a running game, check **Game log** to see whether it found the pack or equipped the skin.
- **Config**: `BepInEx/config/ForgeSkin.cfg` (or the gear icon in the lobby SKINS menu).

| Setting | Default | Purpose |
| --- | --- | --- |
| `Enabled` | `true` | Toggle all skins on/off. |
| `HologramShader`, `Toon`, `ClothPhysics`, `Charms`, `MovingParts` | `true` / `Deferred` | Visual toggles editable live from the lobby menu. |
| `Development` | `false` | Watches skin packs in `BepInEx/plugins` and writes detailed loading logs. The editor's skin folder is always watched. |

- **Source & Developer Guide**: [GitHub](https://github.com/NAinfini/GTFO-Forge-Mods) · [ForgeSkin/DEVELOPERS.md](https://github.com/NAinfini/GTFO-Forge-Mods/blob/main/ForgeSkin/DEVELOPERS.md) · Discord: **nainfini**
