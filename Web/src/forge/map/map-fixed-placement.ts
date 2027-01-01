/** 定点放置：作者在房间里指定位置的敌人与物品。
 *
 *  - 定点敌人：`MapRoom.enemySpawns[]`，逐只写原版类型或作品块引用（`typeId`）与原生 AgentMode 意图（`intent`），
 *    独立于区域随机预算；没有同类预算行的定点敌人也照常放置。
 *  - 定点物品：`MapRoom.fixedItems[]`，全部原版可拾取物；区域钥匙卡只写目标门（§8.2）。
 *
 *  位置都在房间发布帧（地图编辑器画的那一帧），导出时经 `room-pose.ts` 换算成预制体根 Unity 局部。
 *  诊断只给码与参数，文案在 `Web/locales/<语言>/mapProject.json`，工程校验、检查器与导出闸门说同一句话。 */
import {validateWeaponReferences} from '../rundown-equipment-reference.ts';
import {nativeItemName} from '../equipment/native-item-name.ts';
import {nonFunctionalItemIds} from '../equipment/item-availability.ts';
import type {MapProject, MapRoom, MapFixedEnemy, MapFixedItem, MapEnemyBudget, NativeBlock} from './map-types.ts';
import {
    familyEnemyTypes,
    officialEnemyType,
    decimalEnemyId,
    authoredEnemyReference,
    authoredEnemyBlock,
    enemyTypeIsScout,
    type OfficialEnemyType,
    type EnemyTypeReference
} from './map-enemy-mounts.ts';
import {defaultGroundPoint, placementGround, spreadGroundPoint} from './map-placement-ground.ts';
import {
    addBulkheadControllerRow,
    bulkheadControllerRows,
    bulkheadGroupZoneIds,
    bulkheadKeyGroupCount,
    bulkheadKeyGroupFor,
    bulkheadKeyGroups,
    moveBulkheadControllerRow,
    primaryLayerLayout,
    primaryZoneLayer,
    removeBulkheadControllerRow,
    writeBulkheadKeyGroups,
    zoneLayer,
    type ObjectiveLayer
} from './map-objective-layers.ts';
import {t, getLanguage, localized} from '../../shared/i18n/i18n.ts';
import {installAuthoredEnemy, officialEnemyName} from './map-enemy-candidates.ts';
import type {AuthoredEnemyVariant} from '../enemy/enemy-native-blocks.ts';
import {deepCopyForgeJson, isRecord, isFiniteNumber} from '../json.ts';
import {isFixedTaskObject, fixedItemHasReceptacle, fixedTaskObjectProblems, fixedTaskRoleKey, pinFixedTaskObjectZone} from './map-fixed-task-objects.ts';
import {mapObjectGroupValid} from './map-object-groups.ts';
import type {MapFixedTaskObject} from './map-types.ts';
import {taskContainerProblems, objectiveCargoProblems, objectiveCargoKey} from './map-fixed-task-containers.ts';
import {applyTerminalTransfer, planTerminalTransfer, projectTerminalTransfer} from './map-terminal-transfer.ts';
import {nativeSingleMax} from '../native-single.ts';
import type {CatalogEntry} from '../lib/catalog-entry.ts';

/** 区域预算的随机数量（MAP-RANDOM-CORE-0921）：`count` 就是随机生成数量。
 *  定点敌人独立于随机数量，既不占用也不扣减。
 *  返回形状仍是并行 UI 约定的 `{fixed,random,excess}`：`fixed`/`excess` 恒为 0。 */
export function enemyBudgetCounts(_project: MapProject, _zoneId: string, budget: MapEnemyBudget) {
    return {fixed: 0, random: budget.count, excess: 0};
}

/** 随机预算语义版本：`MapProject.enemyBudgetVersion` 只认这一个值（MAP-RANDOM-CORE-0921）。 */
export const enemyBudgetVersion = 2;

/** 原生 AgentMode 的四种初始状态（§8.8）：休眠、进攻、巡逻、侦察。逐只设置。 */
export const fixedEnemyIntents = ['hibernate', 'aggressive', 'patrolling', 'scout'] as const;
export type FixedEnemyIntent = (typeof fixedEnemyIntents)[number];
const defaultFixedEnemyIntent: FixedEnemyIntent = 'hibernate';

/** 定点敌人是不是侦察兵：与区域随机敌人同一个判断（`enemyTypeIsScout`），作者变体看它复制的原版块。 */
export function fixedEnemyIsScout(typeId: EnemyTypeReference, project?: Pick<MapProject, 'native'>): boolean {
    const variant = authoredEnemyReference(typeId),
        block = variant && authoredEnemyBlock(project, variant.id);
    return enemyTypeIsScout(officialEnemyType(String(block?.sourceId ?? typeId)));
}
export function fixedEnemyStartIntent(
    typeId: EnemyTypeReference,
    intent: FixedEnemyIntent = defaultFixedEnemyIntent,
    project?: Pick<MapProject, 'native'>
): FixedEnemyIntent {
    if (!fixedEnemyIntents.includes(intent)) return intent;
    // AddEnemyData preserves explicit aggression; role 5 remaps other population starts to Scout.
    if (fixedEnemyIsScout(typeId, project)) return intent === 'aggressive' ? intent : 'scout';
    if (intent !== 'scout') return intent;
    // 「侦察」只属于侦察兵：别的敌人存了它按默认的休眠写。
    console.info('map-fixed-enemy-scout-intent-dropped', {typeId, written: defaultFixedEnemyIntent});
    return defaultFixedEnemyIntent;
}
/** Correct the current document's previous universal sleeping default through the ordinary project reader. */
export function normalizeFixedEnemyIntents(project: MapProject): MapProject {
    if (!Array.isArray(project.rooms)) return project;
    const rooms = project.rooms.map(room => {
        if (!Array.isArray(room?.enemySpawns)) return room;
        const enemies = room.enemySpawns.map(enemy => {
            if (!isRecord(enemy) || !fixedEnemyIntents.includes(enemy.intent)) return enemy;
            const intent = fixedEnemyStartIntent(enemy.typeId, enemy.intent, project);
            return intent === enemy.intent ? enemy : {...enemy, intent};
        });
        return enemies.every((enemy, index) => enemy === room.enemySpawns[index]) ? room : {...room, enemySpawns: enemies};
    });
    return rooms.every((room, index) => room === project.rooms[index]) ? project : {...project, rooms};
}

/** 一个模型家族里能被定点生成的官方类型：游戏能当敌人跑的块（有平衡与移动块），主类型在前。
 *  定点生成直接调用原生刷怪，不经过区域人口表，所以这里不要求区域刷怪 role。 */
export function fixedEnemyTypes(family: unknown): readonly OfficialEnemyType[] {
    return familyEnemyTypes(family).filter(type => type.spawnable);
}
function defaultFixedEnemyType(family: unknown): string | null {
    return fixedEnemyTypes(family)[0]?.enemyId ?? null;
}

/** 一条定点诊断：`code` 是 `mapProject.<code>` 的键，`params` 填占位符。 */
export interface FixedPlacementProblem {
    code: string;
    path: string;
    params: Record<string, string | number>;
    severity?: 'warning';
}

const vector3 = (value: unknown): value is [number, number, number] => Array.isArray(value) && value.length === 3 && value.every(isFiniteNumber);
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

/** 类型必须为可生成的原版编号或实际作品块引用，并且来源属于预览用的模型家族。 */
export function fixedEnemyProblems(enemy: MapFixedEnemy, path = '', project?: Pick<MapProject, 'native'>, room?: MapRoom): FixedPlacementProblem[] {
    const problems: FixedPlacementProblem[] = [],
        at = (field: string) => (path ? `${path}.${field}` : field);
    if (!ID.test(String(enemy?.id ?? ''))) problems.push({code: 'id', path: at('id'), params: {field: 'enemy', id: String(enemy?.id)}});
    const variant = authoredEnemyReference(enemy?.typeId),
        block = variant && authoredEnemyBlock(project, variant.id);
    const typeId = variant ? String(block?.sourceId ?? '') : String(enemy?.typeId ?? ''),
        type = decimalEnemyId.test(typeId) ? officialEnemyType(typeId) : null;
    if (variant && !block) problems.push({code: 'enemy_type_variant_missing', path: at('typeId'), params: {id: variant.id}});
    if (!type || !type.spawnable) problems.push({code: 'fixed_enemy_type', path: at('typeId'), params: {typeId}});
    else if (type.family !== enemy.enemyId)
        problems.push({code: 'fixed_enemy_family', path: at('typeId'), params: {typeId, name: type.name, family: String(enemy.enemyId)}});
    if (!(fixedEnemyIntents as readonly string[]).includes(enemy?.intent))
        problems.push({code: 'fixed_enemy_intent', path: at('intent'), params: {intent: String(enemy?.intent)}});
    if (!vector3(enemy?.position)) problems.push({code: 'vector', path: at('position'), params: {field: 'enemy position'}});
    if (!isFiniteNumber(enemy?.yaw)) problems.push({code: 'finite_number', path: at('yaw'), params: {field: 'enemy yaw'}});
    // 敌人放在哪里就在哪里生成：不按地面、墙或房间边界检查位置（所有者裁定，合同 Q2）。
    return problems;
}

/** 物品种类：决定数量的含义与选择器分组。 */
const fixedItemCategories = ['resource', 'consumable', 'key', 'objective', 'carry', 'other'] as const;
export type FixedItemCategory = (typeof fixedItemCategories)[number];
/** 数量规则（§8.2c）：资源包是池比例（原版常见 (0,1]），消耗品是次数（`min..max` 是原版 `ConsumableAmmoMin..Max` 的常见次数，
 *  不是上下限，见 `fixedItemAmountAllowed`），其余写 0。 */
export type FixedItemAmountRule = {kind: 'ratio'} | {kind: 'count'; min: number; max: number} | {kind: 'none'};
export interface FixedItemCatalogEntry {
    itemId: number;
    name: string;
    publicName: string;
    category: FixedItemCategory;
    amount: FixedItemAmountRule;
}

/** 任务收集物（§8.2b）：定点件被任务按背包计数，与原版件一样算数。 */
export const fixedCollectionItemIds: readonly number[] = [128, 129, 147, 149, 150, 153, 165, 168, 169, 178];
/** 先排除的叙事道具（§8.2c）。 */
const fixedItemExcludedIds: readonly number[] = [171, 172, 177, 179, 180];
/** 区域钥匙卡的各种颜色：颜色由生成器给门分配，定点钥匙卡只写目标门，不按颜色指名（§8.2）。 */
const zoneKeycardItemIds: readonly number[] = [27, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94];
/** Bulkhead 钥匙只有一种，按物品编号指名。作者的定点 146 是把原版 `BulkheadKeyPlacements` 生成的钥匙
 *  挪到这里的点（见 `bulkheadKeys`），不生成新物品。 */
export const bulkheadKeyItemId = 146;
/** 原版物品块 133（Carry_HeavyFogRepeller）：唯一有开关状态的定点件。 */
export const fogRepellerItemId = 133;
/** A standard resource pool is 100 units; one use consumes 20. Package amounts remain pool shares. */
export const resourcePackUses = 5;
export const resourcePackAmountForUses = (uses: number): number => uses / resourcePackUses;
export const resourcePackUsesForAmount = (amount: number): number => Number((amount * resourcePackUses).toFixed(6));

const slotCategory = (block: NativeBlock): FixedItemCategory => {
    const id = block.persistentID,
        slot = block.inventorySlot;
    if (slot === 4) return 'resource';
    if (slot === 5) return 'consumable';
    if (id === bulkheadKeyItemId) return 'key';
    if (typeof id === 'number' && fixedCollectionItemIds.includes(id)) return 'objective';
    if (slot === 8 || String(block.name ?? '').startsWith('Carry_')) return 'carry';
    return 'other';
};

/** 选择器里的物品：原版 `ItemDataBlock` 中有拾取预制体的那些（排除装备），去掉叙事道具与各色区域钥匙卡。 */
export function fixedItemCatalog(itemBlocks: readonly NativeBlock[] | null | undefined): FixedItemCatalogEntry[] {
    const entries: FixedItemCatalogEntry[] = [];
    for (const block of itemBlocks ?? []) {
        const id = block.persistentID;
        if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || !Array.isArray(block.PickupPrefabs) || !block.PickupPrefabs.length) continue;
        if (fixedItemExcludedIds.includes(id) || nonFunctionalItemIds.includes(id) || zoneKeycardItemIds.includes(id)) continue;
        const category = slotCategory(block);
        const amount: FixedItemAmountRule =
            category === 'resource'
                ? {kind: 'ratio'}
                : category === 'consumable'
                  ? {kind: 'count', min: Math.max(0, Number(block.ConsumableAmmoMin) || 0), max: Math.max(0, Number(block.ConsumableAmmoMax) || 0)}
                  : {kind: 'none'};
        entries.push({itemId: id, name: String(block.name ?? id), publicName: String(block.publicName || block.name || id), category, amount});
    }
    return entries.sort((a, b) => fixedItemCategories.indexOf(a.category) - fixedItemCategories.indexOf(b.category) || a.itemId - b.itemId);
}

/** 一件物品在内容库里的事实：数量怎么算（资源包按满包次数，消耗品按原版次数）。 */
export function fixedItemUsesFacts(rule: FixedItemAmountRule): Record<string, unknown> {
    if (rule.kind === 'ratio') return {amount: 'share of a full pack (0 to 1)', usesPerFullPack: resourcePackUses};
    if (rule.kind === 'count') return {amount: 'uses', uses: rule.min === rule.max ? rule.max : [rule.min, rule.max]};
    return {};
}
/** 内容库的原版拾取物（`item_add` 的 `item`）：和放置面板同一份 `fixedItemCatalog`，名字、别名与一句说明来自原版物品名表
 *  （`data/catalogs/resources.json` 的 item 表，源头 `catalog/authoring/item-player-names.json`）。标签 `item:<种类>`、`source:vanilla`。 */
export function itemCatalogEntries(
    itemBlocks: readonly NativeBlock[] | null | undefined,
    names: ReadonlyMap<string, {name: string; nameZh?: string; aliases?: readonly string[]; summary?: {zh: string; en: string}}>
): CatalogEntry[] {
    return fixedItemCatalog(itemBlocks).map(row => {
        const named = names.get(String(row.itemId));
        return {
            kind: 'items',
            id: String(row.itemId),
            name: {zh: named?.nameZh ?? fixedItemName(row), en: named?.name ?? row.publicName},
            ...(named?.summary ? {summary: named.summary} : {}),
            tags: ['item:' + row.category, 'source:vanilla'],
            aliases: [...new Set([row.name, ...(named?.aliases ?? [])])],
            facts: fixedItemUsesFacts(row.amount),
            use: 'item_add item'
        };
    });
}

/** 一件新放下的物品的默认数量：资源包满包，消耗品取上限，其余 0。 */
export function defaultFixedItemAmount(rule: FixedItemAmountRule): number {
    return rule.kind === 'ratio' ? 1 : rule.kind === 'count' ? rule.max : 0;
}

/** 玩家认得的物品名：原版物品读 `mapPlacement.item.<编号>`（游戏自带中文名优先，同名的物品带颜色、阶段或外观后缀），
 *  自制消耗品与名表外的物品用它自己的名字。放置面板、区域添加、大纲与检查器都读这一句，不再显示英文数据块名或 #编号。 */
export function fixedItemName(entry: {itemId: number; publicName?: string; name?: string}): string {
    return nativeItemName(entry.itemId, entry.publicName || entry.name || String(entry.itemId));
}
/** 一件物品的使用次数说明，随机与定点两处同一句：资源包按满包次数，消耗品按原版 `ConsumableAmmoMin..Max`。 */
export function fixedItemUsesText(rule: FixedItemAmountRule): string {
    if (rule.kind === 'ratio') return t('mapPlacement.usesPack', {count: resourcePackUses});
    if (rule.kind === 'count' && rule.max > 0)
        return rule.min === rule.max ? t('mapPlacement.usesCount', {count: rule.max}) : t('mapPlacement.usesRange', {min: rule.min, max: rule.max});
    return t('mapPlacement.usesNone');
}
/** 原版敌人类型的叫法（当前语言）：`officialEnemyName`，同一种敌人有几种原版类型时带类型后缀（「白皮 · 刷怪」），不显示数据块名与编号。 */
export function fixedEnemyTypeLabel(typeId: unknown): string {
    const name = officialEnemyName(typeId);
    return name ? localized(name) : String(typeId);
}
/** 区域钥匙卡没有物品编号，数量恒为 0；Bulkhead 控制器就是它所在区域的那台 DC，也没有数量。 */
export function fixedItemAmountRule(item: MapFixedItem, catalog: readonly FixedItemCatalogEntry[] | null): FixedItemAmountRule | null {
    if (item.kind === 'container') return {kind: 'none'};
    if (isFixedTaskObject(item)) return {kind: 'none'};
    if (item.kind === 'door-key') return {kind: 'none'};
    if (item.kind === 'bulkhead-controller') return {kind: 'none'};
    return catalog?.find(entry => entry.itemId === item.itemId)?.amount ?? null;
}

/** 一层的定点 Bulkhead 钥匙行：遍历顺序与 `forge/bulkhead-keys.forge` 的行顺序同一套（`rooms → fixedItems`），
 *  第 k 行就是该层第 k 把原版钥匙的作者点。 */
function bulkheadKeyRows(project: Pick<MapProject, 'rooms' | 'zones' | 'native'>, layer: ObjectiveLayer): {zoneId: string; item: MapFixedItem}[] {
    const rows: {zoneId: string; item: MapFixedItem}[] = [];
    for (const room of project.rooms) {
        if (zoneLayer(project, room.zoneId) !== layer) continue;
        for (const item of room.fixedItems ?? []) if (item.kind === 'item' && item.itemId === bulkheadKeyItemId) rows.push({zoneId: room.zoneId, item});
    }
    return rows;
}
/** 一把原版隔离门钥匙（一个非空钥匙组）：`id` 是 `层:组序号`，`zoneIds` 是它的候选区域，`fixedItemId` 是认领它的定点 146
 *  （没有就是随机钥匙：原版把它放进候选区域里的某个资源容器，不挪动）。 */
export interface BulkheadKeyEntry {
    id: string;
    layer: ObjectiveLayer;
    index: number;
    zoneIds: string[];
    fixedItemId: string | null;
}
/** 一层的钥匙，是随机还是定点只由数据推出，不另存标记：每件定点 146 按次序认领第一把候选恰是它所在区域的钥匙
 *  （模组端也是按层与区域认领，见 `BulkheadKeyPlacement.cs`），没被认领的就是随机钥匙。 */
export function bulkheadKeys(project: Pick<MapProject, 'rooms' | 'zones' | 'native'>, layer: ObjectiveLayer): BulkheadKeyEntry[] {
    const groups = bulkheadKeyGroups(project, layer),
        claimed = new Map<number, string>();
    for (const {zoneId, item} of bulkheadKeyRows(project, layer)) {
        const index = groups.findIndex((group, at) => !claimed.has(at) && bulkheadGroupZoneIds(group).join() === zoneId);
        if (index >= 0) claimed.set(index, item.id);
    }
    return groups.flatMap((group, index) =>
        group.length ? [{id: `${layer}:${index}`, layer, index, zoneIds: bulkheadGroupZoneIds(group), fixedItemId: claimed.get(index) ?? null}] : []
    );
}
/** 一把随机钥匙：按 `层:组序号` 取，被定点 146 认领的不算。 */
function randomBulkheadKey(project: MapProject, id: string): BulkheadKeyEntry {
    const [layer, index] = id.split(':').map(Number);
    const key = bulkheadKeys(project, layer as ObjectiveLayer).find(row => row.index === index);
    if (!key || key.fixedItemId) throw Error('bulkhead_key_missing');
    return key;
}
/** 在区域里加一把随机隔离门钥匙：钥匙组写在区域所在层的数据上，候选只有这个区域（原版钥匙组只认主维度的区域）。 */
export function addRandomBulkheadKey(project: MapProject, zoneId: string): string {
    const layer = primaryZoneLayer(project, zoneId);
    if (layer === null) throw Error(t('authoringMessages.mapObjectiveLayers.key_zone_not_primary'));
    const groups = [...bulkheadKeyGroups(project, layer), ...bulkheadKeyGroupFor(zoneId)];
    writeBulkheadKeyGroups(project, layer, groups);
    return `${layer}:${groups.length - 1}`;
}
/** 把一把随机钥匙挪到另一个区域：同层原地改候选（身份不变），跨层则从原层撤掉、在新层补一组。返回它现在的身份。 */
export function moveRandomBulkheadKey(project: MapProject, id: string, zoneId: string): string {
    const key = randomBulkheadKey(project, id),
        layer = primaryZoneLayer(project, zoneId);
    if (layer === null) throw Error(t('authoringMessages.mapObjectiveLayers.key_zone_not_primary'));
    if (layer !== key.layer) {
        removeRandomBulkheadKey(project, id);
        return addRandomBulkheadKey(project, zoneId);
    }
    const groups = bulkheadKeyGroups(project, layer);
    groups[key.index] = bulkheadKeyGroupFor(zoneId)[0];
    writeBulkheadKeyGroups(project, layer, groups);
    return id;
}
export function removeRandomBulkheadKey(project: MapProject, id: string): void {
    const key = randomBulkheadKey(project, id),
        groups = bulkheadKeyGroups(project, key.layer);
    groups.splice(key.index, 1);
    writeBulkheadKeyGroups(project, key.layer, groups);
}
/** 让该层每件定点 146 都有一把以它所在区域为唯一候选的钥匙：已有的随机钥匙若恰在这个区域就直接认领；否则改写一把
 *  没被认领的钥匙的候选（`from` 是这件刚离开的区域，优先改写原来在那里的那把，所以挪动一件定点钥匙不会动到别的随机钥匙）。
 *  原版钥匙本来就生成在作者点所在的区域，模组再把它挪到作者点的位姿，不另外生成。没有空闲钥匙时什么都不写：
 *  凭空补一组就是凭空多出一把钥匙，这留给导出按 `bulkhead_key_excess` 点名。 */
function syncBulkheadKeyPoints(project: MapProject, layer: ObjectiveLayer, from?: string): void {
    const keys = bulkheadKeys(project, layer),
        claimed = new Set(keys.map(key => key.fixedItemId)),
        free = keys.filter(key => !key.fixedItemId),
        groups = bulkheadKeyGroups(project, layer);
    let changed = false;
    for (const row of bulkheadKeyRows(project, layer)) {
        if (claimed.has(row.item.id)) continue;
        const at = free.findIndex(key => from !== undefined && key.zoneIds.includes(from)),
            [pick] = free.splice(Math.max(at, 0), 1);
        if (!pick) continue;
        groups[pick.index] = bulkheadKeyGroupFor(row.zoneId)[0];
        changed = true;
    }
    if (changed) writeBulkheadKeyGroups(project, layer, groups);
}

/** 定点物品判定要读的工程部分：门的钥匙、以及 Bulkhead 控制器与钥匙要核对的层数据与房间归属。 */
export type FixedItemProject = Pick<MapProject, 'doors' | 'rooms' | 'zones' | 'native'>;
/** 区域里有没有控制器行（一台 DC）。 */
const controllerRowIn = (project: FixedItemProject, zoneId: string, layer: ObjectiveLayer) =>
    bulkheadControllerRows(project, layer).some(row => isRecord(row.ZoneIndex) && row.ZoneIndex.$ref === 'zone' && row.ZoneIndex.id === zoneId);
/** 区域在不在它那层的主维度布局里（DC 只放在主维度，原版只按主维度区域解析控制器行）。 */
const primaryZone = (project: FixedItemProject, zoneId: string): ObjectiveLayer | null => {
    const layer = zoneLayer(project, zoneId),
        zone = project.zones.find(row => row.id === zoneId);
    return layer !== null && zone && primaryLayerLayout(project, layer)?.id === zone.layoutId ? layer : null;
};

/** 一件定点物品的毛病。`catalog` 为 null 时只查形状（工程校验读不到原版物品表）；检查器与导出闸门
 *  带上物品表，再查编号是否可拾取、数量是否符合该种类的规则。Bulkhead 控制器多三条房间归属规则：
 *  所在区域在主维度、那个区域有控制器行、同一区域只有一个控制器点。定点 146 多两条：
 *  所在层有非空钥匙组、该层件数不超过非空钥匙组数。两者都用 `room` 判断房间归属，缺省时按物品 id
 *  在工程里找它的房间，找不到就只查这一件自己的字段。 */
export function fixedItemProblems(
    project: FixedItemProject,
    item: MapFixedItem,
    catalog: readonly FixedItemCatalogEntry[] | null,
    path = '',
    room?: MapRoom
): FixedPlacementProblem[] {
    const problems: FixedPlacementProblem[] = [],
        at = (field: string) => (path ? `${path}.${field}` : field);
    room ??= project.rooms.find(row => row.fixedItems?.some(entry => entry.id === item.id));
    problems.push(...taskContainerProblems(project, item, room, catalog, path), ...objectiveCargoProblems(project, item, room, path));
    if (!ID.test(String(item?.id ?? ''))) problems.push({code: 'id', path: at('id'), params: {field: 'item', id: String(item?.id)}});
    if (!vector3(item?.position)) problems.push({code: 'vector', path: at('position'), params: {field: 'item position'}});
    if (!isFiniteNumber(item?.yaw)) problems.push({code: 'finite_number', path: at('yaw'), params: {field: 'item yaw'}});
    if (!isFiniteNumber(item?.amount) || item.amount < 0)
        problems.push({code: 'fixed_item_amount', path: at('amount'), params: {amount: String(item?.amount)}});
    // 计数组只在发电机上：模组只认带放入槽的行上的组名，组名规则与其他放置物相同。
    if (item?.group !== undefined && (!fixedItemHasReceptacle(item) || !mapObjectGroupValid(item.group)))
        problems.push({code: 'fixed_item_group', path: at('group'), params: {}});
    // 位置不查地面、墙或房间边界（所有者裁定：放哪就是哪）。「不在地面上」只在编辑时由平面图提示（`fixedGroundProblem`）。
    if (item?.containerId !== undefined) {
        const owner = room ?? project.rooms.find(row => row.fixedItems?.some(entry => entry.id === item.id));
        const boxes = project.rooms.flatMap(row =>
            (row.fixedItems ?? []).filter(entry => entry.id === item.containerId).map(entry => ({room: row, item: entry}))
        );
        if ((item.kind !== 'item' && item.kind !== 'door-key') || (item.kind === 'item' && item.itemId === bulkheadKeyItemId))
            problems.push({code: 'fixed_container_recipient', path: at('containerId'), params: {}});
        else if (boxes.length !== 1 || boxes[0]!.item.kind !== 'container')
            problems.push({code: 'fixed_container_missing', path: at('containerId'), params: {}});
        else if (owner && boxes[0]!.room.zoneId !== owner.zoneId) problems.push({code: 'fixed_container_zone', path: at('containerId'), params: {}});
        else {
            const box = boxes[0]!.item;
            const count = project.rooms.flatMap(row => row.fixedItems ?? []).filter(entry => entry.id !== item.id && entry.containerId === box.id).length + 1;
            // Native prefab storage arrays: BoxWeakLock=3, LockerWeakLock=6 (build 20403457).
            const slots = box.kind === 'container' && box.containerType === 'box' ? 3 : 6;
            if (count > slots) problems.push({code: 'fixed_container_full', path: at('containerId'), params: {count, slots}});
        }
    }
    if (item?.kind === 'container') {
        if (item.containerType !== 'box' && item.containerType !== 'locker')
            problems.push({code: 'fixed_container_type', path: at('containerType'), params: {}});
        if (item.amount !== 0) problems.push({code: 'fixed_item_amount', path: at('amount'), params: {amount: String(item.amount)}});
    } else if (item && isFixedTaskObject(item)) {
        problems.push(...fixedTaskObjectProblems(project, item, path, room));
    } else if (item?.kind === 'door-key') {
        const door = project.doors.find(row => row.id === item.doorId);
        if (!door) problems.push({code: 'fixed_item_door', path: at('doorId'), params: {door: String(item.doorId)}});
        else if (!door.keyRequired) problems.push({code: 'fixed_item_door_key', path: at('doorId'), params: {door: door.name}});
        if (item.amount !== 0) problems.push({code: 'fixed_item_amount', path: at('amount'), params: {amount: String(item.amount)}});
    } else if (item?.kind === 'bulkhead-controller') {
        if (item.amount !== 0) problems.push({code: 'fixed_item_amount', path: at('amount'), params: {amount: String(item.amount)}});
        const owner = room ?? project.rooms.find(row => row.fixedItems?.some(candidate => candidate.id === item.id));
        if (owner) {
            const layer = primaryZone(project, owner.zoneId),
                name = String(owner.name || owner.id);
            if (layer === null) problems.push({code: 'bulkhead_controller_zone', path: at('id'), params: {room: name}});
            else if (!controllerRowIn(project, owner.zoneId, layer)) problems.push({code: 'bulkhead_controller_missing', path: at('id'), params: {room: name}});
        }
    } else if (item?.kind === 'item') {
        if (item.startsOff !== undefined && (typeof item.startsOff !== 'boolean' || item.itemId !== fogRepellerItemId))
            problems.push({code: 'fixed_item_start_state', path: at('startsOff'), params: {}});
        if (item.reference !== undefined)
            try {
                validateWeaponReferences([item.reference]);
            } catch {
                problems.push({code: 'game_document', path: at('reference'), params: {detail: t('mapInspector.itemSource.invalid')}});
            }
        if (!Number.isSafeInteger(item.itemId) || item.itemId <= 0)
            problems.push({code: 'fixed_item_unknown', path: at('itemId'), params: {itemId: String(item.itemId)}});
        else if (catalog) {
            const rule = fixedItemAmountRule(item, catalog);
            if (!rule) problems.push({code: 'fixed_item_unknown', path: at('itemId'), params: {itemId: item.itemId}});
            else if (isFiniteNumber(item.amount) && !fixedItemAmountAllowed(rule, item.amount))
                problems.push({code: 'fixed_item_amount', path: at('amount'), params: {amount: item.amount}});
            else if (rule.kind === 'count' && (item.amount < rule.min || item.amount > rule.max))
                problems.push({
                    code: 'fixed_item_uses_unusual',
                    path: at('amount'),
                    params: {amount: item.amount, min: rule.min, max: rule.max},
                    severity: 'warning'
                });
            else if (rule.kind === 'ratio' && item.amount > 1)
                problems.push({code: 'fixed_item_pack_over_full', path: at('amount'), params: {percent: Math.round(item.amount * 100)}, severity: 'warning'});
        }
        // Bulkhead 钥匙（146）只由原版 `BulkheadKeyPlacements` 生成：作者点是把原版钥匙挪到这里的点，数量走
        // 这条物品自己的规则（`key` 类是 0）。所在层要有非空钥匙组（原版钥匙组可以在任何一层，例如 R7B2 的次要层），
        // 该层的定点件数不能超过非空钥匙组数——多出来的点没有对应的原版钥匙可挪。
        if (item.itemId === bulkheadKeyItemId) {
            const owner = room ?? project.rooms.find(row => row.fixedItems?.some(candidate => candidate.id === item.id));
            if (owner) {
                const layer = zoneLayer(project, owner.zoneId);
                if (layer === null) problems.push({code: 'bulkhead_key_layer', path: at('id'), params: {room: owner.name || owner.id}});
                else if (bulkheadKeyGroupCount(project, layer) === 0) problems.push({code: 'bulkhead_key_group', path: at('id'), params: {layer}});
                else {
                    const count = bulkheadKeyRows(project, layer).filter(row => row.item.id !== item.id).length + 1;
                    const groups = bulkheadKeyGroupCount(project, layer);
                    if (count > groups) problems.push({code: 'bulkhead_key_excess', path: at('id'), params: {layer, count, groups}});
                }
            }
        }
    }
    return problems;
}
/** 定点物品数量的硬边界只有游戏侧读得进去的那些（ForgeMap `FixedPlacement.AmountRefusal`）：数量是 0 到 Single 上限的
 *  有限数；资源包的池比例乘 100 后仍须是有限的原生弹药点，消耗品是整数次数，其余写 0。原版常见范围不是边界：
 *  资源包超过 1、消耗品超出 `ConsumableAmmoMin..Max` 都照常导出，`fixedItemProblems` 各给一条提示。 */
export const maximumFixedItemAmount = nativeSingleMax;
export function fixedItemAmountAllowed(rule: FixedItemAmountRule, amount: number): boolean {
    if (!Number.isFinite(amount) || amount < 0 || amount > maximumFixedItemAmount) return false;
    if (rule.kind === 'ratio') return Number.isFinite(Math.fround(amount * 100));
    if (rule.kind === 'count') return Number.isInteger(amount);
    return amount === 0;
}

const makeId = (prefix: string) => prefix + ':' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
const roomOf = (project: MapProject, roomId: string): MapRoom => {
    const room = project.rooms.find(row => row.id === roomId);
    if (!room) throw Error('Room is missing: ' + roomId);
    return room;
};
/** 没给落点时的位置：读得出地面就是默认空地，读不出就放在房间平面中心、高度 0——放置不因地面读不出而失败（所有者裁定）。 */
export const dropPoint = (room: MapRoom, skip = 0): number[] => {
    try {
        return defaultGroundPoint(room, undefined, skip);
    } catch {
        return [0, 0, 0];
    }
};
/** 没给落点的定点敌人：铺开在整间房的地面上（离已放的各只最远），读不出地面时同 {@link dropPoint} 落在房间平面中心。 */
export const spreadDropPoint = (room: MapRoom, taken: readonly (readonly number[])[]): number[] => {
    const ground = placementGround(room),
        found = ground ? spreadGroundPoint(ground, taken) : null;
    if (found) return found;
    console.warn(`Placement: room ${room.id} has no loaded free floor, so the object goes to the room centre [0, 0, 0].`);
    return [0, 0, 0];
};
const point = (position: readonly number[]): number[] => {
    if (!vector3(position)) throw Error('Invalid position');
    return [...position];
};

/** 放一只定点敌人：类型缺省取模型家族主类型，意图缺省休眠。区域随机预算不受影响。 */
export function placeFixedEnemy(
    project: MapProject,
    roomId: string,
    family: string,
    position?: readonly number[],
    typeId: EnemyTypeReference | null = defaultFixedEnemyType(family)
): string {
    const room = roomOf(project, roomId);
    if (!typeId) throw Error('No spawnable official enemy type for model family: ' + family);
    const enemy: MapFixedEnemy = {
        id: makeId('enemy'),
        enemyId: family,
        typeId: deepCopyForgeJson(typeId),
        intent: fixedEnemyStartIntent(typeId, defaultFixedEnemyIntent, project),
        position: point(position ?? dropPoint(room)),
        yaw: 0
    };
    const problems = fixedEnemyProblems(enemy, '', project, room);
    if (problems.length) throw Error(problems.map(row => row.code).join(', '));
    room.enemySpawns.push(enemy);
    return enemy.id;
}
/** 作品当定点敌人放进房间（「放进关卡 → 定点敌人」与 `enemy.place` 共用）：装好作品整组块，按作品来源类型的家族放 count 只，返回它们的编号。 */
export function useFixedEnemy(project: MapProject, variant: AuthoredEnemyVariant, roomId: string, count: number, position: number[], yaw: number): string[] {
    if (!Number.isSafeInteger(count) || count < 1 || !Number.isFinite(yaw)) throw Error(t('mapProject.number', {field: t('useInLevel.count')}));
    installAuthoredEnemy(project, variant);
    const source = officialEnemyType(String(variant.enemy.sourceId)),
        family = source?.family;
    if (!family || !source.spawnable) throw Error(t('useInLevel.fixedUnsupported'));
    const ids: string[] = [];
    for (let index = 0; index < count; index++) {
        const id = placeFixedEnemy(project, roomId, family, position, {$ref: 'block', id: variant.blockId});
        const placed = project.rooms.find(room => room.id === roomId)!.enemySpawns.find(enemy => enemy.id === id)!;
        placed.yaw = yaw;
        ids.push(id);
    }
    return ids;
}
/** 把一只定点敌人挪到另一个房间（可跨区域：定点敌人与区域预算无关）。位置是房间发布帧：不给新位置时原样随它进新房间。 */
export function moveFixedEnemy(project: MapProject, spawnId: string, targetRoomId: string, position?: readonly number[]): void {
    const source = project.rooms.find(room => room.enemySpawns.some(spawn => spawn.id === spawnId)),
        target = roomOf(project, targetRoomId);
    if (!source) throw Error('Fixed enemy is missing: ' + spawnId);
    const spawn = source.enemySpawns.find(row => row.id === spawnId);
    if (!spawn) throw Error('Fixed enemy is missing: ' + spawnId);
    const next = {...spawn, position: point(position ?? spawn.position)};
    source.enemySpawns = source.enemySpawns.filter(row => row.id !== spawnId);
    target.enemySpawns.push(next);
}
/** Claim one original Type 7 task battery. Repeating the claim moves the same author object. */
export function placeFixedObjectiveBattery(
    project: MapProject,
    roomId: string,
    role: {layer: 0 | 1 | 2; chainId?: string; index: number; containerId: string},
    position?: readonly number[]
): string {
    if (!isRecord(role) || !Object.keys(role).every(key => ['layer', 'chainId', 'index', 'containerId'].includes(key))) throw Error('fixed_cargo_role');
    const {containerId, ...objectiveCargo} = role;
    return placeFixedItem(project, roomId, {kind: 'item', itemId: 131, amount: 0, objectiveCargo, containerId}, position);
}
export function setFixedContainerLock(project: MapProject, itemId: string, lock: import('./map-types.ts').MapFixedContainerLock): void {
    const matches = project.rooms.flatMap(room => room.fixedItems ?? []).filter(item => item.id === itemId);
    if (matches.length !== 1 || matches[0].kind !== 'container') throw Error('fixed_container_missing');
    const problems = fixedItemProblems(project, {...matches[0], lock}, null).filter(row => row.severity !== 'warning');
    if (problems.length) throw Error(problems.map(row => row.code).join(', '));
    matches[0].lock = deepCopyForgeJson(lock);
}
export type FixedItemChoice =
    | {
          kind: 'item';
          itemId: number;
          amount: number;
          reference?: Extract<MapFixedItem, {kind: 'item'}>['reference'];
          objectiveCargo?: Extract<MapFixedItem, {kind: 'item'}>['objectiveCargo'];
          containerId?: string;
          startsOff?: boolean;
      }
    | {kind: 'door-key'; doorId: string}
    | {kind: 'container'; containerType: 'box' | 'locker'; lock?: Extract<MapFixedItem, {kind: 'container'}>['lock']}
    | {kind: 'bulkhead-controller'}
    | MapFixedTaskObject;
/** 放一件定点物品：普通物品按编号与数量，区域钥匙卡只写目标门，Bulkhead 控制器放进房间所在的区域。
 *  一个区域只有一台控制器（原版没有同区两台，模组端也按区域唯一匹配）：区域里已有作者点时是把它挪过去；
 *  区域里已有控制器行（原版生成的那台）时作者点就是它；都没有时新建一行，它开的门由区域拓扑推出。 */
export function placeFixedItem(project: MapProject, roomId: string, choice: FixedItemChoice, position?: readonly number[]): string {
    if (choice.kind === 'item' && choice.objectiveCargo !== undefined) {
        const matches = project.rooms
            .flatMap(room => room.fixedItems ?? [])
            .filter(
                item => item.kind === 'item' && item.objectiveCargo && objectiveCargoKey(item.objectiveCargo) === objectiveCargoKey(choice.objectiveCargo!)
            );
        if (matches.length > 1) throw Error('fixed_cargo_duplicate');
        const existing = matches[0];
        if (existing) {
            const target = roomOf(project, roomId),
                next = {...existing, containerId: choice.containerId, position: point(position ?? existing.position)};
            const problems = fixedItemProblems(project, next, null, '', target).filter(row => row.severity !== 'warning');
            if (problems.length) throw Error(problems.map(row => row.code).join(', '));
            for (const room of project.rooms)
                if (room.fixedItems?.some(item => item.id === existing.id)) room.fixedItems = room.fixedItems.filter(item => item.id !== existing.id);
            (target.fixedItems ??= []).push(next);
            return next.id;
        }
    }
    if (isFixedTaskObject(choice)) {
        const key = fixedTaskRoleKey(choice);
        const existing = project.rooms.flatMap(room => room.fixedItems ?? []).find(item => isFixedTaskObject(item) && fixedTaskRoleKey(item) === key);
        if (existing && isFixedTaskObject(existing)) {
            const target = roomOf(project, roomId);
            // 放一个角色是「把这一台放进房间」；终端属于自己的区域，别的区域的房间不收它（要换区用 `moveFixedItem` 搬走整台）。
            if (existing.kind === 'terminal' && existing.role.zoneId !== target.zoneId) throw Error('fixed_object_room_zone');
            const restore = pinFixedTaskObjectZone(project, existing, target);
            try {
                moveFixedItem(project, existing.id, roomId, position);
                return existing.id;
            } catch (error) {
                restore();
                throw error;
            }
        }
    }
    if (choice.kind === 'door-key') {
        const existing = project.rooms.flatMap(room => room.fixedItems ?? []).find(item => item.kind === 'door-key' && item.doorId === choice.doorId);
        if (existing) {
            moveFixedItem(project, existing.id, roomId, position);
            return existing.id;
        }
    }
    if (choice.kind === 'bulkhead-controller') {
        const zoneId = roomOf(project, roomId).zoneId;
        const existing = project.rooms
            .filter(room => room.zoneId === zoneId)
            .flatMap(room => room.fixedItems ?? [])
            .find(item => item.kind === 'bulkhead-controller');
        if (existing) {
            moveFixedItem(project, existing.id, roomId, position);
            return existing.id;
        }
        if (primaryZone(project, zoneId) === null) throw Error('bulkhead_controller_zone');
    }
    const room = roomOf(project, roomId),
        base = {id: makeId(choice.kind === 'bulkhead-controller' ? 'controller' : 'item'), position: point(position ?? dropPoint(room)), yaw: 0};
    const item: MapFixedItem = isFixedTaskObject(choice)
        ? {...base, ...deepCopyForgeJson(choice), amount: 0}
        : choice.kind === 'container'
          ? {...base, ...deepCopyForgeJson(choice), amount: 0}
          : choice.kind === 'door-key'
            ? {...base, kind: 'door-key', doorId: choice.doorId, amount: 0}
            : choice.kind === 'bulkhead-controller'
              ? {...base, kind: 'bulkhead-controller', amount: 0}
              : {
                    ...base,
                    kind: 'item',
                    itemId: choice.itemId,
                    amount: choice.amount,
                    ...(choice.reference ? {reference: deepCopyForgeJson(choice.reference)} : {}),
                    ...(choice.objectiveCargo !== undefined ? {objectiveCargo: deepCopyForgeJson(choice.objectiveCargo)} : {}),
                    ...(choice.containerId !== undefined ? {containerId: choice.containerId} : {}),
                    ...(choice.startsOff !== undefined ? {startsOff: choice.startsOff} : {})
                };
    // 原版要有控制器行才生成控制器：区域里还没有行时先建一行，作者点由模组在建扫描之前挪过去。
    const hadRow = item.kind === 'bulkhead-controller' && controllerRowIn(project, room.zoneId, primaryZone(project, room.zoneId)!);
    if (item.kind === 'bulkhead-controller' && !hadRow) addBulkheadControllerRow(project, room.zoneId);
    const restore = isFixedTaskObject(item)
        ? pinFixedTaskObjectZone(project, item, room)
        : item.kind === 'bulkhead-controller' && !hadRow
          ? () => {
                removeBulkheadControllerRow(project, room.zoneId);
            }
          : () => {};
    const problems = fixedItemProblems(project, item, null, '', room).filter(problem => problem.severity !== 'warning');
    if (problems.length) {
        restore();
        throw Error(problems.map(problem => problem.code).join(', '));
    }
    (room.fixedItems ??= []).push(item);
    if (item.kind === 'door-key') syncFixedDoorKeyZones(project, item.doorId);
    // Bulkhead 钥匙同理：作者点认领所在区域里的一把钥匙，没有就改写一把没被认领的，原版钥匙本来就生成在这里，
    // 模组只负责把它挪到作者点。
    if (item.kind === 'item' && item.itemId === bulkheadKeyItemId) {
        const layer = zoneLayer(project, room.zoneId);
        if (layer !== null) syncBulkheadKeyPoints(project, layer);
    }
    return item.id;
}
/** 把一件定点物品挪到另一个房间：不给新位置时房间发布帧里的位置原样保留，不重设到新房间的默认落点。
 *  编辑器的拖动、区域间转移和程序化搬迁都走这一个函数。终端挪进另一个区域的房间时，它的摆放行（命令、日志、事件）
 *  连同引用它的记录一起搬到目标区域（`map-terminal-transfer.ts`）：目标区域不能收（禁用终端、有特定终端表、已有同身份的行）
 *  就整次拒绝，工程不变。 */
export function moveFixedItem(project: MapProject, itemId: string, targetRoomId: string, position?: readonly number[]): void {
    const source = project.rooms.find(room => room.fixedItems?.some(item => item.id === itemId)),
        target = roomOf(project, targetRoomId);
    if (!source) throw Error('Fixed item is missing: ' + itemId);
    const sourceItems = source.fixedItems;
    if (!sourceItems) throw Error('Fixed item is missing: ' + itemId);
    const item = sourceItems.find(row => row.id === itemId);
    if (!item) throw Error('Fixed item is missing: ' + itemId);
    const next = {...item, position: point(position ?? item.position)};
    const transfer =
        next.kind === 'terminal' && next.role.zoneId !== target.zoneId
            ? planTerminalTransfer(project, next.role.zoneId, target.zoneId, new Set([next.role.placementId]))
            : null;
    if (transfer && next.kind === 'terminal') next.role = {...next.role, zoneId: target.zoneId};
    // 定点 146 只能挪到有原版钥匙组、且那一层还有空组给它的层里。控制器跨区挪动时它那一行跟着走
    // （目标区域已有一台时 `moveBulkheadControllerRow` 拒绝，工程不变），开的门随新区域的拓扑重新推出。
    const rowMoved = next.kind === 'bulkhead-controller' && source.zoneId !== target.zoneId;
    if (rowMoved) {
        if (primaryZone(project, target.zoneId) === null) throw Error('bulkhead_controller_zone');
        moveBulkheadControllerRow(project, source.zoneId, target.zoneId);
    }
    if (
        item.containerId !== undefined ||
        isFixedTaskObject(item) ||
        item.kind === 'bulkhead-controller' ||
        (item.kind === 'item' && item.itemId === bulkheadKeyItemId)
    ) {
        const problems = fixedItemProblems(transfer ? projectTerminalTransfer(project, transfer) : project, next, null, '', target).filter(
            problem => problem.severity !== 'warning'
        );
        if (problems.length) {
            if (rowMoved) moveBulkheadControllerRow(project, target.zoneId, source.zoneId);
            throw Error(problems.map(problem => problem.code).join(', '));
        }
    }
    const targetLayer = zoneLayer(project, target.zoneId);
    if (transfer) applyTerminalTransfer(project, transfer);
    source.fixedItems = sourceItems.filter(row => row.id !== itemId);
    (target.fixedItems ??= []).push(next);
    if (next.kind === 'container')
        for (const child of project.rooms.flatMap(room => room.fixedItems ?? []).filter(row => row.containerId === next.id))
            moveFixedItem(project, child.id, targetRoomId, next.position);
    if (next.kind === 'door-key') syncFixedDoorKeyZones(project, next.doorId);
    // 作者点挪到新区域：目标层让它认领一把钥匙（优先改写它原来那把）；源层那把钥匙留在原区域，变回随机钥匙。
    if (next.kind === 'item' && next.itemId === bulkheadKeyItemId && targetLayer !== null) syncBulkheadKeyPoints(project, targetLayer, source.zoneId);
}
/** The door's key locations and fixed card instances share the same zone membership. */
export function syncFixedDoorKeyZones(project: MapProject, doorId: string): void {
    const door = project.doors.find(row => row.id === doorId),
        key = project.pickups.find(row => row.id === door?.keyId);
    if (key)
        key.candidateZoneIds = [
            ...new Set(project.rooms.filter(room => room.fixedItems?.some(item => item.kind === 'door-key' && item.doorId === doorId)).map(room => room.zoneId))
        ];
}
/** 门被删除或不再要钥匙时，指向它的定点钥匙卡没有目标：由调用方决定删或改，这里只列出来。 */
export function fixedKeysForDoor(project: MapProject, doorId: string): {roomId: string; itemId: string}[] {
    return project.rooms.flatMap(room =>
        (room.fixedItems ?? []).filter(item => item.kind === 'door-key' && item.doorId === doorId).map(item => ({roomId: room.id, itemId: item.id}))
    );
}

/** 定点敌人的属性页：换类型（原版类型或本关敌人作品块）时初始状态跟着类型重算，再写给定的初始状态。检查器、多选与 `enemy.set` 共用。 */
export function setFixedEnemy(
    project: MapProject,
    enemyId: string,
    patch: {typeId?: EnemyTypeReference; intent?: FixedEnemyIntent; scoutWave?: string | null}
): void {
    const enemy = project.rooms.flatMap(room => room.enemySpawns).find(row => row.id === enemyId);
    if (!enemy) throw Error('fixed_enemy_missing');
    if (patch.typeId !== undefined) {
        enemy.typeId = patch.typeId;
        enemy.intent = fixedEnemyStartIntent(enemy.typeId, enemy.intent, project);
        if (!fixedEnemyIsScout(enemy.typeId, project) && enemy.intent !== 'scout') delete enemy.scoutWave;
    }
    if (patch.intent !== undefined) enemy.intent = patch.intent;
    if (patch.scoutWave === null) delete enemy.scoutWave;
    else if (patch.scoutWave !== undefined) enemy.scoutWave = patch.scoutWave;
}
/** 定点物品属性页的各项（数量、开局关着、容器类型、只收任务物、放进哪个容器、隐藏外观、放入槽收哪些、计数组）：
 *  只改给出的项，`null` 去掉该项。检查器与 `item.set` 共用；任务电池换容器走 `placeFixedObjectiveBattery`。 */
export interface FixedItemPatch {
    amount?: number;
    startsOff?: boolean;
    containerType?: 'box' | 'locker';
    taskItemsOnly?: boolean;
    containerId?: string | null;
    hideBody?: boolean;
    accepts?: readonly number[];
    group?: string | null;
}
export function setFixedItem(project: MapProject, itemId: string, patch: FixedItemPatch): void {
    const room = project.rooms.find(row => row.fixedItems?.some(item => item.id === itemId)),
        item = room?.fixedItems?.find(row => row.id === itemId);
    if (!room || !item) throw Error('fixed_item_missing');
    if (patch.amount !== undefined) item.amount = patch.amount;
    if (patch.startsOff !== undefined) {
        if (item.kind !== 'item') throw Error('fixed_item_starts_off_kind');
        if (patch.startsOff) item.startsOff = true;
        else delete item.startsOff;
    }
    if (patch.containerType !== undefined || patch.taskItemsOnly !== undefined) {
        if (item.kind !== 'container') throw Error('fixed_item_container_kind');
        if (patch.containerType !== undefined) item.containerType = patch.containerType;
        if (patch.taskItemsOnly !== undefined) item.taskItemsOnly = patch.taskItemsOnly;
    }
    if (patch.containerId !== undefined) {
        if (item.kind === 'item' && item.objectiveCargo) {
            if (patch.containerId === null) throw Error('fixed_cargo_needs_container');
            placeFixedObjectiveBattery(project, room.id, {...item.objectiveCargo, containerId: patch.containerId}, item.position);
        } else if (item.kind !== 'item' && item.kind !== 'door-key') throw Error('fixed_item_container_target');
        else if (patch.containerId === null) delete item.containerId;
        else item.containerId = patch.containerId;
    }
    if (patch.hideBody !== undefined) {
        if (patch.hideBody) item.hideBody = true;
        else delete item.hideBody;
    }
    if (patch.accepts !== undefined || patch.group !== undefined) {
        if (!fixedItemHasReceptacle(item)) throw Error('fixed_item_receptacle');
        if (patch.accepts !== undefined) {
            if (patch.accepts.length) item.accepts = [...new Set(patch.accepts)];
            else delete item.accepts;
        }
        if (patch.group !== undefined) {
            const name = patch.group === null ? undefined : patch.group.trim() || undefined;
            if (name) item.group = name;
            else delete item.group;
        }
    }
}
