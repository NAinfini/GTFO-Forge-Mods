# ForgeCore

Shared BepInEx 6 IL2CPP library for GTFO Forge mods. Mod managers install it automatically for networking, UI, audio, visuals, settings, and input.

If the host starts a level while your elevator is still landing, ForgeCore keeps the start signal until your game is ready. This also works on MTFO levels without ForgeEngine.

Vanilla and MTFO Rundowns keep their own progression. ForgeCore tracks local clears only for Rundowns that explicitly opt in. Unloading a temporary registration leaves the saved clears on disk.

- Config: `BepInEx/config/NAinfini.ForgeCore.cfg` (mod keybinds appear in GTFO Controls; audio sliders under MOD AUDIO).
- Dependencies: `BepInExPack_GTFO`, `GTFO_API`.
- Links: [Developer Guide](https://github.com/NAinfini/GTFO-Forge-Mods/blob/main/ForgeCore/DEVELOPERS.md) · [Issues](https://github.com/NAinfini/GTFO-Forge-Mods/issues) · Discord: **nainfini**

## License

Code: [MIT](https://github.com/NAinfini/GTFO-Forge-Mods/blob/main/ForgeCore/LICENSE) (includes NVorbis under MIT). Bundled fonts (Rajdhani, Glow Sans SC Condensed, Barlow, Noto Serif, Noto Serif SC, Saira SemiCondensed, Saira Stencil One): SIL OFL 1.1.
