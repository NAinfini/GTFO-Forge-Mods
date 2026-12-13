// Generated from catalog/authoring/diagnostic-codes.json by Tools/Forge/build-diagnostic-constants.ts. Do not edit; not tracked in Git (pnpm generate:ephemeral).
#nullable enable
namespace ForgeEngine.Presentation.Native;

partial class PresentationLogCodes
{
    /// <summary>[error] 共享表现提供者（forge.module.presentation）在一处有意兜住异常的位置（特效池或点光池抛出、归还失败、帧推进失败）捕获了异常并按该处的既有结果继续；values.site 为位置名、values.exception 为异常类型、values.count 为该位置该类型累计次数；同一位置同一类型只在第 1、10、100……次写入</summary>
    public const string ExceptionContained = "presentation.exception-contained";
    /// <summary>[error] 共享表现提供者的原生部分报出的拒绝句子（特效播放抛出、Forge 特效预制体不可用），句子写在 detail；句子以码开头时（presentation. 开头）保留为 values.source</summary>
    public const string NativeReport = "presentation.native-report";
}
