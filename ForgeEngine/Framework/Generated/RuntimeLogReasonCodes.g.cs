// Generated from catalog/authoring/diagnostic-codes.json by Tools/Forge/build-diagnostic-constants.ts. Do not edit; not tracked in Git (pnpm generate:ephemeral).
#nullable enable
namespace ForgeEngine.Framework;

partial class RuntimeLogReasonCodes
{
    /// <summary>成本所有者在提交时抛了异常；命令和受影响的行记为 failed/unknown，consumed 只含提交已正常返回的项</summary>
    public const string CostCommitFailed = "cost-commit-failed";
    /// <summary>归还一步的成本时资源所有者抛了异常；其余持有仍照常释放（RuntimeKernel.LastCostFault）</summary>
    public const string CostReleaseFailed = "cost-release-failed";
    /// <summary>处理方法返回了不合法的结果；按 failed/unknown 记在这个码下，这是结果规则里没有别的码能表达的组合</summary>
    public const string InvalidHandlerResult = "invalid-handler-result";
    public const string LifecycleObserverFailed = "lifecycle-observer-failed";
}
