# 用 AI 驱动 Forge 地图工坊（AI Guide）

**[中文](#zh)** · **[English](#en)**

---

<a id="zh"></a>

## 中文指南

Forge 本地地图工坊（`ForgeWorkshop`）是一个内置全部六个编辑器的 Electron 桌面应用。任何能运行命令的 AI（Claude Code、Codex、Antigravity 等）都可以用工坊自带的 `forge` 命令完成建图、改图、校验、导出、装进游戏与日志诊断，不用装别的东西，不用截屏点鼠标。

> 所有工具的**实时完整参数与做图流程**都在工坊自身里：第一步先运行 `forge help`，调用任何具体工具前再运行 `forge help <工具名>`。不要手猜参数名或伪造 ID。

### 1. 找到命令

打开设置（左侧的「设置」，或 Ctrl+,）→「本机 AI 控制」→「复制给 AI 的说明」，把这段话发给你的 AI 即可。命令的固定位置（升级后不变）：

| 版本       | PowerShell / cmd                                    | Git Bash                                  |
| ---------- | --------------------------------------------------- | ----------------------------------------- |
| 安装版     | `& "$env:LOCALAPPDATA\ForgeWorkshop\cli\forge.cmd"` | `"$LOCALAPPDATA/ForgeWorkshop/cli/forge"` |
| 便携版     | 解压目录下的 `cli\forge.cmd`                        | 解压目录下的 `cli/forge`                  |
| 源码开发版 | `Desktop\workshop\WorkshopData\cli\forge.cmd`       | `Desktop/workshop/WorkshopData/cli/forge` |

下文把它简写成 `forge`。

- **要作者点一次允许。** 「允许本机 AI 控制」默认关。第一次有命令连进来时工坊弹窗询问，点「允许」即可；点了「不允许」就到设置里自己打开。关掉立即生效。
- **工坊没开也能直接运行**：命令会在后台打开工坊（不抢焦点），开着就直接接上。多个命令同时跑会排队。
- **不开放**：发布到社区、账号登录、这个开关本身、移动数据文件夹，只能作者在界面里做。

### 2. 咱们提供什么功能 & 怎么使用

#### 2.1 命令

输出是一行 JSON：成功 `{"ok":true,"value":...}`（标准输出），失败 `{"ok":false,"error":{code,message,...}}`（标准错误）。退出码：`0` 成功，`1` 被拒绝，`2` 连不上工坊。

| 命令                                                   | 用途                                                                                                           |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `forge help`                                           | 命令写法、完整做图指引、当前可用的工具清单（`tools`）、额外命令（`moreCommands`）和体量上限（`limits`）        |
| `forge help <工具名>`                                  | 该工具的完整说明与参数 JSON Schema；**调用任何工具前必查**                                                     |
| `forge context`                                        | 当前页面、打开的作品和摘要                                                                                     |
| `forge read <路径> [depth=2 offset=0 limit=50]`        | 按路径读打开的作品；大数组用 `offset`/`limit` 分页                                                             |
| `forge run <工具名> [参数]`                            | 运行一个工具；每次修改是一个撤销步，落盘后才返回                                                               |
| `forge batch <JSON 数组\|@文件\|->`                    | 最多 200 步 `{command,args}` 合成一次撤销，全成功才生效；可用 `{"$result":n,"key":"roomId"}` 引用第 `n` 步结果 |
| `forge check`                                          | 当前作品的问题列表；`waiting` 是还在读数据的检查                                                               |
| `forge undo` / `forge redo`                            | 撤销 / 重做一步                                                                                                |
| `forge open workshop=map work=<id>`                    | 打开作品；`page=<页面>` 跳到站内页面                                                                           |
| `forge create workshop=map [start=<起点> name=<名字>]` | 不带 `start` 列出起点；带上则新建并打开                                                                        |
| `forge export [文件]`                                  | 当前作品的 JSON 写成文件（不上传）                                                                             |
| `forge screenshot [文件]`                              | 工坊当前画面存成 PNG                                                                                           |

参数写法：`key=文字`，`key:=JSON`（数字、true、数组、对象），`key=@文件`（读成文字），`key=@base64:文件`（给 `site_import` 这类要文件内容的参数）；也可以整体给一个 JSON 对象：`@文件` 或 `-`（标准输入）。**Windows 命令行会吃掉引号，带引号或很长的参数一律写进文件或走标准输入。** 图片与导出内容写成文件，返回路径（`--out 文件夹` 改位置）。

```powershell
forge create workshop=map 'start=$blank' name=测试关
forge run map_read path=exits/<房间id>
forge run room_add template=<房间模板> 'from:=@from.json' door=security
forge run enemy_place room=<房间id> family=striker
forge check
forge run export_package mode=package
```

#### 2.2 流程、机制与示例都在工坊里读

这份文件只写怎么连接。工具清单、参数和做法随工坊版本走，以工坊当时的返回为准，这里不抄：

| 要什么                                                             | 运行                                                             |
| ------------------------------------------------------------------ | ---------------------------------------------------------------- |
| 做图流程、六个工坊各做什么、报错怎么修、怎么导出和装进游戏         | `forge help`（看 `guide`）                                       |
| 某个工具的完整参数                                                 | `forge help <工具名>`                                            |
| 游戏机制手册（警报、扫描、波次、目标、灯光雾、事件时机）与行为教程 | `forge run site_manual`，再 `forge run site_manual topic=<编号>` |
| 从零做完一个关卡、一把枪、一个敌人的完整示例                       | `forge run site_manual example=<编号>`                           |
| 看见做出来的样子                                                   | `forge run view_capture`（图片存成文件，返回路径）               |
| 游戏档案、前置模组、离线包的状态                                   | `forge run site_desktop`                                         |

打开或切换作品后工具清单会变，再运行一次 `forge help`。存文件的工具可以加 `path=<完整路径>`，不给就存进工坊的导出文件夹；都不弹系统窗口，结果的 `saved` 是实际路径。

### 3. 连接与启动问题

| 错误码                                               | 原因                                           | 修复办法                                               |
| ---------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------ |
| `CLI_OFF`                                            | 作者没有允许                                   | 请作者在设置「本机 AI 控制」里打开「允许本机 AI 控制」 |
| 找不到 `forge.cmd`                                   | 装好后还没启动过工坊（开发版），或工坊版本太旧 | 启动一次工坊；旧版先更新                               |
| `CLI_NOT_SET_UP` / `CLI_NO_PROGRAM`                  | 命令文件夹不完整，或工坊挪过位置               | 打开一次工坊，它会重新写好命令                         |
| `CLI_UNREACHABLE` / `CLI_DISCONNECTED` / `CLI_TOKEN` | 工坊没能启动、中途被关或刚重启                 | 重新运行命令；仍不行就手动打开工坊看报错               |
| `PAGE_NOT_READY` / `CLI_TIMEOUT`                     | 页面还在载入，或在等作者在窗口里确认           | 看一下工坊窗口；长任务加 `--timeout 秒`                |

命令被拒、检查不过、装进游戏和离线时的问题，修法写在 `forge help` 的 `guide` 里，错误自己也带原因和要改的字段。

---

<a id="en"></a>

## English Guide

`ForgeWorkshop` is an Electron desktop app carrying all six Forge editors (`map`, `room`, `enemy`, `equipment`, `behavior`, `model`). Any AI that can run a shell command drives it with the bundled `forge` command; nothing else to install.

> The live workflow and per-tool parameter schemas live inside the app: run `forge help` first, then `forge help <tool>` before using a tool. Never guess parameter names or invent IDs.

### 1. The command

Workshop Settings (gear button) → **Local AI control** → **Copy instructions for AI** gives the full path. Installed copy: `%LOCALAPPDATA%\ForgeWorkshop\cli\forge.cmd` (`cli/forge` for Git Bash); the path stays the same across updates.

The switch **Allow local AI control** is off by default; the first command that connects makes the workshop ask the author once. A closed workshop is started in the background; concurrent commands queue. Publishing, sign-in, this switch and moving the data folder stay with the author.

### 2. Commands and usage

- **Commands**: `help [tool]`, `context`, `read <path> [depth= offset= limit=]`, `run <tool> [args]`, `batch <json|@file|->`, `check`, `undo`, `redo`, `open`, `create`, `export [file]`, `screenshot [file]`.
- **Arguments**: `key=text`, `key:=JSON`, `key=@file`, `key=@base64:file`, or one JSON object as `@file` / `-` (stdin). Prefer files or stdin when quotes are involved.
- **Output**: one line of compact JSON; images and exports are written to files and returned as paths. Exit code `0` done, `1` refused, `2` cannot reach the workshop.
- **Everything else is read in the workshop**: `forge help` (`guide`: workflow, workshops, error fixes, export), `forge help <tool>` (parameters), `forge run site_manual` (game mechanics, full worked examples, behavior lessons), `forge run view_capture` (a picture of the work, saved as a file), `forge run site_desktop` (profiles, prerequisites, offline packs). Run `forge help` again after opening or switching a work.
- **Files**: a tool that saves one takes `path=<full path>`, else it goes to the workshop's exports folder; no system window opens, and `saved` in the answer lists the paths.

### 3. Troubleshooting

- `CLI_OFF`: ask the author to allow it in settings. `CLI_NOT_SET_UP` / `CLI_NO_PROGRAM`: open the workshop once. `PAGE_NOT_READY` / `CLI_TIMEOUT`: look at the workshop window.
- Refused commands, failed checks and game problems: the fixes are in `guide` of `forge help`.
