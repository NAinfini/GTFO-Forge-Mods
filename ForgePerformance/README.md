# Forge Performance

GTFO performance settings for corpses, ragdolls, decals, ambient particles, shadows, wind, foliage, closed doors, crowds and voice chat. Damage, hitboxes and spawning are unchanged.

- Configure in `BepInEx/config/NAinfini.ForgePerformance.cfg` (`[Performance]`, restart after edits).
- `IrfPhysicsHz` updates plant motion 24 times per second by default. Set it to `0` for smoother motion at the game's frame rate.
- `FastCorpseHide` and `CorpseRecycle` remove bodies sooner. `ClosedDoorDepthLimit` draws fewer rooms behind closed doors. On the host, `PathfindingIterations` can delay enemy movement. You can disable each setting separately.
- Set `SummaryLog = true` for a summary at the end of a level. It is off by default.
- Requires `BepInExPack_GTFO` and `GTFO_API` only (no other Forge dependency).

[Developer Guide](https://github.com/NAinfini/GTFO-Forge-Mods/blob/main/ForgePerformance/DEVELOPERS.md) · [Issues](https://github.com/NAinfini/GTFO-Forge-Mods/issues) · [MIT License](https://github.com/NAinfini/GTFO-Forge-Mods/blob/main/ForgePerformance/LICENSE) · Discord: **nainfini**
