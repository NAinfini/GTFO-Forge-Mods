# ForgeSkin Developer Guide

`ForgeSkin` (`ForgeSkin.Plugin.dll`) applies `.forgeskin` resource packs in GTFO (custom weapon textures, whole-gun/part meshes, optics, charms, character outfits, wear stages, animated layers, live ammo/status screens, audio triggers, and custom weapon inspect animations). It depends only on `BepInExPack_GTFO` and `ForgeCore`.

Download the [Windows editor](https://github.com/NAinfini/GTFO-Forge-Mods/releases/latest) separately. It has its own version and update feed.

## Building the Plugin

Run from the repository root (or mirror root) against an installed GTFO BepInEx profile:

```powershell
dotnet build ForgeSkin/ForgeSkin.csproj -c Release --artifacts-path artifacts/dotnet -p:GTFOBepInExPath="<profile>/BepInEx"
```

> **Note on reproducible release builds**: `ForgeCore` embeds media from `ForgeCore/Assets/Sights/` and `ForgeCore/Assets/Vfx/`. The public mirror includes those files; in a monorepo checkout without them, pass `-p:ForgeModsRoot=<path-to-Mods>/`.

## Installing & Loading Skin Packs

- **Standard player folder**: Place `.forgeskin` files under `BepInEx/ForgeSkin/skins/`. Selection state per weapon/character persists in `active.json`.
- **Bundling packs in a Thunderstore mod**: Place `.forgeskin` files anywhere in your mod folder (`BepInEx/plugins/<YourMod>/`) and add a `forgeskin.forge` text manifest at the root of your mod folder listing one relative `.forgeskin` path per line (`#` comments allowed).
- **Code registration**: Call `ForgeSkin.Plugin.SkinPacks.Register(path)` inside `BasePlugin.Load()`.
- **Shared texture stores**: Multi-skin packs exported as a mod can deduplicate shared textures into `<name>.forgeskinshared` referenced by `shared.json` inside each pack.

Invalid packs fail safely without crashing GTFO and log `skin-pack-rejected` with a specific `SkinFormatException` reason (`bad-image`, `bad-mesh`, `bad-audio`, `missing-file`, etc.).

## Texture, Shader & Mesh Rules

- **Metallic/Smoothness**: Standard GTFO gear layout (`R` = metallic, `G` = smoothness).
- **Precompressed DDS**: Material and attachment textures support BC1 (opaque) and BC3 (alpha / DXT5nm normal maps) with DX10 headers, full mip chains, and dimensions divisible by `4` (up to `16384`). Layer atlases must remain PNG or JPEG (max `4096`).
- **Emissive / Glow**: Material and attachment `EmissiveColor * EmissiveIntensity` maps linearly (`ColourSpace.EmissionPerUnit = 0.01` for `CustomGearShader`); weapon displays (`Display_GearShader`) scale relative to the vanilla display's luminance so HUD readouts remain legible.
- **Albedo Cap**: To prevent deferred gear shaders from blowing out to white during close-up weapon inspects, `pack.build` applies a soft knee curve above linear luminance `0.46` (`K = 0.6 * C`, `C = 0.46`) matching the editor's viewport shader.
- **SFM1 Meshes**: Whole-gun and attachment geometry use ForgeSkin's SFM1 mesh binary uploaded through `ForgeVisual.MeshArrays.Build`.

## Weapon Inspect Motions

The plugin and offline player align each forearm roll bone with its share of the wrist twist when the native rotation points the opposite way. Only twist around the aim axis changes. Consecutive frames also ease rapid turns using `forearmTwistDegreesPerSecond` in `Core/inspect-table.json`. The pose correction ends first so the sleeve can settle before native playback resumes. Missing roll bones keep the native pose and log `no matching` with the arm name once.

Custom inspect animations (`Core/inspect/<action>-<gear>.json` or `inspect/<id>.json` inside packs) animate weapon root (`gun`), hand targets/fingers (`grip`, `off`), moving parts (`move.<part>`), FOV curves (`itemFovScale`), view framing (`placementXY`), and audio cues (`cues`).

## Multiplayer & Logs

- Players see their own skins locally and automatically sync active weapon/character looks over `ForgeCore.Net` (`(owner, gearId)` keys). Sentries inherit the placer's skin.
- The editor reads load and equip results from `BepInEx/ForgeSkin/forgeskin.log`. Set `Development = true` in `BepInEx/config/ForgeSkin.cfg` for detailed logs and live reload of packs in the plugins folder.
