# Extended frame generation integration

This branch integrates the experimental Extended features directly into ForgeFrameGen. It retains the upstream plugin identity and original preloader, with no community bootstrap, runtime assembly substitution, or delta files.

## Build and dependencies

Use Windows x64, VS 2022 C++, CMake, PowerShell 7, Python and .NET SDK. Set GTFO_BEPINEX_PATH to a GTFO profile with BepInEx and interop assemblies. If ForgeCore is nested in its package directory, set ForgeCoreReferencePath to its installed DLL.

    dotnet build ForgeFrameGen/ForgeFrameGen.csproj -c Release

Existing NVIDIA and AMD SDK hashes remain pinned in the existing SDK manifests. Optional runtime binaries are supplied locally; no proprietary runtime DLLs are committed.

- Intel XeSS/XeLL headers: Intel XeSS SDK, MIT notice in native/vendor/intel-xess. Set FORGE_XEFG_RUNTIME_DIR to a directory containing the corresponding libxess_fg.dll and libxell.dll.
- MFG Unlocker: dashdogy, selected helper headers and license in native/vendor/mfg-unlocker; optional local input FORGE_MFG_UNLOCKER_DLL is hash-checked against tested 1.8.2.67. The current headless preparation script applies one explicit, documented byte change to the provider to suppress its overlay. A source-built headless provider is preferable for upstream release.
- NVAPI: NVIDIA, MIT notice and pinned source commit in native/vendor/nvapi, including the import library.
- Frame Warp: experimental NVIDIA NGX late-warp runtime, locally supplied nvngx_latewarp.dll; no redistributed binary. Integration draws on JeanueOW/reflex2warp and chasmlol's probe code, with included MIT notices.

Verify applicable runtime redistribution terms before packaging. Independent high-refresh presentation is excluded from the production build.


## Exact runtime versions and acquisition

The following release assets and file hashes identify the previously tested runtime set. The Intel file Git blob hashes also match the official v3.0.2 tag. Download and extract these separately from the ForgeFrameGen sources.

| Runtime | Source / version | SHA-256 of exact tested input |
| --- | --- | --- |
| libxess_fg.dll | [Intel XeSS SDK 3.0.2](https://github.com/intel/xess/releases/download/v3.0.2/XeSS_SDK_3.0.2.zip), file 1.3.1.78, bin/libxess_fg.dll | ec5e0c65e075570c6ede72618bb666d0be0c2e10b2ea9762c0fe8cb8e375ab27 |
| libxell.dll | Same Intel SDK 3.0.2, file 1.3.2.10, bin/libxell.dll | d2030dcd694fda8f2ec7e044b13e6db8f0b56d4ba9113a5efad334e3f3ded8c7 |
| MFGUnlocker.dll | [dashdogy v1.8.2 ZIP](https://github.com/dashdogy/MFG-Unlocker/releases/download/v1.8.2/MFGUnlocker-v1.8.2.zip), file 1.8.2.67 | b61d7f8441a369b2b2c795b73ed4a17d2ca379ed26ab48f45bd31c50a442089a |
| nvngx_latewarp.dll | NVIDIA NGX 310.7.0.0, distributed with THE FINALS; [authorized local acquisition instructions](https://github.com/chasmlol/reflex2-warp-lab#1-get-the-reflex-2-files-from-the-finals) | 4cd075c1602458f731480db39c8c84965fb15c36e77c5ecc3304a6c199a893d2 |

The NVIDIA Frame Warp runtime has no verified standalone public SDK download. Obtain it from an authorized game installation; the linked Warp Lab instructions describe retrieving it using your own Steam account. A newer THE FINALS build may ship different bytes. The reference hash also matches [Warp Lab's findings](https://github.com/chasmlol/reflex2-warp-lab/blob/main/docs/FINDINGS.md). For reference, [JeanueOW/reflex2warp v0.8.0](https://github.com/JeanueOW/reflex2warp/releases/tag/v0.8.0) documents the same runtime requirement.

Existing automatic SDK inputs:

- [NVIDIA DLSS SDK v310.9.16](https://github.com/NVIDIA/DLSS/tree/v310.9.16) (commit 9981c6350dc58c0ce21f024fd65e31e851c31689), pinned in dlss-sdk.json.
- [NVIDIA Streamline SDK v2.14.16](https://github.com/NVIDIA-RTX/Streamline/releases/download/v2.14.16/streamline-sdk-v2.14.16.zip), pinned in streamline-sdk.json; includes Reflex and PCL.
- [NVIDIA NVAPI](https://github.com/NVIDIA/nvapi/tree/51e5aae4bc40c3ccd3fb7d4dfd94256e7bfc496e), pinned source/import library included.
- [AMD FidelityFX SDK v2.4.0](https://github.com/GPUOpen-LibrariesAndSDKs/FidelityFX-SDK/tree/v2.4.0), pinned in fidelityfx-sdk.json.

Intel and NVIDIA runtime DLLs are vendor binaries. The MFG source is available at [v1.8.2](https://github.com/dashdogy/MFG-Unlocker/tree/v1.8.2); its own [build guide](https://github.com/dashdogy/MFG-Unlocker/blob/v1.8.2/BUILD.md) documents source compilation. This exact reproduction uses the published MFG DLL with the local, documented headless preparation, producing SHA-256 9b97db54061f2a957a1dd83ce637912d092d2a49a3873081e8590dbe79cc4470. A source-built headless integration would need separate validation.

### Build all optional features

Run the following from the PR checkout root in PowerShell 7. Replace the example paths with your extracted SDK and game profile paths. Ensure cmake, dotnet, python, and the VS 2022 C++ toolchain are available.

```powershell
$env:GTFO_BEPINEX_PATH = 'D:\GTFO-profile\BepInEx'
$env:FORGE_XEFG_RUNTIME_DIR = 'D:\SDKs\XeSS_SDK_3.0.2\bin'
$env:FORGE_MFG_UNLOCKER_DLL = 'D:\SDKs\MFGUnlocker-v1.8.2\MFGUnlocker.dll'
$env:FORGE_LATEWARP_DLL = 'D:\SDKs\FrameWarp\nvngx_latewarp.dll'
pwsh -NoProfile -File ForgeFrameGen/tools/build_native.ps1
dotnet build ForgeFrameGen/ForgeFrameGen.csproj -c Release -p:ForgeCoreReferencePath="$env:GTFO_BEPINEX_PATH/plugins/NAinfini-ForgeCore/ForgeCore/ForgeCore.dll"
```

Run the native script first so the optional binaries exist before MSBuild evaluates the copy items. The build script validates all four runtime inputs and stages them beside ForgeFrameGen.Native.dll. Use the normal upstream plugin/preloader packaging layout with ForgeFrameGen.dll, ForgeFrameGen.Native.dll, the locally supplied SDK DLLs and the upstream preloader DLL. Do not load another graphics bridge or community bootstrap simultaneously. Keep the upstream ForgeCore dependency.

### Hardware probes

With the native build complete:

```powershell
$build = 'artifacts/native/ForgeFrameGen/production'
$runtime = Join-Path $build 'Release'
cmake --build $build --config Release --target ForgeFrameGen.XeFGSmoke ForgeFrameGen.FrameWarpProbe
& "$runtime/ForgeFrameGen.XeFGSmoke.exe" $runtime nvidia
& "$runtime/ForgeFrameGen.XeFGSmoke.exe" $runtime nvidia compare
& "$runtime/ForgeFrameGen.FrameWarpProbe.exe" $runtime
```

Use the amd argument for the AMD XeFG probe. The Frame Warp probe checks NGX capability only. For game testing, select an upscaling mode in Video > Advanced Graphics, switch between XeFG and the other backends, and test Reflex/XeLL, the map, FPS limits, HUD and telemetry. Test Frame Warp separately with FG off. Capture logs, GPU/driver details, and visual regressions. The probes cannot confirm gameplay correctness or displayed input latency on their own.
## Validation and limitations

The upstream integration branch builds with zero errors and warnings. Earlier integrated 1.2.7 local builds were tested on RTX 4090: XeFG synthetic D3D12 smoke 2–6X, dynamic 120/300 FPS caps, XeLL, Reflex and Boost driver state; NGX Frame Warp capability initialization; GTFO startup and DLL loading. These results do not establish gameplay correctness of this branch, AMD hardware compatibility, or full Frame Warp image quality and end-to-end latency. FSR above 2X routes to XeFG, not native FSR multi-frame generation. Frame Warp and frame generation are mutually exclusive in the current implementation. Telemetry distinguishes submission timings from display samples; unavailable measurements remain unavailable.

Credits: NAinfini, dashdogy, Xander Frangos, JeanueOW, chasmlol, NVIDIA, AMD and Intel. AI-assisted development.
