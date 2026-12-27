/** 定点放置的包文档：定点物品写 `forge/fixed-items.forge`，
 *  定点敌人写 `forge/fixed-enemies.forge`，定点卵荚写 `forge/fixed-sacks.forge`，Bulkhead 控制器写 `forge/bulkhead-controllers.forge`（原版生成器在作者点上直接建出控制器），Bulkhead 钥匙（146）写 `forge/bulkhead-keys.forge`（原版 `BulkheadKeyPlacements` 先生成钥匙，模组只把它挪到作者点），维度落点写 `forge/dimension-landings.forge`（模组把它注册进目标维度的出生点）。这些都是**关卡生成阶段**由模组放下的数据（§8.3：生成期放置，检查点
 *  走原版状态回滚，不重新生成），不是行为图：网站只写位置、朝向、数量与意图，没有「电梯落地」这种时机。
 *
 *  每行的 `room` 是 `map-room-locators.ts` 推导的房间定位符，与触发区、`forge-project.forge` 的房间引用读同一份；
 *  工程存的就是游戏坐标：位置是预制体根 Unity 局部（米），yaw 是绕 +Y 的 Unity 度数，原样写进 `p_u` 与 `yaw_u`。房间定位不到、物品或敌人本身不合法，导出都在这里停下，不写半份文档。 */
import {formatVersion} from '../forge-version.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import {dimensionLandingSlots, landingFloor} from './map-dimension-landings.ts';
import {finiteSingle} from './map-room-point.ts';
import {bulkheadKeyItemId, fixedEnemyStartIntent, fixedItemCatalog, fixedItemProblems, type FixedPlacementProblem} from './map-fixed-placement.ts';
import {zoneLayer} from './map-objective-layers.ts';
import {mapObjectDoorAddress, mapObjectLevelZoneAddress} from './map-object-address.ts';
import {zoneForDoor} from './map-zone-tree.ts';
import type {NativeBindings} from './map-native-codec.ts';
import type {RuntimeRoomLocator} from './map-balance-report.ts';
import type {PlacementRoom} from './map-room-locators.ts';
import type {MapProject, MapRoom, NativeBlock, NativeRoomTemplate, MapFixedContainerLock, MapFixedTaskObject} from './map-types.ts';
import type {RoomPoseVector} from './room-pose.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {fixedItemHasReceptacle, isFixedTaskObject, fixedTaskObjective} from './map-fixed-task-objects.ts';
import {authoredEnemyReference} from './map-enemy-mounts.ts';
import {mapSpawnRuleDocumentPath, spawnRuleDocument} from './map-spawn-rules.ts';
import {generatorAuthorKey} from '../map-object-address.ts';
import {isRecord, jsonFileText as json} from '../json.ts';

export const mapFixedItemDocumentPath = mapPluginFolder + '/forge/fixed-items.forge';
export const mapFixedEnemyDocumentPath = mapPluginFolder + '/forge/fixed-enemies.forge';
const mapFixedSackDocumentPath = mapPluginFolder + '/forge/fixed-sacks.forge';
/** Bulkhead 控制器文档：模组端读它，让原版生成器在作者点上直接建出控制器（`FixedFunctionPoints.cs`）。 */
export const mapFixedBulkheadControllerDocumentPath = mapPluginFolder + '/forge/bulkhead-controllers.forge';
/** Bulkhead 钥匙文档：作者的定点 146 是把原版生成的钥匙挪到这里的点，这份文档写作者点的位姿与所在层。 */
export const mapFixedBulkheadKeyDocumentPath = mapPluginFolder + '/forge/bulkhead-keys.forge';
/** 维度落点文档：模组端 `FixedPlacementSession.RegisterLandings` 读它，把作者点注册进目标维度的出生点。 */
export const mapDimensionLandingDocumentPath = mapPluginFolder + '/forge/dimension-landings.forge';
/** 定点卵荚的原版块：`StaticSpawn` 6 `Respawner_Sack`（`FixedPlacementContract.cs` 的 `RespawnerSackBlockId`）。 */
const respawnerSackStaticSpawnId = 6;

/** 一关在包里的一面：`reference` 是关卡槽位拼写（与 `level` 挂载、触发区同一种），`rooms` 是这关能换算位姿的
 *  房间，`bindings` 是编译出的原生绑定（钥匙卡目标门的地图对象地址从它来）。 */
export interface FixedPlacementLevel {
    id: string;
    reference: string;
    rooms: ReadonlyMap<string, PlacementRoom>;
    project: MapProject;
    bindings: NativeBindings;
    exportedIds?: ReadonlyMap<string, number>;
}

/** 行的字段拼写是跨仓合同（模组 `pp-mod-place` 按它读，未知字段整份拒绝）：`locator` 房间定位符、`p_u` 预制体根
 *  Unity 局部位置、`yaw_u` 度。物品行要么写 `itemId`，要么（区域钥匙卡）写 `targetDoor` 门地址，不同时出现。 */
type FixedItemPackageRow = {id: string; level: string; locator: RuntimeRoomLocator; p_u: number[]; yaw_u: number; amount: number; containerId?: string} & (
    | {itemId: number; objectiveCargo?: {layer: 0 | 1 | 2; chainIndex: number; index: number; count: number}; startsOff?: true}
    | {targetDoor: string}
    | {kind: 'container'; containerType: 'box' | 'locker'; taskItemsOnly?: boolean; lock?: MapFixedContainerLock}
    | {kind: MapFixedTaskObject['kind']; role: FixedTaskObjectPackageRole}
);
type FixedTaskObjectPackageRole =
    | {scope: 'objective'; layer: 0 | 1 | 2; chainIndex: number; index: number; count: number; endpoint?: 'source' | 'receiver'}
    | {scope: 'door'; targetDoor: string}
    | {scope: 'zone'; placementId: string; index: number; count: number};
type FixedEnemyPackageRow = {id: string; level: string; locator: RuntimeRoomLocator; p_u: number[]; yaw_u: number; typeId: number; intent: string};
/** 定点卵荚行（合同 §4.2.10）：与 `FixedPlacementContract.cs` 的 `TryParseSacks` 逐字段对齐——
 *  `id` 必须写 `sack:<id>`，`variant` 是 `large` / `small`，`scale` 是不超过模组读取上限的正数（原版块 `MinScale..MaxScale` 窗口外照常写出，只在导出时提示）。 */
type FixedSackPackageRow = {id: string; level: string; locator: RuntimeRoomLocator; p_u: number[]; yaw_u: number; scale: number; variant: 'large' | 'small'};
/** Bulkhead 控制器行（与 `FixedPlacementContract.cs` 的 `TryParseBulkheadControllers` 逐字段对齐）：
 *  `id` 写 `controller:<id>`，`layer` 是该控制器连接的目标层（`secondary` / `third`），位置与朝向和
 *  定点物品同一套换算。控制器本身由原版生成器建成，这份文档只把它的作者点交给模组。 */
type FixedBulkheadControllerPackageRow = {id: string; level: string; locator: RuntimeRoomLocator; p_u: number[]; yaw_u: number};
/** Bulkhead 钥匙行：`id` 写 `bulkhead-key:<id>`，位姿与定点物品同一套换算，`layer` 是作者点所在房间的
 *  布局层（`main` / `secondary` / `third`）。模组按层、按文档顺序认领该层的原版钥匙。 */
type FixedBulkheadKeyPackageRow = {id: string; level: string; locator: RuntimeRoomLocator; p_u: number[]; yaw_u: number; layer: 'main' | 'secondary' | 'third'};
/** 维度落点行（与 `FixedPlacementContract.cs` 的 `TryParseLandings` 逐字段对齐）：`id` 写 `landing:<id>`，
 *  `dimension` 是 `eDimensionIndex`（1–20，现实维度 0 不是落点），必须等于 `locator.dimension`。行里没有玩家
 *  序号：同一关同一维度里行的先后就是玩家序号。 */
export type DimensionLandingPackageRow = {id: string; level: string; dimension: number; locator: RuntimeRoomLocator; p_u: number[]; yaw_u: number};

/** 层的跨仓拼写：Bulkhead 钥匙行的 `layer` 用它写作者点所在房间的布局层。 */
const bulkheadKeyLayerNames: readonly ['main', 'secondary', 'third'] = ['main', 'secondary', 'third'];
/** 一个维度的玩家槽位数（模组 `FixedPlacement.MaximumLandingSlots`）。 */
const landingSlots = dimensionLandingSlots;

/** 存着的 yaw 就是包里的 Unity 度数；放不进 Single 的拒绝导出。 */
const unityYawDegrees = (yaw: number): number => {
    if (!finiteSingle(yaw)) throw Error(t('mapProject.finite_number', {field: t('mapExport.roomPointFacing')}));
    return yaw + 0;
};
const roomPoseVector = (value: readonly number[]): RoomPoseVector => {
    if (!Array.isArray(value) || value.length !== 3 || !value.every(finiteSingle))
        throw Error(t('mapProject.finite_number', {field: t('mapShell.vector.position')}));
    return [value[0], value[1], value[2]];
};

function placementRoom(level: FixedPlacementLevel, room: MapRoom): PlacementRoom {
    const pose = level.rooms.get(room.id);
    if (!pose) throw Error(t('mapRules.roomGenerationLocator', {room: room.name || room.id}));
    return pose;
}
function refuse(level: FixedPlacementLevel, problems: readonly FixedPlacementProblem[]): never {
    throw Error(
        t('mapProject.fixed_export_refused', {
            level: level.project.name || level.id,
            problems: problems.map(problem => t('mapProject.' + problem.code, problem.params)).join('; ')
        })
    );
}
function uniqueRow(seen: Set<string>, id: string, level: FixedPlacementLevel): void {
    if (seen.has(id)) throw Error(t('mapProject.fixed_export_duplicate', {id, level: level.project.name || level.id}));
    seen.add(id);
}

/** 整包一份定点物品文档：一份 Rundown 里每一关的物品都进同一个 `items` 数组，用 `level` 区分。
 *  物品按原版 `ItemDataBlock` 核对编号与数量规则；区域钥匙卡写目标门的地图对象地址，颜色由游戏给那扇门
 *  分配的钥匙决定（§8.2）。Bulkhead 控制器与 Bulkhead 钥匙（146）不走这份文档：前者的原版控制器、
 *  后者的原版钥匙都由生成器建出来，作者点只把它们挪过去，各写 `bulkhead-controllers.forge` 与
 *  `bulkhead-keys.forge`。 */
export function fixedItemDocument(
    levels: readonly FixedPlacementLevel[],
    itemBlocks: readonly NativeBlock[] | null | undefined
): {schemaVersion: string; items: FixedItemPackageRow[]} {
    const items: FixedItemPackageRow[] = [],
        seen = new Set<string>();
    let catalog: ReturnType<typeof fixedItemCatalog> | null = null;
    for (const level of levels)
        for (const [roomIndex, room] of level.project.rooms.entries()) {
            // 控制器与 Bulkhead 钥匙不是物品行：它们由原版生成器建成，各走自己那份文档。
            const placed = (room.fixedItems ?? []).filter(
                item => item.kind !== 'bulkhead-controller' && !(item.kind === 'item' && item.itemId === bulkheadKeyItemId)
            );
            if (!placed.length) continue;
            if (placed.some(item => item.kind !== 'container' && !isFixedTaskObject(item)) && !itemBlocks?.length)
                throw Error(t('mapProject.fixed_export_items_missing'));
            catalog ??= fixedItemCatalog(itemBlocks);
            const pose = placementRoom(level, room);
            for (const [index, item] of (room.fixedItems ?? []).entries()) {
                if (item.kind === 'bulkhead-controller' || (item.kind === 'item' && item.itemId === bulkheadKeyItemId)) continue;
                const problems = fixedItemProblems(level.project, item, catalog, `rooms[${roomIndex}].fixedItems[${index}]`).filter(
                    problem => problem.severity !== 'warning'
                );
                if (problems.length) refuse(level, problems);
                uniqueRow(seen, item.id, level);
                let target:
                    | {itemId: number; objectiveCargo?: {layer: 0 | 1 | 2; chainIndex: number; index: number; count: number}; startsOff?: true}
                    | {targetDoor: string}
                    | {kind: 'container'; containerType: 'box' | 'locker'; taskItemsOnly?: boolean; lock?: MapFixedContainerLock}
                    | {kind: MapFixedTaskObject['kind']; role: FixedTaskObjectPackageRole};
                if (item.kind === 'container')
                    target = {
                        kind: 'container',
                        containerType: item.containerType,
                        ...(item.taskItemsOnly !== undefined ? {taskItemsOnly: item.taskItemsOnly} : {}),
                        ...(item.lock !== undefined ? {lock: structuredClone(item.lock)} : {})
                    };
                else if (isFixedTaskObject(item)) {
                    let role: FixedTaskObjectPackageRole;
                    if (item.kind === 'terminal') {
                        const placements = level.project.zones.find(zone => zone.id === item.role.zoneId)!.nativeFields.TerminalPlacements as NativeBlock[];
                        role = {
                            scope: 'zone',
                            placementId: item.role.placementId,
                            index: placements.findIndex(row => row.authorId === item.role.placementId),
                            count: placements.length
                        };
                    } else if (item.kind === 'generator' && item.role.scope === 'door') {
                        const zoneId = zoneForDoor(level.project, item.role.doorId);
                        if (!zoneId) refuse(level, [{code: 'fixed_object_role_missing', path: `rooms[${roomIndex}].fixedItems[${index}].role`, params: {}}]);
                        role = {scope: 'door', targetDoor: mapObjectDoorAddress({bindings: level.bindings, project: level.project}, zoneId)};
                    } else if (item.kind === 'generator' && item.role.scope === 'zone') {
                        const roleZoneId = item.role.zoneId,
                            zone = level.project.zones.find(row => row.id === roleZoneId);
                        // 编译按原数组顺序写出；不能过滤无效条目后改变原生请求的下标与总数。
                        const placements = zone?.nativeFields.PowerGeneratorPlacements;
                        if (
                            !Array.isArray(placements) ||
                            placements.some(row => !isRecord(row) || (row.authorId !== undefined && typeof row.authorId !== 'string'))
                        )
                            refuse(level, [{code: 'fixed_object_role', path: `rooms[${roomIndex}].fixedItems[${index}].role`, params: {}}]);
                        const ids = placements.map(row => (row as NativeBlock).authorId);
                        const placementId = item.role.placementId,
                            placementIndex = ids.indexOf(placementId);
                        if (typeof placementId !== 'string' || !placementId.startsWith('author:') || generatorAuthorKey(placementId) === null)
                            refuse(level, [
                                {code: 'fixed_object_generator_identity_missing', path: `rooms[${roomIndex}].fixedItems[${index}].role`, params: {}}
                            ]);
                        if (placementIndex < 0)
                            refuse(level, [{code: 'fixed_object_role_missing', path: `rooms[${roomIndex}].fixedItems[${index}].role`, params: {}}]);
                        if (ids.filter(id => id === placementId).length !== 1)
                            refuse(level, [{code: 'fixed_object_generator_ambiguous', path: `rooms[${roomIndex}].fixedItems[${index}].role`, params: {}}]);
                        // Native provenance resolves the selected request by its raw index and total count.
                        // Other object rows need no author identity; never filter them or invent one.
                        role = {scope: 'zone', placementId, index: placementIndex, count: ids.length};
                    } else if ('layer' in item.role) {
                        const objective = fixedTaskObjective(level.project, item.role)!;
                        const count =
                            item.kind === 'hsu' || item.kind === 'generator-cluster'
                                ? 1
                                : item.kind === 'uplink-terminal'
                                  ? Number(objective.fields.Uplink_NumberOfTerminals)
                                  : item.kind === 'download-terminal'
                                    ? Number(objective.fields.GatherTerminal_SpawnCount)
                                    : Number(
                                          objective.fields[
                                              objective.fields.Type === 9 ? 'CentralPowerGenClustser_NumberOfGenerators' : 'PowerCellsToDistribute'
                                          ]
                                      );
                        role = {
                            scope: 'objective',
                            layer: item.role.layer,
                            chainIndex: objective.chainIndex,
                            index: 'index' in item.role ? item.role.index : 0,
                            count,
                            ...(item.kind === 'uplink-terminal' ? {endpoint: item.role.endpoint} : {})
                        };
                    } else throw Error('Task object has no objective role');
                    target = {kind: item.kind, role};
                } else if (item.kind === 'door-key') {
                    const zoneId = zoneForDoor(level.project, item.doorId);
                    if (!zoneId)
                        refuse(level, [{code: 'fixed_item_door', path: `rooms[${roomIndex}].fixedItems[${index}].doorId`, params: {door: item.doorId}}]);
                    target = {targetDoor: mapObjectDoorAddress({bindings: level.bindings, project: level.project}, zoneId)};
                } else if (item.objectiveCargo) {
                    const objective = fixedTaskObjective(level.project, item.objectiveCargo)!;
                    target = {
                        itemId: item.itemId,
                        objectiveCargo: {
                            layer: item.objectiveCargo.layer,
                            chainIndex: objective.chainIndex,
                            index: item.objectiveCargo.index,
                            count: Number(objective.fields.PowerCellsToDistribute)
                        }
                    };
                } else target = {itemId: item.itemId, ...(item.startsOff ? {startsOff: true as const} : {})};
                items.push({
                    id: item.id,
                    level: level.reference,
                    locator: structuredClone(pose.locator),
                    p_u: roomPoseVector(item.position),
                    yaw_u: unityYawDegrees(item.yaw),
                    ...target,
                    ...(fixedItemHasReceptacle(item) && item.accepts?.length ? {acceptItems: [...item.accepts]} : {}),
                    ...(item.hideBody ? {hideBody: true as const} : {}),
                    ...(fixedItemHasReceptacle(item) && item.group !== undefined ? {group: item.group} : {}),
                    amount: item.amount,
                    ...(item.containerId !== undefined ? {containerId: item.containerId} : {})
                });
            }
        }
    return {schemaVersion: formatVersion, items};
}

/** 整包一份定点敌人文档：每只敌人写原版或作品块的最终编号（`EnemyDataBlock.persistentID`）、原生 AgentMode 意图与位姿，
 *  模组在关卡生成阶段由主机按行调用原版组生成（§8.2f）。模型家族 `enemyId` 只用于编辑器预览，不写进包。 */
export function fixedEnemyDocument(levels: readonly FixedPlacementLevel[]): {schemaVersion: string; enemies: FixedEnemyPackageRow[]} {
    const enemies: FixedEnemyPackageRow[] = [],
        seen = new Set<string>();
    for (const level of levels)
        for (const [roomIndex, room] of level.project.rooms.entries()) {
            if (!room.enemySpawns.length) continue;
            const pose = placementRoom(level, room);
            for (const [index, enemy] of room.enemySpawns.entries()) {
                uniqueRow(seen, enemy.id, level);
                const variant = authoredEnemyReference(enemy.typeId),
                    binding = variant ? level.bindings.blocks[variant.id] : null;
                const typeId =
                    variant && binding?.type === 'Enemy' ? level.exportedIds?.get('Enemy:' + binding.id) : variant ? undefined : Number(enemy.typeId);
                if (!typeId)
                    refuse(level, [
                        {
                            code: 'enemy_type_variant_missing',
                            path: `rooms[${roomIndex}].enemySpawns[${index}].typeId`,
                            params: {id: variant?.id ?? String(enemy.typeId)}
                        }
                    ]);
                enemies.push({
                    id: enemy.id,
                    level: level.reference,
                    locator: structuredClone(pose.locator),
                    p_u: roomPoseVector(enemy.position),
                    yaw_u: unityYawDegrees(enemy.yaw),
                    typeId,
                    intent: fixedEnemyStartIntent(enemy.typeId, enemy.intent, level.project)
                });
            }
        }
    return {schemaVersion: formatVersion, enemies};
}

/** 原版 `StaticSpawn` 6 的 `MinScale..MaxScale`（从数据读，不写死窗口）：只是原版的常见大小，窗口外照常导出、只给提示。 */
function sackScaleWindow(staticSpawnBlocks: readonly NativeBlock[] | null | undefined): {min: number; max: number} {
    const block = staticSpawnBlocks?.find(row => row.persistentID === respawnerSackStaticSpawnId);
    const min = Number(block?.MinScale),
        max = Number(block?.MaxScale);
    if (!block || !Number.isFinite(min) || !Number.isFinite(max) || min > max) throw Error(t('mapProject.fixed_sack_table_missing'));
    return {min, max};
}

/** 整包一份定点卵荚文档：每颗卵荚写模块定位、预制体根局部位姿、朝向与缩放。缩放按模组语法读取有限正数；
 *  超出原版 `MinScale..MaxScale` 的大小由 `fixedPlacementWarnings` 提示，不拒绝、不夹取。
 *  预制体路径由模组按块自己读，文档不写路径。 */
export function fixedSackDocument(
    levels: readonly FixedPlacementLevel[],
    staticSpawnBlocks: readonly NativeBlock[] | null | undefined
): {schemaVersion: string; sacks: FixedSackPackageRow[]} {
    const sacks: FixedSackPackageRow[] = [],
        seen = new Set<string>();
    for (const level of levels)
        for (const [roomIndex, room] of level.project.rooms.entries()) {
            const placed = room.respawnSacks ?? [];
            if (!placed.length) continue;
            if (!staticSpawnBlocks?.length) throw Error(t('mapProject.fixed_sack_table_missing'));
            sackScaleWindow(staticSpawnBlocks);
            const pose = placementRoom(level, room);
            for (const [index, sack] of placed.entries()) {
                if (!finiteSingle(sack.scale) || sack.scale <= 0)
                    refuse(level, [{code: 'fixed_sack_scale', path: `rooms[${roomIndex}].respawnSacks[${index}].scale`, params: {}}]);
                if (sack.variant !== 'large' && sack.variant !== 'small')
                    refuse(level, [
                        {code: 'fixed_sack_variant', path: `rooms[${roomIndex}].respawnSacks[${index}].variant`, params: {variant: String(sack.variant)}}
                    ]);
                uniqueRow(seen, sack.id, level);
                sacks.push({
                    id: sack.id.startsWith('sack:') ? sack.id : `sack:${sack.id}`,
                    level: level.reference,
                    locator: structuredClone(pose.locator),
                    p_u: roomPoseVector(sack.position),
                    yaw_u: unityYawDegrees(sack.yaw),
                    scale: sack.scale,
                    variant: sack.variant
                });
            }
        }
    return {schemaVersion: formatVersion, sacks};
}

/** 整包一份 Bulkhead 控制器文档：一台控制器一行。模组端按行的房间定位（`locator` 的层与区域）认领那个区域里
 *  原版生成器在作者点上直接建出 DC，扫描从那里建；开哪几扇门由区域拓扑决定，行里不写目标层。区域没有控制器行、
 *  同一区域两个作者点或区域不在主维度时，编译前的工程校验已点名拒绝（与模组端按区域唯一匹配一致）。 */
export function bulkheadControllerDocument(levels: readonly FixedPlacementLevel[]): {schemaVersion: string; controllers: FixedBulkheadControllerPackageRow[]} {
    const controllers: FixedBulkheadControllerPackageRow[] = [],
        seen = new Set<string>();
    for (const level of levels)
        for (const room of level.project.rooms) {
            const placed = (room.fixedItems ?? []).filter(item => item.kind === 'bulkhead-controller');
            if (!placed.length) continue;
            const pose = placementRoom(level, room);
            for (const item of room.fixedItems ?? []) {
                if (item.kind !== 'bulkhead-controller') continue;
                uniqueRow(seen, item.id, level);
                controllers.push({
                    id: item.id.startsWith('controller:') ? item.id : `controller:${item.id}`,
                    level: level.reference,
                    locator: structuredClone(pose.locator),
                    p_u: roomPoseVector(item.position),
                    yaw_u: unityYawDegrees(item.yaw)
                });
            }
        }
    return {schemaVersion: formatVersion, controllers};
}

/** 整包一份 Bulkhead 钥匙文档：作者的每一件定点 146 写一行，`layer` 是它所在房间的布局层。Bulkhead 钥匙
 *  只由原版来源层的 `BulkheadKeyPlacements` 生成，这份文档不生成物品；模组按层、按文档顺序认领该层的
 *  原版钥匙并挪到这里的位姿。不在来源层、该层没有非空钥匙组或件数超过钥匙组数的行由编译前的工程校验点名拒绝。
 *  每行在模组端按层与所在区域认领钥匙，工程里 `bulkheadKeys` 保证该层有一把以这个区域为唯一候选的钥匙。 */
export function bulkheadKeyDocument(levels: readonly FixedPlacementLevel[]): {schemaVersion: string; keys: FixedBulkheadKeyPackageRow[]} {
    const keys: FixedBulkheadKeyPackageRow[] = [],
        seen = new Set<string>();
    for (const level of levels)
        for (const [roomIndex, room] of level.project.rooms.entries()) {
            const placed = (room.fixedItems ?? []).filter(item => item.kind === 'item' && item.itemId === bulkheadKeyItemId);
            if (!placed.length) continue;
            const pose = placementRoom(level, room);
            for (const [index, item] of (room.fixedItems ?? []).entries()) {
                if (item.kind !== 'item' || item.itemId !== bulkheadKeyItemId) continue;
                const path = `rooms[${roomIndex}].fixedItems[${index}]`;
                const layer = zoneLayer(level.project, room.zoneId);
                // 房间必有布局层；没有时 `fixedItemProblems` 的 `bulkhead_key_layer` 已经拦下，这里只是把同一句
                // 话说完整，不写半个位姿。
                if (layer === null) refuse(level, [{code: 'bulkhead_key_layer', path: path + '.id', params: {room: room.name || room.id}}]);
                uniqueRow(seen, item.id, level);
                keys.push({
                    id: item.id.startsWith('bulkhead-key:') ? item.id : `bulkhead-key:${item.id}`,
                    level: level.reference,
                    locator: structuredClone(pose.locator),
                    p_u: roomPoseVector(item.position),
                    yaw_u: unityYawDegrees(item.yaw),
                    layer: bulkheadKeyLayerNames[layer]
                });
            }
        }
    return {schemaVersion: formatVersion, keys};
}

/** 整包一份维度落点文档：每关按维度分组，组内按作者的玩家序号排序，行序就是模组端的玩家序号。
 *  维度序号取房间定位符里编译出的维度（模组要求两者相等）；现实维度里的落点是开局每人落点，不写在这里；
 *  序号越界、重复或不从 0 起连续的维度在这里点名拒绝，不写半份文档。 */
export function dimensionLandingDocument(
    levels: readonly FixedPlacementLevel[],
    templates: readonly NativeRoomTemplate[]
): {schemaVersion: string; landings: DimensionLandingPackageRow[]} {
    const landings: DimensionLandingPackageRow[] = [],
        seen = new Set<string>();
    for (const level of levels) {
        const dimensions = new Map<number, {slot: number; path: string; row: DimensionLandingPackageRow}[]>();
        for (const [roomIndex, room] of level.project.rooms.entries()) {
            const placed = room.dimensionLandings ?? [];
            if (!placed.length) continue;
            const pose = placementRoom(level, room),
                dimension = pose.locator.dimension;
            // 主维度里的落点是开局每人落点，写进降落位置文档（`entryLandingDocument`）。
            if (dimension === 0) continue;
            for (const [index, landing] of placed.entries()) {
                const path = `rooms[${roomIndex}].dimensionLandings[${index}]`;
                if (!Number.isInteger(landing.slot) || landing.slot < 0 || landing.slot >= landingSlots)
                    refuse(level, [{code: 'dimension_landing_slot', path: path + '.slot', params: {max: landingSlots}}]);
                // 原版只把玩家传送到区域里能落脚的位置（TryWarpTo）；读到场地可落脚范围或房间地面时，落不了脚的落点不写出（与问题面板同一个判定）。
                const floor = landingFloor(room, landing.position, templates);
                if (floor && !floor.valid)
                    refuse(level, [
                        {
                            code: floor.site ? 'dimension_landing_site' : 'dimension_landing_floor',
                            path: path + '.position',
                            params: {landing: landing.name ?? String(landing.slot + 1), room: room.name || room.id}
                        }
                    ]);
                uniqueRow(seen, landing.id, level);
                const rows = dimensions.get(dimension) ?? [];
                dimensions.set(dimension, rows);
                rows.push({
                    slot: landing.slot,
                    path,
                    row: {
                        id: landing.id.startsWith('landing:') ? landing.id : `landing:${landing.id}`,
                        level: level.reference,
                        dimension,
                        locator: structuredClone(pose.locator),
                        p_u: roomPoseVector(landing.position),
                        yaw_u: unityYawDegrees(landing.yaw)
                    }
                });
            }
        }
        for (const dimension of [...dimensions.keys()].sort((left, right) => left - right)) {
            const rows = (dimensions.get(dimension) ?? []).sort((left, right) => left.slot - right.slot);
            // 模组把第 k 行注册成第 k 号玩家的出生点：序号重复或中间缺号都会让某位玩家落到别人的点上。
            for (const [index, entry] of rows.entries())
                if (entry.slot !== index)
                    refuse(level, [
                        entry.slot < index
                            ? {code: 'dimension_landing_slot_taken', path: entry.path + '.slot', params: {player: entry.slot + 1}}
                            : {code: 'dimension_landing_slot_gap', path: entry.path + '.slot', params: {player: index + 1}}
                    ]);
            landings.push(...rows.map(entry => entry.row));
        }
    }
    return {schemaVersion: formatVersion, landings};
}

/** 定点放置的作者级提示，导出照常写出，作者自己决定改不改：
 *  - 卵荚只是视觉与音效标记、不产生重生（合同 §4.2.10），Zone 没开 `EnemyRespawning` 时它们不会对应任何重生；
 *  - 卵荚大小超出原版 `MinScale..MaxScale`；
 *  - 定点物品的数量超出原版常见范围（`fixedItemProblems` 的 `warning` 级）。 */
export function fixedPlacementWarnings(
    levels: readonly FixedPlacementLevel[],
    itemBlocks: readonly NativeBlock[] | null | undefined,
    staticSpawnBlocks: readonly NativeBlock[] | null | undefined
): string[] {
    const warnings: string[] = [],
        catalog = itemBlocks?.length ? fixedItemCatalog(itemBlocks) : null;
    for (const level of levels)
        for (const room of level.project.rooms) {
            const where = {level: level.project.name || level.id, room: room.name || room.id};
            if (room.respawnSacks?.length) {
                const zone = level.project.zones.find(candidate => candidate.id === room.zoneId);
                if (zone?.nativeFields.EnemyRespawning !== true)
                    warnings.push(t('mapProject.fixed_sack_no_respawn', {...where, count: room.respawnSacks.length}));
                const window = staticSpawnBlocks?.length ? sackScaleWindow(staticSpawnBlocks) : null;
                const outside = window ? room.respawnSacks.filter(sack => sack.scale < window.min || sack.scale > window.max).length : 0;
                if (window && outside) warnings.push(t('mapProject.fixed_sack_window', {...where, count: outside, min: window.min, max: window.max}));
            }
            if (catalog)
                for (const item of room.fixedItems ?? [])
                    for (const problem of fixedItemProblems(level.project, item, catalog, '', room))
                        if (problem.severity === 'warning')
                            warnings.push(t('mapProject.fixed_export_hint', {...where, problem: t('mapProject.' + problem.code, problem.params)}));
        }
    return warnings;
}

/** 包里要写的六份文件。一件定点物品、一只定点敌人、一颗定点卵荚、一台 Bulkhead 控制器、一件 Bulkhead
 *  钥匙或一个维度落点都没有时不写对应文件，包的文件清单不因这条功能而变化。 */
export function collectFixedPlacementDocuments(
    levels: readonly FixedPlacementLevel[],
    itemBlocks: readonly NativeBlock[] | null | undefined,
    staticSpawnBlocks: readonly NativeBlock[] | null | undefined,
    templates: readonly NativeRoomTemplate[]
): Record<string, string> {
    const files: Record<string, string> = {};
    const items = fixedItemDocument(levels, itemBlocks),
        enemies = fixedEnemyDocument(levels),
        sacks = fixedSackDocument(levels, staticSpawnBlocks),
        controllers = bulkheadControllerDocument(levels),
        keys = bulkheadKeyDocument(levels),
        landings = dimensionLandingDocument(levels, templates);
    if (items.items.length) files[mapFixedItemDocumentPath] = json(items);
    if (enemies.enemies.length) files[mapFixedEnemyDocumentPath] = json(enemies);
    const spawnRules = spawnRuleDocument(levels, (level, zoneId) => mapObjectLevelZoneAddress({bindings: level.bindings, project: level.project}, zoneId));
    if (spawnRules.rules.length) files[mapSpawnRuleDocumentPath] = json(spawnRules);
    if (sacks.sacks.length) files[mapFixedSackDocumentPath] = json(sacks);
    if (controllers.controllers.length) files[mapFixedBulkheadControllerDocumentPath] = json(controllers);
    if (keys.keys.length) files[mapFixedBulkheadKeyDocumentPath] = json(keys);
    if (landings.landings.length) files[mapDimensionLandingDocumentPath] = json(landings);
    return files;
}

/** 只导出原生数据块（不带 Forge 文件）时写不出定点放置：它们只活在包文档里，原生表承载不了。 */
export function assertFixedPlacementPackageExport(project: MapProject): void {
    if (project.rooms.some(room => room.enemySpawns.length || room.fixedItems?.length || room.respawnSacks?.length || room.dimensionLandings?.length))
        throw Error(t('mapProject.fixed_export_package_only'));
}
