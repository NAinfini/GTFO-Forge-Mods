# ForgeSkin

![The ForgeSkin editor: works, the 3D view and a part's livery layers](https://raw.githubusercontent.com/NAinfini/GTFO-Forge-Mods/main/ForgeSkin/docs/images/editor-overview.jpg)

- **Skin editor (Windows)**: download the installer (`Setup.exe`) from https://github.com/NAinfini/GTFO-Forge-Mods/releases/latest
- **Source code**: https://github.com/NAinfini/GTFO-Forge-Mods
- **Skins**: each skin is its own mod. Install skin mods from Thunderstore, or make your own with the editor.

皮肤编辑器（Windows）下载：https://github.com/NAinfini/GTFO-Forge-Mods/releases/latest 里的安装包 `Setup.exe`。源码：https://github.com/NAinfini/GTFO-Forge-Mods。
皮肤是单独的模组：在 Thunderstore 上装，或用编辑器自己做。

Applies ForgeSkin weapon skins to your own gear in GTFO: replaced textures and materials, models mounted on the gun,
live screens (ammo, kills, damage dealt and taken, accuracy, health, infection — as digits or a bar), animated layers,
flashes and sounds played on game events (kill, hit, miss, fire, reload, aim, low ammo, empty, going down, revived, ...;
several sounds on one event play one at random, and kills can have their own sounds per enemy), and a custom part
layout. Skins can also hang charms on a cord or chain that sway with gravity and swing as you move (on the gun in your
own hands), and replace the reticle in a holographic sight (up to three layers, seen when you aim down it). A skin can also swap
one part, or the whole gun, for an imported model, move where the gun light's beam comes out with the model, and set a sight's lens, reticle and zoom.

Inspect your weapon: press the inspect key (I by default, under Forge mods on the game's key settings page) once, standing or
crouching, with any gun or melee weapon in your hands to look it over. Each kind of weapon has several motions and every press plays
one at random, never the same one twice in a row: the gun is turned to show both sides, the magazine or drum is pulled out, shown and
put back, a round is worked out of the chamber, caught and pushed back in, shotgun shells are ejected and loaded again, the slide or bolt
is pulled, revolvers spin and open their cylinder, and melee weapons are turned and swung in the hand. The hands and elbows move
through the game's own arm motion, so they stay on the weapon. Firing, aiming, reloading, sprinting, a menu or a hit ends it.

Character skins replace your whole character with an imported humanoid model. It moves with the game's own animations
(walking, running, crouching, jumping, holding the gun, going down, being revived), its hair, skirt and ribbons swing as you
move, and in first person you see the model's own arms; where you can be hit stays the original character's. The lobby
figure wears it too. The model need not be a whole human: a creature without fingers, with one arm or with unlike sides
works too. Only its hips need a bone; a part without one keeps its shape and moves with the part above it. You can also
give another player a character with the SKINS button on their bar: you see their own pick first, else the character you chose
for that player's slot, else the original; only you see it, and nothing is sent.

You normally don't install this by hand: skin mods made with the ForgeSkin editor list it as a dependency, so your mod
manager installs it with them.

This version needs ForgeCore 1.0.7 (本版本需要 ForgeCore 1.0.7). In multiplayer the host and every client need it:
a client's kill counts, kill sounds and damage screens come from the host's ForgeCore.
联机时房主和每个客机都要更新：客机的击杀数、击杀音效和伤害屏来自房主的 ForgeCore。

## Get skins, make skins

Forge provides the editor and this base mod; the skins themselves are mods their authors publish on Thunderstore.

- **Get skins**: find skin mods on Thunderstore and install them with your mod manager, like any other mod (they list
  ForgeSkin as a dependency), then pick them in the lobby with the SKINS button.
- **Make or change skins**: the ForgeSkin editor, for Windows. Download the installer (`Setup.exe`; it tells you when a new version is out and updates when you click Update) or the
  portable zip from the latest release: https://github.com/NAinfini/GTFO-Forge-Mods/releases/latest. Its built-in tutorial
  (**Help** on the right edge of the window) walks through a first gun skin and a character.
- **Share skins**: in the editor, **Export** → **Export as Thunderstore skin mod…** makes a zip ready for Thunderstore;
  upload it there yourself. Teammates see your skin once they install that mod.
- **A single skin file**: a `.forgeskin` someone sent you goes into `BepInEx/ForgeSkin/skins/` of your profile.
- **Source**: https://github.com/NAinfini/GTFO-Forge-Mods. Building the plugin and the editor from it (a BepInEx profile for the plugin, an online
  first start for Electron): the Build section of `DEVELOPERS.md`.

下载编辑器：https://github.com/NAinfini/GTFO-Forge-Mods/releases/latest （安装版 `Setup.exe` 启动时只检查有没有新版本，点「更新」才下载；也有免安装 zip）。
皮肤由作者各自发布在 Thunderstore，用模组管理器安装；自己做的皮肤在编辑器里点 **导出** → **导出为 Thunderstore 皮肤模组…**，
再自己上传到 Thunderstore。单个 `.forgeskin` 皮肤文件放进档案的 `BepInEx/ForgeSkin/skins/`。装好后在大厅点 SKINS 选用。

## Screenshots

![The Critical Line skin on the Omneco LRG, rendered in the editor](https://raw.githubusercontent.com/NAinfini/GTFO-Forge-Mods/main/ForgeSkin/docs/images/rifle-editor-render.jpg)
![A sniper skin, rendered in the editor](https://raw.githubusercontent.com/NAinfini/GTFO-Forge-Mods/main/ForgeSkin/docs/images/sniper-editor-render.jpg)
![A live ammo screen on a skinned pistol](https://raw.githubusercontent.com/NAinfini/GTFO-Forge-Mods/main/ForgeSkin/docs/images/gun-live-ammo-screen.jpg)
![A skinned pistol in a level](https://raw.githubusercontent.com/NAinfini/GTFO-Forge-Mods/main/ForgeSkin/docs/images/gun-glitch-corridor.jpg)
![The editor's works list and a pistol skin with a charm](https://raw.githubusercontent.com/NAinfini/GTFO-Forge-Mods/main/ForgeSkin/docs/images/editor-works-list.jpg)
![The lobby skin picker, choosing a character](https://raw.githubusercontent.com/NAinfini/GTFO-Forge-Mods/main/ForgeSkin/docs/images/picker-characters.jpg)
![Imported character models in the lobby](https://raw.githubusercontent.com/NAinfini/GTFO-Forge-Mods/main/ForgeSkin/docs/images/lobby-character-skins.jpg)
![A teammate's skinned rifle, seen from your side](https://raw.githubusercontent.com/NAinfini/GTFO-Forge-Mods/main/ForgeSkin/docs/images/teammate-sees-your-skin.jpg)

Your skins show on your gear: in your hands, on a sentry or mine you placed, on the magazines your gun drops, and on
pickups lying in the level whose item has a skin (they keep it when you pick them up). Teammates who have the same skin mod
installed see the character, skins, colours and adjustments you picked, and you see theirs; their skin's shot,
wield and down/revive sounds play at their gun. A teammate's gear whose skin you don't have (or have in another version)
keeps its original look, and the skin picker says which mod to install. Bots wear what the host picked for them;
teammates' mines keep their original look.

In the lobby, the SKINS button opens the skin picker: choose a character and a
skin for each gear, or the original look (a gear with several skins installed lists them all, each with the preview picture
its author exported with it; a pack from an older editor shows none until it is exported again), and recolour the skin's
player colours with one of the author's colour schemes or a row of hues. Your choices are kept in `BepInEx/config/ForgeSkin.choices.json` and `ForgeSkin.colours.json`. Skin packs go in
`BepInEx/ForgeSkin/skins`. Skins installed by the editor of ForgeSkin 1.1.0 or earlier are still in
`BepInEx/plugins/ForgeSkin/skins`, which the game no longer reads: open the editor once and it moves them over (the game's log
says so while skins are left there).

## Settings

`BepInEx/config/ForgeSkin.cfg`. `Enabled`, `HologramShader`, `Toon`, `ClothPhysics`, `Charms` and `MovingParts` are also behind the gear in the skin picker's title bar
(Show skins, Game hologram effect, toon rendering, cloth and hair physics, weapon charms, weapon moving parts); a change there applies at once and is saved to this file.

| Setting | Default | Meaning |
|---|---|---|
| `Enabled` | true | Turn off to apply no skins (your picks and colours are kept) |
| `Development` | false | For skin mod authors: also reload skins whenever a skin mod in the plugins folder changes, and write every detail to `BepInEx/ForgeSkin/forgeskin.log` (the skins folder is always followed) |
| `Readback` | false | Write each gear's vanilla part poses to `BepInEx/ForgeSkin/readback/` for troubleshooting |
| `HologramShader` | true | Draw holograms with the game's hologram shader; off uses a plain glow |
| `Toon` | Deferred | How a character's toon materials are drawn on your screen only: `Deferred` lit by the game and seen by the thermal sight, `Forward` a cleaner toon look the thermal sight does not see, `Off` like every other material |
| `ClothPhysics` | true | Move character skins' skirts, hair and straps with physics on your screen; off keeps them in the model's own shape |
| `Charms` | true | Show weapon skins' charms (pendants hanging on a rope) on your screen; off hides them on every gun |
| `MovingParts` | true | Show weapon skins' parts that spin or slide (such as a turning muzzle) on your screen; off hides them on every gun (a sight lens stays) |

Errors go to `BepInEx/LogOutput.log`, each with a code.
