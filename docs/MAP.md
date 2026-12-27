# Source map

Each Forge folder contains a package. Start with its README and use DEVELOPERS.md for extension points.

- ForgeCore owns shared hooks, networking, UI, audio and visuals.
- ForgeEngine loads Rundowns. ForgeDevelopment is an optional author tool.
- ForgePerformance stands alone. Other standalone mods use ForgeCore.
- Desktop/workshop is the map workshop program and Desktop/shell its shared window code. Web/src and Web/locales hold its pages, catalog/ and Tools/ the few records they import.
- Release/release.json lists package identities, versions and dependencies. Build/ and Directory.Build.* contain shared MSBuild settings.

For a local compile, set the BepInEx path to a GTFO profile with generated interop assemblies.

```powershell
$bep = "<profile>/BepInEx"
dotnet build ForgePerformance/ForgePerformance.csproj -c Release -p:GTFOBepInExPath=$bep
dotnet build ForgeEngine/Framework/ForgeEngine.Framework.csproj -c Release
```

## Build inputs

- The Engine SDK builds offline with the included tables and API fingerprint generator. The game plugin also requires `ForgeNativeSchemaSource` and `NativeResourceRuntimeProjection`. See the [Engine guide](../ForgeEngine/DEVELOPERS.md).
- ForgeEmote and EnergyLab require local media under `FORGE_MODS_ROOT`. Keep the package directory names under that root.
- MSBuild uses `Build/project-release.ps1` to generate Engine's runtime identity and `ForgeFrameGen/tools/build_native.ps1` to verify vendor SDKs and build the native bridge.
- `ForgeSkin/Editor.version` identifies the separate desktop release. Installers and update feeds are on [Releases](https://github.com/NAinfini/GTFO-Forge-Mods/releases).

The skin editor project, website server, private test harness, game files, skin packs and store packaging pipeline stay outside this mirror.
