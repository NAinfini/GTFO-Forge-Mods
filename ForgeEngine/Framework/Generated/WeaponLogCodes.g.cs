// Generated from catalog/authoring/diagnostic-codes.json by Tools/Forge/build-diagnostic-constants.ts. Do not edit; not tracked in Git (pnpm generate:ephemeral).
#nullable enable
namespace ForgeWeapon;

partial class WeaponLogCodes
{
    /// <summary>[error] 一个原生目标无法确认，该目标支撑的武器功能被撤回；values.reason 写功能与拒绝原因，其余功能继续工作。</summary>
    public const string CapabilityUnavailable = "weapon.capability-unavailable";
    /// <summary>[info] 本会话启动时接受的作者内容数量（values：fieldObjects、gearPartBlocks、flashlightBlocks、fireNoiseBlocks、loadoutPolicies）；任一非零时写一次</summary>
    public const string ContentLoaded = "weapon.content-loaded";
    /// <summary>[info] 已部署的世界实例生命开始或结束（values.phase）</summary>
    public const string DeployableLife = "weapon.deployable-life";
    /// <summary>[info] 装备生命开始、换位置或结束（values.phase）</summary>
    public const string EquipmentLife = "weapon.equipment-life";
    /// <summary>[error] 本包身份检查在交给 Runtime 前拒绝了一条事实；values.reason 为检查码，binding 为该行</summary>
    public const string FactRejected = "weapon.fact-rejected";
    /// <summary>[trace] 原生射击、命中或空弹匣出于正常原因没有产生事实（values.reason：没有打开的射击、没有所属者、未跟踪的装备生命、重复的近战命中），或发布的事实被答复为 kernel-ignored/…（没有计划认领）；弹药、近战命中和空枪路径按每个原因在第 1、10、100……次写入（values.count），原生方法体到达时写 hook-reached</summary>
    public const string FactSkipped = "weapon.fact-skipped";
    /// <summary>[error] 原生事件读不出主体、行为者、目标、种类或数值，没有发布事实；values.reason 指明哪一项</summary>
    public const string FactUnpublished = "weapon.fact-unpublished";
    /// <summary>[info] 作者块字段写进了一个实例（values.target 为组件、values.item 为物品块、values.source 为文档）</summary>
    public const string FieldApplied = "weapon.field-applied";
    /// <summary>[error] 作者块字段没有写入：实例没有可写组件、颜色不是 #RRGGBB[AA]、整数成员给了小数（values.reason = unavailable / type / range，values.field）；每个事实一次</summary>
    public const string FieldRejected = "weapon.field-rejected";
    /// <summary>[trace] 一枪按这把枪自己的噪声半径在射手一侧提交了一次噪声，代替原版 Shoot 标志（values：block、weapon 武器可读名、radiusMin、radiusMax）</summary>
    public const string FireNoise = "weapon.fire-noise";
    /// <summary>[info] 装备的手电部件指向作者设置行（values：block、weapon 武器可读名、settings、previous）</summary>
    public const string FlashlightApplied = "weapon.flashlight-applied";
    /// <summary>[info] 装备的作者部件姿态应用记录；values.block、weapon（武器可读名）、parts。有附加件时 extras=已放置数/请求总数，pending 单列仍在等待的件数，不把排队算作放置成功；异步成功逐件写 name、phase=callback、parts=0、extras=1/1、pending=0，终态失败不写该成功记录。block、name 若需安全预览或遮蔽，以可选 textAdjusted 逗号分隔标明，规则同分片拒绝。初次姿态记录不证明全部附加件成功，也不表示实机验收。</summary>
    public const string GearPartApplied = "weapon.gear-part-applied";
    /// <summary>[error] 引用的附加部件明确放置失败；values.block、name、component、partId 回指部件，phase=request / callback 区分同步请求与异步终态，reason 固定为 unregistered-dependency-key 或 placement-unavailable，详细原因在 message。合法文本保留原文；需安全预览或遮蔽的 block、name、message 以可选 textAdjusted 逗号分隔标明，规则同分片拒绝，不把预览当完整身份。读取或复制失败、缺失模型等终态不写放置成功；无 manifest 但依赖计数 key 存在时另写 weapon.gear-part-shard-refused 的专用分片与计数诊断，不以通用原因替代。</summary>
    public const string GearPartExtraRefused = "weapon.gear-part-extra-refused";
    /// <summary>[info] 附加部件的资源分片回执：等待证明、已确认取得，或已调用一次原版卸载。values.owner、receipt、generation、shard、state、reason、unloadAttempted 说明这张回执，before / after / releaseBefore 是实际计数（各带 …Known 标明是否读到，读不到不写数字）；卸载调用返回不表示场景已卸载。</summary>
    public const string GearPartShardPin = "weapon.gear-part-shard-pin";
    /// <summary>[error] 附加部件的资源分片回执缺少取得证据或释放结果未知：字段同 weapon.gear-part-shard-pin，reason 写明原因；未证明取得时不卸载，已尝试但结果未知的卸载不重试。</summary>
    public const string GearPartShardPinUnproven = "weapon.gear-part-shard-pin-unproven";
    /// <summary>[error] 部件引用的分片没有已登记 manifest，但原生依赖计数 key 仍存在；因缺少安全重载证据而保守拒绝，不删除 key、不改计数、不重载。values.shard、key 指向分片与同名计数键，count 保留当前完整整数读数（含零或负数），name、component、partId、model 回指部件，phase=request / callback、reason=unregistered-dependency-key、outcome=rejected。合法且不超过256字符的文本保留原文；超长、控制字符或账号形数字沿既有 Quote 做64字符安全预览或遮蔽，并以可选 textAdjusted 逗号分隔标明变动字段（shard、key、name、model），不可把预览当作完整身份；整数不调整。仅表示本次部件请求失败，不表示资源释放成功或实机验收。</summary>
    public const string GearPartShardRefused = "weapon.gear-part-shard-refused";
    /// <summary>[trace] 命中记录表已满，淘汰最旧记录以接收新记录；entity 为被淘汰记录的目标，values.capacity 为容量、evicted 为本世界累计淘汰数；后续读取该记录以 hit-context-unknown 拒绝。</summary>
    public const string HitContextEvicted = "weapon.hit-context-evicted";
    /// <summary>[info] 一发射击计入的一次命中，命中物既不是敌人也不是玩家：Forge 地图物体或世界几何（values.shot 射击序号、collider 碰撞体名、layer 层号、root 根物体名、target 解析到的地图物体或 world、x/y/z 命中点）；每个世界有上限，长时间战斗不会刷屏</summary>
    public const string HitObserved = "weapon.hit-observed";
    /// <summary>[info] 本包的一张按世界的表被清掉（values.table、values.count、values.reason）</summary>
    public const string LivesCleared = "weapon.lives-cleared";
    /// <summary>[error] 作者换代（I-RELOAD）删掉了大厅里某人装备栏正装着的装备，这一栏回落到该栏原版装备池里的第一件；values.slot、withdrawn（被删的装备记录）、fallback（换上的装备记录，没有可换的为空）、player（local 或 bot）、status（换装读回：Ready 以外是没换成的原因）；每次换代每人每栏一次</summary>
    public const string LoadoutGearWithdrawn = "weapon.loadout-gear-withdrawn";
    /// <summary>[info] 作者换代（I-RELOAD）后，大厅里某人装备栏正装着的 Forge 装备按新代次的装备目录项重装；values.slot、record（装备记录）、player（local 或 bot）、status（换装读回：Ready 为已交给原版装备入口，其他为没换成的原因，此时记 error）；每次换代每人每栏一次</summary>
    public const string LoadoutGearReequipped = "weapon.loadout-gear-reequipped";
    /// <summary>[error] 装备池策略无法投射到游戏的池上；message 写异常类型</summary>
    public const string LoadoutPolicyFailed = "weapon.loadout-policy-failed";
    /// <summary>[info] 一个槽位被策略收窄；每个槽位与结果一次，message 写提供数与保留数</summary>
    public const string LoadoutSlot = "weapon.loadout-slot";
    /// <summary>[info] 模型装配已放到一个武器宿主上；values.block、weapon、assembly、parts 为装备块、武器可读名、装配与零件数量；assembly 带 :view 后缀的行是整枪或弹匣模型的视图变化，state 写 layer（12 为第一人称层）与 inHand（第一人称手持是否已看到该枪）；带 :hidden 后缀的行是被顶替的原版部件已关掉的渲染器数量（state）；不代表实机外观或多人验收。</summary>
    public const string ModelApplied = "weapon.model-applied";
    /// <summary>[error] 武器模型装配被拒绝；values.owner、level、block、weapon、assembly、reason 回指装配所有者、关卡、装备块、武器可读名、装配与拒绝原因；原因是探测到的资源、刚性宿主或指定的子节点解析不到</summary>
    public const string ModelRefused = "weapon.model-refused";
    /// <summary>[error] gear-block 挂载引用不是块 id 的十进制文本，永远不会匹配；每个不同文本报一次</summary>
    public const string MountReferenceInvalid = "weapon.mount-reference-invalid";
    /// <summary>[info] 退役设备的 object 作用域变量已释放（values.count）</summary>
    public const string ObjectScopeReleased = "weapon.object-scope-released";
    /// <summary>[error] 装备观察被身份会话按合同拒绝，该物品句柄退役；values.reason 为会话码</summary>
    public const string ObservationRejected = "weapon.observation-rejected";
    /// <summary>[info] 具名覆盖行写入了一个武器实例（values.fields）；entity 为该装备</summary>
    public const string OverrideApplied = "weapon.override-applied";
    /// <summary>[info] 具名覆盖行把一个武器实例放回原值；entity 为该装备</summary>
    public const string OverrideRestored = "weapon.override-restored";
    /// <summary>[info] 背包没有来自所属领域的玩家引用，其物品不登记；每个背包只报一次</summary>
    public const string OwnerUnresolved = "weapon.owner-unresolved";
    /// <summary>[error] 房主交给持有者执行的步骤带装备编号，但对照行发不出或对不上：房主手里没有这条装备记录(owner-mapping-not-held)、持有者那一格是空的(owner-mapping-slot-empty)、那一格是另一件东西(owner-mapping-item-mismatch)。这一步随后按编号失效拒绝；每个装备编号只报一次</summary>
    public const string OwnerMappingSkipped = "weapon.owner-mapping-skipped";
    /// <summary>[error] 部署物匹配到该玩家多个有效装备槽位，无法唯一归属，明确拒绝关联</summary>
    public const string PlacementAmbiguous = "weapon.placement-ambiguous";
    /// <summary>[info] 世界实例到达时，所属玩家没有与之对应的已记录生命</summary>
    public const string PlacementUnmatched = "weapon.placement-unmatched";
    /// <summary>[info] 整份属性档案写入了一个武器实例（values.fields）；entity 为该装备</summary>
    public const string ProfileApplied = "weapon.profile-applied";
    /// <summary>[info] 整份属性档案从一个武器实例放回（values.reason）；entity 为该装备</summary>
    public const string ProfileRestored = "weapon.profile-restored";
    /// <summary>[error] 武器投射物的原生生成、步进、扫掠或钩子失败；values.phase 指明哪一步</summary>
    public const string ProjectileFailed = "weapon.projectile-failed";
    /// <summary>[trace] 一发武器投射物的飞行：发射、丢失追踪、忽略目标未解析、结束</summary>
    public const string ProjectileFlight = "weapon.projectile-flight";
    /// <summary>[error] 本包持有的东西没能还回去；values.what 指明是什么</summary>
    public const string ReleaseFailed = "weapon.release-failed";
    /// <summary>[info] 射击规则已应用、已结束、无法瞄准、没能穿过墙或房主不认穿墙命中（values.phase；后两种带 reason 和挡路的门 blocked）</summary>
    public const string ShotRule = "weapon.shot-rule";
    /// <summary>[error] 射击规则的到达队列达到预算或钩子失败；values.phase 指明哪一种</summary>
    public const string ShotRuleFailed = "weapon.shot-rule-failed";
    /// <summary>[info] 一条射击规则让一发子弹穿过了墙（每次生效记一次）</summary>
    public const string ShotRulePierced = "weapon.shot-rule-pierced";
    /// <summary>[info] 一把作者开了热成像镜的枪在本机第一人称掏出时，瞄具镜片换成了热成像画面（values：block、weapon 武器可读名、sight 瞄具模型、lenses 复制的镜片数，0 表示瞄具自带热成像只换色带、high、low）；同码警告写明为什么没换成</summary>
    public const string ThermalSight = "weapon.thermal-sight";
    /// <summary>[error] 读取一次原生使用拒绝时发生异常，没有推断或发布失败事实；detail 为异常类型</summary>
    public const string UseObservationFailed = "weapon.use-observation-failed";
}
