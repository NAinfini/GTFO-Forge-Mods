import {mapEnemyRules, mapItemRules, spawnRuleAddress} from './map-spawn-rules.ts';
import {vanillaWorldObjects, vanillaWorldObjectAddress, isVanillaWorldObjectAddress} from './map-vanilla-world-objects.ts';
import type {NativeBindings} from './map-native-codec.ts';
import {extractionEndpoint} from './map-extraction.ts';
import {randomGeneratorAddress, randomGeneratorAddresses} from './map-door-lock-generators.ts';
import type {MapProject, MapZone, NativeBlock} from './map-types.ts';
import type {JsonValue} from '../contracts.ts';
import {parseTerminalObjectTarget} from './map-level-objects.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {zoneTitle} from './map-zone-alias.ts';
import {systemObjectsOfZone} from './map-system-objects.ts';
import {fixedTaskObjectProblems} from './map-fixed-task-objects.ts';
import {bulkheadDoorId, bulkheadDoorZone} from './map-zone-tree.ts';
import {bulkheadEntranceZoneId, layerEnabledKey} from './map-objective-layers.ts';
import {authoredWeakDoorRooms, authoredWeakDoorRoom} from './map-weak-door.ts';
import {interiorDoorDefinition, interiorDoorDefinitions} from './map-interior-doors.ts';
import {
    mapObjectCategories,
    mapObjectAddressableCategories,
    mapObjectDoorToken,
    formatMapObjectAddress,
    parseMapObjectAddress,
    triggerZoneKey,
    interactionPointKey,
    placedModelAddress,
    fixedEnemyToken,
    fixedItemToken,
    sentryObjectKey,
    generatorAuthorKey,
    formatMapObjectReference,
    parseMapObjectReference,
    weakDoorObjectId,
    weakDoorRoomToken,
    interiorDoorRuntimeToken,
    type MapObjectCategory,
    type MapObjectAddressableCategory,
    type MapObjectRefusalCode
} from '../map-object-address.ts';
import {isRecord} from '../json.ts';

// 地图对象地址是「工程里摆的这个对象」的唯一拼写：<类别>/<维度>/<层>/<区域 LocalIndex>/<键>。
// 门指向被守卫区域自己的入口安全门（键固定 security），终端指向该区域 TerminalPlacements 的
// 0 起序号，单台发电机保留作者身份，机组保留 `group<序号>`，触发器区域指向触发区对象
// 自己的作者 id（三个坐标固定 0）。坐标全部来自导出时写进 DataBlock
// 的 NativeBindings：维度与层取布局绑定，区域取 bindings.zones[].index，终端序号取
// bindings.terminals[].index。地址语法（拼写与解析）在 forge/map-object-address.ts，forge 与
// 网站页面共用同一份拼写；这里只补运行期查询：坐标从绑定取、拒绝码、i18n 提示文案。
//
// 定点发电机按设备回到原作者规则，使用同一份 NativeBindings 构造精确地址。
// 单台字面量必须匹配工程中的设备；没有作者实例表的机组仍只核对区域坐标。

export class MapObjectAddressError extends Error {
    readonly code: MapObjectRefusalCode;
    constructor(code: MapObjectRefusalCode, message: string) {
        super(message);
        this.name = 'MapObjectAddressError';
        this.code = code;
    }
}

/** 工程里参与可寻址判定的部分：区域树（出生区域、布局）、房间表与作者摆下的触发区（区的地址要按
 *  区自己挂在哪个房间、房间又属于哪个区域归位），以及原生作者字段（定点终端表、发电机摆放表、层数据）。 */
type MapObjectAddressProject = Pick<MapProject, 'zones' | 'rooms' | 'triggerZones' | 'interactionPoints' | 'placedModels' | 'native'> &
    Partial<Pick<MapProject, 'entryRoomId' | 'extraction'>>;
/** `startFog` is the level's own starting FogSettings block, as the compiled level names it (a vanilla preset or the level's generated block). */
export interface MapObjectAddressSource {
    bindings: NativeBindings;
    project: MapProject;
    exportedIds?: ReadonlyMap<string, number>;
    scanTargets?: ReadonlyMap<string, readonly string[]>;
    startFog?: number;
}
/** 一条地址在某关卡里被当作挂载目标使用过；同一地址出现在两个关卡就是跨关歧义。 */
export interface MapObjectAddressUse {
    levelId: string;
    levelName: string;
    address: string;
    scope?: string;
}
/** 一个字面量地址的判定结果：工程里存在就是 null，不存在就是这条地址自己的拒绝码与说明。 */
interface MapObjectAddressRefusal {
    code: MapObjectRefusalCode;
    message: string;
}

const layerKeys = ['MainLayerData', 'SecondaryLayerData', 'ThirdLayerData'];
const terminalObjectiveTypes = new Set([5, 8, 12, 13, 15]);
const nativeBlock = (value: JsonValue | undefined): value is NativeBlock => value !== undefined && isRecord(value);
const nativeBlocks = (value: JsonValue | undefined): NativeBlock[] => (Array.isArray(value) ? value.filter(nativeBlock) : []);
const nestedNativeBlocks = (value: JsonValue | undefined): NativeBlock[] => {
    const result: NativeBlock[] = [],
        stack: JsonValue[] = Array.isArray(value) ? [...value] : value === undefined ? [] : [value];
    while (stack.length) {
        const current = stack.pop();
        if (current === undefined) continue;
        if (Array.isArray(current)) stack.push(...current);
        else if (nativeBlock(current)) result.push(current);
    }
    return result;
};

const categoryName = (category: MapObjectCategory) =>
    category === 'enemy'
        ? t('map.fixedEnemy')
        : t(
              'mapPackageUi.mapObjectCategory' +
                  category.charAt(0).toUpperCase() +
                  category.slice(1).replace(/_(.)/, (_, letter: string) => letter.toUpperCase())
          );
const unavailable = (source: MapObjectAddressSource, zone: MapZone, category: MapObjectCategory, reasonKey: string): MapObjectAddressError =>
    new MapObjectAddressError(
        'map-object-address-unavailable',
        t('mapPackageUi.mapObjectAddressUnavailable', {zone: zoneTitle(source.project, zone.id), category: categoryName(category), reason: t(reasonKey)})
    );
const terminalOrder = (source: MapObjectAddressSource, zone: MapZone, reasonKey: string): MapObjectAddressError =>
    new MapObjectAddressError(
        'map-object-address-terminal-order',
        t('mapPackageUi.mapObjectAddressTerminalOrder', {zone: zoneTitle(source.project, zone.id), reason: t(reasonKey)})
    );

function zoneOf(source: MapObjectAddressSource, zoneId: string): MapZone {
    const zone = source.project.zones.find(row => row.id === zoneId);
    if (!zone) throw Error('Map object address has no zone in this project: ' + zoneId);
    return zone;
}
/** 维度、层与区域号来自导出绑定；任一缺失或不确定就不给地址，而不是猜一个 0。 */
function coordinates(source: MapObjectAddressSource, zoneId: string, category: MapObjectCategory) {
    const zone = zoneOf(source, zoneId),
        binding = source.bindings.zones?.[zoneId],
        layout = binding ? source.bindings.layouts?.[binding.layoutId] : null;
    if (
        !binding ||
        !layout ||
        !Number.isInteger(binding.index) ||
        binding.index < 0 ||
        !Number.isInteger(layout.dimension) ||
        layout.dimension < 0 ||
        ![0, 1, 2].includes(layout.layer)
    )
        throw unavailable(source, zone, category, 'mapPackageUi.mapObjectAddressReasonCoordinates');
    return {zone, dimension: layout.dimension, layer: layout.layer, index: binding.index};
}

/** 游戏会额外生成终端的区域：定点终端表、以及由目标生成终端的任务。这些区域的终端
 *  序号不再等于 TerminalPlacements 的下标，所以整区不给终端地址。 */
function terminalOrderReasonKey(project: MapObjectAddressProject, zone: MapZone): string | null {
    if (nativeBlocks(zone.nativeFields.SpecificTerminalSpawnDatas).length) return 'mapPackageUi.mapObjectAddressReasonSpecificTerminals';
    return objectiveTerminalZoneIds(project).has(zone.id) ? 'mapPackageUi.mapObjectAddressReasonObjectiveTerminals' : null;
}
/** 目标侧的隐式终端来源：任务终端目标与上行/下载/定时终端目标在放置区域生成终端，反应堆在
 *  验证区域生成验证终端。只读作者工程里已解码的区域引用（$ref:'zone'）。 */
function objectiveTerminalZoneIds(project: MapObjectAddressProject): Set<string> {
    const ids = new Set<string>(),
        blocks = new Map((project.native?.blocks ?? []).map(block => [block.id, block]));
    const visit = (input: JsonValue | undefined): void => {
        if (!nativeBlock(input)) return;
        const owner = nativeBlock(input.DataBlockId) ? input.DataBlockId : null;
        const block = owner?.$ref === 'block' && typeof owner.id === 'string' ? blocks.get(owner.id) : null;
        if (!block || block.type !== 'WardenObjective') return;
        const fields = block.fields;
        if (typeof fields.Type === 'number' && terminalObjectiveTypes.has(fields.Type))
            for (const placement of nestedNativeBlocks(input.ZonePlacementDatas)) {
                const localIndex = nativeBlock(placement.LocalIndex) ? placement.LocalIndex : null;
                if (localIndex?.$ref === 'zone' && typeof localIndex.id === 'string') ids.add(localIndex.id);
            }
        for (const wave of nativeBlocks(fields.ReactorWaves)) {
            const verification = nativeBlock(wave.ZoneForVerification) ? wave.ZoneForVerification : null;
            if (wave.VerifyInOtherZone === true && verification?.$ref === 'zone' && typeof verification.id === 'string') ids.add(verification.id);
        }
        for (const entry of nativeBlocks(input.ChainedObjectiveData)) visit(entry);
    };
    for (const key of layerKeys) {
        const layerValue = project.native?.levelFields?.[key],
            layer = nativeBlock(layerValue) ? layerValue : null;
        visit(layer?.ObjectiveData);
    }
    return ids;
}
/** 门按进入的区域编址。主层／维度出生根没有门；启用目标层的根入口是隔离门。
 * 来源层的 ZonesWithBulkheadEntrance 不改变该来源区域自己的入口门身份。 */
export function mapObjectDoorAddress(source: MapObjectAddressSource, zoneId: string): string {
    const {zone, dimension, layer, index} = coordinates(source, zoneId, 'door');
    if (index === 0 || zone.parentZoneId === null) {
        if (
            dimension !== 0 ||
            (layer !== 1 && layer !== 2) ||
            index !== 0 ||
            zone.parentZoneId !== null ||
            bulkheadDoorZone(source.project, bulkheadDoorId(zoneId)) !== zoneId
        )
            throw unavailable(source, zone, 'door', 'mapPackageUi.mapObjectAddressReasonLandingZone');
        const entrance = bulkheadEntranceZoneId(source.project, layer),
            binding = entrance ? source.bindings.zones[entrance] : null;
        const from = binding ? source.bindings.layouts[binding.layoutId] : null;
        if (
            source.project.native?.levelFields[layerEnabledKey(layer)] !== true ||
            !from ||
            from.dimension !== 0 ||
            (layer === 1 ? from.layer !== 0 : from.layer !== 0 && from.layer !== 1)
        )
            throw unavailable(source, zone, 'door', 'mapPackageUi.mapObjectAddressReasonBulkheadEntrance');
    }
    return formatMapObjectAddress({category: 'door', dimension, layer, zone: index, token: mapObjectDoorToken});
}
function mapObjectInteriorDoorAddress(source: MapObjectAddressSource, objectId: string): string {
    const door = interiorDoorDefinition(source.project, objectId);
    if (!door) throw new MapObjectAddressError('map-object-address-unavailable', t('mapPackageUi.mapObjectReferenceMissing', {name: objectId}));
    const {dimension, layer, index} = coordinates(source, door.zoneId, 'door');
    return formatMapObjectAddress({category: 'door', dimension, layer, zone: index, token: interiorDoorRuntimeToken(door.roomId, door.connector.id)});
}
/** 一件定点物品的地址 `item/<维度>/<层>/<区域>/<作者 id 去掉 item: 前缀>`：区域是它所在房间的区域，坐标来自导出绑定，
 *  与模组 `FixedItemIdentity.Key` 同一拼写。拾取触发写这条地址就只听这一件。 */
export function mapObjectFixedItemAddress(source: MapObjectAddressSource, itemId: string): string {
    const room = source.project.rooms.find(row => (row.fixedItems ?? []).some(item => item.id === itemId));
    if (!room) throw Error('Map object address has no fixed item in this project: ' + itemId);
    const {zone, dimension, layer, index} = coordinates(source, room.zoneId, 'item');
    const token = fixedItemToken(itemId);
    if (!token) throw unavailable(source, zone, 'item', 'mapPackageUi.mapObjectAddressReasonItemId');
    return formatMapObjectAddress({category: 'item', dimension, layer, zone: index, token});
}
/** 该区域的入口门地址，没有（出生区域、失效的隔离门连接、坐标不确定）就是 null。遍历一整关
 *  做地址反查时用这条，普通调用方仍然用 `mapObjectDoorAddress`：它会带着区域和原因报错。 */
function mapObjectDoorAddressOrNull(source: MapObjectAddressSource, zoneId: string): string | null {
    try {
        return mapObjectDoorAddress(source, zoneId);
    } catch (error) {
        if (error instanceof MapObjectAddressError) return null;
        throw error;
    }
}
/** 该区域里每个已放置终端的地址。房间域行为挂在房间实例上，而终端属于区域，所以这个区域的
 *  每个终端都是该房间的挂载目标；没有终端就没有可挂的对象。 */
export function mapObjectTerminalAddresses(source: MapObjectAddressSource, zoneId: string): string[] {
    const {zone, dimension, layer, index} = coordinates(source, zoneId, 'terminal');
    const reasonKey = terminalOrderReasonKey(source.project, zone);
    if (reasonKey) throw terminalOrder(source, zone, reasonKey);
    const placements = [
        ...new Set(
            Object.values(source.bindings.terminals ?? {})
                .filter(row => row.zoneId === zoneId)
                .map(row => row.index)
        )
    ].sort((a, b) => a - b);
    if (!placements.length) throw unavailable(source, zone, 'terminal', 'mapPackageUi.mapObjectAddressReasonNoTerminal');
    return placements.map(placementIndex => formatMapObjectAddress({category: 'terminal', dimension, layer, zone: index, placementIndex}));
}
/** 该区域里每个已放置终端的地址，没有就是空表。地址反查用这条。 */
function mapObjectTerminalAddressesOrEmpty(source: MapObjectAddressSource, zoneId: string): string[] {
    try {
        return mapObjectTerminalAddresses(source, zoneId);
    } catch (error) {
        if (error instanceof MapObjectAddressError) return [];
        throw error;
    }
}
/** 关卡 Zone 自己的地址 `zone/<维>/<层>/<区>/zone`：按地址点名的选择卡用它说出「这个 Zone」，运行时回答
 *  `gtfo.zone:<维>:<层>:<区>`，雾、灯这些按 Zone 生效的动作收的就是它。坐标与门、终端同一份导出绑定。 */
export function mapObjectLevelZoneAddress(source: MapObjectAddressSource, zoneId: string): string {
    const {dimension, layer, index} = coordinates(source, zoneId, 'zone');
    return formatMapObjectAddress({category: 'zone', dimension, layer, zone: index});
}
/** 同一个 Zone 的 `zone` 资源编号 `gtfo.zone:<维>:<层>:<区>`：收区域资源的参数（例如「有人走进区域」选的区域）直接写它。 */
export function mapObjectLevelZoneResource(source: MapObjectAddressSource, zoneId: string): string {
    const {dimension, layer, index} = coordinates(source, zoneId, 'zone');
    return `gtfo.zone:${dimension}:${layer}:${index}`;
}
function mapObjectLevelZoneAddressOrEmpty(source: MapObjectAddressSource, zoneId: string): string[] {
    try {
        return [mapObjectLevelZoneAddress(source, zoneId)];
    } catch (error) {
        if (error instanceof MapObjectAddressError) return [];
        throw error;
    }
}
/** 一个区域里的传送箱，按工程里的先后：导出器按这个顺序写该区域的 `DumbwaiterPlacements`（`zoneDumbwaiterPlacements`），
 *  模组按游戏生成的顺序给传送箱编 0 起序号，所以第 n 个就是 `shuttlebox/<维>/<层>/<区>/<n>`。 */
const zoneShuttleboxes = (project: MapProject, zoneId: string) => systemObjectsOfZone(project, zoneId).filter(object => object.kind === 'shuttlebox');
/** 该区域里每个传送箱的地址；没有传送箱是空表，坐标不确定就带着区域和原因报错。 */
export function mapObjectShuttleboxAddresses(source: MapObjectAddressSource, zoneId: string): string[] {
    const count = zoneShuttleboxes(source.project, zoneId).length;
    if (!count) return [];
    const {dimension, layer, index} = coordinates(source, zoneId, 'shuttlebox');
    return Array.from({length: count}, (_, ordinal) => formatMapObjectAddress({category: 'shuttlebox', dimension, layer, zone: index, ordinal}));
}
function mapObjectShuttleboxAddressesOrEmpty(source: MapObjectAddressSource, zoneId: string): string[] {
    try {
        return mapObjectShuttleboxAddresses(source, zoneId);
    } catch (error) {
        if (error instanceof MapObjectAddressError) return [];
        throw error;
    }
}
/** 一个传送箱（系统对象 id）的地址：它所在区域的第几个传送箱。 */
function mapObjectShuttleboxAddress(source: MapObjectAddressSource, objectId: string): string | null {
    const object = (source.project.systemObjects ?? []).find(row => row.id === objectId && row.kind === 'shuttlebox');
    if (!object?.zoneId || !source.project.zones.some(zone => zone.id === object.zoneId)) return null;
    const ordinal = zoneShuttleboxes(source.project, object.zoneId).findIndex(row => row.id === objectId);
    return ordinal < 0 ? null : (mapObjectShuttleboxAddresses(source, object.zoneId)[ordinal] ?? null);
}

/** 一个触发区的地址：区自己的作者 id 就是全部身份，三个坐标固定 0。id 写不进地址就是 null。 */
export function triggerZoneAddress(triggerZoneId: unknown): string | null {
    const key = typeof triggerZoneId === 'string' ? triggerZoneKey(triggerZoneId) : null;
    return key === null ? null : formatMapObjectAddress({category: 'trigger_zone', zoneId: key});
}
/** 作者预放的哨戒炮保留系统对象 id，房间决定区域坐标。 */
function mapObjectSentryAddress(source: MapObjectAddressSource, objectId: string): string | null {
    const object = (source.project.systemObjects ?? []).find(row => row.kind === 'sentry' && row.id === objectId);
    const room = source.project.rooms.find(row => row.id === object?.roomId),
        key = sentryObjectKey(objectId);
    if (!room || !key) return null;
    const {dimension, layer, index} = coordinates(source, room.zoneId, 'sentry');
    return formatMapObjectAddress({category: 'sentry', dimension, layer, zone: index, objectId: key});
}
/** 已摆下的单台发电机：自由设备继承原规则身份，门／目标设备保留自己的物品身份。 */
export function mapObjectGeneratorAddress(source: MapObjectAddressSource, objectId: string): string | null {
    const devices = source.project.rooms.flatMap(room =>
        (room.fixedItems ?? []).filter(item => item.kind === 'generator' && item.id === objectId).map(item => ({room, item}))
    );
    if (devices.length !== 1) return devices.length === 0 ? randomGeneratorAddress(source, objectId) : null;
    const {room, item} = devices[0];
    if (item.kind !== 'generator' || fixedTaskObjectProblems(source.project, item, '', room).some(problem => problem.severity !== 'warning')) return null;
    const authorId = item.role.scope === 'zone' ? item.role.placementId : item.id;
    if (generatorAuthorKey(authorId) === null || (item.role.scope === 'zone' && !authorId.startsWith('author:'))) return null;
    const zoneId = item.role.scope === 'zone' ? item.role.zoneId : room.zoneId;
    const {dimension, layer, index} = coordinates(source, zoneId, 'generator');
    return formatMapObjectAddress({category: 'generator', dimension, layer, zone: index, group: false, authorId});
}
/** 一个交互点的地址：点自己的作者 id 是全部身份，三个坐标固定 0。 */
export function interactionPointAddress(pointId: unknown): string | null {
    const key = typeof pointId === 'string' ? interactionPointKey(pointId) : null;
    return key === null ? null : formatMapObjectAddress({category: 'interaction_point', pointId: key});
}
/** 一只定点敌人的地址只认它自己的作者 id；房间、区域和当前位置都不参与身份。 */
function mapObjectFixedEnemyAddress(source: MapObjectAddressSource, enemyId: string): string | null {
    const matches = source.project.rooms.flatMap(room => room.enemySpawns.filter(enemy => enemy.id === enemyId));
    return matches.length === 1 && fixedEnemyToken(enemyId) !== null ? formatMapObjectAddress({category: 'enemy', enemyId}) : null;
}
/** 一个地图区域里的触发区：区挂在房间上（`roomId`），房间属于区域（`zoneId`），所以区的地址由区
 *  自己的作者 id 渲染，与它在工程里的名字、房间名和区域 id 都无关。 */
function triggerZonesOfZone(project: MapObjectAddressProject, zoneId: string): readonly {id: string}[] {
    const rooms = new Map((project.rooms ?? []).map(room => [room.id, room.zoneId]));
    return (project.triggerZones ?? []).filter(zone => rooms.get(zone.roomId) === zoneId);
}
function interactionPointsOfZone(project: MapObjectAddressProject, zoneId: string): readonly {id: string}[] {
    const rooms = new Map((project.rooms ?? []).map(room => [room.id, room.zoneId]));
    return (project.interactionPoints ?? []).filter(point => rooms.get(point.roomId) === zoneId);
}

/** 一个区域能从工程渲染出的实际对象地址；机组和其他运行序号对象没有作者实例表。 */
function mapObjectZoneAddresses(source: MapObjectAddressSource, zoneId: string): Record<MapObjectAddressableCategory, string[]> {
    const door = mapObjectDoorAddressOrNull(source, zoneId);
    const weak = authoredWeakDoorRooms(source.project)
        .filter(room => room.zoneId === zoneId)
        .map(room =>
            resolveMapObjectReference(
                source,
                formatMapObjectReference({category: 'door', objectId: weakDoorObjectId(room.id), levelId: source.project.id, name: room.name})
            )
        );
    const interior = interiorDoorDefinitions(source.project)
        .filter(row => row.zoneId === zoneId)
        .map(row => mapObjectInteriorDoorAddress(source, row.objectId));
    const zones = triggerZonesOfZone(source.project, zoneId)
        .map(zone => triggerZoneAddress(zone.id))
        .filter((address): address is string => address !== null);
    const points = interactionPointsOfZone(source.project, zoneId)
        .map(point => interactionPointAddress(point.id))
        .filter((address): address is string => address !== null);
    const models = (source.project.placedModels ?? [])
        .filter(model => source.project.rooms.some(room => room.id === model.roomId && room.zoneId === zoneId))
        .map(model => placedModelAddress(model.id))
        .filter((address): address is string => address !== null);
    const enemies = source.project.rooms
        .filter(room => room.zoneId === zoneId)
        .flatMap(room => room.enemySpawns)
        .map(enemy => mapObjectFixedEnemyAddress(source, enemy.id))
        .filter((address): address is string => address !== null);
    const sentries = (source.project.systemObjects ?? []).filter(
        object => object.kind === 'sentry' && source.project.rooms.some(room => room.id === object.roomId && room.zoneId === zoneId)
    );
    let sentry: string[] = [];
    try {
        sentry = sentries.map(object => mapObjectSentryAddress(source, object.id)).filter((address): address is string => address !== null);
    } catch (error) {
        if (!(error instanceof MapObjectAddressError)) throw error;
    }
    const generator: string[] = [];
    generator.push(...randomGeneratorAddresses(source, zoneId));
    const fog_repeller: string[] = [];
    for (const room of source.project.rooms.filter(row => row.zoneId === zoneId))
        for (const item of room.fixedItems ?? []) {
            // Vanilla ItemDataBlock 133: Carry_HeavyFogRepeller. Its sphere is owned by this fixed pickup.
            if (item.kind === 'item' && item.itemId === 133 && fixedItemToken(item.id)) {
                const {dimension, layer, index} = coordinates(source, zoneId, 'fog_repeller');
                fog_repeller.push(formatMapObjectAddress({category: 'fog_repeller', dimension, layer, zone: index, token: fixedItemToken(item.id)!}));
            }
            if (item.kind !== 'generator') continue;
            try {
                const address = mapObjectGeneratorAddress(source, item.id);
                if (address !== null) generator.push(address);
            } catch (error) {
                if (!(error instanceof MapObjectAddressError)) throw error;
            }
        }
    return {
        door: [...(door === null ? [] : [door]), ...weak, ...interior],
        terminal: mapObjectTerminalAddressesOrEmpty(source, zoneId),
        generator,
        trigger_zone: zones,
        interaction_point: points,
        model: models,
        enemy: enemies,
        shuttlebox: mapObjectShuttleboxAddressesOrEmpty(source, zoneId),
        zone: mapObjectLevelZoneAddressOrEmpty(source, zoneId),
        sentry,
        reactor: [],
        uplink: [],
        fog_repeller,
        extraction: mapObjectExtractionAddresses(source, zoneId),
        'item-rule': mapItemRules(source.project)
            .filter(rule => rule.zoneId === zoneId)
            .map(rule => spawnRuleAddress('item-rule', rule.id)),
        'enemy-rule': mapEnemyRules(source.project)
            .filter(rule => rule.zoneId === zoneId)
            .map(rule => spawnRuleAddress('enemy-rule', rule.id)),
        'model-rule': (source.project.placedModelRules ?? []).filter(rule => rule.zoneIds[0] === zoneId).map(rule => spawnRuleAddress('model-rule', rule.id))
    };
}
/** Only the endpoint selected by the authored extraction kind is published. A point in the entry room is still
 * the exit host; sharing a room never turns it back into the elevator endpoint. */
function mapObjectExtractionAddresses(source: MapObjectAddressSource, zoneId: string): string[] {
    const {project} = source,
        current = extractionEndpoint(project);
    const room = project.rooms.find(row => row.id === current?.roomId);
    if (!current || room?.zoneId !== zoneId) return [];
    const {dimension, layer, index} = coordinates(source, zoneId, 'extraction');
    return [formatMapObjectAddress({category: 'extraction', dimension, layer, zone: index, endpoint: current.endpoint})];
}
/** 整关能从工程渲染出的对象地址 → 所在区域；运行序号对象不在表里。 */
export function mapObjectAddressTable(source: MapObjectAddressSource): Map<string, {zoneId: string; category: MapObjectAddressableCategory}> {
    const table = new Map<string, {zoneId: string; category: MapObjectAddressableCategory}>();
    for (const zone of source.project.zones) {
        const addresses = mapObjectZoneAddresses(source, zone.id);
        for (const category of mapObjectAddressableCategories)
            for (const address of addresses[category]) if (!table.has(address)) table.set(address, {zoneId: zone.id, category});
    }
    return table;
}
/** 可渲染对象核对实例；运行序号对象没有作者侧实例表，只核对地址里的区域坐标。
 *  容器通过此检查不证明实例存在，也不证明编号在生成、读档或联机时稳定。 */
export function validateMapObjectAddressLiteral(
    source: MapObjectAddressSource,
    address: unknown,
    addressTable: () => ReturnType<typeof mapObjectAddressTable> = () => mapObjectAddressTable(source)
): MapObjectAddressRefusal | null {
    if (typeof address !== 'string')
        return {code: 'map-object-address-unavailable', message: t('mapPackageUi.mapObjectAddressLiteralMalformed', {address: String(address)})};
    if (isVanillaWorldObjectAddress(address)) {
        const exists = vanillaWorldObjects(source.project).some(
            object => vanillaWorldObjectAddress(source.project, source.bindings, object.objectId) === address
        );
        return exists ? null : {code: 'map-object-address-unavailable', message: t('mapPackageUi.mapObjectAddressLiteralMissing', {address})};
    }
    const parsed = parseMapObjectAddress(address);
    if (!parsed) return {code: 'map-object-address-unavailable', message: t('mapPackageUi.mapObjectAddressLiteralMalformed', {address: String(address)})};
    if (parsed.category === 'item') {
        const found = source.project.rooms.some(room =>
            (room.fixedItems ?? []).some(item => {
                if (fixedItemToken(item.id) !== parsed.token) return false;
                try {
                    return mapObjectFixedItemAddress(source, item.id) === address;
                } catch {
                    return false;
                }
            })
        );
        return found ? null : {code: 'map-object-address-unavailable', message: t('mapPackageUi.mapObjectAddressLiteralMissing', {address: String(address)})};
    }
    if ((parsed.category === 'generator' && parsed.group) || parsed.category === 'reactor' || parsed.category === 'uplink')
        return zoneAtCoordinates(source, parsed) === null
            ? {
                  code: 'map-object-address-unavailable',
                  message: t(
                      parsed.category === 'generator' ? 'mapPackageUi.mapObjectAddressGeneratorZoneMissing' : 'mapPackageUi.mapObjectAddressRuntimeZoneMissing',
                      {address: String(address)}
                  )
              }
            : null;
    if (addressTable().has(address)) return null;
    return {code: 'map-object-address-unavailable', message: t('mapPackageUi.mapObjectAddressLiteralMissing', {address: String(address)})};
}
/** 三个坐标对应的区域，或 null：`coordinates` 的反函数，读同一份绑定（布局的维度与层 + 区域的
 *  LocalIndex）。发电机地址的字面量校验按它核对，所以「这一关有没有那个区域」只有这一处判断。 */
function zoneAtCoordinates(source: MapObjectAddressSource, address: {dimension: number; layer: number; zone: number}): MapZone | null {
    for (const zone of source.project.zones) {
        const binding = source.bindings.zones?.[zone.id],
            layout = binding ? source.bindings.layouts?.[binding.layoutId] : null;
        if (!binding || !layout) continue;
        if (layout.dimension === address.dimension && layout.layer === address.layer && binding.index === address.zone) return zone;
    }
    return null;
}
export function mapObjectNamedAddress(source: MapObjectAddressSource, object: {name: string; category: string; target: string}): string[] {
    if (!(mapObjectCategories as readonly string[]).includes(object.category))
        throw new MapObjectAddressError(
            'map-object-address-unavailable',
            t('mapPackageUi.namedObjectNoRuntimeAddress', {name: object.name, category: object.category})
        );
    return [
        resolveMapObjectReference(
            source,
            formatMapObjectReference({levelId: source.project.id, category: object.category as MapObjectCategory, objectId: object.target, name: object.name})
        )
    ];
}
/** The one author-identity resolver, used by host mounts, card checks and plan compilation. */
export function resolveMapObjectReference(source: MapObjectAddressSource, value: string): string {
    const reference = parseMapObjectReference(value);
    if (!reference) throw new MapObjectAddressError('map-object-address-unavailable', t('mapPackageUi.mapObjectReferenceMissing', {name: value}));
    const {project} = source,
        {category, objectId, name} = reference;
    if (reference.levelId !== project.id)
        throw new MapObjectAddressError('map-object-address-unavailable', t('mapPackageUi.mapObjectReferenceOtherLevel', {name}));
    let address: string | null = null;
    if (category === 'interaction_point' && objectId.startsWith('vanilla:')) address = vanillaWorldObjectAddress(project, source.bindings, objectId);
    else if (category === 'zone' && project.zones.some(row => row.id === objectId)) address = mapObjectLevelZoneAddress(source, objectId);
    else if (category === 'door') {
        const interior = interiorDoorDefinition(project, objectId);
        if (interior) address = mapObjectInteriorDoorAddress(source, objectId);
        const weak = authoredWeakDoorRoom(project, objectId);
        if (weak) {
            const row = coordinates(source, weak.zoneId, 'door');
            address = formatMapObjectAddress({
                category: 'door',
                dimension: row.dimension,
                layer: row.layer,
                zone: row.index,
                token: weakDoorRoomToken(weak.id)
            });
        }
        const zone =
            project.zones.find(row => row.entryDoorId === objectId && project.doors.some(door => door.id === objectId)) ??
            project.zones.find(row => row.id === bulkheadDoorZone(project, objectId));
        if (zone) address = mapObjectDoorAddress(source, zone.id);
    } else if (category === 'terminal') {
        const target = parseTerminalObjectTarget(project, objectId),
            binding = source.bindings.terminals?.[objectId];
        if (target && binding && target.zoneId === binding.zoneId && target.placementIndex === binding.index)
            address = mapObjectTerminalAddresses(source, target.zoneId)[target.placementIndex] ?? null;
    } else if (category === 'generator') address = mapObjectGeneratorAddress(source, objectId);
    else if (category === 'item-rule' && mapItemRules(project).some(row => row.id === objectId)) address = spawnRuleAddress('item-rule', objectId);
    else if (category === 'enemy-rule' && mapEnemyRules(project).some(row => row.id === objectId)) address = spawnRuleAddress('enemy-rule', objectId);
    else if (category === 'model-rule' && (project.placedModelRules ?? []).some(row => row.id === objectId)) address = spawnRuleAddress('model-rule', objectId);
    else if (category === 'enemy') address = mapObjectFixedEnemyAddress(source, objectId);
    else if (category === 'shuttlebox') address = mapObjectShuttleboxAddress(source, objectId);
    else if (category === 'sentry') address = mapObjectSentryAddress(source, objectId);
    else if (category === 'trigger_zone' && (project.triggerZones ?? []).some(row => row.id === objectId && project.rooms.some(room => room.id === row.roomId)))
        address = triggerZoneAddress(objectId);
    else if (
        category === 'interaction_point' &&
        (project.interactionPoints ?? []).some(row => row.id === objectId && project.rooms.some(room => room.id === row.roomId))
    )
        address = interactionPointAddress(objectId);
    else if (category === 'model' && (project.placedModels ?? []).some(row => row.id === objectId && project.rooms.some(room => room.id === row.roomId)))
        address = placedModelAddress(objectId);
    else if (category === 'item' || category === 'fog_repeller') {
        const room = project.rooms.find(row => row.fixedItems?.some(item => item.id === objectId));
        const item = room?.fixedItems?.find(row => row.id === objectId);
        if (room && item && (category === 'item' ? item.kind === 'item' || item.kind === 'door-key' : item.kind === 'item' && item.itemId === 133)) {
            const fixed = mapObjectFixedItemAddress(source, objectId);
            address = category === 'item' ? fixed : fixed.replace(/^item\//, 'fog_repeller/');
        }
    } else if (category === 'extraction') {
        const endpoint = objectId.startsWith('elevator:') ? 'elevator' : objectId.startsWith('exit:') ? 'exit' : null;
        const roomId = endpoint ? objectId.slice(endpoint.length + 1) : '',
            room = project.rooms.find(row => row.id === roomId);
        const current = extractionEndpoint(project);
        if (endpoint && room && current?.endpoint === endpoint && current.roomId === room.id) {
            const {dimension, layer, index} = coordinates(source, room.zoneId, 'extraction');
            address = formatMapObjectAddress({category, dimension, layer, zone: index, endpoint});
        }
    } else if (category === 'reactor' || category === 'uplink') {
        const object = project.levelObjects.find(row => row.id === objectId && row.category === category);
        if (object?.locator && project.zones.some(row => row.id === object.locator!.zoneId)) {
            const {dimension, layer, index} = coordinates(source, object.locator.zoneId, category);
            address = formatMapObjectAddress({category, dimension, layer, zone: index, serial: object.locator.serial});
        }
    }
    if (address === null) throw new MapObjectAddressError('map-object-address-unavailable', t('mapPackageUi.mapObjectReferenceMissing', {name}));
    return address;
}

interface MapObjectIdentity {
    category: MapObjectCategory;
    objectId: string;
    zoneId: string;
    address: string;
}
/** Current addresses are a projection of live identities. No address can recover a deleted identity. */
export function mapObjectIdentities(source: MapObjectAddressSource): MapObjectIdentity[] {
    const rows: MapObjectIdentity[] = [],
        {project} = source;
    const add = (category: MapObjectCategory, objectId: string, zoneId: string) => {
        try {
            const value = formatMapObjectReference({category, objectId, levelId: project.id, name: categoryName(category)});
            rows.push({category, objectId, zoneId, address: resolveMapObjectReference(source, value)});
        } catch (error) {
            if (!(error instanceof MapObjectAddressError)) throw error;
        }
    };
    for (const zone of project.zones) {
        add('zone', zone.id, zone.id);
        if (zone.entryDoorId) add('door', zone.entryDoorId, zone.id);
        else if (bulkheadDoorZone(project, bulkheadDoorId(zone.id))) add('door', bulkheadDoorId(zone.id), zone.id);
        for (const terminal of nativeBlocks(zone.nativeFields.TerminalPlacements))
            if (typeof terminal.authorId === 'string') add('terminal', terminal.authorId, zone.id);
    }
    for (const room of project.rooms) {
        for (const enemy of room.enemySpawns) add('enemy', enemy.id, room.zoneId);
        for (const item of room.fixedItems ?? []) {
            if (item.kind === 'generator') add('generator', item.id, room.zoneId);
            if (item.kind === 'item' || item.kind === 'door-key') add('item', item.id, room.zoneId);
            if (item.kind === 'item' && item.itemId === 133) add('fog_repeller', item.id, room.zoneId);
        }
    }
    for (const object of vanillaWorldObjects(project)) add('interaction_point', object.objectId, object.zoneId);
    for (const room of authoredWeakDoorRooms(project)) add('door', weakDoorObjectId(room.id), room.zoneId);
    for (const door of interiorDoorDefinitions(project)) add('door', door.objectId, door.zoneId);
    for (const category of ['trigger_zone', 'interaction_point'] as const)
        for (const object of category === 'trigger_zone' ? (project.triggerZones ?? []) : (project.interactionPoints ?? [])) {
            const room = project.rooms.find(row => row.id === object.roomId);
            if (room) add(category, object.id, room.zoneId);
        }
    for (const object of project.placedModels ?? []) {
        const room = project.rooms.find(row => row.id === object.roomId);
        if (room) add('model', object.id, room.zoneId);
    }
    for (const object of project.systemObjects ?? [])
        if (object.kind === 'sentry' || object.kind === 'shuttlebox') {
            const zoneId = object.zoneId ?? project.rooms.find(row => row.id === object.roomId)?.zoneId;
            if (zoneId) add(object.kind, object.id, zoneId);
        }
    const endpoint = extractionEndpoint(project),
        endpointRoom = project.rooms.find(row => row.id === endpoint?.roomId);
    if (endpoint && endpointRoom) add('extraction', endpoint.endpoint + ':' + endpointRoom.id, endpointRoom.zoneId);
    for (const object of project.levelObjects)
        if ((object.category === 'reactor' || object.category === 'uplink') && object.locator) add(object.category, object.id, object.locator.zoneId);
    return rows;
}

/** Explicit scopes isolate identical local addresses; an unscoped or conflicting scope remains ambiguous. */
export function assertMapObjectAddressLevelScope(uses: readonly MapObjectAddressUse[]): void {
    const byAddress = new Map<string, Map<string, string>>();
    for (const use of uses) {
        const key = (use.scope ?? '') + '\0' + use.address,
            levels = byAddress.get(key) ?? new Map<string, string>();
        levels.set(use.levelId, use.levelName);
        byAddress.set(key, levels);
    }
    for (const use of uses)
        if (!use.scope) {
            const levels = new Map(uses.filter(row => row.address === use.address).map(row => [row.levelId, row.levelName]));
            byAddress.set('\0' + use.address, levels);
        }
    for (const [address, levels] of byAddress) {
        if (levels.size < 2) continue;
        throw new MapObjectAddressError(
            'map-object-address-ambiguous',
            t('mapPackageUi.mapObjectAddressAmbiguous', {address: address.split('\0')[1], count: levels.size, levels: [...levels.values()].join(', ')})
        );
    }
}
