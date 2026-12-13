// Generated from catalog/authoring/diagnostic-codes.json by Tools/Forge/build-diagnostic-constants.ts. Do not edit; not tracked in Git (pnpm generate:ephemeral).
#nullable enable
namespace ForgeEngine.Trigger;

partial class TriggerLogCodes
{
    /// <summary>[error] 范围定义读取或刷新被拒绝，detail 保留原因</summary>
    public const string AreaFieldRefused = "trigger.area-field-refused";
    /// <summary>[info] 触发功能注册与启动阶段耗时；不代表游戏行为验收</summary>
    public const string Startup = "trigger.startup";
    /// <summary>[trace] 一次 zone_members 求值：读了多少候选、保留多少、是否被范围收窄、逐候选区域读取在本机花了多久（elapsedUs）</summary>
    public const string ZoneMembers = "trigger.zone-members";
}
