// Generated from catalog/authoring/diagnostic-codes.json by Tools/Forge/build-diagnostic-constants.ts. Do not edit; not tracked in Git (pnpm generate:ephemeral).
#nullable enable
namespace ForgeEnemy;

partial class EnemyLogCodes
{
    /// <summary>[error] 一个能力分组（fog-sphere 等）在该生命上没有找到对应的原版载体，跳过写入，每类型每分组一次（values.enemyType、values.file、values.reason = 分组名；detail 是缺失的原生成员名）</summary>
    public const string AbilityFieldMissing = "enemy.ability-field-missing";
    /// <summary>[info] 一个类型的一个能力分组（feeler-layout / feeler-tendril / scout-scream / scream-mortal / birthing / pouncer / fog-sphere / scanner）第一次真正写入作者字段，每类型每分组一次（values.enemyType、values.file、values.reason = 分组名、values.count = 该分组写入的作者字段数，scanner 是已配置的状态数）</summary>
    public const string AbilityFieldsApplied = "enemy.ability-fields-applied";
    /// <summary>[trace] 在一个敌人自己的能力列表里查找了一个能力（entity；values.ability、values.index、values.components、values.layout：列表按顺序的能力种类）；读不出列表时写同一个码，只带 values.exception</summary>
    public const string AbilityIndex = "enemy.ability-index";
    /// <summary>[info] 一次外观装配或材质处理写入了该类型的预制体（values.enemyType、values.file，随后是装配的 renderers、bones、ancestorBones、anchors、hiddenBones、hiddenRigid、materials、attachments、removedComponents、placedMeshes、placedBones，或材质处理的 copies、rebound、properties，写入的属性名列在详情里）</summary>
    public const string AppearanceApplied = "enemy.appearance-applied";
    /// <summary>[error] 外观、材质或造型写入被拒绝或失败（values.enemyType、values.file、values.reason）；每个类型、原因各一次；世界 tick 率未知时写一次 values.reason = pulse-clock-unknown；detail 写缺的是什么。部件造型（forge.enemyAppearance.Looks）写不进时 reason 为 part-look-target-missing、part-look-mesh-unreadable、part-look-mesh-unsupported、part-look-shader-unavailable 或 part-look-unsupported，标记图标为 marker-icon-renderer-missing 或 marker-icon-sprite-missing；默认发光（forge.eec.Model.Glow）写不进时 reason 为 glow-surface-missing（模型没有材质处理器或发光材质组），外观其余部分照常</summary>
    public const string AppearanceFailed = "enemy.appearance-failed";
    /// <summary>[info] 某个敌人的攻击照常出手，但它的一项画面效果没有身体部位可以显示，已略去（values.enemyType、values.reason）；每个类型、原因各一次。reason 为 no-kraken-head 时是克拉肯的射击与炮击：这个身体没有克拉肯的头，出手前没有头部蓄力效果</summary>
    public const string AttackEffectSkipped = "enemy.attack-effect-skipped";
    /// <summary>[error] 某个敌人带着它的身体做不了的攻击，这条攻击不会发生（values.enemyType、values.reason）；每个类型、原因各一次。reason 为 pounce-needs-snatcher 时是扑击放在了扑击者以外的身体上，为 snatcher-only-pounces 时是给扑击者加了别的攻击。编辑器不给出这两种组合，旧作品里可能还有</summary>
    public const string AttackUnusable = "enemy.attack-unusable";
    /// <summary>[error] 骨骼条目指名的骨骼预制体没有（values.enemyType、values.file、values.reason = bone-missing；detail 是骨骼名）</summary>
    public const string BonesFailed = "enemy.bones-failed";
    /// <summary>[trace] 一条生命的同屏上限占用份额被替换后的完整记账（entity；values.enemyType、values.dimension、values.vanilla、values.authored、values.total 为替换后该维度的计数总和、values.allowed 为 EnemyCostManager.AllowedTotalCost）</summary>
    public const string CapCost = "enemy.cap-cost";
    /// <summary>[info] 一个类型的同屏上限占用份额被作者值替换，每类型每个会生成它的对等端各一次（values.enemyType、values.file、values.vanilla 为 EnemyCostManager.GetEnemyCost 分配的份额、values.authored）</summary>
    public const string CapCostApplied = "enemy.cap-cost-applied";
    /// <summary>[error] Runtime 在这个游戏版本上证明不了一个原生目标，该目标支撑的那一个敌人功能被撤回，其余功能照常工作：它的绑定不注册（需要它的计划被拒为 binding-unavailable）、钩子体什么也不做、它负责写入的内容不写入；每个被撤回的功能一条（detail 写功能、绑定、玩家失去什么和 Runtime 的原因）</summary>
    public const string CapabilityUnavailable = "enemy.capability-unavailable";
    /// <summary>[error] 释放失败或已结束的会话时抛了异常，原始失败保留（detail 是有界的清理文本）</summary>
    public const string CleanupFailed = "enemy.cleanup-failed";
    /// <summary>[info] 本会话启动时接受的作者敌人内容数量（values.profileDocuments、values.profileEnemies、values.profileRefusals）；任一非零时写一次</summary>
    public const string ContentLoaded = "enemy.content-loaded";
    /// <summary>[trace] 为一条生命发布了 death_started（entity、eventId、binding；values.life、values.damageKind）</summary>
    public const string DeathStarted = "enemy.death-started";
    /// <summary>[error] 一张每会话诊断表达到 256 条上限，每张表一次（values.table = profile-refusals / profile-types / type-records，values.count = 上限，或没写出的拒绝条数）</summary>
    public const string DiagnosticsTruncated = "enemy.diagnostics-truncated";
    /// <summary>[error] 原生回调异常，停用到重启（values：exception、cleanupErrors；detail 是有界的异常文本）</summary>
    public const string Disabled = "enemy.disabled";
    /// <summary>[error] 敌人模组在一处有意兜住异常的位置（原版调用读取失败、写入失败、清理失败）捕获了异常并按该处的既有结果继续；values.site 为位置（方法@文件:行）、values.exception 为异常类型、values.count 为该位置该类型累计次数，detail 为异常类型与消息；同一位置同一类型只在第 1、10、100……次写入</summary>
    public const string ExceptionContained = "enemy.exception-contained";
    /// <summary>[error] 接受的块字段这版没有写入器，或条目什么也没设而被跳过（reason 为 writes-nothing；values.enemyType、values.file、values.reason、values.field）</summary>
    public const string FieldUnapplied = "enemy.field-unapplied";
    /// <summary>[error] 敌人该放的一团雾球在本机没有出现（values.enemy 为敌人的原版编号、values.reason）。reason 为 enemy-absent（等了 10 秒本机仍没有这只敌人）、fog-ability-absent（等了 10 秒敌人身上仍没有雾球能力）、fog-lights-full（游戏的雾光源名额 32 个已满）、host-changed（还在等敌人就绪时换了房主）或 native-failed（原版放雾抛异常，异常另记）；每次没放出写一条</summary>
    public const string FogSphereMissing = "enemy.fog-sphere-missing";
    /// <summary>[info] 敌人的一团雾球在本机出现了（values.enemy 为敌人的原版编号；values.side 为 host：房主放出并通知了客机，为 client：客机放出）；每团写一条，两台机器的条数应当相同</summary>
    public const string FogSphereShown = "enemy.fog-sphere-shown";
    /// <summary>[info] 包把原生声明交给了 Runtime（values.classes = 声明的回调类数，values.pending = 暂缓、没有任何东西安装的类数，values.withdrawnFeatures = Runtime 证明不了而被撤回的功能数）；钩子只由 Runtime 安装，包自己不装补丁</summary>
    public const string HooksInstalled = "enemy.hooks-installed";
    /// <summary>[error] 配置的肢体解析或写入失败（values.enemyType、values.file、values.reason；detail 写是哪些部位）</summary>
    public const string LimbsFailed = "enemy.limbs-failed";
    /// <summary>[error] 标记派发的取消句柄未能注册，其标记无法被取消（values.exception）</summary>
    public const string MarkHandleFailed = "enemy.mark-handle-failed";
    /// <summary>[info] 一个类型的生命在冬眠期间也可能被标记（values.enemyType、values.file）</summary>
    public const string MarkerOnHibernate = "enemy.marker-on-hibernate";
    /// <summary>[info] 一个标签标记完成造型，每类型一次（values.enemyType、values.file、values.shown、values.textScale、values.distanceScale（未配置为 -1）、values.blinkIn、values.blink、values.color（是否替换了标记颜色）、values.spriteScale（未配置为 -1））</summary>
    public const string MarkerStyled = "enemy.marker-styled";
    /// <summary>[info] 模型装配已放到一个敌人实例上；values.enemyType、assembly、parts 为敌人类型、装配与零件数量；随骨骼变形的装配另有 deformRenderers、deformBones（改绑到这只敌人骨骼上的渲染器与骨骼槽数）与 deformPositionError、deformBasisError（部件骨骼与目标骨骼绑定姿态的最大位置差（米）与旋转缩放元素差），刚性装配这四项为 0；hitLimb、hitShape 为这件挂件的受击部件编号（没有受击部件为 -1）与碰撞形状（box、sphere、capsule，看不见的挂件为 none）；不代表实机外观或多人验收。</summary>
    public const string ModelApplied = "enemy.model-applied";
    /// <summary>[error] 敌人模型装配被拒绝；values.enemyType、assembly、reason 为敌人类型、装配与拒绝原因；原因是探测到的资源、刚性宿主、子节点、碰撞体或肢体解析不到</summary>
    public const string ModelRefused = "enemy.model-refused";
    /// <summary>[error] 敌人模型装配已放上、照常显示和受击，但它的裂纹层或碎裂特效做不出来，这一项不显示；values.enemyType、assembly、reason 为敌人类型、装配与原因（model-crack-mesh-missing、model-crack-uv-missing、model-crack-shader-missing、model-hit-destruction-effect-missing、model-hit-destruction-effect-create）；每个敌人类型、装配与原因只记一次</summary>
    public const string ModelPresentationSkipped = "enemy.model-presentation-skipped";
    /// <summary>[error] 这只敌人的原版部位全被隐藏或替换，而挂件的受击部件一个也没放上，于是把隐藏部位的原版碰撞重新打开，避免打不死；values.hiddenColliders、hitAssemblies 为重新打开的碰撞数与带受击的挂件数。</summary>
    public const string HitFallback = "enemy.hit-fallback";
    /// <summary>[error] 启动中的一步抛了异常，包没有留下任何注册（detail 写异常类型与信息）</summary>
    public const string NativeRefused = "enemy.native-refused";
    /// <summary>[info] 一个类型的档案在本会话首次出生时写入（values.enemyType、values.file、values.limbs、values.wake（这条命带唤醒规则）、values.appearance、values.fields、values.look）；每类型每个会生成它的对等端各一次</summary>
    public const string ProfileApplied = "enemy.profile-applied";
    /// <summary>[error] 加载期一份敌人档案文档被拒绝（values.code、values.source；detail 是读取器的原话）；每会话至多 256 条，超出写一次 enemy.diagnostics-truncated</summary>
    public const string ProfileRefused = "enemy.profile-refused";
    /// <summary>[error] 出生时写档案抛异常，该生命保留预制体原值（values.enemyType、values.file、values.exception）；每个敌人类型一次</summary>
    public const string ProfileUnapplied = "enemy.profile-unapplied";
    /// <summary>[info] 一次传播式唤醒使用了该类型的作者颜色（values.enemyType、values.file）</summary>
    public const string PropagateWakeupColor = "enemy.propagate-wakeup-color";
    /// <summary>[info] 一只敌人换上了替代动作，或死亡窗口到点截断（values.enemyType、values.slot、values.seconds 动作长度、values.window 剩余死亡窗口、values.cut 是否截断）</summary>
    public const string ActionShown = "enemy.action-shown";
    /// <summary>[info] 动作替代看到了什么（values.event：hook-live 钩子第一次收到任何动画机的切换，bound 这条命绑好了动作，values.row 列出有动作的行，crossfade 游戏切了这只敌人的状态，death 死亡反应，pose 开播 0.3 秒后读回轨道；values.hash 状态哈希，values.row 算作哪一行，values.state 敌人状态，values.elapsed 轨道已播秒数，0 是没在播）</summary>
    public const string ActionState = "enemy.action-state";
    /// <summary>[error] 作者选的动作放不了，这一行保留原版动作（values.enemyType、values.file、values.reason、values.action、values.slot）；每个敌人类型一次。reason：no-humanoid-body、skeleton 是这具身体不能放动作；no-source-enemy 是所选敌人没有预制体动画机；no-such-clip 是游戏里没有加载这个名字的片段（该动画组本次没加载）；not-human 是加载了同名片段但不是人形动作；not-loaded、invalid-clip 是随包动作资源缺失或读不出</summary>
    public const string ActionUnplayable = "enemy.action-unplayable";
    /// <summary>[info] 游戏发了一个被替代的声音事件（values.sound 作者选的声音，values.reason 没放出来的原因，放出来时没有）</summary>
    public const string SoundPlayed = "enemy.sound-played";
    /// <summary>[error] 作者选的声音替不了这个原版事件，事件保留原版声音（values.enemyType、values.file、values.reason、values.sound、values.event）；每个敌人类型一次</summary>
    public const string SoundRefused = "enemy.sound-refused";
    /// <summary>[info] 启动完成或走了一步（detail 是启动计时文本）</summary>
    public const string Startup = "enemy.startup";
    /// <summary>[info] 仅选中生命的静止状态已切换；entity、values.reason 为 enabled / disabled；生命结束后自动失效</summary>
    public const string StationaryChanged = "enemy.stationary-changed";
    /// <summary>[info] 当前敌人生命的静止设置已读取；entity、values.reason 为 enabled / disabled</summary>
    public const string StationaryRead = "enemy.stationary-read";
    /// <summary>[error] 静止设置被拒绝或原生提交未证实；entity、values.reason；旧生命不重绑</summary>
    public const string StationaryRefused = "enemy.stationary-refused";
    /// <summary>[error] 敌人动作整体被拒绝或未证实（睡眠、唤醒、击杀等）；detail 写动作、状态、总原因码以及各行原因码的计数</summary>
    public const string ActionRefused = "enemy.action-refused";
    /// <summary>[info] 仅选中生命的「能否醒来」锁已切换；entity、values.reason 为 enabled / disabled；生命结束或世界结束后自动释放</summary>
    public const string WakeLockChanged = "enemy.wake-lock-changed";
    /// <summary>[info] 当前敌人生命的「能否醒来」锁已读取；entity、values.reason 为 enabled / disabled</summary>
    public const string WakeLockRead = "enemy.wake-lock-read";
    /// <summary>[error] 「能否醒来」设置被拒绝或原生提交未证实；entity、values.reason；旧生命不重绑</summary>
    public const string WakeLockRefused = "enemy.wake-lock-refused";
    /// <summary>[error] 每 tick 的标记与体积扫描抛异常，生命周期观察者仍保留（values.exception）</summary>
    public const string TickPumpFailed = "enemy.tick-pump-failed";
    /// <summary>[trace] 睡着的敌人受伤后按作者规则没有醒：跳过了 SetDetectedAgent 或拒绝了受击反应（entity = gtfo.enemy:&lt;GlobalID&gt;；values.enemyType、values.rule，damage-hitreact 另带 values.hitreact）</summary>
    public const string WakeKept = "enemy.wake-kept";
    /// <summary>[info] 一条唤醒规则第一次真正改变了游戏的答案，每类型每条规则一次（values.enemyType、values.file、values.rule = sneak / gunfire / damage-detection / damage-hitreact；sneak 与 gunfire 另带 values.noise、values.distance、values.vanilla 为游戏自己的侦测值、values.authored 为保留的值；damage-hitreact 另带 values.hitreact，即这一击要求的反应）</summary>
    public const string WakeRuleApplied = "enemy.wake-rule-applied";
    /// <summary>[error] 波次身份未登记、身份不一致或原生 EventID 无效，拒绝发布波次事实；values.reason、eventId 与 Map 的 native-wave 事件沿用同一身份链</summary>
    public const string WaveUntracked = "enemy.wave-untracked";
    /// <summary>[info] 击杀敌人动作（ForgeCore Combat.Kill）的这一次结算没有套用敌人身上的伤害规则：规则本会改写伤害量，击杀照常落下（values.incoming 原伤害量、values.ruled 规则本会给的量）</summary>
    public const string DamageRuleSkippedForKill = "enemy.damage-rule-skipped-for-kill";
    /// <summary>[info] 一次伤害窗口发现敌人的血量不是上一个完成的窗口留下的值：中间的变化没有经过任何被观察的原生入口（直接写入、治疗、别的补丁或游戏自己施加的持续伤害），不作为事实发布；每条敌人生命一次，累计数在 EnemyModule.HealthBypassesObserved（values.expected、values.actual）</summary>
    public const string HealthBypassObserved = "enemy.health-bypass-observed";
}
