# Extended frame generation integration

This branch integrates the experimental Extended features directly into ForgeFrameGen. It retains the upstream plugin identity and original preloader, with no community bootstrap, runtime assembly substitution, or delta files.

## Build and dependencies

Use Windows x64, VS 2022 C++, CMake, PowerShell 7, Python and .NET SDK. Set GTFO_BEPINEX_PATH to a GTFO profile with BepInEx and interop assemblies. If ForgeCore is nested in its package directory, set ForgeCoreReferencePath to its installed DLL.

    dotnet build ForgeFrameGen/ForgeFrameGen.csproj -c Release

Existing NVIDIA and AMD SDK hashes remain pinned in the existing SDK manifests. Optional runtime binaries are supplied locally; no proprietary runtime DLLs are committed.

- Intel XeSS/XeLL headers: Intel XeSS SDK, MIT notice in native/vendor/intel-xess. Set FORGE_XEFG_RUNTIME_DIR to a directory containing the corresponding libxess_fg.dll and libxell.dll.
- MFG Unlocker: dashdogy, source and license in native/vendor/mfg-unlocker; optional local input FORGE_MFG_UNLOCKER_DLL is hash-checked against tested 1.8.2.67. The current headless preparation script applies one explicit, documented byte change to the provider to suppress its overlay. A source-built headless provider is preferable for upstream release.
- NVAPI: NVIDIA, MIT notice and pinned source commit in native/vendor/nvapi, including the import library.
- Frame Warp: experimental NVIDIA NGX late-warp runtime, locally supplied nvngx_latewarp.dll; no redistributed binary. Integration draws on JeanueOW/reflex2warp and chasmlol's probe code, with included MIT notices.

Verify applicable runtime redistribution terms before packaging. Independent high-refresh presentation is excluded from the production build.

## Validation and limitations

The upstream integration branch builds with zero errors and warnings. Earlier integrated 1.2.7 local builds were tested on RTX 4090: XeFG synthetic D3D12 smoke 2–6X, dynamic 120/300 FPS caps, XeLL, Reflex and Boost driver state; NGX Frame Warp capability initialization; GTFO startup and DLL loading. These results do not establish gameplay correctness of this branch, AMD hardware compatibility, or full Frame Warp image quality and end-to-end latency. FSR above 2X routes to XeFG, not native FSR multi-frame generation. Frame Warp and frame generation are mutually exclusive in the current implementation. Telemetry distinguishes submission timings from display samples; unavailable measurements remain unavailable.

Credits: NAinfini, dashdogy, Xander Frangos, JeanueOW, chasmlol, NVIDIA, AMD and Intel. AI-assisted development.
