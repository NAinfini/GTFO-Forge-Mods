import {formatVersion} from '../forge-version.ts';
import type {MapProject} from './map-types.ts';
import {nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import {parseMapObjectAddress} from '../map-object-address.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import {zoneEnemyPopulationRows} from './map-zone-population.ts';
import {placedModelRuleMaximumCount, placedModelRuleSlotId} from './map-placed-model-rules.ts';

// 随机规则（合同 M16）：区域里「某件物品随机投放」是一条规则，是地图对象宿主的一个类别，含义是「这条规则生成的
// 每一个实例」。规则没有自己的存储：它就是区域大件分布块里的一行，id 由区域与物品编号推出，所以删掉那一行
// 规则随之消失，行为挂载由「悬空宿主」检查点名。作者能额外设「其中几件挂行为」（`project.randomRuleAttached`），
// 导出成 `forge/spawn-rules.forge`；挑哪几件由模组按关卡种子与规则 id 在主机上确定。

export const mapSpawnRuleDocumentPath = mapPluginFolder + '/forge/spawn-rules.forge';
export const spawnRuleCategories = ['item-rule', 'enemy-rule', 'model-rule'] as const;
export type SpawnRuleCategory = (typeof spawnRuleCategories)[number];
/** 规则地址与模组 `MapObjectCategories.RuleId` 同一拼写：三个坐标恒为 0，键是规则 id。 */
export const spawnRuleAddress = (category: SpawnRuleCategory, ruleId: string): string => `${category}/0/0/0/${ruleId}`;

/** 一条随机物品规则。`expected` 是区域分布块一共投放的件数；只有这一个物品行时它就是这件物品的确切件数
 *  （`exact`），分布块里还有别的物品行时这件物品抽到几件是随机的，所以只能「全部挂」或「都不挂」。 */
export interface MapItemRule {
    id: string;
    zoneId: string;
    itemId: number;
    expected: number;
    exact: boolean;
    attached: number;
}

/** 规则 id：区域身份与物品编号拼成，只含字母、数字与 `-`，不超过 64 个字符；区域 id 写不成这种键就没有规则 id。 */
export function itemRuleId(zoneId: string, itemId: number): string | null {
    if (!Number.isSafeInteger(itemId) || itemId <= 0) return null;
    const id = `item-${zoneId.replace(/[^A-Za-z0-9-]/g, '-')}-${itemId}`;
    return id.length <= 64 ? id : null;
}

/** 区域自己的大件分布块（作者行写进工程里的块；引用原版分布块的区域没有可识别的行，也就没有规则）。 */
function bigPickupFields(project: Pick<MapProject, 'native'>, zone: MapProject['zones'][number]): Record<string, unknown> | null {
    const ref = nativeObject(zone.nativeFields.BigPickupDistributionInZone);
    if (ref?.$ref !== 'block' || typeof ref.id !== 'string') return null;
    const block = project.native?.blocks.find(row => row.id === ref.id && row.type === 'BigPickupDistribution');
    return (block?.fields as Record<string, unknown>) ?? null;
}

export function mapItemRules(project: Pick<MapProject, 'zones' | 'native' | 'randomRuleAttached'>): MapItemRule[] {
    const rules: MapItemRule[] = [];
    for (const zone of project.zones) {
        const fields = bigPickupFields(project, zone);
        const total = nativeNumber(fields?.SpawnsPerZone as never) ?? 0;
        if (!fields || !Number.isInteger(total) || total <= 0) continue;
        const rows = nativeObjects(fields.SpawnData as never).filter(row => (nativeNumber(row.ItemID) ?? 0) > 0 && (nativeNumber(row.Weight) ?? 0) > 0);
        for (const row of rows) {
            const itemId = nativeNumber(row.ItemID)!,
                id = itemRuleId(zone.id, itemId);
            if (!id) continue;
            const exact = rows.length === 1,
                stored = project.randomRuleAttached?.[id];
            rules.push({
                id,
                zoneId: zone.id,
                itemId,
                expected: total,
                exact,
                attached: exact && stored !== undefined ? Math.min(total, Math.max(0, Math.trunc(stored))) : total
            });
        }
    }
    return rules;
}

/** 这条规则有没有行为挂着（宿主对象存在且至少一条挂载）。 */
export const ruleHasBehaviors = (project: Pick<MapProject, 'levelObjects' | 'mounts'>, category: SpawnRuleCategory, ruleId: string): boolean =>
    (project.levelObjects ?? []).some(
        object => object.category === category && object.target === ruleId && (project.mounts ?? []).some(mount => mount.host === object.id)
    );

/** 区域「随机生成」列表里的一行（`BigPickupDistribution:<物品编号>`）对应的规则；供应品和消耗品分布没有规则。 */
export function itemRuleOfRow(project: Pick<MapProject, 'zones' | 'native' | 'randomRuleAttached'>, zoneId: string, rowId: string): MapItemRule | null {
    const match = /^BigPickupDistribution:(\d+)$/.exec(rowId);
    return match ? (mapItemRules(project).find(rule => rule.zoneId === zoneId && rule.itemId === Number(match[1])) ?? null) : null;
}

/** 设「其中几件挂行为」。不确切的规则（分布块里还有别的物品行）只能全部挂，不静默改成别的数。 */
export function setItemRuleAttached(project: MapProject, ruleId: string, attached: number): void {
    const rule = mapItemRules(project).find(row => row.id === ruleId);
    if (!rule) throw Error('Random item rule does not exist');
    if (!Number.isInteger(attached) || attached < 0 || attached > rule.expected) throw Error('Attached count is outside 0..' + rule.expected);
    if (!rule.exact && attached !== rule.expected)
        throw Error('This rule shares its distribution with other items; its instance count is random, so it can only attach to all');
    const rows = (project.randomRuleAttached ??= {});
    if (attached === rule.expected) delete rows[ruleId];
    else rows[ruleId] = attached;
    if (!Object.keys(rows).length) delete project.randomRuleAttached;
}

/** 2D 地图上规则角标的数字：挂行为的与普通的分开显示。 */
export const itemRuleSplit = (rule: Pick<MapItemRule, 'expected' | 'attached'>): {attached: number; plain: number} => ({
    attached: rule.attached,
    plain: rule.expected - rule.attached
});

/** 一条随机敌人规则：区域「随机生成」敌人列表里的一种（敌群类型 × 难度）。游戏按生成出来的敌群数据块的这两个字段认敌人，
 *  所以同区同类型同难度的几行是一条规则。每组敌人由几只构成是随机的，所以件数 `expected` 由作者设（没设就不限，生成的每一只都按
 *  「几只挂行为」处理：没设 `attached` 就全部挂）。 */
export interface MapEnemyRule {
    id: string;
    zoneId: string;
    groupType: number;
    difficulty: number;
    expected: number | null;
    attached: number | null;
}
/** 与随机模型规则同一个模组上限（`SpawnRuleManifest.MaximumExpected`）。 */
export const enemyRuleMaximumCount = placedModelRuleMaximumCount;
/** 规则 id：区域身份、敌群类型与难度拼成，规则同 `itemRuleId`。 */
export function enemyRuleId(zoneId: string, groupType: number, difficulty: number): string | null {
    if (!Number.isSafeInteger(groupType) || groupType < 0 || !Number.isSafeInteger(difficulty) || difficulty < 0) return null;
    const id = `enemy-${zoneId.replace(/[^A-Za-z0-9-]/g, '-')}-${groupType}-${difficulty}`;
    return id.length <= 64 ? id : null;
}
export function mapEnemyRules(project: Pick<MapProject, 'zones' | 'randomRuleAttached' | 'randomRuleCount'>): MapEnemyRule[] {
    const rules: MapEnemyRule[] = [];
    for (const zone of project.zones) {
        let rows;
        try {
            rows = zoneEnemyPopulationRows(zone);
        } catch {
            continue;
        }
        for (const row of rows) {
            if (row.Distribution === 0) continue;
            const id = enemyRuleId(zone.id, row.GroupType, row.Difficulty);
            if (!id || rules.some(rule => rule.id === id)) continue;
            const count = project.randomRuleCount?.[id];
            const expected = count === undefined ? null : Math.min(enemyRuleMaximumCount, Math.max(1, Math.trunc(count)));
            const stored = project.randomRuleAttached?.[id];
            rules.push({
                id,
                zoneId: zone.id,
                groupType: row.GroupType,
                difficulty: row.Difficulty,
                expected,
                attached: expected === null || stored === undefined ? null : Math.min(expected, Math.max(0, Math.trunc(stored)))
            });
        }
    }
    return rules;
}
/** 把一条区域敌人行整行换到另一个区域：编号、伴随敌人和挂着的行为都跟着走。 */
export function moveZoneEnemies(project: Pick<MapProject, 'zones'>, id: string, zoneId: string): void {
    const from = project.zones.find(zone => zone.enemies.some(row => row.id === id)),
        to = project.zones.find(zone => zone.id === zoneId);
    if (!from || !to) throw Error('Random enemy row or zone does not exist');
    if (from === to) return;
    const [row] = from.enemies.splice(
        from.enemies.findIndex(entry => entry.id === id),
        1
    );
    to.enemies.push(row!);
}
/** 设「共 N 只、其中 K 只挂行为」；`null` 回到不限（生成的每一只都挂）。 */
export function setEnemyRuleAttached(project: MapProject, ruleId: string, setting: {count: number; attached: number} | null): void {
    if (!mapEnemyRules(project).some(rule => rule.id === ruleId)) throw Error('Random enemy rule does not exist');
    if (setting === null) {
        if (project.randomRuleCount) delete project.randomRuleCount[ruleId];
        if (project.randomRuleAttached) delete project.randomRuleAttached[ruleId];
    } else {
        const {count, attached} = setting;
        if (!Number.isInteger(count) || count < 1 || count > enemyRuleMaximumCount) throw Error('Enemy count is outside 1..' + enemyRuleMaximumCount);
        if (!Number.isInteger(attached) || attached < 0 || attached > count) throw Error('Attached count is outside 0..' + count);
        (project.randomRuleCount ??= {})[ruleId] = count;
        (project.randomRuleAttached ??= {})[ruleId] = attached;
    }
    if (project.randomRuleCount && !Object.keys(project.randomRuleCount).length) delete project.randomRuleCount;
    if (project.randomRuleAttached && !Object.keys(project.randomRuleAttached).length) delete project.randomRuleAttached;
}

export type SpawnRulePackageRow =
    | {id: string; level: string; kind: 'item'; zone: {dimension: number; layer: number; zone: number}; itemId: number; expected: number; attached: number}
    | {
          id: string;
          level: string;
          kind: 'enemy';
          zone: {dimension: number; layer: number; zone: number};
          groupType: number;
          difficulty: number;
          expected: number;
          attached: number;
      }
    | {
          id: string;
          level: string;
          kind: 'model';
          zones: {dimension: number; layer: number; zone: number}[];
          models: string[];
          expected: number;
          attached: number;
      };
interface SpawnRuleLevel {
    reference: string;
    project: MapProject;
}

/** 整包一份规则文档：物品与敌人规则只写这一关里真有行为挂着的（宿主对象 `item-rule` / `enemy-rule` 且有挂载），随机模型规则每条都写；没有规则就不写文件。
 *  区域坐标从该区域自己的地图对象地址读（zoneAddress，类别 zone）：出生区域没有入口门，也有坐标。 */
export function spawnRuleDocument<L extends SpawnRuleLevel>(
    levels: readonly L[],
    zoneAddress: (level: L, zoneId: string) => string
): {schemaVersion: string; rules: SpawnRulePackageRow[]} {
    const rules: SpawnRulePackageRow[] = [];
    for (const level of levels) {
        const hostedBy = (category: 'item-rule' | 'enemy-rule') =>
            new Set(
                (level.project.levelObjects ?? [])
                    .filter(object => object.category === category && ruleHasBehaviors(level.project, category, object.target))
                    .map(object => object.target)
            );
        const zoneOf = (zoneId: string) => {
            const address = parseMapObjectAddress(zoneAddress(level, zoneId));
            if (address?.category !== 'zone') throw Error('Random rule zone has no native coordinates');
            return {dimension: address.dimension, layer: address.layer, zone: address.zone};
        };
        const items = hostedBy('item-rule'),
            enemies = hostedBy('enemy-rule');
        for (const rule of mapItemRules(level.project))
            if (items.has(rule.id))
                rules.push({
                    id: rule.id,
                    level: level.reference,
                    kind: 'item',
                    zone: zoneOf(rule.zoneId),
                    itemId: rule.itemId,
                    expected: rule.expected,
                    attached: rule.attached
                });
        for (const rule of mapEnemyRules(level.project)) {
            if (!enemies.has(rule.id)) continue;
            const expected = rule.expected ?? enemyRuleMaximumCount;
            rules.push({
                id: rule.id,
                level: level.reference,
                kind: 'enemy',
                zone: zoneOf(rule.zoneId),
                groupType: rule.groupType,
                difficulty: rule.difficulty,
                expected,
                attached: rule.attached ?? expected
            });
        }
        // A model rule is placed by ForgeMap itself, so it is always written; every instance it places carries the rule's behaviours.
        for (const rule of level.project.placedModelRules ?? [])
            rules.push({
                id: rule.id,
                level: level.reference,
                kind: 'model',
                zones: rule.zoneIds.map(zoneOf),
                models: Array.from({length: rule.count}, (_, slot) => placedModelRuleSlotId(rule.id, slot)),
                expected: rule.count,
                attached: rule.count
            });
    }
    return {schemaVersion: formatVersion, rules};
}
