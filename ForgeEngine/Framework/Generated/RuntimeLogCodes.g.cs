// Generated from catalog/authoring/diagnostic-codes.json by Tools/Forge/build-diagnostic-constants.ts. Do not edit; not tracked in Git (pnpm generate:ephemeral).
#nullable enable
namespace ForgeEngine.Framework;

partial class RuntimeLogCodes
{
    public const string BindingRegistered = "binding.registered";
    public const string BudgetExceeded = "budget.exceeded";
    public const string DispatchFinished = "dispatch.finished";
    public const string DispatchStarted = "dispatch.started";
    public const string EntryFinished = "entry.finished";
    public const string EntryStarted = "entry.started";
    public const string EntryStopped = "entry.stopped";
    public const string EventCancelled = "event.cancelled";
    public const string EventDeferred = "event.deferred";
    public const string EventRejected = "event.rejected";
    /// <summary>[trace] 一个入口自己的触发选项拒绝了到达的事件。事件本身已被接受，仍可运行其他入口，所以不记成 event.rejected；冷却或计数门拒绝是卡片按设计工作，不是错误</summary>
    public const string GateRefused = "gate.refused";
    public const string LogDropped = "log.dropped";
    public const string LogLevel = "log.level";
    /// <summary>[info] 唯一带关卡布局的记录，布局在记录自己的 layout 对象里；由内核代观察到已生成关卡的创作层写入</summary>
    public const string MapLayoutGenerated = "map.layout-generated";
    public const string ObserverFailed = "observer.failed";
    public const string PlanLoaded = "plan.loaded";
    public const string PlanRejected = "plan.rejected";
    public const string RegistrationRejected = "registration.rejected";
    public const string RuntimeSuspended = "runtime.suspended";
    /// <summary>[info] 主机自己的 tick 率：一个 tick 是主机的一次 FixedUpdate，所以率是 1/Time.fixedDeltaTime；主机绑定读 Unity 后把两个数交给内核，世界纪元建立时写一条</summary>
    public const string RuntimeTickRate = "runtime.tick_rate";
    /// <summary>[error] 主机实测的 tick 率（1/Time.fixedDeltaTime）与唯一来源 catalog/forge-release/tick-rate.json 不一致；世界纪元建立时与 runtime.tick_rate 同时判定，不一致写一条</summary>
    public const string RuntimeTickRateMismatch = "runtime.tick-rate-mismatch";
    /// <summary>[error] 呈现处理器异常，按 plan、step 与最内层异常首帧聚合；首条保留 Detail，values.plan、step、exceptionType、throwSite、totalCount；重复只按共享 5 秒窗口汇总 repeatCount、totalCount、windowMs，世界或会话结束时刷新，最多 256 个键。</summary>
    internal const string PresentationHandlerException = "presentation.handler-exception";
    public const string StepFinished = "step.finished";
    public const string StepStarted = "step.started";
    public const string TriggerFired = "trigger.fired";
    public const string WorldBegan = "world.began";
}
