// Generated from catalog/authoring/diagnostic-codes.json by Tools/Forge/build-diagnostic-constants.ts. Do not edit; not tracked in Git (pnpm generate:ephemeral).
#nullable enable
namespace ForgeMap.Native;

partial class ObjectivePresentationLog
{
    /// <summary>[info] 原生任务文字显示的等待、跳过与读回诊断；values.level、entries、reason、site、world、phase：pending 保留刷新，skipped 表示该面板从未收到原生主 getter、只跳过主任务覆盖且不阻塞其他写入，installed 表示被跳过的面板之后收到原生主任务、作者主任务文字在同一次原生写入里替换上去（reason=objective-main-baseline-arrived，每世界每面板一次），ending 不保留重试；等待及跳过按每世界 reason@site 去重；first/persist 为主任务标题组件的读回差异，textRole=main-header、rowLength 为标题长度、bodyLength 为独立子任务正文长度</summary>
    public const string PendingCode = "map.objective-text-pending";
    /// <summary>[info] 本端原生面板写入已返回；values.level、entries、panels；不等于截图、多人或恢复验收</summary>
    public const string PresentedCode = "map.objective-text-presented";
    /// <summary>[info] 任务显示状态已保存或快照替换；values.phase、level、entries；不证明本端面板呈现或任务推进</summary>
    public const string Recorded = "map.objective-text-recorded";
    /// <summary>[error] 任务显示投影失败或条目归属冲突；values.level、reason；不覆盖原版自动条目</summary>
    public const string RefusedCode = "map.objective-text-refused";
}
