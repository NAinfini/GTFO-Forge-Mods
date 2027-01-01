import {deepCopyForgeJson} from '../json.ts';
import type {MapProject, MapZone, NativeBlock} from './map-types.ts';
import type {NativeGameData, NativeGameDocument} from './map-native-types.ts';
import {nativeEnum, nativeField} from './native-schema.ts';
import {isNativeBlock} from './map-native-values.ts';
import {stripNativeAuthorIds} from './map-native-codec.ts';
import {bloodDoorOf, enemyGroupChoices} from './map-blood-door.ts';
import {budgetZoneRows} from './map-native-population-plan.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** Ordered zone allocation requests, not exact counts or group role proportions. */
export interface MapZonePopulationRow extends NativeBlock {
    GroupType: number;
    Difficulty: number;
    Distribution: number;
    DistributionValue: number;
}
const populationFields = ['GroupType', 'Difficulty', 'Distribution', 'DistributionValue'] as const;
const refusal = (detail: string, params: Record<string, unknown> = {}) =>
    new Error(t('mapNativeChecks.zonePopulationError', {detail: t('mapNativeChecks.zonePopulationError.' + detail, params)}));

export function zoneEnemyPopulationRows(zone: Pick<MapZone, 'nativeFields'>): MapZonePopulationRow[] {
    const rows = zone.nativeFields.EnemySpawningInZone;
    if (rows === undefined) return [];
    if (!Array.isArray(rows)) throw refusal('rulesList');
    return rows.map((row, index) => {
        if (!isNativeBlock(row) || Object.keys(row).some(key => !populationFields.includes(key as (typeof populationFields)[number]) && key !== 'authorId'))
            throw refusal('rowUnsupported', {index: index + 1});
        for (const key of populationFields) {
            const value = row[key],
                field = nativeField('EnemySpawningData', key);
            if (
                typeof value !== 'number' ||
                !Number.isFinite(value) ||
                !field ||
                (field.kind === 'enum' ? !nativeEnum(field.type)?.members.some(member => member.value === value) : !Number.isFinite(Math.fround(value)))
            )
                throw refusal('rowValue', {index: index + 1, value: String(value)});
        }
        return Object.fromEntries(populationFields.map(key => [key, row[key]])) as MapZonePopulationRow;
    });
}

type EnemyGroupGame = Pick<NativeGameDocument, 'level' | 'blocks'>;
/** 本关能抽到的敌人组（启用、正权重）及其组成。区域刷怪行与血门组的导出检查、编辑器里这两处的可选项都读这一份。 */
export function usableEnemyGroups(data: NativeGameData, game: EnemyGroupGame) {
    const blocks = new Map([...(data.EnemyGroup?.Blocks ?? []), ...(game.blocks.EnemyGroup ?? [])].map(block => [block.persistentID, block]));
    return enemyGroupChoices(data, game).filter(group => blocks.get(group.id)?.internalEnabled !== false && Number(blocks.get(group.id)?.RelativeWeight) > 0);
}
/** `EnemyGroup.Type`（原版 `eEnemyGroupType`）从 0 起各是什么；命令说明与 AI 手册共用。 */
export const enemyGroupTypes = [
    'Hibernate (asleep)',
    'PureSneak (asleep, sneak only)',
    'Detect (asleep, detecting)',
    'PureDetect (scouts)',
    'Patrol',
    'Awake',
    'Hunter'
] as const;
/** 原版区域刷怪行（`EnemySpawningInZone`，1793 行）只用这四种出场方式：睡眠、潜行睡眠、探测睡眠、侦察兵。 */
export const zoneRowGroupTypes: ReadonlySet<number> = new Set([0, 1, 2, 3]);
/** 某种出场方式下本关能刷的难度：编辑器只列这些，导出检查用的是同一个判断。 */
export function zoneRowDifficulties(groups: ReturnType<typeof usableEnemyGroups>, type: number): Set<number> {
    const ofType = groups.filter(group => group.type === type);
    return new Set(ofType.map(group => group.difficulty).filter(difficulty => enemyGroupsResolvable(ofType.filter(group => group.difficulty === difficulty))));
}
/** 这几组能不能刷：至少有一组，且每组的敌人都能从本关人口表解出。 */
export const enemyGroupsResolvable = (groups: readonly {compositionKnown: boolean}[]): boolean =>
    groups.length > 0 && groups.every(group => group.compositionKnown);

/** Every weighted candidate must resolve in this expedition's selected population. */
export function assertZoneEnemyPopulation(zone: Pick<MapZone, 'nativeFields'>, data: NativeGameData, game: EnemyGroupGame): void {
    const groups = usableEnemyGroups(data, game);
    for (const [index, row] of zoneEnemyPopulationRows(zone).entries()) {
        if (row.Distribution === 0) continue;
        if (!enemyGroupsResolvable(groups.filter(group => group.type === row.GroupType && group.difficulty === row.Difficulty)))
            throw refusal('rowGroup', {index: index + 1, group: row.GroupType, difficulty: row.Difficulty});
    }
}

/** 血门门前、门后那一组也要能刷：与区域刷怪行同一个判断。`zone` 是编译后 `LevelLayout` 的一行区域。 */
export function assertBloodDoorGroups(zone: NativeBlock, data: NativeGameData, game: EnemyGroupGame): void {
    const blood = bloodDoorOf(zone);
    if (!blood.enabled) return;
    const groups = usableEnemyGroups(data, game);
    for (const id of [blood.front, blood.area?.group])
        if (typeof id === 'number' && !enemyGroupsResolvable(groups.filter(group => group.id === id)))
            throw Error(t('mapNativeChecks.bloodDoorGroupError', {group: enemyGroupChoices(data, game).find(group => group.id === id)?.name ?? String(id)}));
}

/** Shared by the zone panel and level authors. Repetition and order are intentional. */
export function setZoneEnemyPopulation(project: MapProject, zoneId: string, rows: readonly MapZonePopulationRow[]): void {
    const zone = project.zones.find(zone => zone.id === zoneId);
    if (!zone) throw refusal('zoneMissing', {zone: zoneId});
    const fields = {...zone.nativeFields, EnemySpawningInZone: deepCopyForgeJson([...rows])};
    zone.nativeFields = {...zone.nativeFields, EnemySpawningInZone: zoneEnemyPopulationRows({nativeFields: fields})};
}

/** Compiled views append count rules. Only the authored prefix may be saved back. */
export function saveZoneEnemyPopulation(zone: MapZone, before: NativeBlock, after: NativeBlock, compiled: boolean): MapZonePopulationRow[] {
    const previous = before.EnemySpawningInZone === undefined ? [] : before.EnemySpawningInZone;
    const edited = after.EnemySpawningInZone === undefined ? [] : after.EnemySpawningInZone;
    if (!Array.isArray(previous) || !Array.isArray(edited)) throw refusal('rulesList');
    const generated = compiled ? zone.enemies.filter(budget => !!budget.count).reduce((sum, budget) => sum + budgetZoneRows(budget), 0) : 0;
    if (
        generated &&
        (edited.length < generated ||
            JSON.stringify(stripNativeAuthorIds(previous.slice(-generated))) !== JSON.stringify(stripNativeAuthorIds(edited.slice(-generated))))
    )
        throw refusal('countRule');
    return zoneEnemyPopulationRows({nativeFields: {EnemySpawningInZone: generated ? edited.slice(0, -generated) : edited}});
}
