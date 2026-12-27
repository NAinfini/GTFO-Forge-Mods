import {t as authoringText} from '../../shared/i18n/i18n.ts';

import {nativeObjects} from './map-native-values.ts';
import type {MapZone, NativeBlock} from './map-types.ts';
import {isFiniteNumber} from '../json.ts';

/**
 * 随机卵荚活在原版 `StaticSpawnDataBlock` 里：id 6 `Respawner_Sack` 的 `SpawnConstraints` 是
 * `AlwaysAndOnlySpawnInRespawnerZones`，所以请求只在开了重生的 Zone 落地。`StaticSpawn` 是原版
 * 只读数据、不在网站的导出块类型里，`StaticSpawnDataContainers[].StaticSpawnDataId` 因此保留原版
 * id、不被重编号（`native-schema.ts` 的 `nativeReferenceTarget` 对它返回 null）。
 *
 * 这里只做 Zone 上的纯数据读写：请求行落在 `zone.nativeFields.StaticSpawnDataContainers`，随
 * `LevelLayout` 块一起导出，ForgeMap 不参与随机卵荚。
 */
const respawnSackStaticSpawnId = 6;

/** 这个 Zone 请求随机卵荚的行。 */
function respawnSackRows(zone: MapZone): NativeBlock[] {
    return nativeObjects(zone.nativeFields.StaticSpawnDataContainers).filter(row => row.StaticSpawnDataId === respawnSackStaticSpawnId);
}
/** 请求数量。按 id 合并后正常只有一行；手写或导入的数据可能有重复行，这里如实相加。 */
export function respawnSackCount(zone: MapZone): number {
    return respawnSackRows(zone).reduce((sum, row) => sum + (isFiniteNumber(row.Count) ? row.Count : 0), 0);
}
/** 作者级错误：Zone 没开 `EnemyRespawning` 却写了 id 6 行。原版生成器会按块自己的约束丢掉这些请求，
 *  所以这里必须报出来，而不是让作者以为卵荚被静默忽略。返回 null 表示这一条成立。 */
export function respawnSackProblem(zone: MapZone): string | null {
    if (!respawnSackRows(zone).length || zone.nativeFields.EnemyRespawning === true) return null;
    return authoringText('authoringMessages.mapRespawnSacks.zone_requests_random_respawn_sacks_91847d', {value1: zone.id});
}
