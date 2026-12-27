import {resolveRundownEquipment} from '../../../forge/rundown-equipment-reference.ts';
import {officialGearAnalysisStates} from '../../../forge/map/rundown-official-equipment.ts';
import {rundownEffectiveOfficialGear} from '../../../forge/map/rundown-loadout.ts';
import type {WorkshopEquipmentItem} from '../../../forge/rundown-equipment-reference.ts';
import {collectBalanceInventory, type BalanceSupplyKind} from './map-balance-inventory.ts';
import {projectExpeditionBlock} from '../../../forge/map/map-spawn-lists.ts';
import {
    authoredBalanceEnemy,
    authoredBalanceEnemyProblem,
    balanceKillCost,
    balanceWeaponUse,
    nativeBalanceEnemy,
    nativeBalanceEnemyProblem,
    type BalanceKillCost,
    type BalancePool
} from './map-balance-combat.ts';
import {createNativeEditingView} from '../../../forge/map/map-native-authoring.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {nativeDependencies, nativeMissingReferenceText} from '../../../forge/map/map-native-references.ts';
import {collectBalanceEncounters, type BalanceAlarm, type BalanceEnemySource} from './map-balance-encounters.ts';
import {nativeNumber, nativeObject, nativeObjects} from '../../../forge/map/map-native-values.ts';
import {fixedEnemyTypeLabel, fixedItemName} from '../../../forge/map/map-fixed-placement.ts';
import type {NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {MapProject, NativeBlock} from '../../../forge/map/map-types.ts';
import {authoredEnemyBlock, authoredEnemyReference, enemyReferenceLabel, familyPopulationType} from '../../../forge/map/map-enemy-mounts.ts';
import {zoneOrder} from '../../../forge/map/map-zone-tree.ts';
import {isConsumableProject} from '../../../forge/equipment/workshop-data.ts';
import type {WorkshopCatalog, WorkshopState} from '../../../forge/equipment/workshop-data.ts';
import type {EnemyPreset} from '../../../forge/enemy/enemy-presets.ts';
import {balanceAssumptions} from '../../../forge/map/map-balance-settings.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {errorMessage, isFiniteNumber} from '../../../forge/json.ts';

/** 平衡分析（worker 里跑）：按部位命中份额计算敌人与装备的击杀代价，收集区域敌人和物资。
 *  命中率、近战比例等分配条件由 `map-balance-plan.ts` 在界面线程即时套用。 */

/** `$ref:'block'` 或裸编号统一读成绑定的块 id；类型要对得上，否则当没绑定。地图各处（这里的远征平衡、
 *  平衡分析）与整关设置面板（`map-level-settings.tsx` 的 ExpeditionBalance 分区）共用同一条解析。 */
export const boundId = (game: NativeEditingDocument, type: string, value: NativeBlock[string] | undefined): number | undefined => {
    const numeric = nativeNumber(value);
    if (numeric !== undefined) return numeric;
    const reference = nativeObject(value);
    return reference?.$ref === 'block' && typeof reference.id === 'string' && game.bindings.blocks[reference.id]?.type === type
        ? game.bindings.blocks[reference.id].id
        : undefined;
};

/** 定点物品里认得的补给：原版物品 101 弹药包、127 工具补给包、102 医疗包、132 消毒包。 */
const supplyItems: Record<number, BalanceSupplyKind> = {101: 'WeaponAmmo', 127: 'ToolAmmo', 102: 'Health', 132: 'Disinfection'};

export interface BalanceWeaponRow {
    id: string;
    name: string;
    pool: BalancePool | null;
    sentry: boolean;
    problem: string | null;
}
interface BalanceEnemyRow {
    key: string;
    name: string;
    authored: boolean;
    hp: number | null;
    preset: EnemyPreset | null;
    modelProblem?: string | null;
}
interface BalanceCostRow extends BalanceKillCost {
    weaponId: string;
    enemyKey: string;
}
/** 一种补给在一个区域里的量，单位是「整包」（1 = 满满一包，5 次使用）。 */
interface BalanceZoneSupply {
    base: number | null;
    multiplier: number | null;
    random: number | null;
    fixed: number;
}
interface BalanceZoneEnemy {
    key: string;
    min: number;
    max: number;
    fixed: number;
}
export interface BalanceZoneFacts {
    id: string;
    name: string;
    enemies: BalanceZoneEnemy[];
    /** 这个区域算进账本的敌人按来源分（最少~最多；定点敌人两端相同）。 */
    sources: Partial<Record<BalanceEnemySource, {min: number; max: number}>>;
    supply: Record<BalanceSupplyKind, BalanceZoneSupply>;
    /** 这个区域还有按人口分数随机刷怪的原生规则：数量由游戏随机决定，没有计入。 */
    consumables: {spawns: number | null; items: string[]}[];
}
export interface BalanceAnalysis {
    expeditionId: string;
    name: string;
    distance: number;
    weapons: BalanceWeaponRow[];
    enemies: BalanceEnemyRow[];
    costs: BalanceCostRow[];
    zones: BalanceZoneFacts[];
    /** 关卡里的警报、血门与波次：数量确定的已进区域账本（counted），其余只给估算。 */
    alarms: BalanceAlarm[];
    fog: {name: string; height: number | null; infection: number | null} | null;
    missing: string[];
}

const presetId = (key: string) => key.replace(/[^a-zA-Z0-9_-]/g, '-').slice(-80) || 'enemy';
const presetName = (name: string) => name.trim() || 'Enemy';
function collectBalanceFacts(project: MapProject, data: NativeGameData, players: number) {
    // 只留给作者看的原因句子；字段路径是内部写法，不上界面。预算与刷怪分数的泛泛说明对这里没有信息量。
    const inventory = collectBalanceInventory(project, data);
    // 区域里的问题前面带上区域名，作者才知道去哪儿改。
    const where = (path: string, reason: string) => {
        const index = /^zones\[(\d+)\]/.exec(path)?.[1],
            zone = index === undefined ? null : inventory.zones[Number(index)];
        return zone ? t('mapBalanceUi.helper.inZone', {zone: zone.name ?? zone.id ?? '?', reason}) : reason;
    };
    const missing = [...new Set(inventory.missing.filter(entry => entry.path !== 'zones[].enemies[].count').map(entry => where(entry.path, entry.reason)))];
    let game: NativeEditingDocument | null = null;
    try {
        game = createNativeEditingView(project, data);
    } catch (error) {
        missing.push(errorMessage(error));
    }
    // 每区补给基础量和区卡读同一份（关卡自己的、来源关卡的、否则游戏第一份），两处说的包数才一致。
    const expeditionBalance = projectExpeditionBlock(project, data, 'ExpeditionBalance');
    if (!expeditionBalance) missing.push(t('mapBalanceUi.helper.missingExpeditionBalance'));
    const enemies = new Map<string, {name: string; authored: boolean; preset: EnemyPreset | null; modelProblem?: string | null}>();
    const enemyKey = (typeId: string | null, variant: string | null) => (variant ? 'variant:' + variant : typeId ? 'type:' + typeId : null);
    const remember = (key: string, typeId: string, variant: string | null) => {
        if (enemies.has(key)) return;
        if (variant) {
            const block = authoredEnemyBlock(project, variant),
                label = enemyReferenceLabel(project, {$ref: 'block', id: variant}),
                name = label === variant ? t('mapBalanceUi.helper.unresolvedEnemy') : label;
            const balancingId = game ? boundId(game, 'EnemyBalancing', block?.fields.BalancingDataId) : undefined;
            const linked = game && balancingId !== undefined ? (blockFor(game, data, 'EnemyBalancing', balancingId) ?? null) : null;
            const preset = authoredBalanceEnemy(Number(typeId), linked, data, presetId(key), presetName(name), block?.profile);
            enemies.set(key, {name, authored: true, preset, modelProblem: authoredBalanceEnemyProblem(Number(typeId), linked, data, block?.profile)});
            return;
        }
        const block = game ? blockFor(game, data, 'Enemy', Number(typeId)) : data.Enemy?.Blocks.find(candidate => candidate.persistentID === Number(typeId));
        const preset = block ? nativeBalanceEnemy(block) : null;
        enemies.set(key, {
            name: fixedEnemyTypeLabel(typeId),
            authored: false,
            preset,
            modelProblem: !block ? 'missingEnemyData' : nativeBalanceEnemyProblem(block)
        });
    };
    if (game) missing.push(...nativeDependencies(game, data).missing.map(row => nativeMissingReferenceText(row)));
    const encounters = game ? collectBalanceEncounters(project, game, data, players, missing) : {alarms: [], enemies: []};
    const order = new Map(zoneOrder(project).map((id, index) => [id, index]));
    // 不属于某个区的确定刷怪（例如没有设备区域的目标波次）记在最后一个区：打到关卡末尾时才算它。
    const lastZone = [...order].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const zones: BalanceZoneFacts[] = inventory.zones
        .flatMap(zone => {
            if (!zone.id) return [];
            const id = zone.id,
                authored = project.zones.find(row => row.id === id),
                rows = new Map<string, BalanceZoneEnemy>();
            const row = (key: string) => {
                let found = rows.get(key);
                if (!found) {
                    found = {key, min: 0, max: 0, fixed: 0};
                    rows.set(key, found);
                }
                return found;
            };
            const sources: BalanceZoneFacts['sources'] = {};
            const tally = (source: BalanceEnemySource, min: number, max: number) => {
                const entry = (sources[source] ??= {min: 0, max: 0});
                entry.min += min;
                entry.max += max;
            };
            for (const budget of inventory.enemies.filter(entry => entry.zoneId === id)) {
                const typeId = budget.typeId ?? (budget.enemyId ? (familyPopulationType(budget.enemyId)?.enemyId ?? null) : null),
                    key = enemyKey(typeId, budget.variantBlockId);
                if (!key || !typeId || budget.budget === null) {
                    missing.push(t('mapBalanceUi.helper.missingBudget', {zone: zone.name ?? id, enemy: budget.enemyId ?? '?'}));
                    continue;
                }
                remember(key, typeId, budget.variantBlockId);
                const entry = row(key);
                entry.min += budget.budget;
                entry.max += budget.budget;
                tally('random', budget.budget, budget.budget);
            }
            for (const room of project.rooms)
                if (room.zoneId === id)
                    for (const spawn of room.enemySpawns) {
                        const variant = authoredEnemyReference(spawn.typeId),
                            block = variant && authoredEnemyBlock(project, variant.id);
                        const typeId = variant ? String(block?.sourceId ?? '') : String(spawn.typeId),
                            key = enemyKey(typeId, variant?.id ?? null);
                        if (!key) continue;
                        remember(key, typeId, variant?.id ?? null);
                        row(key).fixed++;
                        tally('fixed', 1, 1);
                    }
            for (const enemy of encounters.enemies.filter(entry => (entry.zoneId ?? lastZone) === id)) {
                const typeId = String(enemy.typeId),
                    key = enemyKey(typeId, null)!;
                remember(key, typeId, null);
                const entry = row(key);
                entry.min += enemy.min;
                entry.max += enemy.max;
                tally(enemy.source, enemy.min, enemy.max);
            }
            const multipliers = inventory.supplies.find(entry => entry.zoneId === id)?.multipliers;
            const supply = Object.fromEntries(
                (['Health', 'WeaponAmmo', 'ToolAmmo', 'Disinfection'] as const).map(kind => {
                    const raw = expeditionBalance?.[kind + 'PerZone'],
                        base = isFiniteNumber(raw) && raw >= 0 ? raw : null,
                        multiplier = multipliers?.[kind] ?? null;
                    return [kind, {base, multiplier, random: base !== null && multiplier !== null ? base * multiplier : null, fixed: 0}];
                })
            ) as Record<BalanceSupplyKind, BalanceZoneSupply>;
            for (const room of project.rooms)
                if (room.zoneId === id)
                    for (const item of room.fixedItems ?? []) {
                        const kind = item.kind === 'item' ? supplyItems[item.itemId] : undefined;
                        if (kind && Number.isFinite(item.amount) && item.amount > 0) supply[kind].fixed += item.amount;
                    }
            const consumables = (['ConsumableDistribution', 'BigPickupDistribution'] as const).flatMap(type => {
                const reference = authored?.nativeFields[type + 'InZone'],
                    object = nativeObject(reference);
                const blockId =
                    typeof reference === 'number'
                        ? reference
                        : object?.$ref === 'block' && typeof object.id === 'string'
                          ? game?.bindings.blocks[object.id]?.id
                          : undefined;
                if (!blockId || !game) return [];
                const block = blockFor(game, data, type, blockId);
                if (!block) return [];
                const items = nativeObjects(block.SpawnData).flatMap(entry => {
                    const itemId = nativeNumber(entry.ItemID);
                    if (itemId === undefined) return [];
                    const item = data.Item?.Blocks.find(candidate => candidate.persistentID === itemId);
                    return [
                        fixedItemName({
                            itemId,
                            publicName: typeof item?.publicName === 'string' ? item.publicName : undefined,
                            name: typeof item?.name === 'string' ? item.name : undefined
                        })
                    ];
                });
                return [{spawns: nativeNumber(block.SpawnsPerZone) ?? null, items: [...new Set(items)]}];
            });
            return [{id, name: zone.name ?? id, enemies: [...rows.values()], sources, supply, consumables}];
        })
        .sort((left, right) => (order.get(left.id) ?? Infinity) - (order.get(right.id) ?? Infinity));
    const initial = inventory.fog.initial?.block,
        fog =
            inventory.fog.initial?.reference === 0 || !initial
                ? null
                : {
                      name: String(initial.name ?? ''),
                      height: nativeNumber(initial.DensityHeightAltitude) ?? null,
                      infection: nativeNumber(initial.Infection) ?? null
                  };
    return {zones, enemies, alarms: encounters.alarms, fog, missing};
}

/** 一个区域账本里各来源敌人只数相加（最少~最多）：区域平衡表与画布区卡片读同一个数。 */
export const zoneEnemySum = (zone: Pick<BalanceZoneFacts, 'sources'>): {min: number; max: number} =>
    Object.values(zone.sources).reduce((sum, range) => ({min: sum.min + range.min, max: sum.max + range.max}), {min: 0, max: 0});
/** 只数范围的写法：按敌人构成拆分的份额相加会带浮点尾数，两端取整，取整后相同就写一个数。账本表格与画布区卡片共用。 */
export const enemyRange = (range: {min: number; max: number}) => {
    const min = Math.round(range.min),
        max = Math.round(range.max);
    return min === max ? String(max) : min + '–' + max;
};
/** 区域账本按工程快照（不可变）与原版数据各算一次：画布区卡片、关卡概览与状态栏读同一份；读不出来时为 null。 */
const ledgerCache = new WeakMap<MapProject, {data: NativeGameData; zones: BalanceZoneFacts[] | null}>();
function ledgerZones(project: MapProject, data: NativeGameData): BalanceZoneFacts[] | null {
    const cached = ledgerCache.get(project);
    if (cached?.data === data) return cached.zones;
    let zones: BalanceZoneFacts[] | null = null;
    try {
        zones = collectBalanceFacts(project, data, balanceAssumptions(project.balance).players).zones;
    } catch {
        zones = null;
    }
    ledgerCache.set(project, {data, zones});
    return zones;
}
/** 每个区域的敌人只数，读平衡分析的区域账本；账本读不出来时为 null。 */
export function zoneEnemyTotals(project: MapProject, data: NativeGameData): Map<string, {min: number; max: number}> | null {
    const zones = ledgerZones(project, data);
    return zones && new Map(zones.map(zone => [zone.id, zoneEnemySum(zone)]));
}
/** 整关敌人只数：各区账本按来源相加（`total` 是全部来源），与区卡片同一来源；账本读不出来时为 null。 */
export function levelEnemyTotals(project: MapProject, data: NativeGameData): {total: {min: number; max: number}; sources: BalanceZoneFacts['sources']} | null {
    const zones = ledgerZones(project, data);
    if (!zones) return null;
    const sources: BalanceZoneFacts['sources'] = {};
    for (const zone of zones)
        for (const [source, range] of Object.entries(zone.sources) as [BalanceEnemySource, {min: number; max: number}][]) {
            const entry = (sources[source] ??= {min: 0, max: 0});
            entry.min += range.min;
            entry.max += range.max;
        }
    return {total: zoneEnemySum({sources}), sources};
}
export type LevelEnemies = ReturnType<typeof levelEnemyTotals>;
/** 各关账本（`levelEnemyTotals`）的只数相加；任一关读不出来时为 null（界面写「—」，不当成 0）。 */
export function sumLevelEnemies(levels: readonly LevelEnemies[]): {min: number; max: number} | null {
    const sum = {min: 0, max: 0};
    for (const level of levels) {
        if (!level) return null;
        sum.min += level.total.min;
        sum.max += level.total.max;
    }
    return sum;
}
/** 若干关的敌人只数相加；原版数据还没读到时为 null。 */
export function levelsEnemyTotal(projects: readonly MapProject[], data: NativeGameData | null): {min: number; max: number} | null {
    return data ? sumLevelEnemies(projects.map(project => levelEnemyTotals(project, data))) : null;
}
/** 账本只数的界面写法：读不出来写「—」。 */
export const enemyRangeText = (range: {min: number; max: number} | null | undefined) => (range ? enemyRange(range) : '—');

// The editor and exporter resolve the same live workshop references. Map facts are collected afresh
// for this expedition.
export interface RundownBalanceOptions {
    distance?: number;
    equipment?: readonly WorkshopEquipmentItem[];
}
export function analyzeRundownExpedition(
    rundown: MapRundown,
    expeditionId: string,
    data: NativeGameData,
    catalog: WorkshopCatalog | null,
    {distance = 10, equipment = []}: RundownBalanceOptions = {}
): BalanceAnalysis {
    if (!Number.isFinite(distance) || distance < 0 || distance > 1000) throw Error('Invalid combat assumptions');
    const entry = rundown.expeditions.find(candidate => candidate.id === expeditionId);
    if (!entry) throw Error('Expedition is missing');
    // 平衡只算武器：消耗品没有伤害数值，不进击杀代价表。
    const custom = resolveRundownEquipment(rundown, equipment).filter((state): state is WorkshopState => !isConsumableProject(state));
    const facts = collectBalanceFacts(entry.project, data, balanceAssumptions(entry.project.balance).players),
        roster = [...custom, ...(catalog ? officialGearAnalysisStates(catalog, rundownEffectiveOfficialGear(rundown, catalog)) : [])];
    if (new Set(roster.map(state => state.blockId)).size !== roster.length) throw Error('Invalid rundown weapon roster');
    if (roster.length && !catalog) throw Error('Workshop catalog is missing');
    const weapons: BalanceWeaponRow[] = roster.map((state, index) => ({
        id: String(state.blockId),
        name: state.name,
        ...(catalog ? balanceWeaponUse(catalog, state, index >= custom.length) : {pool: null, sentry: false, problem: 'missingTemplate'})
    }));
    const costs: BalanceCostRow[] = [];
    const assumptions = balanceAssumptions(
        entry.project.balance,
        Object.fromEntries([...facts.enemies].flatMap(([key, enemy]) => (enemy.preset ? [[key, enemy.preset]] : [])))
    );
    if (catalog)
        for (const [index, weapon] of weapons.entries()) {
            const state = roster[index];
            if (!weapon.pool || weapon.problem || !state) continue;
            for (const [enemyKey, enemy] of facts.enemies)
                if (enemy.preset)
                    costs.push({weaponId: weapon.id, enemyKey, ...balanceKillCost(catalog, state, enemy.preset, distance, assumptions.hitShares[enemyKey])});
        }
    return {
        expeditionId,
        name: entry.project.name,
        distance,
        weapons,
        enemies: [...facts.enemies].map(([key, enemy]) => ({
            key,
            name: enemy.name,
            authored: enemy.authored,
            hp: enemy.preset?.hp ?? null,
            preset: enemy.preset,
            modelProblem: enemy.modelProblem ?? null
        })),
        costs,
        zones: facts.zones,
        alarms: facts.alarms,
        fog: facts.fog,
        missing: facts.missing
    };
}
