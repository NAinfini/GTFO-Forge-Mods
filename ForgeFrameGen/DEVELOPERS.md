# ForgeFrameGen Developer Guide

`ForgeFrameGen` adds NVIDIA DLSS Super Resolution, DLSS Frame Generation (+ Reflex), AMD FSR 3.1 / 4 upscaling, and FSR Frame Generation to GTFO. It consists of a BepInEx IL2CPP plugin (`ForgeFrameGen.csproj`), a C++ DirectX 12 / SDK bridge (`native/` -> `ForgeFrameGen.Native.dll`), and a preloader patcher (`preloader/`).

## Build and Package

Run from the repository root against an installed GTFO BepInEx profile:

```powershell
pwsh ForgeFrameGen/tools/build_native.ps1
dotnet build ForgeFrameGen/ForgeFrameGen.csproj -c Release --artifacts-path artifacts/dotnet -p:GTFOBepInExPath="<profile>/BepInEx"
python ForgeFrameGen/tools/package_release.py --artifacts-path artifacts/dotnet --output <out-dir>
```

`build_native.ps1` downloads and SHA-256 checks the pinned NVIDIA/AMD SDK binaries (`dlss-sdk.json`, `streamline-sdk.json`, `fidelityfx-sdk.json`). `package_release.py` only ships vendor DLLs matching those pins.

## Feature Requirements

- **Upscaling**: Requires a DirectX 12 GPU. `Auto` selects DLSS on NVIDIA RTX GPUs, FSR 4 on AMD Radeon RX 7000/9000 GPUs, and FSR 3.1 on other DX12 cards.
- **Frame Generation**: Requires windowed or borderless display mode with an active upscaler (including `DLAA / Native AA`). NVIDIA DLSS Frame Generation (with Reflex) requires RTX 40/50 series hardware and Windows Hardware-Accelerated GPU Scheduling enabled (restarting GTFO after enabling HAGS). All other DX12 GPUs use AMD FSR Frame Generation.

## In-Game Settings

Settings are appended to **Video > Advanced Graphics** and apply immediately without restarting:
- Upscaler (`Auto`, `DLSS`, `FSR`, `Off`), quality preset (`DLAA / Native AA` through `Ultra Performance`), DLSS model preset, exposure, Frame Generation (`Off`, `Auto`, `DLSS`, `FSR`), HUD compositing, Reflex, and frame cap.
- Works with any value of GTFO's built-in max queued render frames setting (including `0`).

## Architecture & Known Limits

- Presented frames route through a Direct3D 12 presenter so DLSS and Frame Generation can toggle live without restarting. On GPUs or paths where GTFO renders via DX11 textures, upscaling incurs a shared-surface copy.
- First-person weapons and particles lack native motion vectors and may smear during rapid camera motion; GTFO's own film grain and post-processing run before DLSS upscaling.

## External World Source API

Camera/split-screen mods can bypass the default `Players.Local.FPSCamera` hook and feed custom render targets into `ForgeFrameGen`:

- Call `ForgeFrameGen.WorldSource.Register(modId, source)` with an `IWorldSource` implementation and dispose the returned handle to restore the built-in camera source.
- Classify cameras via `Classify(camera)` -> `WorldCameraRole` (`Ignore`, `Prepare`, `Evaluate`, `PrepareAndEvaluate`).
- In `OnPrepareCamera(camera, in setup)`, apply jitter using `WorldSource.ApplyJitter(...)` from `FrameSetup` (`RenderWidth`, `RenderHeight`, `OutputWidth`, `OutputHeight`, `JitterX`, `JitterY`, `MipBias`, `FrameGenerationActive`, `MeasureHud`, `FrameNumber`).
- In `BuildFrame(camera, in setup, command, out frame)`, populate `WorldFrame` with render-sized `Color`, `Depth`, and Unity UV-delta `Motion` `RenderTexture`s plus unjittered `Projection` and `WorldToCamera` matrices. Call `WorldSource.InvalidateTextures()` whenever source textures are recreated.
- For HUD separation, return a `UI_Apply` component via `StandInHud`, implement `Present(upscaledWorld, destination)` (FSR FG), or set `SupportsHudMeasurement => true` and implement `MeasureHud(onBlack, onWhite)` (DLSS FG).
- External sources must disable camera post-process TAA and manage VRAM budgets carefully when allocating full-resolution multi-camera buffers.
