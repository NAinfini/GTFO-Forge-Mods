# ForgeSkin 检视动作工具：参考手册

这里是检视动作（weapon inspect motion）离线与进游戏工具的参考：每条命令、输入、输出和文件位置。一步一步的做法见
[GUIDE.md](GUIDE.md)；动作文件格式本身（轨道、坐标系、`in` 帧、手指、部件、`per`）见
[DEVELOPERS.md「Weapon inspect motions」](../DEVELOPERS.md#weapon-inspect-motions)。

路径都相对仓库根（公开镜像里去掉 `Mods/` 前缀）。命令在 PowerShell 里跑；先 `$env:PYTHONUTF8=1`。

## 1. 工具一览

| 文件 | 做什么 |
| --- | --- |
| `inspect_trace.py` | 离线播放一个动作，按游戏物品相机的画面渲染；参考视频或游戏截图并排；出逐帧图、六格图、mp4/gif、穿模、接触、手腕、屏幕路径报告 |
| `inspect_render.py` | Blender 后台渲染脚本，由 `inspect_trace.py`、`inspect_compare.py`、`inspect_scene.py` 调用，不单独用 |
| `inspect_scene.py` | 在常驻 Blender 会话里摆同一场景：秒级读数、Workbench 截图、关键帧编辑后导出 |
| `inspect_compare.py` | 把游戏录像（`DevRecord` 的 take）离线重放，按骨组比毫米和角度，有截图的行出并排图和画面偏移 |
| `inspect_arm.py` | 手臂由手算：只给手，按游戏的两骨 IK 定每个手键的肘（单帧 `solve`、整段出候选 `plan`、写回 `write`），见 §7.1 |
| `inspect_motion.py` | 写动作用的 Python 库（样条、入场退场分通道、视野随纵深加宽、副手自带路径、贴着部件的握法、手腕舒适度）和小命令（检查、手腕、屏幕路径、手掌读数、包围盒、节奏） |
| `inspect_game.py` | 进游戏这一步：拼包、热加载并查日志、定格截图、录 take、按顺序播放给人看 |
| `inspect_library.py`、`inspect_library_blender.py` 与 `inspect_library_contact.py`、`_curves.py`、`_screen.py`、`_visible.py` | 把标准化的库动画 FBX（Blender 里重定向好的）做成检视动作 |
| `inspect_arms_mesh.py` | 从游戏文件读第一人称手臂的蒙皮网格，写 `arms-mesh.json`（只在手臂网格换了时重跑） |
| `glbmesh.py` | 读 glb 的网格顶点和三角形（`inspect_motion.py box` 用） |
| `checks/` | 逐帧检查：`gripcheck.py`（手离握点、手臂伸直）、`passthru.py`（握持之间穿过枪或部件）、`snaps.py`（相邻帧跳变）、`ergo_span.py`（一段时间里手腕和前臂扭转的最差值）、`arm_in.py`、`audit_all.py`、`grid.py`、`phys.py`、`pinch.py`（拇指、食指尖到捏着的弹壳多远） |
| `edit/` | 改现有动作的一段，输出新文件不写回 Core：`look_hands.py`（左右看和枪离手翻转时的左手）、`retime_track.py`、`off_shift.py`、`elbow_add.py`、`smooth_keys.py`、`smooth_gun.py`、`to_hold.py`、`loosen.py`、`pin_span.py`、`turn_mag.py`、`gunshift.py`、`gunturn.py`、`warpturn.py`、`cradle.py`、`handturn.py`、`shiftpart.py`、`exitpath.py`；`elbow_out.py`（肘目标转到外侧）、`go_home.py`（左手松开后一条缓动的路直接到下一个握点，不在半空停、不绕远）带 `--write` 写回 Core，不用于动作台层里的动作 |
| `layer/` | 走动作台层协议改动作（`lay_common.py` 加 `layer_*.py`）；`owner_grips.py` 把所有者在动作台调的握法套到别的枪。要 `FORGE_MOTION_TABLE`、`FORGE_MOTION_TABLE_PROJECT` |
| `motions/` | 各动作的生成脚本和参数文件：查弹匣（`mag_*.py`、`sniper_mag_check.py`）、左轮弹巢、转枪、拉套筒、冲锋枪拉机柄与翻看、重武器抛匣、长枪左右看、短管霰弹 51 掰管照原版换弹搬（`break51_vanilla.py`：原版 `*_Parts_Reload` 的 x 取反就是枪系，leftHand 是左手骨），`rifle_round/`（步枪接子弹送回抛壳口，`putback.py` 加参数文件）、`heavy_round/`（重武器查子弹，`round2.py` 加 `hj2.json`，再 `detour.py` 绕开枪），`knife/`、`bat/`、`hammer/`、`spear/` 近战 |

每个脚本 `--help` 打印用法；输出默认写 `artifacts/work/` 下，不写回 `Core/inspect/`。

## 2. 本地输入和环境

都只在本机，不进 Git。默认从本检出的 `Source/`，工作树里没有时读主检出的（只读）；`FORGE_SOURCE_ROOT` 可另指。

| 位置 | 内容 | 谁写 |
| --- | --- | --- |
| `Source/forge-skin/inspect-rigs/guns/gun-<gear>-<名字>.json` | 一把枪的读回：持枪、两手手指骨、每个节点和网格（`toGun`、`lo`/`hi`，能读的带顶点三角形）、物品相机 `rig`（`tanHalf`、`aspect`、`near`） | 游戏里 `DevGun` |
| `Source/forge-skin/inspect-rigs/rig-<gear>.json` | 老读回的持枪（读回里没有手指骨时才用） | 旧工具 |
| `Source/forge-skin/inspect-rigs/arms-pose.json` | 画面那一帧的手臂骨、滚动骨的 TargetTransform、手指基准、两臂的 FinalIK 标定 `ik` | 游戏里 `DevMask`；`ik` 也可由 `inspect_compare.py --store-arm-ik` 从 take 拷入 |
| `Source/forge-skin/inspect-rigs/arms-mesh.json` | 手臂蒙皮网格 | `inspect_arms_mesh.py` |
| `Source/game-models/GearParts/` | 读回里没有顶点的网格的 glb 和 `provenance.json` | 模型提取 |
| `Source/forge-skin/skin-sets/export/<枪>/*.glb` | 各部件网格（弹匣、机匣……），量部件盒子用 | 皮肤套装导出 |
| `FORGE_INSPECT_CLIPS` | 参考视频文件夹（动作 `ref.video` 写相对名时） | 本机 |
| `FORGE_MOTION_TABLE` | 动作台的 GTFO 适配器文件夹（有 `layer.py`、`gtfo.py`），`layer/` 下的脚本要 | 本机 |
| `FORGE_MOTION_TABLE_PROJECT` | 动作台的检视项目文件夹（`层/`、`场景/`、`缓存/`） | 本机 |

需要：Blender（`FORGE_BLENDER`，否则 Program Files 下最新的）、PATH 上的 ffmpeg、Python 3 带 numpy、scipy、Pillow，.NET SDK
（`ForgeSkin.Backend` 源码比 DLL 新时自动构建到本检出 `artifacts/dotnet`）。

没有本地输入时工具报「needs local resources, not run」，不算通过。

## 3. 离线画面就是游戏画面

离线和游戏共用 Core 的播放和手臂解算（`InspectClip`、`InspectPlayback`、`InspectArm`），`ForgeSkin.Backend --trace-inspect`
摆出每一行，`inspect_render.py` 按物品相机渲染。和游戏对齐的各项：

| 项 | 离线怎么做 |
| --- | --- |
| 物品相机视野 | 读回 `rig.tanHalf`（原版 34°，tan 0.3057）；动作有 `itemFovScale` 时乘它的逐帧倍数；没有时用动作的 `fov`（老动作按 TanHalf 0.5625 描的，即 58.7°），首尾各 0.15 s 平滑过渡，同 `InspectPlayback.View` |
| 画幅与近裁面 | 读回 `rig.aspect` 定渲染高度，`rig.near` 作 Blender 近裁面（录像行有自己的 `near` 时用它） |
| 构图平移 | `placementXY` 在视图里平移整套画面，随动作权重淡出 |
| GPU 投影 | 录像行带 `fpsGpuProjection` 时（`inspect_compare.py`），按游戏着色器的投影矩阵重投影所有顶点 |
| 手臂 | 两臂按 FinalIK 标定（`arms-pose.json` 的 `ik`）解算；缺 `ik` 时前臂扭转差几十度，后端会说 |
| 滚动骨 | 游戏在上一帧的姿势上瞄滚动骨；录像行和每 1/60 s 一行的回放（`--frames`）照做，其余行按本行姿势瞄 |
| 身体根 | Spine3 和肩膀随每行的肩线搬动 |

实测（狙击 gear 14，站着不动拍的游戏截图和录像，2026-11 这一轮）：

- 画面：`bulletfov` 六张（t = 1.0–6.5 s，itemFovScale 1.59–1.6）最佳对齐平移 0–3 px（960×540），轮廓到游戏边缘中位 0–1 px；
  录像 `rec-b4f` 三张带 GPU 投影的平移 0 px。剩下几像素是站立时的实时摇摆（无录像回放枪差 3 mm / 0.2°）。
- 骨骼（无录像回放，作者离线看到的）：前臂 75° → 1.3°，滚动骨 157° → 10°（只在第 0 行，其余行 ≤0.8°），手腕、手指 3 mm / 0.2°。
- 视野：`rec-toss10` 每行的游戏 FOV 34–50.6° 与离线一致到 0.001°。

已知差别：take 的第 0 行，游戏的滚动骨是在按键前那一帧（原版持枪）上瞄的，take 没录那一帧，离线这一行差约 10°；
实时摇摆不在离线回放里（`followHold` 的动作除外）。

## 4. `inspect_trace.py`

```
python Mods/ForgeSkin/tools/inspect_trace.py hold <gear> [<motion>]
python Mods/ForgeSkin/tools/inspect_trace.py at <motion> <seconds> [<gear>]
python Mods/ForgeSkin/tools/inspect_trace.py <motion> [--gear N] [--from S] [--to S] [--step S | --times a,b,c | --shots DIR]
    [--video FILE] [--start S] [--mirror] [--width 640] [--out DIR] [--mp4] [--gif] [--view side,top,<yaw>:<pitch>[@off|@grip]] [--red] [--gap] [--plain]
    [--mark=x,y,z;x,y,z]
python Mods/ForgeSkin/tools/inspect_trace.py guns <motion> [<seconds>] [--out DIR] [--view ...] [--gap]
```

`<motion>` 是 id（`Core/inspect/<id>.json`）或文件路径。

- `hold`：起手数字。那把枪的原版持枪写成关键帧的样子（枪、两手在视图和 `gun` 帧、两肩、握点 `gripIn`），两手手指写成
  `fingers` 的样子；带动作时每个部件的支点和副手写在该部件帧上的样子。原版握法有些关节的转法关键帧说不出，行里写差多少度。
- `at`：动作在某一秒，每只手和每个部件写成各种帧的关键帧。换帧不跳就是把同一姿势写两次：抄新帧那一行。
- 渲染：每个时间画「参考 | 离线 | 叠加」三格，`<out>/frames/t<秒>.png`，每六行一张 `sheet-<n>.png`。默认 `<out>` 是
  `artifacts/inspect-trace/<id>`。时间取动作自己的关键帧时间（`--from`/`--to` 之间），或每 `--step` 秒，或 `--times`。
  `--step 0.0166667`（1/60）的行按游戏的连续帧摆（滚动骨上一帧瞄）。
- `--mp4`：每 1/30 s 一帧，写 `<out>/<id>.mp4`（参考与离线并排，实时速度）；`--gif`：同样的帧写 `<out>/<id>.gif`（15 fps，480 宽）。
- `--shots DIR`：和游戏截图比。DIR 里每张 `t<秒>.png` 是那一秒的参考格，第三格是离线轮廓（红）画在游戏截图上；
  `<out>/shots.txt` 每张写：把离线画面挪多少像素（右、下为正，960×540）最贴游戏，和离线轮廓到游戏最近强边缘的中位、90% 距离。
  平移在几像素内是站立摇摆；90% 距离有底，来自关卡和贴图自己的边缘。
- `--view`：每个视角加一格，绕握枪手转的相机：`side`（从左）、`top`（从上）、`<yaw>:<pitch>`（`-90:0` 右侧，`0:-90` 下方）。
  后面加 `@off` 或 `@grip`：绕那条胳膊（肩到手腕）的中点、离 0.9 m 看，肩、肘、手都在画面里。`--mp4` 不带参考视频时这些视角也进视频。
- `--mark=x,y,z;...`：在这些点（动作开始时的视图，米）画红色小十字（每根 10 cm，伸出手腕外面）：看手是不是落在要的地方。值以 `-` 开头时要写成 `--mark=...`。
  物品相机视线方向上，贴着枪的手指和插进去的看着一样，侧面不一样。
- `--plain`：不要参考视频格。`--red`：穿模的手指段画红；`--gap`：离握着部件 10 mm 以上的指尖画黄。交审的图不带这两个。
- `guns`：动作在一个时间点（默认一半）在所有会播它的枪上各画一张（带各自 `per`），拼成 `<out>/guns.png`。

每次运行都写这些报告（只读数，不改任何东西）：

| 文件 | 内容 |
| --- | --- |
| `clipping.txt` | 每个时间、每只手（`grip`、`off`）、每根手指的每段（1 近端到 3 指尖）插进枪的哪个网格多深，3 mm 以上才列。一段是骨上的线加上皮肤厚度；封闭网格按内外，开口网格（贴花、镜片）按面，没画出来的按盒子（注明）。原版握法也不为零：看 t=0 的基线 |
| `contact.txt` | 手握着的部件（写在那只手里的部件，或那只手的关键帧写在它上面）到每个指尖、手掌的距离（mm，正为空隙，负为插入；手掌从中心减 15 mm）。下半是每个时间两只手腕：`bend` 手对前臂，`flex` 向掌心为正（负为背伸），`side` 向拇指为正（桡偏；负为尺偏），超过舒适限（屈 60、伸 50、桡偏 15、尺偏 30）的标出。先列原版持枪的读数作基线 |
| `path.txt` | 每行的视野加宽倍数 k、握点和枪口在屏幕上的位置（横竖 -1..1）、视在纵深 z·k；最后一行是视在纵深变化最快的一处（m/s） |
| `shots.txt` | 只在 `--shots` 时有，见上 |

后端另外写 `<posed>.contact.json` 和 `inspect contact:` 行：游戏自己的手部皮肤（按骨骼蒙皮）到握着的部件网格的有符号距离，
每根手指末节最近点、手掌最近、整只手最深（`Backend/InspectMesh.cs`）。游戏标为不可读的网格（如狙击弹匣）没有三角形，那只手
不测，说一次。

**视在纵深。** 物品视野加宽 k 倍（半角正切乘 k），画面上 (x, y, z) 画在游戏原视野画 (x, y, z·k) 的地方，所以加宽读起来就是
枪被推远。`path.txt` 用的就是这个。

## 5. `inspect_scene.py`（常驻 Blender）

在 Blender 的 Python 里（后台脚本，或会话的 Python 控制台、MCP）：

```python
import sys; sys.path.insert(0, r"<checkout>/Mods/ForgeSkin/tools")
import inspect_scene
s = inspect_scene.open("<motion>", gear=14)   # 时间默认取动作的关键帧
s.report(); s.report(1.2)                     # contact.txt 那些读数
s.shot(1.2); s.shot(1.2, view="side")         # Workbench 截图，约 0.1 s 一张
s.reload()                                    # 动作文件改了：重摆（枪和手臂不重载）
e = inspect_scene.edit("<motion>", gear=14)   # 关键帧变成 Blender 关键帧（60 fps）
e.key("hand.off", 1.2, pos=[...], rot=[...], frame="mag", fingers={...}, elbow=[...])
e.sync(1.2); e.report(1.2); e.shot(1.2, video=True)
e.take(posed, at=0.4, to=1.2)                 # 按某个 posed.jsonl 的手摆到动作的 1.2 s
e.export()                                    # 写回动作文件
inspect_scene.compare(a, b)                   # 两个动作逐键差
```

`blender -b --factory-startup --python Mods/ForgeSkin/tools/inspect_scene.py -- <motion> <gear> [<秒>,...]` 打报告并每个时间出图。
控件：`gun`、`hand.grip`、`hand.off`、`elbow.grip`、`elbow.off`、`part.<名>`、`head`，都键在动作开始时的视图里，帧（`in`）是控件的
`frames` 列表里的编号（0 是原版）。没动过的键原样写回；动过的按所在帧从控件位置写，导出时说写出的键离控件多远。键与键之间
Blender 自己的曲线不是游戏的：只有 `sync`、`report`、`shot` 给的是游戏会播的。`open` 清空所在的 Blender 文件；每个代理用自己的会话。

## 6. `inspect_compare.py`（游戏录像对离线）

```
python Mods/ForgeSkin/tools/inspect_compare.py <take folder> <motion.json> <gun.json> <rig.json> <arms-pose.json> <out>
    --backend artifacts/dotnet/bin/ForgeSkin.Backend/release_win-x64/ForgeSkin.Backend.dll
    [--arms-mesh Source/forge-skin/inspect-rigs/arms-mesh.json --parts Source/game-models/GearParts] [--store-arm-ik] [--native-targets]
```

`<take folder>` 是 `DevRecord` 写的文件夹（`frames.jsonl`，可带截图）；`<motion.json>` 必须是录的时候游戏里的那个版本。
重放三种：带 take 的输入（`<out>/comparison.csv`），只带原版 `Before`（`before-holder-only/`，诊断用），像作者离线一样不带录像
（`no-capture/`，这是「离线看到的和游戏差多少」）。每种打一行：每个骨组最差的毫米/度和出现的行号（`@行`）。
给了 `--arms-mesh` 和 `--parts` 时，有截图的行渲染「游戏 | 离线 | 离线轮廓叠游戏」到 `<out>/pairs/<行>.jpg`，画面偏移写
`<out>/shots.txt`；截图被删掉的行跳过并说一次。`--store-arm-ik` 先把 take 第一行的两臂 FinalIK 标定写进给的 `arms-pose.json`。
`--native-targets` 只用于让原版手部目标胜出的老版本 take。

## 7. `inspect_motion.py`（写动作的库和小命令）

命令：

| 命令 | 输出 |
| --- | --- |
| `check <clip> [--gear N]` | 用插件自己的读取器读一遍：读不了就报和游戏 `skin-inspect-failed` 一样的原因；读得了打印各轨关键帧时间（对照游戏的 `Keys`） |
| `ergo <clip \| frames.jsonl \| posed.jsonl> [--gear N]` | 每行两只手腕的屈伸和桡尺偏、手 Z 对下臂 Z 夹角 `zz`、前臂 roll 骨 0.1 s 转角 `roll`（>60° 标出，拧细或翻转），超限标出，最后列每只手每项最差的值和时间。给动作时先按 60 fps 摆一遍 |
| `screen <clip \| posed.jsonl> [--gear N] [--native-tan T] [--muzzle Z]` | 同 `path.txt` |
| `palm <frames.jsonl> <秒> [gun \| <部件序号>]` | take 那一行两只手写成 `gun` 帧或部件帧的 `pos`/`rot`（`gun` 帧要再减去握点） |
| `hand <frames.jsonl>` | 左手各指关节在手掌帧里的位置和骨长 |
| `box <gun 读回.json \| part.glb> [<网格名>]` | 网格盒子：读回给枪空间的（游戏量的），glb 给网格自己空间的 |
| `timing <clip>` | 枪轨第一个和最后一个写出的键、原版键、握点速度和转速随时间 |

库（`import inspect_motion as im`）：

- 四元数：`qmul`、`qinv`、`qrot`、`axis(ax, deg)`、`qlog`、`qexp`、`qpart(a, b, s)`、`m2q(矩阵)`、`unit`；`r5`/`r6` 写键时取位数。
- `Spline([(t, 值), (t, 值, "stop"), (t, 值, 速度)])`、`TurnSpline([(t, 四元数[, "stop"])])`：中间点自动带速度穿过（不停），
  `"stop"` 处速度为零，给速度就用它（接上另一条路径的速度）。`times(t0, t1, step)`。
- `smootherstep`、`ramp(u, a, b)`：两端无速度无加速度，不过冲。`spring(t, kick)`：受一下冲击后的阻尼回弹。
- `gun_key(center, center_in_gun, barrel, up, grip_in)`：把枪上一点放到视图某处、枪管朝某向的视图键。`view_turn(q, [[轴, 度], ...])`：
  绕视图自己的轴依次转。`kicks(t, 事件)`：拔出、插入、撞停时枪的阻尼回弹（上移和俯仰），叠到枪路径上。
- 部件：`part_rest(握点, 枪转向, grip_in, pivot, slide)` 部件在枪上（可沿枪轴滑出，如弹匣沿匣井下拉）时在视图里的位姿；
  `part_move_key(t, 视图位置, 视图转向, 握点, 枪转向, grip_in, pivot)` 把视图里设计的部件位姿写成 `move.<部件>` 的 `gun` 帧键；
  `blend_path(a, b, t, t0, t1, dip, turn_lead)` 两个位姿函数之间的过渡（带弧线、转向可先完成）；`bound_key(t, 帧, (pos, rot), 手指, 肘)`
  绑在枪或部件上的手键。
- `Channels(entry, exit, lead_in, lead_out)`：入场退场按 x、y、z、转向分通道，各自一个时间窗；`entry_exit(...)` 得到
  `gun(t)`；`widen_with_depth(channels, k, times, end)` 让 `itemFovScale` 跟着纵深通道加宽；`view_keys(gun, t0, t1)`。
- `carry(f0, t0, f1, t1, dip, elbow0, elbow1, fingers0, fingers1, step=1/60, settle=(0, 0))`：手自己走一条路（`settle` 是两端各停多久）（带肘目标和手指过渡），
  不骑在被推出去的枪上；`blend_fingers(a, b, s)`。
- `upright_box_grip(half, away, left_end, ...)`：盒子（弹匣）立在掌上的握法，盒子尺寸用 `box` 量。
- 手腕：`LIMITS`、`palm_for(along, face_hint, flex, dev)`（顺着前臂的舒服手掌朝向）、`bend`、`over_limits`、`elbow_at`（两节臂
  的肘）、`least_bent_turn(cases, base)`（绕掌心转握法让整段手腕都在范围里）。
- 读取：`load_rows`、`row_at`、`hand_keys`、`wrists`、`ergonomics`、`screen_path`、`timing`、`boxes`。

### 7.1 `inspect_arm.py`（手臂由手算）

```
python Mods/ForgeSkin/tools/inspect_arm.py solve <motion> <秒> [--hand off|grip] [--at=x,y,z] [--palm=x,y,z,w] [--swivel 度 | --toward=x,y,z] [--gear N] [--out DIR] [--no-render]
python Mods/ForgeSkin/tools/inspect_arm.py plan <motion> [--hand off|grip] [--gear N] [--times a,b,c] [--out DIR] [--no-render] [--no-video] [--blender 4] [--workers 6] [--fix-most 30]
python Mods/ForgeSkin/tools/inspect_arm.py write <motion> <候选编号> [--hand off|grip] [--plan DIR] [--write]
```

游戏的手臂是肩到手腕的两骨 IK（`InspectArm`），手键给定后只剩肘绕「肩—手腕」连线转多少（swivel：0 朝下、90 朝这条胳膊自己那侧、
180 朝上），写成手键的 `elbow` 目标点。库里的几何在 `inspect_motion.py`：`swivel_axes`、`swivel_goal`、`swivel_of`、`arm_ik`（够不着时
停在最远处并给出差多少）、`palm_into_limits`（让手腕回到舒适限的最小手掌转角）。

- `solve`：一帧。肩是动作在这一秒的（随头轨和身体），手是动作自己的或 `--at`（手腕）、`--palm`（手掌四元数），都在动作开始时的视图。
  肘按 `--swivel`、`--toward`（往这个点弯）或默认按 `plan` 的打分挑。打印肩、臂长、肘、上臂和前臂方向、弯曲平面法线、要写的肘目标、
  手腕屈伸和桡尺偏、前臂扭转（对原版持枪），超限的标出并给出把手腕带回范围的 `--palm`；够不着报 `OUT OF REACH`；最后用 Backend
  摆一遍，打印游戏的肘和手腕离工具算的多少毫米。出 `<out>/render/frames/t<秒>.png`：物品相机加整条胳膊，手腕处画红十字。
- `plan`：整段。在 -60–150° 每 7.5° 用 Backend 摆这只手所有手键并打分，按动态规划求肘的路径再轻微平滑。候选：`C` 现状（只对照）、
  `0` 推荐、`1`–`6` 守在 0/20/40/60/80/100°、`W` 推荐加手掌微调（最多 `--fix-most` 度；手握着部件的键不转，报告写转了部件会偏多少）。输出（默认 `artifacts/work/inspect-arm/<动作>/`）：
  `plan.json`、`cand-<编号>.json`、`report.txt`（每个候选 60 fps 摆一遍的最差值和超限时间段，W 需要转多少、哪些超过上限）、
  `sheet-view.png`、`sheet-arm.png`（一列一个候选，默认六个时间）、`<编号>.mp4`（物品相机加整条胳膊）。
- `write`：把 plan 里的一个候选写回。动作被改过（哈希和 plan 不同）就拒绝。动作台里有层的动作走层协议：重读层，肘目标写进原样，
  这只手条目自己的肘清掉，用 `frame_at` 重建，Core 哈希等于 builtHash；没有层的直接写 Core。`W` 另改不在任何条目段里的手键的朝向，
  在所有者握法段里的列出来不动。不带 `--write` 只建到 `artifacts/work/inspect-layer/<动作>/`。最后打印建出来的肘目标离 plan 的最多多少毫米。
  要 `FORGE_MOTION_TABLE`、`FORGE_MOTION_TABLE_PROJECT`。
- `window_path(clip, hand, gear, work, lo, hi, pins)`（库函数，动作台的 GTFO 适配器 `arm_paths` 存一刻时调）：`[lo, hi]` 里这只手的键按
  `plan` 推荐那条的打分求肘路径，两头 0.1 秒接回 clip 原来的肘，`pins`（时间、转角）那一刻正好经过、前后 0.15 秒贴着；返回每键的肘目标、转角和读数。

## 8. 进游戏：`inspect_game.py` 和插件的作者入口

先开开发会话（ForgeDevelopment）：

```
python Mods/ForgeDevelopment/tools/run-drive-session.py start --profile <r2modman 档目录的完整路径> --rundown <ID> --level A1 --work-dir <本工作树>/artifacts/work/drivesession/<名>
```

它取机器上唯一的游戏锁（默认主检出 `artifacts/work/game-lock.txt`），装好档、开游戏、进关，写 `<work-dir>/session.forge`。
`--profile` 要目录路径；只给档名时包检查报「installed package declaration is missing or has the wrong format」。
`ForgeSkin.cfg` 里 Development 要开（作者入口和热加载都要它）。

`inspect_game.py`（会话命令都要 `--session <session.forge>`；它从锁文件读令牌，且只在持锁进程还活着时干活）：

| 命令 | 做什么 |
| --- | --- |
| `pack --source <原包> --clips <文件或文件夹>... --out <新包>` | 原包里同名的 `inspect/<名>.json` 换掉，没有的加上。不进游戏，不要锁 |
| `reload --pack <包> [--motion M]` | 包写进档的 `BepInEx/ForgeSkin/skins/`，等日志出现 `reloading skins`，打印这次重载写的所有 inspect 行；给 `--motion` 再打印游戏现在播的关键帧时间（`Keys`） |
| `shot --motion M --times 1.2,2.5 --out DIR` | 每个时间 `Hold` 住、等 `--settle` 秒、截图存 `DIR/t<秒>.png`，同名文件会被覆盖（会说） |
| `rec --motion M --out DIR [--seconds 10] [--keep-shots]` | 录一个 take（`frames.jsonl`），默认删截图，打印手腕读数 |
| `play M1 M2 ... [--repeat N] [--gap 1]` | 按顺序把动作完整播一遍给人看，长度问游戏要 |
| `tour [--only <gear>...] [--motions M1 M2 ...] [--melee-gear <gear>...] [--all-melee] [--from <gear 或动作>] [--gap 1.5] [--pause] [--repeat N] [--list]` | 按 `Core/inspect/` 里的 clip 逐把武器巡检：枪每把都播，近战每个种类（刀、锤、矛、棍）只播一把代表（默认 gear 号最小的；`--melee-gear` 指定代表，`--all-melee` 全播）；用游戏在本关给这个槽位的那把装备装上并拿到手里（ForgeDevelopment `WeaponFireProbe.EquipOffered`/`Wield`），挨个播完它的动作，从日志核对播的是这把的这个动作；拿不到的武器和没播成的动作各打一行原因，最后汇总，并把各槽位放回开始时的装备。`--motions` 只播列出的动作（clip 名，如 `rifle-look-5`），脚本自己找到对应的枪拿到手上，近战也照播；`--list` 只打印要播的清单后退出，不要 `--session`、不连游戏 |
| `hold --motion M --time T`、`release`、`keys`、`log [--tail N]` | 单个入口；`log` 只列 skin/inspect 行 |

插件的作者入口（`drive_cli.py --session S call static:ForgeSkin.Plugin.Inspect <入口> <JSON 参数>`，Development 开时）：

| 入口 | 做什么 |
| --- | --- |
| `DevPlay "<motion>"` | 在手上的物品播这个动作，不管池子 |
| `Hold "<motion>" <秒>` | 播并停在那一秒，直到另一个 `Hold` 或 `Release`；同一个动作再 `Hold` 只换时间，不换片子 |
| `Release` | 放开 |
| `Keys` | 正在播什么：id、长度、当前时间、各轨关键帧时间（或上次按键被什么挡住） |
| `DevGun` | 手上物品的读回，写 `BepInEx/ForgeSkin/inspect-readback/gun-<gear>-<名>.json`，拷到 `Source/forge-skin/inspect-rigs/guns/` |
| `DevMask "<file.png>"` | 当前画面的枪剪影、`-all.png` 加手臂、旁边 `.json` 是手臂骨和 `ik`（即 `arms-pose.json`） |
| `DevRecord "<motion>" "<folder>"` | 播并从 `FPS_Render` 录每一帧：输入、骨骼、投影、截图 |
| `DevRecordThroughReset`、`DevInterrupt`、`DevEndRecord` | 录到停止之后（`settlement.jsonl`）、模拟玩家打断、结束录制 |

日志：`BepInEx/LogOutput.log`。`skin-inspect-failed`：动作读不了，不播，之前读进来的版本照旧播；`skin-inspect-reach-short`：手的关键帧
超出臂长，手停在臂长处（每个动作每只手一次）。

## 9. 库动画从 Blender 进来：`inspect_library.py`

输入是一份「标准 FBX」：在 Blender 里把购买或提取的第一人称动画重定向到下面这套骨架后导出的 FBX（这一步在本机媒体库做，
仓库里没有自动转换器；提取的动画只留本机，不进仓库、不进镜像）。

| 骨 | 意思 |
| --- | --- |
| `camera` | 第一人称相机，看 -Z，上 +Y（Blender 骨的局部轴；工具乘 `VIEW_AXES` 换成视图） |
| `weapon` | 枪的根：Blender 里 -X、-Y 翻转后由 `GUN_AXES` 换到游戏枪轴（枪管 +Z、顶 +Y） |
| `upperarm_r/l`、`forearm_r/l`、`hand_r/l` | 两臂（`r` 握把手 grip，`l` 副手 off）；肘方向取前臂减上臂 |
| `thumb/index/middle/ring/pinky_01..03_r/l` | 手指三节；每节弯角除以该节上限（拇指 45/60/80°，其余 90/110/80°）得 `fingers` 的 0..1 |
| `mag`、`bolt`、`slide`、`pump`、`cylinder`（可选） | 动的部件；移动超过 3 mm 或转过 0.03 rad 的才绑定到我们枪上同名节点（弹匣绑 `@mag`） |

单位米，场景帧率任意（按 60 fps 采样，时长要和清单一致）。同文件夹的 `body-tracks.json`（可选）给每帧枪根的附加位移和转动。
清单两种都认：选片清单（`编号, 标准FBX, 60fps视频帧数, 竖直FOV_deg, 许可, 参考视频, 五格帧号`），或标准库自己的 `index.csv`
（`文件, 60fps帧数, 竖直视角_deg, 许可`；候选名写 FBX 文件名或去掉扩展名）。

```
python Mods/ForgeSkin/tools/inspect_library.py <候选> <gear> --candidates <清单.csv> --out artifacts/<文件夹>
    [--approved-reference <有 view-reference.json、screen-reference.json 的文件夹>] [--name <id>] [--sheet] [--preview]
    [--magnification 1.35] [--intro 0.3] [--return-seconds 0.9] [--standoff 米] [--motion 已有动作.json [--reframe]] ...
```

阶段（每段一个 Blender 进程，日志 `<out>/<阶段>.log`）：`pose`（采样 FBX：枪相对原版持枪的转动和平移、手腕相对位移、肘方向、
手指、部件，开头 `--intro` 秒和结尾 `--return-seconds` 秒平滑接回原版持枪，写 `draft.json`；键写在 `hold` 帧，枪按握点）→
`view`（按批准取景的画面大小定 `itemFovScale` 和 `placementXY`）→ `contact`（手按部件网格贴合）→ `scene`（审计：穿模、遮挡、
节奏）。批准取景用 `reference` 阶段从一个认可的回放生成（`--approved-reference` 指到它）。

输出（`<out>/`）：`<name>.json`（动作）、审计过了才有的 `<name>.forgeskin`（只含这个动作的本机包）、`audit.json`、`receipt.json`
（许可、没绑上的部件、用时）、`source-readings.json`、`runtime-pose.jsonl`。之后用 `inspect_trace.py <out>/<name>.json --gear N`
看、用 `inspect_game.py` 进游戏。

## 10. 后端命令行（工具调用的入口）

`dotnet artifacts/dotnet/bin/ForgeSkin.Backend/release_win-x64/ForgeSkin.Backend.dll`：

- `--trace-inspect <motion> <gun> <rig> <arms-pose> <out.jsonl> --times a,b,c [--frames] [--holder-samples <json>] [--inspect-audit <report.json>]`：
  逐行摆姿势。`--frames` 表示各行是固定帧率的连续帧；`--inspect-audit` 按臂长和握点外推（最多 20 cm，`InspectPlayback.MaxPush`）
  判通过，不判视野加宽。
- `--inspect-hold <gun> <rig> [<motion>] --arms <arms-pose>`、`--inspect-at <motion> <gun> <rig> <秒>`：`hold`、`at` 用的。
- `--inspect-hold-part <motion> <gun.json> <rig.json> <part> off|grip <out>`：把一个明明拿在手里却全写在 `gun` 帧的部件，从离位
  的第一个键到最后一个键改写进那只手的手掌帧，打印改写后在键上和键间偏多少。
