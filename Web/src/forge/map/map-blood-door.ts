import {t as authoringText} from '../../shared/i18n/i18n.ts';
import {t} from '../../shared/i18n/i18n.ts';
/** 血门（合同 §4.2.10）：只编辑门后刷什么。血门直接调用 `Mastermind.SpawnGroup`，不经过刷波入口，
 *  也不参与出怪位置选择。字段以 `catalog/native/native-schema.json` 的 `ExpeditionZoneData.ActiveEnemyWave`
 *  （类 `ActiveEnemyWaveData`）为准：`HasActiveEnemyWave`、`EnemyGroupInfrontOfDoor`、`EnemyGroupInArea`、
 *  `EnemyGroupsInArea`。
 *
 *  `Mastermind.SpawnGroup` 一次只收一个 `EnemyGroupDataBlock`（`evidence/encounter-wave-hooks.json` 的
 *  签名与 `security-door.calls-spawn-group`），所以「区域内几组敌人」只能来自同一个组引用重复起波：
 *  `EnemyGroupsInArea` 是 `EnemyGroupInArea` 那一组的次数（原版数据里组引用只有一个）。 */
import {nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import type {NativeGameData, NativeGameDocument} from './map-native-types.ts';
import type {NativeBlock} from './map-types.ts';
import {blockFor} from './map-native-lookup.ts';

/** 门后那一组与它的次数；没有门后组时是 `null`。 */
export interface BloodDoorArea {
    group: number;
    count: number;
}
/** 血门当前状态：是否启用、门前敌人组、门后敌人组与次数。 */
export interface BloodDoorState {
    enabled: boolean;
    front: number | null;
    area: BloodDoorArea | null;
}

/** 读写对象是区域的原生字段记录：工程区域的 `nativeFields`，或原生视图里那一行区域。 */
export function bloodDoorOf(zone: NativeBlock): BloodDoorState {
    const wave = nativeObject(zone.ActiveEnemyWave);
    const front = nativeNumber(wave?.EnemyGroupInfrontOfDoor) ?? 0,
        group = nativeNumber(wave?.EnemyGroupInArea) ?? 0,
        count = nativeNumber(wave?.EnemyGroupsInArea) ?? 0;
    return {enabled: wave?.HasActiveEnemyWave === true, front: front > 0 ? front : null, area: group > 0 && count > 0 ? {group, count} : null};
}

/** 写血门：开关、门前组、门后组与次数。关掉血门时全部清零，不留一个指向旧组的开关。 */
export function setBloodDoor(zone: NativeBlock, value: {enabled: boolean; front?: number | null; area?: BloodDoorArea | null}): void {
    const front = value.front ?? 0,
        area = value.area ?? null;
    if (!Number.isSafeInteger(front) || front < 0)
        throw Error(authoringText('authoringMessages.mapBloodDoor.the_enemy_group_in_front_fa3d13', {value1: String(front)}));
    if (area !== null) {
        if (!Number.isSafeInteger(area.group) || area.group <= 0)
            throw Error(t('authoringMessages.mapBloodDoor.blood_door_area_enemy_group_baa1cf', {value1: String(area.group)}));
        if (!Number.isInteger(area.count) || area.count < 1)
            throw Error(t('authoringMessages.mapBloodDoor.blood_door_area_group_count_bef89e', {value1: String(area.count)}));
    }
    zone.ActiveEnemyWave = {
        HasActiveEnemyWave: value.enabled,
        EnemyGroupInfrontOfDoor: value.enabled ? front : 0,
        EnemyGroupInArea: value.enabled && area ? area.group : 0,
        EnemyGroupsInArea: value.enabled && area ? area.count : 0
    };
}

interface EnemyGroupChoice {
    id: number;
    name: string;
    type: number;
    difficulty: number;
    maxScore: number | undefined;
    compositionKnown: boolean;
    enemies: {enemyId: number; name: string; count: number}[];
}

/** 本关选中的人口表（`Expedition.EnemyPopulation`）的行，以及每行是否都读得出 role、难度与权重。 */
function levelPopulation(data: NativeGameData, game: Pick<NativeGameDocument, 'level' | 'blocks'>) {
    const populationId = nativeNumber(nativeObject(game.level.Expedition)?.EnemyPopulation);
    const source = populationId === undefined ? undefined : blockFor(game, data, 'EnemyPopulation', populationId),
        population = nativeObjects(source?.RoleDatas);
    const populationKnown =
        !!source &&
        Array.isArray(source.RoleDatas) &&
        population.length === source.RoleDatas.length &&
        population.every(row => {
            const weight = nativeNumber(row.Weight);
            return nativeNumber(row.Role) !== undefined && nativeNumber(row.Difficulty) !== undefined && weight !== undefined && weight >= 0;
        });
    return {population, populationKnown};
}
/** 本关人口表里有正权重候选的 `role/难度` 组合：敌人组设置只给这些组合，组成也按它们解（见 `enemyGroupChoices`）。 */
export const populationRoleKey = (role: number, difficulty: number) => `${role}/${difficulty}`;
export function populationRoleDifficulties(data: NativeGameData, game: Pick<NativeGameDocument, 'level' | 'blocks'>): ReadonlySet<string> {
    return new Set(
        levelPopulation(data, game)
            .population.filter(row => (nativeNumber(row.Weight) ?? 0) > 0)
            .map(row => populationRoleKey(nativeNumber(row.Role) ?? -1, nativeNumber(row.Difficulty) ?? -1))
    );
}

/** 可选敌人组：原版 `EnemyGroup` 块的可读名字与组内敌人。组自己的 `Roles` 只说 role 与分配权重，难度在
 *  组自己的 `Difficulty` 上；敌人由 `EnemyPopulation.RoleDatas[].Enemy` 按 role / 组难度解析，解析不到
 *  就不写一个猜的敌人。只读本关选中的人口表，保留该档位全部正权重候选，不拿别的人口表补齐。 */
export function enemyGroupChoices(data: NativeGameData, game: Pick<NativeGameDocument, 'level' | 'blocks'>): EnemyGroupChoice[] {
    const enemyName = (id: number): string => {
        const block = blockFor(game, data, 'Enemy', id);
        return typeof block?.name === 'string' && block.name ? block.name : String(id);
    };
    const {population, populationKnown} = levelPopulation(data, game);
    const groups = [...new Map([...(data.EnemyGroup?.Blocks ?? []), ...(game.blocks.EnemyGroup ?? [])].map(group => [group.persistentID, group])).values()];
    return groups.map(group => {
        const enemies = new Map<number, number>(),
            difficulty = nativeNumber(group.Difficulty);
        const roles = nativeObjects(group.Roles);
        let compositionKnown = populationKnown && Array.isArray(group.Roles) && roles.length > 0 && roles.length === group.Roles.length;
        for (const role of roles) {
            const distribution = nativeNumber(role.Distribution);
            if (distribution === undefined || distribution < 0) {
                compositionKnown = false;
                continue;
            }
            if (distribution === 0) continue;
            const roleId = nativeNumber(role.Role);
            if (roleId === undefined || difficulty === undefined) {
                compositionKnown = false;
                continue;
            }
            const candidates = population.filter(
                candidate =>
                    nativeNumber(candidate.Role) === roleId && nativeNumber(candidate.Difficulty) === difficulty && (nativeNumber(candidate.Weight) ?? 0) > 0
            );
            if (!candidates.length) compositionKnown = false;
            for (const row of candidates) {
                const enemyId = nativeNumber(row.Enemy);
                if (enemyId === undefined) {
                    compositionKnown = false;
                    continue;
                }
                enemies.set(enemyId, (enemies.get(enemyId) ?? 0) + 1);
            }
        }
        return {
            id: group.persistentID,
            name: typeof group.name === 'string' && group.name ? group.name : `EnemyGroup ${group.persistentID}`,
            type: nativeNumber(group.Type) ?? 0,
            difficulty: difficulty ?? 0,
            maxScore: nativeNumber(group.MaxScore),
            compositionKnown,
            enemies: [...enemies].map(([enemyId, count]) => ({enemyId, name: enemyName(enemyId), count}))
        };
    });
}

/** Player labels describe the current population's possible enemies and the real group budget.
 * A resource name such as "Only One" is not evidence of an exact spawn count. */
export function enemyGroupLabels(groups: readonly EnemyGroupChoice[], enemyName: (id: number) => string): ReadonlyMap<number, string> {
    const summaries = groups.map(group =>
        t('mapDoorInspector.bloodDoorGroupSummary', {
            enemies:
                [
                    ...new Set(group.enemies.map(row => enemyName(row.enemyId))),
                    ...(!group.compositionKnown ? [t('mapDoorInspector.bloodDoorGroupUnknown')] : [])
                ].join(' / ') || t('mapDoorInspector.bloodDoorNoGroup'),
            points: group.maxScore ?? '?'
        })
    );
    const counts = new Map<string, number>(),
        ordinals = new Map<string, number>();
    for (const label of summaries) counts.set(label, (counts.get(label) ?? 0) + 1);
    return new Map(
        groups.map((group, index) => {
            const name = summaries[index],
                n = (ordinals.get(name) ?? 0) + 1;
            ordinals.set(name, n);
            return [group.id, (counts.get(name) ?? 0) > 1 ? t('mapDoorInspector.bloodDoorGroupVariant', {name, n}) : name];
        })
    );
}
