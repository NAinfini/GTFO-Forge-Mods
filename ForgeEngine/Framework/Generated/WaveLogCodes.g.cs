// Generated from catalog/authoring/diagnostic-codes.json by Tools/Forge/build-diagnostic-constants.ts. Do not edit; not tracked in Git (pnpm generate:ephemeral).
#nullable enable
namespace ForgeMap;

partial class WaveLogCodes
{
    /// <summary>[info] 宿主本世界第一次原生登记时记下的参照（节点、出怪方式、出怪距离）；同一宿主里由 Forge 启动的条目（接力或多成员名单）沿用它；values.address、hostKind、hostId、spawnType、areaDistance、node、filter</summary>
    public const string HostReference = "map.wave-host-reference";
    /// <summary>[info] 扫描完成且原版设为完成即停时，停掉该宿主由 Forge 启动的全部波次（含名单子波次与接力）；取消不算清空，接力随之终止；values.reason、hostId（报警编号）、stopped、failed（停掉与停不掉的条数）</summary>
    public const string HostStopped = "map.wave-host-stopped";
    /// <summary>[info] 读档重开后补发了一条后接波次的启动：它的前一条在存档时已经到了开始 / 刷完 / 清空，它自己还没开始；values.address、delaySeconds（还剩几秒才刷）、after（前一条的哪个事实）、afterOrdinal（前一条在清单里的序号）。存档时已开始的条目不会再启动，被拒的重复启动以 map.wave-refused 的 wave-start-already-started 记录</summary>
    public const string RelayResumed = "map.wave-relay-resumed";
    /// <summary>[error] 波次读取、身份登记、启动或生成被拒绝；values.reason、host、position、address、revision、readiness、eventId、scanIndex、member、pending 保留原因、宿主和名单成员，扫描序号缺口不执行</summary>
    public const string Refused = "map.wave-refused";
    /// <summary>[info] 一波中的原生出怪已登记到整波；values.host、position、address、revision、readiness、eventId、scanIndex、member（名单第几种）、pending（还差几个成员），登记不表示敌人已出生</summary>
    public const string Registered = "map.wave-registered";
}
