// Generated from catalog/authoring/diagnostic-codes.json by Tools/Forge/build-diagnostic-constants.ts. Do not edit; not tracked in Git (pnpm generate:ephemeral).
#nullable enable
namespace ForgeMap;

partial class MapLogCodes
{
    /// <summary>[error] 固定物品地址解析失败。address、reason、world、placedWorld、readerWorld 精确区分世界未就绪或已失效、关卡不匹配、放置记录缺失、拾取物失效、同步组件缺失、完整身份地址不匹配及原生实例不可读；不换目标。</summary>
    public const string FixedItemAddressUnavailable = "map.fixed-item-address-unavailable";
    /// <summary>[error] Runtime 在这个游戏版本上证明不了一个原生目标，该目标支撑的那一个地图功能被撤回，其余功能和地图包本身照常启动：它的绑定不注册（需要它的计划被拒为 binding-unavailable）、钩子体什么也不做、它负责写入的内容不写入；每个被撤回的功能一条（values.feature；detail 写功能、绑定、玩家失去什么和每个被拒钩子的 Runtime 原因）</summary>
    public const string CapabilityUnavailable = "map.capability-unavailable";
    /// <summary>[info] 本会话启动时接受的作者地图内容数量，写一次（values.fieldEntries、fieldsDeclared、fixedItems、fixedEnemies、fixedSacks、fixedLandings、fixedControllers、fixedKeys、waveAnchors、scanCoverageRows、triggerZones）</summary>
    public const string ContentLoaded = "map.content-loaded";
    /// <summary>[info] 原版门生成结束后的位姿与进度来源：target、kind（weak / security / bulkhead）、position、forward、progressionDirection、from、to、progressionSource、expanderRotation、plugFlipped、gateName、gateClass；target 按目标区域入口编址，目标层根隔离门为 door/0/&lt;目标层&gt;/0/security，与行为计划同址；两侧含区域地址、原生 zone.ID、Area 与房间身份，无作者入口地址的门使用本局 native-door 身份</summary>
    public const string DoorPose = "map.door-pose";
    /// <summary>[error] 生成门的原生位姿或进度来源读取失败（values.target、values.exception）；没有补造方向</summary>
    public const string DoorPoseFailed = "map.door-pose-failed";
    /// <summary>[info] 电梯释放后的实际位置与脚下实体地面读回；values.phase 为 player-release 或 floor-support，同一世界、关卡与 playerSlot 配对；射线命中不代表玩家站稳或通行验收。玩家站到自己的开局落点时另有 standing-floor（values.source=player-point）、camera-settle（values.pointError、heightError 是放人后第一次读到的脚离点水平／竖直米数，此时玩家还没来得及走动；glide 镜头起始时离点的水平米数、maxStep 两次读之间镜头最大位移、maxStepAt、samples、cameraFlat 站定后镜头离脚的水平米数、walked 3 秒结算时玩家离点的水平米数，玩家自己走开会让它变大，不算放错）与房主放机器人的 bot-point（values.landed、distance）</summary>
    public const string ElevatorLanding = "map.elevator-landing";
    /// <summary>[error] 电梯释放位置下方未找到实体地面，或落地／恢复观察失败，或离座后玩家一落地就没站到自己的开局落点（values.phase=camera-settle，第一次读到的 pointError 超过 0.25 米；之后玩家自己走开不算）；values.phase、reason，读到时附实际位置与上方地面；身份 unresolved 不等于没有碰撞体</summary>
    public const string ElevatorLandingInvalid = "map.elevator-landing-invalid";
    /// <summary>[info] 每次建关开始写一条：原版随机敌人池只收本关 Rundown 包及其声明依赖的 Forge 包的 EnemyGroup，原版与 MTFO 的组照常进池；values.level（&lt;rundown&gt;:&lt;tier&gt;:&lt;index&gt; 或 unreadable）、package（本关所属 Rundown 包，非 Forge 关卡为空）、admitted（进池的 Forge 组数）、excluded（被排除的 Forge 组数）、excludedPackages（&lt;包&gt;=&lt;组数&gt;,…）；没有任何 Forge 组时不写</summary>
    public const string EnemyGroupPool = "map.enemy-group-pool";
    /// <summary>[error] 关卡要的随机敌人组（values.type、difficulty）只有别的 Forge 包才有，过滤后没有候选，这一组不刷，与原版找不到组时相同；每次建关每个类型与难度只写一次</summary>
    public const string EnemyGroupPoolEmpty = "map.enemy-group-pool-empty";
    /// <summary>[error] 地图模组在一处有意兜住异常的位置（原版调用读取失败、日志写入失败、清理失败）捕获了异常并按该处的既有结果继续；values.site 为位置名、values.exception 为异常类型、values.count 为该位置该类型累计次数；同一位置同一类型只在第 1、10、100……次写入</summary>
    public const string ExceptionContained = "map.exception-contained";
    /// <summary>[info] 原版关闭外景请求的全部状态已满足：无场景外景相机、相机开关和外景灯均已关闭；重复关闭不再中断原版玩家生成，非玩家已就绪或导航通过证据。开启或任何待改变状态仍执行原版。</summary>
    public const string ExteriorAlreadyDisabled = "map.exterior-already-disabled";
    /// <summary>[info] 随机规则按生成顺序记下一个实例；values.rule 为规则 id，values.kind 为 item / enemy / model，values.entity 为实例身份，values.position 为生成序号（从 0 起），values.attached 为 yes / no（该序号是否在由关卡种子选出的挂行为位置里）。同一世界同一规则的 attached=yes 总数不超过作者设的几只</summary>
    public const string SpawnRuleInstance = "map.spawn-rule-instance";
    /// <summary>[info] 读档后原版把存档里的敌人重新生成成新的个体，随机规则按同一网络编号、类型和种子把它们认回原来的位置，不重新计数；values.count 为认回的只数</summary>
    public const string SpawnRuleRebound = "map.spawn-rule-rebound";
    /// <summary>[info] 读档后，存档点没有记着的改写放回第一次改写前的原值；values.table 为 state（门部件、互动点、显隐）/ terminal-command / terminal-log / extraction，values.count 为放回的件数</summary>
    public const string OriginalsReturned = "map.originals-returned";
    /// <summary>[info] 直调分支（取回大件目标或指定物品编号）生成的大件不属于任何分布规则；values.item 为物品编号，values.zone 为维度/层/区域。不会被匹配到任何规则，也不会静默跳过</summary>
    public const string SpawnRuleOutside = "map.spawn-rule-outside";
    /// <summary>[error] 随机规则明确拒绝或数量与作者设的不符；values.rule、values.reason 为 instance-unreadable（实例读不到网络身份或区域）/ count-short（生成的实例比预期少，values.registered、values.expected）/ count-over（比预期多，多出的不挂行为）；不改挂到其他实例</summary>
    public const string SpawnRuleRefused = "map.spawn-rule-refused";
    /// <summary>[error] 本关作者撤离点的宿主被拒绝启动；values.level 为关卡，values.reason 为 host-fields-changed（本关宿主的位置或区域被改动）；撤离的关卡标识读不到时同样记此码</summary>
    public const string ExtractionHostRefused = "map.extraction-host-refused";
    /// <summary>[info] 本关已有作者撤离点，关卡自带的原生撤离宿主因此不启动（每个有作者撤离点的关卡都会发生，不是错误）；values.level 为关卡，values.reason 为 other-host，每关记一次</summary>
    public const string ExtractionHostSkipped = "map.extraction-host-skipped";
    /// <summary>[info] 本关唯一的原生撤离宿主已挂在作者撤离点（values.mode 为 point），或已选中作者所选房间自带的原版撤离宿主（values.mode 为 room）；values.level 为关卡，values.zone、values.area 为 CourseNode 校出的区域与 Area，values.x、y、z 为扫描对位的世界坐标</summary>
    public const string ExtractionPointPlaced = "map.extraction-point-placed";
    /// <summary>[error] 作者撤离点没有放下或所选房间自带的原版撤离宿主选不出，不回退到房间中心，本关用关卡自带的撤离；values.level 回指关卡，values.reason 为房间定位器拒绝原因、epoch-unavailable、position-or-zone、floor、area-host、placement-window-missed、room-exit-missing、room-exit-ambiguous、room-exit-fields 或 exception:&lt;类型&gt;</summary>
    public const string ExtractionPointRefused = "map.extraction-point-refused";
    /// <summary>[info] 关卡生成写入了一组已接受的字段（values.block，作者对象另有 values.object）；detail 写目标和写入的成员</summary>
    public const string FieldApplied = "map.field-applied";
    /// <summary>[error] 一组字段的原生写入抛异常，每组一次（values.group = door-build / elevator-cargo / item-spawn / global-wave，values.exception；global-wave 的"人口管理器还不在"只有 values.group）</summary>
    public const string FieldApplyFailed = "map.field-apply-failed";
    /// <summary>[error] 关卡生成时一个已接受的对象没能写入（values.group = item-spawn / elevator-cargo / level-sentry，values.object（电梯货物没有），values.code）</summary>
    public const string FieldApplyRefused = "map.field-apply-refused";
    /// <summary>[info] 关卡哨戒炮的原生生成已发出，完成后另写一条 map.field-applied（values.block、values.object）</summary>
    public const string FieldApplyRequested = "map.field-apply-requested";
    /// <summary>[error] 条目指名了这版没有的字段块（values.file）</summary>
    public const string FieldBlockUnknown = "map.field-block-unknown";
    /// <summary>[error] 一份地图字段文档读不进来（大小超限、不是 JSON、顶层成员未知、entries 不是数组、目录里文档超过 64 份）（values.file）</summary>
    public const string FieldDocument = "map.field-document";
    /// <summary>[error] 同一目标的同一字段被第二份文档再写一次，按文档序第一份保留（values.file）</summary>
    public const string FieldDuplicate = "map.field-duplicate";
    /// <summary>[error] 地图字段文档里一个条目不成形（不是对象、成员未知、block 缺失、fields 不是对象）（values.file）</summary>
    public const string FieldEntry = "map.field-entry";
    /// <summary>[error] 一个系统对象（物品投放、电梯货物、关卡哨戒炮）的行拼不成一个对象，整个对象被拒（values.file）</summary>
    public const string FieldObject = "map.field-object";
    /// <summary>[error] 条目的 target 缺失或读不进来（values.file）</summary>
    public const string FieldTarget = "map.field-target";
    /// <summary>[error] 被接受的字段这版没有写入器，每份文档、字段、对象各一次（values.file）</summary>
    public const string FieldUnapplied = "map.field-unapplied";
    /// <summary>[error] 条目写了字段块没有声明的字段（values.file）</summary>
    public const string FieldUnknown = "map.field-unknown";
    /// <summary>[error] 字段值类型或范围不对（values.file）</summary>
    public const string FieldValue = "map.field-value";
    /// <summary>[info] 一把隔离门钥匙被移动（values.id、values.phase = before 或 after）</summary>
    public const string FixedBulkheadKey = "map.fixed-bulkhead-key";
    /// <summary>[info] 原版定点箱子完成装配并登记到节点（values.id、values.type、values.slots、values.node）</summary>
    public const string FixedContainer = "map.fixed-container";
    /// <summary>[info] 原版拾取物加入指定箱子的交互与计数（values.id、values.container）；实机外观、拾取与恢复仍需核对</summary>
    public const string FixedContainerItem = "map.fixed-container-item";
    /// <summary>[info] 主机放下一个固定敌人，并读回实际模式、状态和侦察路径（values.id、values.type、values.nativeId、values.requestedMode、values.actualMode、values.behaviourState、values.locomotionState、values.scoutPathValid、values.scoutPathSteps）</summary>
    public const string FixedEnemy = "map.fixed-enemy";
    /// <summary>[info] 放下固定物品或移动原版设备（values.id、values.route）；设备沿 route=objective 记录 phase=before/after/refused。before/after 带 kind（含 terminal）、role、x/y/z、node、retainedScans；refused 带 role、code。终端拒绝码为 fixed-object-terminal-unmatched / fixed-object-terminal-ambiguous / fixed-object-terminal-not-spawned（该区原生生成的终端比作者要的少，只拒绝排在末尾的缺失那几台，其余照常移动），移动异常为 fixed-object-move-exception:&lt;异常类型&gt;；失败不记录 after，也不退回随机点冒充成功；地面小物件只有匹配其实际层的当前原版收集目标且未禁用原生标记时按目标物初始化，目标进度仍由原生拾取回调推进，此放置日志不证明进度已变化</summary>
    public const string FixedItem = "map.fixed-item";
    /// <summary>[info] 放下的固定物品取得作者身份（values.id）</summary>
    public const string FixedItemIdentity = "map.fixed-item-identity";
    /// <summary>[info] 一个维度的落点出生点被替换（values.before、values.after、values.rows）</summary>
    public const string FixedLanding = "map.fixed-landing";
    /// <summary>[info] 本关固定放置完成（values.level、values.items、values.host；主机另有 values.enemies）</summary>
    public const string FixedPlacement = "map.fixed-placement";
    /// <summary>[error] 定点放置被明确拒绝（values.id、values.code、values.reason）；pickup-core-missing 为原版生成接口的首个预制体层级缺少拾取核心或装配资源缺失，附加外观不要求独立拾取组件；door-unresolved 为本世界门地址未解析，不改绑别的门；spawn-refused 的 squid-boss-arena-missing 原因为缺首领竞技场定位点；拒绝不表示已生成</summary>
    public const string FixedPlacementRefused = "map.fixed-placement-refused";
    /// <summary>[info] 放下一个固定卵荚（values.id）</summary>
    public const string FixedSack = "map.fixed-sack";
    /// <summary>[error] 关卡内逐帧阶段抛异常，每个世界只写一次，下一帧照常再执行（values.exception）</summary>
    public const string FrameFailed = "map.frame-failed";
    /// <summary>[info] 编译生成器放置的一个新建房间，按原生放置自定义房间的做法排队其房间逻辑（HSU 激活器、反应堆、维度门户等房间）；room（房间作者 ID）、components（该房间里排队的房间逻辑组件数）、buildBatch（为每个组件排入的 CustomGeomorphBuildJob 工厂批次号）、postCullingBatch（为每个组件排入的 CustomGeomorphPostCullingJob 工厂批次号）。只证明作业已排队，不表示组件已运行或目标已可完成。</summary>
    public const string GenerationCustomLogic = "map.generation-custom-logic";
    /// <summary>[info] 一端是原生自带门洞（LG_PlugCustom，如电梯井出口）的连接，按原生做法由自带门洞作业建成，不生成连接件、不用计划里的连接件或门选择；Plugs 批结束后读回一次；connection（连接 ID）、plug（自带门洞所在物体名）、gateType（自带门的类型，5 为无门通道）、gateZoneSource（该门是否带区域源标记，原生为 false）、planChoiceUnused（计划为这条连接指定过连接件或门而未被使用时为 true）。只证明连接已按原生方式建成，不证明敌人可通行。</summary>
    public const string GenerationCustomPlug = "map.generation-custom-plug";
    /// <summary>[info] 生成结束后对原生导航数据的只读观察，不修补节点、门、通路或连接；kind=node（缺失导航数据的节点，最多 32 条）带 node、area、cluster、volume、voxels、portals、gates、reason（node-cluster-unavailable / node-volume-unavailable / voxel-volume-unavailable）；kind=gate 带 gate、gateType、gateNodeCount、zonePortal、progressionLocked（区域源门且游玩中从未打开过，敌人寻路跳过）、traversable（门当前可通行）、portal、portalGate、portalNodeA、portalNodeB、fromNode、toNode、fromCluster、toCluster、relatedInvalid（仅对照本次保留的前 127 个缺失节点与连接、通路两端）；门行另带 compiled（本生成器所建关卡为 true，原版或其他模组关卡同样写、为 false）、zoneSource、openedDuringPlay、sourceOfZone（该门是哪个区 m_sourceExpander 建出的门，这类门排在最前）、door（生成的门类型，none 为无门）、fromArea、toArea、fromZone、toZone；节点与门共用 127 条明细预算，节点写满 32 条后门最多 95 条；区域源标记取证：编译 ExpandZone 返回时写 kind=expand-zone-exit（handedExpander、planSource、buildFromExpander、zoneSourceExpander 等）；PrepareZones、Gates、AreaNames 批开始时每区写 kind=zone-source（phase、zone、hasEntry、sourceExpander、sourceMarked、sourceRoom），无入口区的起始房间每个连接件写 kind=start-room-exit（plug、partner、gate 及各自标记、gateType）；最后一条 kind=summary 带 nodesObserved、invalidNodes、gatesCaptured（收集数，不是已写门明细数）、invalidDetailsWritten、invalidDetailLimit=32、detailsWritten、detailLimit=127、readFailures、truncated，合计最多 128 条；明细或收集超限由 truncated 明示，逐节点或门的读取异常计入 readFailures；节点总表不可用时只写计数为零、truncated=false 的摘要。不代表导航可通行、刷怪成功或游戏验收通过。</summary>
    public const string GenerationNavigation = "map.generation-navigation";
    /// <summary>[error] ForceCompleteObjectiveAll 返回后没有读到已解决的最终目标链，命令保留 failed/unknown。values.layer、status（原生状态，40为已解决；-1为不可读）、chain（-1为不可读）、chains、reason；reason=objective-state-unavailable / objective-chain-table-unavailable / objective-chain-not-final / objective-layer-not-solved。巡检核对该行和同一命令的 step.finished；只有原生最终链状态为 WardenObjectiveItemSolved 才返回 succeeded/confirmed，不证明撤离扫描或关卡胜利。</summary>
    public const string ObjectiveCompletionUnconfirmed = "map.objective-completion-unconfirmed";
    /// <summary>[error] 原生 SmallPickupItem 普通标记选择没有返回 spawner，原错误保留。Undefined 是原生 ShouldBeRemoved 的 surplus-removal 请求；当对应 marker group 存在且已空时，删除目标已经满足，Forge 不再把它记录成拾取物生成失败，但原生 BuildBothFunctionAndPropMarkerAndRemoveSurplus 仍照常调用并可能写自己的 no-deepestSpawner 行。其余情况仍最多16个值：dimension、layer、zone（LocalIndex）、zoneSeed（SubSeed，不能当区号）、area、request、markerOffset、markersBefore、weightBefore、markersAfter、fallbackQueueDelta、pickupType、requestedItem、consumableDistribution、allowFallback、reason。requestedItem=0 表示没有显式物品编号；数量与权重区分候选耗尽和无正权重，其余空选择不猜具体 producer。只读观察，不证明重试或实际物品成功。</summary>
    public const string PickupMarkerUnavailable = "map.pickup-marker-unavailable";
    /// <summary>[info] 通用重试队列中的拾取物保留 LG_PickupItemBuilder，并委托原生 TriggerFunctionBuilder。request、phase=native-marker-retry/native-floor-retry、pickupType、requestedItem、randomSeed、markerOffset、consumableDistribution、bigPickupDistribution、node、markerReceipt。只证明专用构造器委托，markerReceipt 不是实际物品读回；requestedItem=0没有显式物品编号。</summary>
    public const string PickupMarkerRetry = "map.pickup-marker-retry";
    /// <summary>[info] 原生资源分片到达并填充冻结资源数组；complex、sets、acquireCalls、callbacks、bundleWaitMs、populateMs、waitFrames、waitFrameMeanMs、focusedAtRequest、focusedAtCompletion、extraBundles。耗时来自本次资源请求和回调，不表示关卡生成或游戏验收完成。</summary>
    public const string GenerationResources = "map.generation-resources";
    /// <summary>[error] 客机跟随房主世界编号被拒、内核在关卡保留的情况下开了新世界，但生成器的这次生成不属于被保留的那个世界或关卡，无法按同一份计划继续摆放；values.from、to 为旧新世界期，runEpoch、runLevel 为生成记录的世界期与关卡，level 为当前关卡，complete 表示这次生成是否已建完。未建完时随后以 gen-stale-generation 拒绝生成并退出本关，不留半截的图；已建完时只清掉生成记录</summary>
    public const string GenerationWorldUnfollowed = "map.generation-world-unfollowed";
    /// <summary>[info] 捕获本局柜子或物品的原版网络实例；values.entity 为网络身份，values.life 为本局生命周期，世界期随日志；原版关卡物件（世界事件、交互、注视、动画组件）另各写一条，entity 为物件地址 world_event/&lt;维度&gt;/&lt;层&gt;/&lt;区&gt;/v2.&lt;32 位十六进制&gt;（身份元组 SHA-256 的前 128 位，网站导出用同一算法），带 room、component、prefab、nativeInstance、dimension、layer、zone；不记录本机指针</summary>
    public const string InstanceCaptured = "map.instance-captured";
    /// <summary>[error] 本端标记明确拒绝；values.entity、values.reason。目标尚未观察、拾取、销毁、旧世界或旧生命周期都不改画到其他物品</summary>
    public const string InstanceMarkerRefused = "map.instance-marker-refused";
    /// <summary>[error] 本局实例捕获、事实接收者或表现清理拒绝；values.reason 为 instance-budget / instance-cleanup-failed / stale-world / container-instance-unavailable，可带 values.entity；清理异常另带 values.exception</summary>
    public const string InstanceRefused = "map.instance-refused";
    /// <summary>[info] 有订阅者的门或终端事实收到与已发布状态相同的读数，没有再次发布；values.fact、subject、count 为事实名、对象与本世界内此类重复读数的累计次数；只在第 1、10、100……次写入。</summary>
    public const string DoorTerminalFactRepeated = "map.door-terminal-fact-repeated";
    /// <summary>[info] 交互点一次按住的某一步已发往主机，或在本机被丢弃；values.id、step、outcome、active、pending、selected、life、sequence、tick 为点、步骤、结果或丢弃原因、是否已开始、是否等待完成确认、是否有选中玩家、身份生命周期、序号与刻；被丢弃的步骤每帧重复，同一步骤与结果只在变化时写一次。values.step 为 timer / started / completed / cancelled / selection / abort，values.outcome 为丢弃原因或 sent / send-refused</summary>
    public const string InteractionPointHold = "map.interaction-point-hold";
    /// <summary>[info] 原生世界就绪后交互点解析汇总；values.level、world、authored、placed、refused、phase 为关卡、世界、作者点数、放置数、拒绝数与阶段；没有作者点时 0 / 0 合法，单点拒绝另有 error 记录。</summary>
    public const string InteractionPointPlaced = "map.interaction-point-placed";
    /// <summary>[info] 生成完成后精确绑定房间内部门；values.author / room / door / address 为作者门、房间、门口和运行地址，values.instance 为当前原生实例；绑定不代表动作完成</summary>
    public const string InteriorDoorBound = "map.interior-door-bound";
    /// <summary>[error] 关卡生成完成后，一把钥匙既不在容器里也没有父级，仍停在生成器放下它的位置（通常是世界原点，即电梯落点中央）（values.kind = door 或 bulkhead、values.zone = 维度/层/区、values.block、values.pos）；每把钥匙一条，不改动钥匙</summary>
    public const string KeyUnplaced = "map.key-unplaced";
    /// <summary>[info] 本机读到的关卡身份变了，每次变化一条（values.level = &lt;rundown&gt;:&lt;tier&gt;:&lt;index&gt; 或 unreadable，values.activeKey = 游戏自己的键；读取抛异常时 values.level = unreadable、values.failure = 异常类型）</summary>
    public const string LevelIdentity = "map.level-identity";
    /// <summary>[error] 地图包的原生部分在没有自己日志码时报出的拒绝，句子写在 detail；原生部分写了以 map. 或 rundown. 开头的码时保留为 values.source</summary>
    public const string NativeReport = "map.native-report";
    /// <summary>[error] 一份地图包准入失败，该包所有作者表均不发布，其他有效包继续加载；values.package 为实际包名、document 为拒绝的文档、path 为 BepInEx 相对路径、reason 为明确拒绝原因；仅在存在有效归属 Rundown 包装时携带整数 slot（1–8），否则省略；作者文本沿 SDK 安全短预览规则，不代表实机生成结果；reason 为 gen-hook-unavailable 且带原生钩子失败信息时，values.detail0 至 detail9 按 256 字符分段保留完整失败消息，超出另带 detailTruncated</summary>
    public const string PackageRejected = "map.package-rejected";
    /// <summary>[error] 原版 TryWarpBack 返回成功后的实际恢复位置；values.reason=native-try-warp-back，from/to 坐标与区域、房间身份；只观察原版恢复，不改变落点</summary>
    public const string PlayerRecovery = "map.player-recovery";
    /// <summary>[error] 房间树的原生房间或入口连接明确拒绝；values.room / values.zone 为作者实例和区域身份，values.reason 为 room.generation-failed 或已知原生门口拒绝码；message 说明实际生成不符、配对缺失或非法高度；不凭固定楼梯名义落差拒绝合法高度</summary>
    public const string RoomConnectionRefused = "map.room-connection-refused";
    /// <summary>[info] 本关扫描覆盖行应用完成（values.applied、values.rows、values.host）</summary>
    public const string ScanCoverageLevel = "map.scan-coverage-level";
    /// <summary>[error] 扫描覆盖文档或匹配行明确拒绝；values.reason 为 scan-coverage-* 原因，解析得到时 values.chainedPuzzleId、component 回指同一扫描；文档读取拒绝带 path，不换到其它扫描。</summary>
    public const string ScanCoverageRefused = "map.scan-coverage-refused";
    /// <summary>[info] 一条扫描覆盖行的处理结果（values.chainedPuzzleId、values.component、values.coverage）；outcome=native-exit-unchanged 表示请求与原生退出扫描默认值一致，没有写入或改动通关状态；未带 outcome 的旧记录表示覆盖已写入。</summary>
    public const string ScanCoverageRow = "map.scan-coverage-row";
    /// <summary>[info] 原生场景扫描的定点宿主准备或生成完成；values.id 为扫描作者身份，values.chainedPuzzleId 为同一谜题编号，values.status 为 prepared / generated</summary>
    public const string ScanPlacement = "map.scan-placement";
    /// <summary>[error] 场景扫描定点或路线归属拒绝；values.id、values.level 回指扫描与关卡；文档解析拒绝只带 values.path 与 reason=document；values.reason 为 duplicate-document、native-row-count、position-or-zone、preset、floor、host-count、native-build、generated-count、route-zone、房间定位器拒绝原因或 exception:&lt;类型&gt;；position-or-zone 时 values.detail 写明哪一项不成立（no-course-node：该点 1 米内没有导航节点；other-zone：节点属别的区；other-room：节点属别的房间）及世界坐标，其余为空</summary>
    public const string ScanPlacementRefused = "map.scan-placement-refused";
    /// <summary>[info] 启动完成或走了一步（detail 是启动计时文本）</summary>
    public const string Startup = "map.startup";
    /// <summary>[info] 原生区域任务原件进入作者指定箱（values.id、values.container、values.item、values.chainIndex、values.node）；电梯货物保持原货舱路径，实机拾取与多人恢复仍需核对</summary>
    public const string TaskContainerItem = "map.task-container-item";
    /// <summary>[error] 任务箱分配拒绝且不回落原箱或地面（values.id、values.reason）；检查箱子、同区归属、容量和原生拾取能力</summary>
    public const string TaskContainerRefused = "map.task-container-refused";
    /// <summary>[info] 已被终端移除或隐藏的指令被输入，未发布该指令事实（values.terminal、values.command；每台终端每条指令记一次）。原版输入检查只拦截 OnlyOnceDelete 规则的已移除指令，其余规则由此处拦截</summary>
    public const string TerminalCommandWithdrawn = "map.terminal-command-withdrawn";
    /// <summary>[error] 终端日志读取身份无法解析，未发布读取事实（values.reason、values.contentId；原生身份包编号为零或找不到文件时明确拒绝）。作者日志由统一导出生成非零 Text 身份，同名内容的不同文件不合并身份</summary>
    public const string TerminalLogRefused = "map.terminal-log-refused";
    /// <summary>[info] 读档重开后房主把波次热度放回关卡开始时的值（原版只在关卡清理时重置，读档会带着上一次尝试攒下的热度）；values.authored（是否重写了作者给的开局热度）</summary>
    public const string WaveHeatReset = "map.wave-heat-reset";
    /// <summary>[error] 作者房间连接或内部门无法绑定同一原版弱门；values.address 为导出身份，内部门另带 values.author；values.reason 区分区域或房间缺失、门口缺失或歧义、原生门未生成、类型或 Area/Zone 错配、实例或世界过期，以及破门噪声的归属拒绝；不改选安全门或遍历首项</summary>
    public const string WeakDoorRefused = "map.weak-door-refused";
    /// <summary>[error] 关卡声明了某区域的弱门锁，但生成完后该区域没有任何弱门接收它（values.block；target = 区域地址），这条声明没有生效</summary>
    public const string WeakLockUnmatched = "map.weak-lock-unmatched";
    /// <summary>[info] 起始电梯的终点参照已设到作者落点（values.level、x、y、z、yaw、error）</summary>
    public const string EntryLandingPlaced = "map.entry-landing-placed";
    /// <summary>[error] 作者入口落点没有应用，保留原生落点（values.level、values.reason）；带 values.playerSlot 时是这位玩家自己的开局落点没有应用，他照队伍落点落地（房主放机器人被游戏拒绝时 reason 为 bot-warp-refused，values.warp 是拒绝原因）</summary>
    public const string EntryLandingRefused = "map.entry-landing-refused";
    /// <summary>[error] 原生终点提交后电梯笼不在作者落点（values.error）</summary>
    public const string EntryLandingMisaligned = "map.entry-landing-misaligned";
    /// <summary>[info] 维度传送落到指定区域：在该区第一块区域放好并登记了原生传送事件按名字找的落点对象（values.filter、values.x/y/z）；传送本身和落点仍由原版事件决定</summary>
    public const string ZoneLanding = "map.zone-landing";
    /// <summary>[error] 指定区域的落点对象没有放成，原版传送照它自己的落点落地（values.filter、values.reason：filter-unreadable、zone-missing、area-missing 或 exception:类型）</summary>
    public const string ZoneLandingRefused = "map.zone-landing-refused";
    /// <summary>[info] 事件在坐标上刷怪：在该坐标放好并登记了原生事件按名字找的刷怪点对象（values.filter 含坐标）；刷几只、刷在哪个节点仍由原版事件决定</summary>
    public const string SpawnPoint = "map.spawn-point";
    /// <summary>[error] 事件的刷怪坐标上没有放成刷怪点对象，原版事件不会刷出敌人（values.filter 含坐标、values.reason：no-course-node 表示坐标附近没有可走的地面，或 exception:类型）</summary>
    public const string SpawnPointRefused = "map.spawn-point-refused";
}
