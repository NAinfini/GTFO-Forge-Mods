# ForgeSkin Developer Guide

`ForgeSkin` (`ForgeSkin.Plugin.dll`) applies `.forgeskin` resource packs in GTFO (custom weapon textures, whole-gun/part meshes, optics, charms, character outfits, wear stages, animated layers, live ammo/status screens, audio triggers, and custom weapon inspect animations). It depends only on `BepInExPack_GTFO` and `ForgeCore`.

This repository also ships the cross-platform Electron + .NET desktop skin editor (`ForgeSkin/Editor/` + `ForgeSkin/Backend/`).

## Building the Plugin

Run from the repository root (or mirror root) against an installed GTFO BepInEx profile:

```powershell
dotnet build ForgeSkin/ForgeSkin.csproj -c Release --artifacts-path artifacts/dotnet -p:GTFOBepInExPath="<profile>/BepInEx"
python ForgeSkin/tools/package_release.py --artifacts-path artifacts/dotnet --output <out-dir>
```

> **Note on reproducible release builds**: `ForgeCore` embeds media from `ForgeCore/Assets/Sights/` and `ForgeCore/Assets/Vfx/`. The public mirror includes those files; in a monorepo checkout without them, pass `-p:ForgeModsRoot=<path-to-Mods>/`.

## Building the Desktop Skin Editor

Prerequisites: **.NET 10 SDK**, **Node 26.5.1+**, and **pnpm 11+**. No GTFO game install is needed to run the editor UI in dev mode.

```powershell
cd ForgeSkin/Editor
pnpm install --frozen-lockfile
pnpm lint
pnpm start
```

- `Editor/` shares TypeScript modules under `Web/` (included in the mirror) and reads shader definitions from `ForgeCore/Visual/Data/`.
- Dev server runs on port `5190` (`FORGESKIN_DEV_PORT` overrides it).
- To build the Squirrel Windows installer and portable ZIP (requires a built `ForgeCore` and `ForgeSkin` zip from `Release/`):
  ```powershell
  pwsh ForgeSkin/tools/build-editor-release.ps1 -ForgeCore <path>/NAinfini-ForgeCore-<ver>.zip -ForgeSkin <path>/NAinfini-ForgeSkin-<ver>.zip -BepInEx "<profile>/BepInEx"
  ```
- Plugin and editor versions are independent: plugin versions are controlled by `Release/release.json` (`NAinfini-ForgeSkin`), while editor versions live in `ForgeSkin/Editor/package.json`.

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

Custom inspect animations (`Core/inspect/<action>-<gear>.json` or `inspect/<id>.json` inside packs) animate weapon root (`gun`), hand targets/fingers (`grip`, `off`), moving parts (`move.<part>`), FOV curves (`itemFovScale`), view framing (`placementXY`), and audio cues (`cues`).

See the scripts under `ForgeSkin/tools/` (`inspect_trace.py`, `inspect_arm.py`, `inspect_game.py`) for offline Blender rendering, IK elbow solving, and ergonomics checks.

## Multiplayer & Logs

- Players see their own skins locally and automatically sync active weapon/character looks over `ForgeCore.Net` (`(owner, gearId)` keys). Sentries inherit the placer's skin.
- Errors log to `BepInEx/LogOutput.log`. Enabling `Development = true` in `NAinfini.ForgeSkin.cfg` enables live hot-reload integration with the editor and detailed swap logs in `BepInEx/ForgeSkin/forgeskin.log`.
- Launching the editor with `--ai-control` (or `FORGESKIN_AI_CONTROL=1`) exposes Chromium DevTools on `127.0.0.1` (`9333` default) and `window.forgeAI` for automated testing.
