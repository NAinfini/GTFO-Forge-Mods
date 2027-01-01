# ForgeWorkshop changelog

Each `## <version>` section is the text of that version's release on the public mirror (Tools/Deployment/release-workshop.ps1), with an English and a Chinese `###` part. The owner writes it before a release.

## 1.0.10

### English

New: rooms, enemies and objects are added from one window (Shift+A), and connecting a room picks its doorway for you, so several rooms can be placed in a row. The level check lists waves nothing uses and offers a fix next to most problems.

New: a command line, `forge`, gives an AI assistant on this computer the tools of all six editors, with guides and worked examples. It is off until you allow it under Settings → Local AI control.

New: a part added to a gun can have its own colour, glow and opacity. Copying an attack onto another enemy also brings its attack distance, so the enemy really uses it.

There is one settings page and one selected game profile, instead of several copies.

Fixed: after looking at several rooms, models could stop loading until a restart. The spawn positions of an exact-list wave were lost on export. An extraction point in a secondary layer was reported as unreachable. An alarm terminal, a timed sequence and a corrupted uplink no longer carry a “not tested” note, because the game's own rules settle them.

New: offline resource packs. Under Workshop Settings → Offline resources, one button downloads everything (about 1 GB): data and pictures (195 MB), models, textures and animations (534 MB), and game audio (301 MB). Each can also be downloaded on its own, and an update downloads only the packs that changed. A download can be paused, resumed after closing the workshop, or dropped, and a pack copied from another computer can be imported. With all three installed, turn on Offline mode and the editors, previews, sounds and exports work without the website.

When the website cannot be reached and there is no pack on this computer, the page now says so and has a button that opens the pack download. Exporting while the connection drops falls back to local numbers instead of failing. Moving the data folder on the same drive is instant, and works saved during a move are kept. A saved work is written safely against power cuts. When another level pack blocks an install, the message names the folder to move. The workshop now installs ForgeCore 1.2.3, ForgeEngine 1.1.0 and ForgeDevelopment 1.0.5. Everyone in a lobby needs these versions. In multiplayer, players who are not the host now see fog spheres and enemy marks, and shots through walls and changes to guns work for them too. The level keeps running after the host leaves, reopening a lobby no longer carries things over, and “when a player leaves” rules now run.

Many “not tested in game” notes are gone, because those features have now been checked in game. A card setting the game would reject is pointed out on the card before export. The pounce is offered only to enemies that can do it.

### 中文

新增统一的添加窗口（Shift+A），房间、敌人、物件都从这里放；接房间时门洞自动选好，可以一间接一间往下接。关卡检查会列出没用上的波次，多数问题旁边直接给修法。

新增命令行 `forge`：让这台电脑上的 AI 助手使用六个编辑器的全部工具，附说明和完整示例。默认关闭，在「设置 → 本机 AI 控制」里允许后才能用。

新加的枪部件可以单独设颜色、发光和透明度。把攻击换到别的敌人身上时，会连出手距离一起带过去，敌人才真的会用。

设置页只剩一个，选中的游戏档案也只有一处，不再各存一份。

修复：连着看过几间房后，模型可能再也读不出来，要重启才好；精确名单波次的出怪位置导出后丢失；撤离点放在副层时误报走不到。警报终端、限时序列和损坏上行按游戏自身规则已能确定，去掉了“未测试”提示。

新增离线资源包：在「设置 → 离线资源」里点「全部下载」，就能把全部资源（约 1 GB）下到本机，分三份：基础数据与图片（195 MB）、模型贴图与动画（534 MB）、游戏音频（301 MB）。也可以单独下，更新时只下变了的那份。下载可以暂停，关掉工坊后还能接着下，也可以放弃；从别的电脑拷来的包能直接导入。三份装好后打开「离线模式」，做图、预览、试听和导出都不用再连网站。

连不上网站、本机又没有资源包时，页面会直接说明，并给出「去下载资源包」按钮。导出途中断网会改用本机编号，不再失败。在同一个盘里移动数据文件夹是一瞬间的事，移动时保存的作品也不会丢。保存作品时突然断电，不会再留下空文件。档案里已有别的关卡包挡着装不进去时，会写明要移走哪个文件夹。工坊现在装的是 ForgeCore 1.2.3、ForgeEngine 1.1.0、ForgeDevelopment 1.0.5，联机时每个人都要用这一版。联机时，不是房主的玩家现在也能看到雾球和敌人标记，子弹穿墙和改枪效果对他们同样生效；房主离开后关卡继续进行，重新开房不再带进上一局的东西，“有玩家离开时”的规则现在会生效。

很多“未在游戏里测过”的提示去掉了，因为这些功能已经进游戏确认过。游戏里一定会拒绝的卡片设置，导出前就在那张卡上指出来。“扑击”只给做得出这个动作的敌人。

## 1.0.9

### English

Fixed exporting: after opening a level and only looking at a room, the export window failed with "Resource request superseded" until something was edited. Applies to installing into a game profile, downloading the package and publishing. Game plugins are unchanged.

### 中文

修复导出：打开关卡后只点开看过某间房、没改东西，导出窗口就会报"Resource request superseded"，改动一笔才恢复。装进游戏档案、下载安装包和发布到社区都受影响，现已修好。游戏插件没有变化。

## 1.0.8

### English

Fixed level timers, team damage timers, rising fog, oxygen and multi-scan loops stopping after a checkpoint reload: export your maps again to pick up the fix. Clients now clear leftover interface elements on a checkpoint reload, and fog repellers, generators and function points keep working after a host change. Removed the in-app AI chat. The workshop is now the only place with the editors: works made on the website can be exported there and brought in with "Restore from backup". Updated bundled game plugins: ForgeCore 1.2.2 and ForgeEngine 1.0.6; ForgeDevelopment stays at 1.0.4.

### 中文

修复读检查点后关卡倒计时、全队掉血计时、升雾、氧气和多重扫描循环停住不动的问题：地图要重新导出一次才会带上修复。客机读检查点时会清掉残留的界面，换主机后雾气驱散器、发电机和功能点继续有效。去掉了内置的 AI 聊天。六个编辑器今后只在工坊里提供：以前在网站上做的作品，可以在网站导出备份，再用工坊的「从备份恢复」导入。内置游戏插件更新为 ForgeCore 1.2.2 与 ForgeEngine 1.0.6，ForgeDevelopment 仍是 1.0.4。

## 1.0.7

### English

Before a future update is downloaded, the workshop now shows the notice published with it.

### 中文

以后下载更新前，工坊会先显示随更新发布的提示。

## 1.0.6

### English

Fixed replace-equipment Rundown exports being blocked (`loadout-content-pins-unavailable`): removed game-assembly and plugin DLL hash pinning from `loadout.forge` so exported replace-equipment packs keep working across `ForgeEngine` updates. Updated bundled game plugins: ForgeCore 1.2.0, ForgeEngine 1.0.5 and ForgeDevelopment 1.0.4.

### 中文

修复「替换原版装备」Rundown 导出被拦截的问题：移除 `loadout.forge` 对游戏程序集和插件 DLL 哈希的绑定校验，导出的替换装备包不再因单个插件包或后续 `ForgeEngine` 更新而失效。同步更新内置游戏插件至 ForgeCore 1.2.0、ForgeEngine 1.0.5 与 ForgeDevelopment 1.0.4。

## 1.0.5

### English

Map editor overhaul and workflow improvements: unlocked all 353 official room templates with English prefab search, rebuilt the map editor into a 6-step workflow, framed the right inspector into clean section cards, removed the duplicate sidebar collapse button, added cascade delete for zones and rooms, trigger zone quick actions, terminal-to-door canvas linking, HSU defaults, and 4-level per-scout wave overrides. Updated bundled game plugins: ForgeCore 1.1.2, ForgeEngine 1.0.3 and ForgeDevelopment 1.0.3.

### 中文

地图工坊重做与工作流改进：开放全部 353 个原版地形并支持英文预制体名搜索；重构地图编辑 6 步工作流并统一右栏卡片排版、移除重复的侧栏收起按钮；新增删除区域/房间级联清理、触发区快捷动作、终端到门画布连线、HSU 默认行为与四级触手分波次覆盖。同步升级内置游戏插件至 ForgeCore 1.1.2、ForgeEngine 1.0.3 与 ForgeDevelopment 1.0.3。

## 1.0.4

### English

The game plugins the workshop installs into your profile are updated: ForgeCore 1.1.0 (the slot column on the left of a picker no longer ignores clicks after returning from a level), ForgeEngine 1.0.2 and ForgeDevelopment 1.0.2 (both rebuilt for ForgeCore 1.1.0).

### 中文

工坊装进档案的游戏插件更新：ForgeCore 1.1.0（回到大厅后选择器左边的槽位不再点不动）、ForgeEngine 1.0.2 与 ForgeDevelopment 1.0.2（按 ForgeCore 1.1.0 重新构建）。

## 1.0.3

### English

Sign-in is now the website's own sign-in on the page: use the avatar at the top right. The workshop settings show who is signed in and no longer have a separate sign-in; sign in again once after updating. Opening a large room a second time no longer stops at 96% and makes the workshop restart. The letters in the title bar are no longer cut off at the bottom. Page commands for AI control: exporting a map works without opening the export window first, the check lists each warning and blocker, lists can be paged, and arguments are checked with a clear error. The export check waits for its data instead of reporting equipment still loading as a blocker, edit commands return what they stored, and community search works for maps. Elevator-shaft doorways no longer offer weak doors.

### 中文

登录改用网页上网站自己的登录：点右上角的头像。工坊设置里只显示当前登录的人，不再单独登录；更新后需要重新登录一次。第二次打开大房间不再卡在 96% 然后工坊自动重启。标题栏文字的下半截不再被切掉。AI 控制的页面命令：不用先打开导出窗口也能导出地图，检查会逐条列出警告和阻断项，列表可以翻页，参数不对时给出明确的错误。导出检查等数据读完再查，不再把“正在读取装备”报成阻断；改动命令会返回存下的结果；社区搜索能搜地图。电梯井门洞不再给出 weak 门。

## 1.0.2

### English

Site resources you have opened are now kept on your computer, so the workshop no longer downloads them again each time it starts; it fetches only what it does not have yet. Rooms can be published to the community. Sharing a Rundown opens the map export ready to publish, and the export button is split into Export and Publish. In the map's 3D view, a junction whose connector parts cannot be drawn now shows a measured stand-in instead of disappearing. The room picker's "Fly into 3D" preview no longer opens empty.

### 中文

打开过的网站资源会存在本机，工坊每次启动不再重新下载，只补还没有的。房间可以发布到社区。分享 Rundown 时直接打开地图导出准备发布，导出按钮拆成"导出"和"发布"两段。地图 3D 视图里，画不出接口件的连接处改为显示实测替身，不再整块消失。房间选择器里"飞入 3D 查看"的预览不再是空白。

## 1.0.1

### English

When a new version is out, the workshop now asks you at start whether to download it, and asks again before installing once the download is done; "Later" stops asking for this run. Updates no longer show system notifications. The app icon is now a full dark rounded tile, so it no longer looks too small.

### 中文

有新版本时，工坊启动就弹窗问你要不要下载，下载完再问要不要安装；点「以后再说」，这次运行不再追问。更新不再弹系统通知。程序图标改成深色圆角底板铺满，不再显得太小。
## 1.0.0

### English

First version.

The Map Workshop is a Windows program that runs the website's editors on your own computer, so you can build without opening the website: maps, rooms, enemies, gear, models and behaviors, each with its own library of works, plus checking and export. Works are saved as files on your computer. It signs in through your browser, so you can download and upload community works, and it checks for updates on its own. When you export, it can load the result straight into a game profile you pick (the profile needs ForgeCore, ForgeEngine and their requirements; the workshop checks this at start and can repair the Forge packages), or save a Thunderstore-format package you can share. It has no site AI assistant, no Original-quality models and no level guides; Low-quality models are downloaded as needed and cached on your computer.

The installer is unsigned: when Windows says "Windows protected your PC", click More info, then Run anyway.

### 中文

第一版。

地图工坊是一个 Windows 程序，把网站的编辑器放在你自己的电脑上运行，不开网站也能做东西：地图、房间、敌人、装备、模型和行为，每一类有自己的作品库，另有检查与导出。作品保存成你电脑上的文件。登录走你的浏览器，可以下载和上传社区作品，装好后自己检查更新。导出时可以直接装进你选的游戏档案并热加载（档案里要有 ForgeCore、ForgeEngine 及它们的前置，工坊启动时检查，并能修复 Forge 的包），也可以存成 Thunderstore 格式的包发给别人。它没有站内 AI 助手、没有 Original 档模型，也不带关卡攻略；Low 档模型按需下载并缓存在你的电脑上。

安装程序没有签名：Windows 弹出「Windows 已保护你的电脑」时，点「更多信息」，再点「仍要运行」。
