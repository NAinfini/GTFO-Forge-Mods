// Generated from catalog/authoring/diagnostic-codes.json by Tools/Forge/build-diagnostic-constants.ts. Do not edit; not tracked in Git (pnpm generate:ephemeral).
#nullable enable
namespace ForgeEngine.Logging;

partial class RuntimeHostLogCodes
{
    /// <summary>[info] 内容条目已被注册的领域消费者明确接受；不表示原生游戏注册或实机验收。values.code、entry、entryHash、path、pathHash、domain、persistentId；作者文本为安全短预览，Hash 为原文 UTF-8 SHA256，每8位hex以连字符分组（空原文为空）</summary>
    public const string ContentLoaded = "content.loaded";
    /// <summary>[error] 内容发现、依赖校验或领域接收拒绝了条目；未注册领域消费者时明确拒绝。values.code、entry、entryHash、other、otherHash、path、pathHash；文本为安全短预览，Hash 为每8位hex以连字符分组的原文SHA256</summary>
    public const string ContentRejected = "content.rejected";
    /// <summary>[info] 内容启动汇总；values.entries、accepted、rejected 为条目数，scanMs、dispatchMs、hostMs、elapsedMs 为本次耗时（hostMs 含条目派发之后的参与方：发布 Rundown 的宿主回调与计划索引）；不表示原生游戏验收</summary>
    public const string ContentStartup = "content.startup";
    /// <summary>[info] 内容代次已提交并确认（I-RELOAD）；values.generation 为新代次号，outcome 为 startup（空代次到第一代）、reload（作者换代）或 redo（数据表重新初始化后用同一份输入重做），participant 在启动时为全部参与方，换代与重做时只列内容变了的参与方（沿用旧租约的不列）；detail 含租约数、代次摘要，换代时还有换代前后的钩子数</summary>
    public const string ContentGenerationCommitted = "content.generation-committed";
    /// <summary>[error] 内容代次没有提交，当前代次原样保留（I-RELOAD）；values.generation 为本要提交的代次号，outcome 为拒绝码（reload-lobby-not-clean、reload-participant-unsupported、reload-commit-failed、content-native-state-unknown 等，optional-hooks-refused 表示 Authoring 启动时某个可选钩组装不上），participant 为拒绝的参与方；detail 为原因</summary>
    public const string ContentGenerationRefused = "content.generation-refused";
    /// <summary>[info] 第一代提交后又收到数据表初始化事件（I-RELOAD）：outcome=intact 表示账本里的行都还在；rows-missing 表示有 Forge 行不在了，随后用同一份输入重做提交（结果见 content.generation-committed 或 content.generation-refused，做不到时 Forge 内容停到重启）；detail 为审计发现的前几条问题</summary>
    public const string ContentTablesReinitialized = "content.tables-reinitialized";
    /// <summary>[info] 工坊的重载请求（I-RELOAD「工坊与游戏的交接」，BepInEx/forge-reload）：outcome 为 committed、refused、failed（已回写 result.json）、leaving（在关卡里收到请求，先经游戏自己的回大厅入口退回大厅，已回写 status=leaving）、left（已回到大厅或菜单，接着换代）、before-start（游戏启动前写的请求，第一代已含其内容，删去不答）、unreadable（读不到请求文件，下次写入再读）、result-unwritten（结果文件写不进）、request-undeleted（请求删不掉，按写入时间只答一次）、running-mark-unavailable（打不开 game.lock，工坊看不出这局游戏开着），或一键重进下落结束时的 rejoin-in-level、rejoin-failed；request 为请求 id；detail 为结果码与原因、关卡坐标或文件错误</summary>
    public const string ContentReloadHandoff = "content.reload-handoff";
    /// <summary>[info] 一个包向 Runtime 声明了一批原生钩子回调类并已按证据逐个准入或拒绝（values.writer 为声明者，declared 为声明的回调类数，targets 为它们指向的不同目标数，refused 为被拒绝的回调类数；被拒绝的原因另由声明者自己的日志记录）</summary>
    public const string NativeHookDeclared = "native-hook.declared";
    /// <summary>[info] 对一个对端的握手结论（values.peer 为 host 或 client、matched、code）；打包资源不一致时随后每个本机资源文件再写一条（values.kind、values.resource 为 SHA-256 名）</summary>
    public const string Handshake = "net.handshake";
    /// <summary>[trace] 一次命令请求被回答或忽略（values.tier、status、code；code 为 handler-exception 时另有 values.exception，即该结果 Detail 的 64 字符安全预览；呈现处理器的 handler-exception Detail 在异常类型与消息之后附最内层异常的前三个栈帧，完整 Detail 在该呈现的结果里）</summary>
    public const string Request = "net.request";
    /// <summary>[info] 本端接入或脱离一个 SNet 会话（values.phase、values.role），附进程向游戏注册协议事件的次数</summary>
    public const string Session = "net.session";
    /// <summary>[trace] 客机收到的一个变量体：已应用或已丢弃（values.phase、reason、body、bytes）</summary>
    public const string Variables = "net.variables";
    /// <summary>[info] 换主机后，新主机接过原主机才有的一张账；values.key 为账名（forge.map.placed-enemies 定点敌人与随机规则敌人，forge.player.damage-rules 玩家减伤，forge.player.attribute-modifiers 玩家属性修改），values.rows 为接过的内容</summary>
    public const string HostLedger = "net.host-ledger";
    /// <summary>[info] 内核进入一个世界纪元（phase moved），或客机进入会话时从房主的编号重新计数（phase restarted）（values.phase、epoch、reason）；客机先建关、跟随房主编号被拒时 phase moved 的 reason 为 level-kept：内核开新世界，关卡与正在进行的生成保留；换主机时 reason 为 host-migration（接上原房主的状态）或 host-migration-own-state（没有原房主的镜像，从本机状态接着跑）</summary>
    public const string WorldEpoch = "net.world-epoch";
    /// <summary>[info] 运行端接收计划集合的汇总；values.level 为关卡键（启动建索引时为 index，未选关为 none），files 为本关读入的文件数，plans 为计划数，waitedMs 为等待后台读取的毫秒数，elapsedMs 为采纳耗时；不表示计划已触发或游戏验收</summary>
    public const string PlanAdopted = "plan.adopted";
    /// <summary>[info] 检查点已保存、已恢复或没有（values.phase、values.reason），附文档大小与摘要；恢复时附恢复后的状态是否读回为保存的那一份</summary>
    public const string Checkpoint = "runtime.checkpoint";
    /// <summary>[trace] 执行门的组成变化（values：open、inLevel、suspended、pendingWorld、pendingStop、wasHost、master、inLevelState、migrating）</summary>
    public const string Gate = "runtime.gate";
}
