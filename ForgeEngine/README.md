# ForgeEngine

ForgeEngine runs extensions for custom Rundowns made in the **GTFO Forge** web editor (`https://gtfo-forge.ca`). Pure MTFO exports run without ForgeEngine. Install LocalProgression when the pack lists it as a dependency.

Use one main Rundown per profile. When MTFO supplies the startup menu, a competing Forge menu stays inactive across content reloads. The log identifies the conflicting pack under `rundown.rejected`.

Restart GTFO after adding, removing or changing MTFO tables. The workshop remembers pending changes even if you export again. For manual edits, restart the game yourself. If you replace a pack while returning to the lobby, export again after the game reports `reload-package-mismatch`.

- **Custom maps & Geomorphs**: Non-vanilla room shapes, static models, collisions, and custom `WardenObjective` / `ChainedPuzzle` / terminal logic.
- **Custom enemies & scout waves**: Custom `EnemyDataBlock` profiles and 4-level scout wave overrides (per-scout > zone > enemy type > level default).
- **Custom gear & triggers**: Custom weapons, thermal sights, and event-driven triggers synced automatically from host to clients.

Install `BepInExPack_GTFO`, `GTFO_API`, `MTFO`, and `ForgeCore` first. Share the same mod versions and Rundown pack with everyone in the lobby. Players can leave ForgeDevelopment out.

- **Web Editor**: https://gtfo-forge.ca
- **Source & Releases**: https://github.com/NAinfini/GTFO-Forge-Mods
- **Developer Guide**: [ForgeEngine/DEVELOPERS.md](https://github.com/NAinfini/GTFO-Forge-Mods/blob/main/ForgeEngine/DEVELOPERS.md)
- **Issues / Discord**: [GitHub Issues](https://github.com/NAinfini/GTFO-Forge-Mods/issues) · **nainfini**

---

## 中文说明

纯 MTFO 关卡无需 ForgeEngine。关卡包列出 LocalProgression 时，安装它来保存本机通关记录。

每个档案只放一个主 Rundown。MTFO 提供启动菜单时，重新加载内容后仍用这份菜单。可在日志中搜索 `rundown.rejected` 查看冲突包名。

游玩 Forge 扩展关卡时，所有人装好 BepInExPack_GTFO、GTFO_API、MTFO 和 ForgeCore，再装同版本的 ForgeEngine 和关卡包。游玩不需要 ForgeDevelopment。

**GTFO Forge** 网页编辑器（https://gtfo-forge.ca ）所制作自定义 Rundown 的运行时模组；未安装 Forge 关卡包时不会改动原版内容。支持自定义房间与静态模型、脚本化门禁/终端/扫描目标、自定义敌人与四级触手波次覆盖、自定义武器与热成像，并自动完成房主到客户端的多人同步（联机须保持版本一致）。
