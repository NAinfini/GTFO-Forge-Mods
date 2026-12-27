import {t} from '../../shared/i18n/i18n.ts';
/** 目标层（Main / Secondary / Overload）与隔离门在原生层数据上的唯一读写处（合同 §4.2.1 的 Bulkhead 行）。
 *
 *  原版语义来自三处可核对的出处：`Web/public/data/maps/game` 里 Rundown / LevelLayout 块的逐关统计、
 *  `map-native-codec.ts` 对同一批字段的解码 / 编码行为，以及 build 20403457 的静态反编译（`map-bulkhead-topology.ts`）。
 *  - `BuildSecondaryFrom` / `BuildThirdFrom` 是 `BuildLayerFromData{LayerType,Zone}`：`LayerType` 是来源层
 *    （0 主 / 1 次 / 2 附加），`Zone` 是来源层主维度布局里的区域 LocalIndex。解码端用 `LayerType` 选出
 *    `layer===LayerType && dimension===0` 的布局再按 `Zone` 找区域；编码端反过来从容纳 `Zone` 的区域自己的
 *    布局层写出 `LayerType`，所以工程里只写 `Zone` 的 `{$ref:'zone'}` 就够。
 *  - `ZonesWithBulkheadEntrance` / `BulkheadDoorControllerPlacements` / `BulkheadKeyPlacements` 都住在区域自己那一层
 *    的 `LayerData` 上，编码对跨层引用直接报 `Bulkhead entrance must remain in its owning layer`。
 *  - 一台隔离门控制器（DC）就是一行 `BulkheadDoorControllerPlacements`，开的门全由它所在区域 Z 的拓扑决定：同层
 *    入口表里从 Z 建出的子区域、`Build*From` 指着 Z 的次要 / 附加层，每层至多一扇（`map-bulkhead-topology.ts`）。
 *    行没有「目标层」字段，次序也不对应目标层；`Build*From` 的来源区域不写进入口表（原版 0 关这么写）。
 *  - 隔离门钥匙（物品 146）由各层的 `BulkheadKeyPlacements` 生成，每开一项消耗一把；原版钥匙数等于或少于（玩家
 *    二选一）选项数，从不多于。作者的定点 146 是把原版钥匙挪到这里的点，不是新物品（`map-fixed-placement.ts` 的 `bulkheadKeys`）。
 *  - 原版统计：43 关启用次要层，全部 `BuildSecondaryFrom.LayerType===0`；20 关启用附加层，`LayerType` 为 0 的 16 关、
 *    为 1 的 4 关，从不从附加层自己建。
 *
 *  这些字段全部住在 `project.native.levelFields`：两个 Enabled 标志与 `Build*From` 在根上，层数据在
 *  `MainLayerData` / `SecondaryLayerData` / `ThirdLayerData` 里，区域引用一律是 `{$ref:'zone'}`。
 *  这里不 import `map-game.ts`：`map-fixed-placement.ts` 与 `map-room-layout.ts` 都要读它，不能让它们经
 *  这一个模块绕回 `map-game → map-fixed-export → map-fixed-placement` 的环。 */
import type {MapProject, NativeBlock, NativeLayout, NativeMapProject} from './map-types.ts';
import {isRecord} from '../json.ts';
import {extractionRoomId} from './map-extraction.ts';
import {parseMapObjectReference} from '../map-object-address.ts';
import {
    bulkheadTopology,
    type BulkheadController,
    type BulkheadKey,
    type BulkheadTopology,
    type BulkheadTopologyInput,
    type BulkheadZone
} from './map-bulkhead-topology.ts';

export const levelLayerKeys = ['MainLayerData', 'SecondaryLayerData', 'ThirdLayerData'] as const;
export type ObjectiveLayer = 0 | 1 | 2;
/** 隔离门通往的层，也是 DC 门表的键：主要层（同层隔离门）、次要层、附加层。 */
export type BulkheadTargetLayer = BulkheadKey;
/** 由隔离门建出的层：次要层（1）与附加层（2）。主要层不由别处建。 */
export type BuiltLayer = 1 | 2;

export const buildFromKey = (target: BuiltLayer): string => (target === 1 ? 'BuildSecondaryFrom' : 'BuildThirdFrom');
export const layerEnabledKey = (target: BuiltLayer): string => (target === 1 ? 'SecondaryLayerEnabled' : 'ThirdLayerEnabled');

const nativeBlocks = (value: unknown): NativeBlock[] => (Array.isArray(value) ? value.filter(isRecord).map(row => row as NativeBlock) : []);
const keyGroups = (value: unknown): NativeBlock[][] => (Array.isArray(value) ? value.filter(Array.isArray).map(group => group as NativeBlock[]) : []);
const zoneReference = (value: unknown): string | null => {
    const row = isRecord(value) ? value : null;
    return row?.$ref === 'zone' && typeof row.id === 'string' ? row.id : null;
};
const zoneToken = (id: string): NativeBlock => ({$ref: 'zone', id});

/** 一层的层数据（ObjectiveData、BulkheadDoorControllerPlacements、ZonesWithBulkheadEntrance 等）。 */
export function levelLayerData(project: Pick<MapProject, 'native'>, layer: ObjectiveLayer): NativeBlock | null {
    const value = project.native?.levelFields?.[levelLayerKeys[layer]];
    return isRecord(value) ? value : null;
}
/** 一层可写的层数据：没有就建一份。调用方写进去的就是导出读的那一份。 */
export function editableLevelLayerData(project: Pick<MapProject, 'native'>, layer: ObjectiveLayer): NativeBlock {
    const key = levelLayerKeys[layer],
        value = project.native?.levelFields?.[key];
    if (isRecord(value)) return value;
    const created: NativeBlock = {};
    (project.native as {levelFields: NativeBlock}).levelFields[key] = created;
    return created;
}
/** 一个区域所在的布局层（区域或它的布局缺失时为 null）。作者点写在哪一层、`forge/bulkhead-keys.forge`
 *  的 `layer` 与定点 146 的规则读的都是它。 */
export function zoneLayer(project: Pick<MapProject, 'native' | 'zones'>, zoneId: string): ObjectiveLayer | null {
    const zone = project.zones.find(row => row.id === zoneId);
    const layout = zone ? project.native?.layouts.find(row => row.id === zone.layoutId) : undefined;
    return layout ? layout.layer : null;
}
/** 区域在不在它那层的主维度布局里：隔离门、DC 与入口表只认主维度。 */
export function primaryZoneLayer(project: Pick<MapProject, 'native' | 'zones'>, zoneId: string): ObjectiveLayer | null {
    const zone = project.zones.find(row => row.id === zoneId);
    const layout = zone ? project.native?.layouts.find(row => row.id === zone.layoutId) : undefined;
    return layout && !layout.dimensionId ? layout.layer : null;
}
/** 一层的主维度布局（`dimensionId` 为 null）：层存在与否就看它。 */
export function primaryLayerLayout(project: Pick<MapProject, 'native'>, layer: ObjectiveLayer): NativeLayout | null {
    return project.native?.layouts.find(layout => layout.layer === layer && !layout.dimensionId) ?? null;
}
/** 还没建的目标层：先次要层后附加层。两层都在时没有可建的层。 */
export function freeBulkheadLayer(project: Pick<MapProject, 'native'>): BuiltLayer | null {
    for (const target of [1, 2] as const) if (!primaryLayerLayout(project, target)) return target;
    return null;
}
/** `Build{Target}From.Zone` 指的来源区域（这一层的隔离门所在的区域）。 */
export function bulkheadEntranceZoneId(project: Pick<MapProject, 'native'>, target: BuiltLayer): string | null {
    const from = project.native?.levelFields?.[buildFromKey(target)];
    return zoneReference(isRecord(from) ? from.Zone : undefined);
}
/** 一个目标层的来源层：`Build{Target}From.Zone` 那个区域自己所属的层。 */
export function bulkheadSourceLayer(project: Pick<MapProject, 'native' | 'zones'>, target: BuiltLayer): ObjectiveLayer | null {
    const zoneId = bulkheadEntranceZoneId(project, target);
    return zoneId ? zoneLayer(project, zoneId) : null;
}
/** 来源层能不能建这个目标层：原版次要层只从主要层建；附加层从主要层或次要层建，不从附加层自己建。 */
export function bulkheadSourceAllowed(target: BuiltLayer, source: ObjectiveLayer): boolean {
    return target === 1 ? source === 0 : source === 0 || source === 1;
}

/** 工程的隔离门拓扑输入：区域身份就是工程区域 id。入口表与控制器行只认同层主维度的区域（编码端对跨层引用直接拒绝）。 */
function projectBulkheadTopologyInput(project: Pick<MapProject, 'native' | 'zones'>): BulkheadTopologyInput {
    const zones: BulkheadZone[] = [];
    for (const zone of project.zones) {
        const layer = primaryZoneLayer(project, zone.id);
        if (layer !== null) zones.push({id: zone.id, layer, parent: zone.parentZoneId});
    }
    const entrances: string[] = [],
        controllers: string[] = [];
    for (const layer of [0, 1, 2] as const) {
        const data = levelLayerData(project, layer);
        for (const id of nativeBlocks(data?.ZonesWithBulkheadEntrance).map(zoneReference))
            if (id && primaryZoneLayer(project, id) === layer) entrances.push(id);
        for (const row of bulkheadControllerRows(project, layer)) {
            const id = zoneReference(row.ZoneIndex);
            if (id) controllers.push(id);
        }
    }
    const layers: BulkheadTopologyInput['layers'][number][] = [];
    for (const layer of [1, 2] as const) {
        const root = primaryLayerLayout(project, layer)?.rootZoneId;
        if (root && project.native?.levelFields?.[layerEnabledKey(layer)] === true) layers.push({layer, root, source: bulkheadEntranceZoneId(project, layer)});
    }
    return {zones, entrances, layers, controllers};
}
export const projectBulkheadTopology = (project: Pick<MapProject, 'native' | 'zones'>): BulkheadTopology =>
    bulkheadTopology(projectBulkheadTopologyInput(project));
/** 一层数据上的控制器行。 */
export function bulkheadControllerRows(project: Pick<MapProject, 'native'>, layer: ObjectiveLayer): NativeBlock[] {
    return nativeBlocks(levelLayerData(project, layer)?.BulkheadDoorControllerPlacements);
}
/** 区域里的那台 DC（没有行时为 null）。同一区域两行由校验点名，这里取第一行。 */
function bulkheadControllerIn(project: Pick<MapProject, 'native' | 'zones'>, zoneId: string): BulkheadController | null {
    return projectBulkheadTopology(project).controllers.find(controller => controller.zone === zoneId) ?? null;
}
/** 能开这扇门（门后区域 `targetZoneId`）的那台 DC 所在的区域；没有 DC 能开时为 null。 */
export function bulkheadControllerZoneFor(project: Pick<MapProject, 'native' | 'zones'>, targetZoneId: string): string | null {
    return projectBulkheadTopology(project).controllers.find(controller => controller.options.some(door => door.target === targetZoneId))?.zone ?? null;
}
/** 一条新的控制器行：与 `map-native-terminal.ts` 新建终端行同一条原生写法（Start 权重 1、其余 0、种子 0）。 */
function bulkheadControllerRowFor(zoneId: string): NativeBlock {
    return {ZoneIndex: zoneToken(zoneId), PlacementWeights: {Start: 1, Middle: 0, End: 0}, AreaSeedOffset: 0, MarkerSeedOffset: 0};
}
const requireNative = (project: MapProject): NativeMapProject => {
    if (!project.native) throw Error(t('authoringMessages.mapObjectiveLayers.a_target_layer_needs_native_d069dc'));
    return project as NativeMapProject;
};
const controllerLayer = (project: NativeMapProject, zoneId: string): ObjectiveLayer => {
    const layer = primaryZoneLayer(project, zoneId);
    if (layer === null) throw Error(t('authoringMessages.mapObjectiveLayers.controller_zone_not_primary'));
    return layer;
};
/** 在区域里放一台 DC：原版要有这一行才生成 DC，模组让它直接生成在作者点。区域已有一台时什么都不写。 */
export function addBulkheadControllerRow(project: MapProject, zoneId: string): void {
    const native = requireNative(project),
        layer = controllerLayer(native, zoneId);
    if (bulkheadControllerRows(native, layer).some(row => zoneReference(row.ZoneIndex) === zoneId)) return;
    editableLevelLayerData(native, layer).BulkheadDoorControllerPlacements = [...bulkheadControllerRows(native, layer), bulkheadControllerRowFor(zoneId)];
}
/** 把一台 DC 从一个区域挪到另一个区域：它开的门随新区域的拓扑重新推出。目标区域已有 DC 时拒绝（原版没有同区两台）。 */
export function moveBulkheadControllerRow(project: MapProject, fromZoneId: string, toZoneId: string): void {
    if (fromZoneId === toZoneId) return;
    const native = requireNative(project),
        target = controllerLayer(native, toZoneId);
    if (bulkheadControllerIn(native, toZoneId)) throw Error(t('authoringMessages.mapObjectiveLayers.controller_zone_taken'));
    removeBulkheadControllerRow(native, fromZoneId);
    editableLevelLayerData(native, target).BulkheadDoorControllerPlacements = [...bulkheadControllerRows(native, target), bulkheadControllerRowFor(toZoneId)];
}
/** 撤掉区域里的 DC 行：它开的门变成没有 DC 的隔离门，靠门后区域自己的进入条件与事件打开。 */
export function removeBulkheadControllerRow(project: MapProject, zoneId: string): void {
    const native = requireNative(project);
    for (const layer of [0, 1, 2] as const) {
        const rows = bulkheadControllerRows(native, layer),
            kept = rows.filter(row => zoneReference(row.ZoneIndex) !== zoneId);
        if (kept.length !== rows.length) editableLevelLayerData(native, layer).BulkheadDoorControllerPlacements = kept;
    }
}

/** DC 检查器里一项（主要 / 次要 / 附加）为什么不能勾或不能取消。 */
type BulkheadOptionReason = 'lower-layer' | 'no-child' | 'layer-missing' | 'layer-fixed' | 'layer-elsewhere' | 'last-option';
interface BulkheadOptionState {
    key: BulkheadTargetLayer;
    checked: boolean;
    /** null 表示可以切换。 */
    reason: BulkheadOptionReason | null;
    /** 同层项：可以做隔离门的子区域（非 Apex 门），与当前选中的那一个。 */
    children: string[];
    child: string | null;
    /** 层项：这一层现在从哪个区域建（`layer-elsewhere` 时提示用）。 */
    from: string | null;
}
/** Z 的同层子区域里能做隔离门的那些：从 Z 建出、在主维度、进门不是 Apex 门（Apex 门与隔离门叠在一起的原版行为未证实）。 */
function bulkheadChildren(project: Pick<MapProject, 'native' | 'zones'>, zoneId: string, layer: ObjectiveLayer): string[] {
    return project.zones
        .filter(zone => zone.parentZoneId === zoneId && primaryZoneLayer(project, zone.id) === layer && (zone.nativeFields.SecurityGateToEnter ?? 0) !== 1)
        .map(zone => zone.id);
}
/** 层根有没有在几何上接到来源区域的房间上：接上了，`Build*From` 就由那条连接决定，不能只改数据。 */
function layerAttached(project: Pick<MapProject, 'native' | 'rooms' | 'zones'>, target: BuiltLayer): boolean {
    const root = primaryLayerLayout(project, target)?.rootZoneId;
    return !!root && project.rooms.some(room => room.zoneId === root && room.connection?.kind === 'bulkhead');
}
/** 一台 DC 的三项：勾着没有、能不能切换、为什么。 */
export function bulkheadOptionStates(project: Pick<MapProject, 'native' | 'rooms' | 'zones'>, zoneId: string): BulkheadOptionState[] {
    const controller = bulkheadControllerIn(project, zoneId),
        layer = primaryZoneLayer(project, zoneId);
    const options = controller?.options ?? [];
    return ([0, 1, 2] as const).map(key => {
        const door = options.find(row => row.key === key),
            checked = !!door;
        const base = {key, checked, children: [] as string[], child: door?.kind === 'entrance' ? door.target : null, from: null as string | null};
        if (layer === null || key < layer) return {...base, reason: 'lower-layer' as const};
        if (checked && options.length === 1)
            return {...base, reason: 'last-option' as const, children: key === layer ? bulkheadChildren(project, zoneId, layer) : []};
        if (key === layer) {
            const children = bulkheadChildren(project, zoneId, layer);
            return {...base, children, reason: children.length ? null : ('no-child' as const)};
        }
        const built = key as BuiltLayer,
            from = bulkheadEntranceZoneId(project, built);
        if (!primaryLayerLayout(project, built) || project.native?.levelFields?.[layerEnabledKey(built)] !== true)
            return {...base, reason: 'layer-missing' as const};
        if (checked) return {...base, from, reason: 'layer-fixed' as const};
        if (layerAttached(project, built)) return {...base, from, reason: 'layer-elsewhere' as const};
        return {...base, from, reason: null};
    });
}
/** 不能切换的原因，给检查器的悬停提示与写回时的错误共用。 */
export function bulkheadOptionReasonText(reason: BulkheadOptionReason): string {
    switch (reason) {
        case 'lower-layer':
            return t('mapInspector.bulkheadOption.lowerLayer');
        case 'no-child':
            return t('mapInspector.bulkheadOption.noChild');
        case 'layer-missing':
            return t('mapInspector.bulkheadOption.layerMissing');
        case 'layer-fixed':
            return t('mapInspector.bulkheadOption.layerFixed');
        case 'layer-elsewhere':
            return t('mapInspector.bulkheadOption.layerElsewhere');
        case 'last-option':
            return t('mapInspector.bulkheadOption.lastOption');
    }
}
/** 勾选或取消 DC 的一项，把原版数据写回：
 *  - 同层项：把 Z 的一个子区域写进（或把 Z 的子区域移出）本层的 `ZonesWithBulkheadEntrance`；子区域有几个时要指名；
 *  - 层项：只在层根还没接到任何房间上时，把 `Build*From` 改成 Z；层已经从 Z 建出时不能取消（原版 DC 一定开它）。
 *  写不了时抛出明确的错误，工程不变；不会改动别的区域来凑出结果。 */
export function setBulkheadControllerOption(project: MapProject, zoneId: string, key: BulkheadTargetLayer, on: boolean, child?: string): void {
    const native = requireNative(project);
    const state = bulkheadOptionStates(native, zoneId).find(row => row.key === key)!;
    if (!bulkheadControllerIn(native, zoneId)) throw Error(t('authoringMessages.mapObjectiveLayers.controller_missing'));
    const changingChild = on && state.checked && child !== undefined && child !== state.child;
    if (state.checked === on && !changingChild) return;
    if (state.reason !== null && !(changingChild && state.reason === 'last-option')) throw Error(bulkheadOptionReasonText(state.reason));
    const layer = primaryZoneLayer(native, zoneId)!;
    if (key === layer) {
        const children = new Set(bulkheadChildren(native, zoneId, layer)),
            fields = editableLevelLayerData(native, layer);
        const kept = nativeBlocks(fields.ZonesWithBulkheadEntrance).filter(token => {
            const id = zoneReference(token);
            return !id || !native.zones.some(zone => zone.id === id && zone.parentZoneId === zoneId);
        });
        if (on) {
            const pick = child ?? (children.size === 1 ? [...children][0] : undefined);
            if (!pick) throw Error(t('authoringMessages.mapObjectiveLayers.controller_child_required'));
            if (!children.has(pick)) throw Error(bulkheadOptionReasonText('no-child'));
            kept.push(zoneToken(pick));
        }
        fields.ZonesWithBulkheadEntrance = kept;
        return;
    }
    // 层项只剩「勾上」一种写法（取消已由 layer-fixed 拒绝）：原来的来源区域若有 DC，它会少这一项，少成空就拒绝。
    const built = key as BuiltLayer,
        from = bulkheadEntranceZoneId(native, built);
    const previous = from ? bulkheadControllerIn(native, from) : null;
    if (previous && previous.options.length === 1) throw Error(t('authoringMessages.mapObjectiveLayers.controller_would_be_empty'));
    native.native.levelFields[buildFromKey(built)] = {Zone: zoneToken(zoneId)};
}

/** 一层数据上的钥匙组：`BulkheadKeyPlacements` 的每一项是一把原版钥匙的候选区域表。 */
export function bulkheadKeyGroups(project: Pick<MapProject, 'native'>, layer: ObjectiveLayer): NativeBlock[][] {
    return keyGroups(levelLayerData(project, layer)?.BulkheadKeyPlacements);
}
/** 一层的非空钥匙组数：只有非空组会生成原版钥匙，作者点的上限与次序都按它算。 */
export function bulkheadKeyGroupCount(project: Pick<MapProject, 'native'>, layer: ObjectiveLayer): number {
    return bulkheadKeyGroups(project, layer).filter(group => group.length > 0).length;
}
/** 整关会生成几把隔离门钥匙（各层非空钥匙组之和）。 */
export function bulkheadKeyTotal(project: Pick<MapProject, 'native'>): number {
    return ([0, 1, 2] as const).reduce<number>((sum, layer) => sum + bulkheadKeyGroupCount(project, layer), 0);
}
/** 整关 DC 一共能开几项（每项消耗一把钥匙）。 */
export function bulkheadOptionTotal(project: Pick<MapProject, 'native' | 'zones'>): number {
    return projectBulkheadTopology(project).controllers.reduce((sum, controller) => sum + controller.options.length, 0);
}
/** 一条新的钥匙组：一个候选区域，权重沿用原版 `ZonePlacementData` 的均匀写法。 */
export function bulkheadKeyGroupFor(zoneId: string): NativeBlock[][] {
    return [[{DimensionIndex: 0, LocalIndex: zoneToken(zoneId), Weights: {Start: 1, Middle: 1, End: 1}}]];
}
/** 一组钥匙的候选区域 id。 */
export const bulkheadGroupZoneIds = (group: readonly NativeBlock[]): string[] => group.flatMap(entry => zoneReference(entry.LocalIndex) ?? []);
/** 写回一层的钥匙组表；表空了就删字段。 */
export function writeBulkheadKeyGroups(project: Pick<MapProject, 'native'>, layer: ObjectiveLayer, groups: NativeBlock[][]): void {
    const fields = editableLevelLayerData(project, layer);
    if (groups.length) fields.BulkheadKeyPlacements = groups;
    else delete fields.BulkheadKeyPlacements;
}

interface BulkheadLayerAttachment {
    target: BuiltLayer;
    sourceZoneId: string;
}
/** 建立目标层要写进原版层数据的一切：Enabled 标志、`Build{Target}From`、来源区域里的 DC 行（已有就让那台 DC 多开
 *  这一项），以及在钥匙少于选项时补一组钥匙。新布局与新根区域由这里一起建出来（入口区域必须落在主维度，因为编码端
 *  只按层的主维度布局解析 `Build*From.Zone`）。调用方随后把模板并进新根区域。 */
export function attachBulkheadLayer(project: NativeMapProject, {target, sourceZoneId}: BulkheadLayerAttachment): {layoutId: string; rootZoneId: string} {
    const sourceZone = project.zones.find(zone => zone.id === sourceZoneId);
    if (!sourceZone) throw Error(t('authoringMessages.mapObjectiveLayers.the_bulkhead_entrance_zone_is_185a0e'));
    const sourceLayout = project.native.layouts.find(layout => layout.id === sourceZone.layoutId);
    if (!sourceLayout) throw Error(t('authoringMessages.mapObjectiveLayers.the_bulkhead_entrance_zone_layout_1d0974'));
    const levelFields = project.native.levelFields;
    levelFields[layerEnabledKey(target)] = true;
    levelFields[buildFromKey(target)] = {Zone: zoneToken(sourceZoneId)};
    const layoutId = 'layout:' + crypto.randomUUID(),
        rootZoneId = 'zone:' + crypto.randomUUID();
    project.native.layouts.push({id: layoutId, layer: target, dimensionId: null, rootZoneId, fields: {}});
    project.zones.push({id: rootZoneId, tags: [], enemies: [], layoutId, parentZoneId: null, entryDoorId: null, nativeFields: {}});
    addBulkheadControllerRow(project, sourceZoneId);
    // 每开一项消耗一把钥匙：原版钥匙数通常等于选项数，这里只补到相等，多出来的由作者自己决定。
    if (bulkheadKeyTotal(project) < bulkheadOptionTotal(project)) {
        const fields = editableLevelLayerData(project, sourceLayout.layer);
        fields.BulkheadKeyPlacements = [...bulkheadKeyGroups(project, sourceLayout.layer), ...bulkheadKeyGroupFor(sourceZoneId)];
    }
    return {layoutId, rootZoneId};
}

/** 删除一个目标层：布局、区域、房间、这一层的层数据与 `Build*From`，一起撤掉，不留孤儿。来源区域的 DC 因此一项都
 *  不开时，连同作者放在那个区域里的 DC 点一起撤；钥匙多于剩下的选项时，从来源层撤掉一组。仍被具名对象、行为挂载、
 *  触发区、出生点或撤离点引用的层拒绝删除，不静默改写引用。 */
export function removeBulkheadLayer(project: NativeMapProject, target: BuiltLayer): void {
    const layouts = project.native.layouts.filter(layout => layout.layer === target && !layout.dimensionId);
    if (!layouts.length) throw Error(t('authoringMessages.mapObjectiveLayers.the_target_layer_is_missing_dc2f3b'));
    // 另一个目标层从这一层建时，先删它：留着指向已删层的 `Build*From` 就是孤儿引用。
    const dependent = ([1, 2] as const).find(other => other !== target && bulkheadSourceLayer(project, other) === target);
    if (dependent !== undefined) throw Error(t('authoringMessages.mapObjectiveLayers.another_target_layer_is_built_ad435c'));
    const layoutIds = new Set(layouts.map(layout => layout.id)),
        zones = project.zones.filter(zone => layoutIds.has(zone.layoutId));
    const zoneIds = new Set(zones.map(zone => zone.id)),
        rooms = project.rooms.filter(room => zoneIds.has(room.zoneId));
    const roomIds = new Set(rooms.map(room => room.id)),
        doors = new Set(zones.flatMap(zone => (zone.entryDoorId ? [zone.entryDoorId] : [])));
    for (const layout of layouts) doors.add('bulkhead:' + layout.rootZoneId);
    const blocks = project.native.blocks.filter(block => block.layoutId !== undefined && layoutIds.has(block.layoutId)),
        blockIds = new Set(blocks.map(block => block.id));
    const removed = new Set([...layoutIds, ...zoneIds, ...roomIds, ...doors, ...blockIds]);
    const objectIds = new Set(
        project.levelObjects
            .filter(row => removed.has(row.target) || [...zoneIds].some(zoneId => row.target.startsWith('terminal:' + zoneId + ':')))
            .map(row => row.id)
    );
    const referenced = (value: unknown): boolean =>
        typeof value === 'string'
            ? removed.has(value) || (parseMapObjectReference(value)?.levelId === project.id && removed.has(parseMapObjectReference(value)!.objectId))
            : Array.isArray(value)
              ? value.some(referenced)
              : isRecord(value)
                ? Object.values(value).some(referenced)
                : false;
    if (
        roomIds.has(project.entryRoomId ?? '') ||
        roomIds.has(extractionRoomId(project) ?? '') ||
        (project.triggerZones ?? []).some(zone => roomIds.has(zone.roomId)) ||
        (project.systemObjects ?? []).some(object => roomIds.has(object.roomId ?? '') || zoneIds.has(object.zoneId ?? '')) ||
        objectIds.size > 0 ||
        project.mounts.some(row => objectIds.has(row.host)) ||
        referenced([project.variables, project.mounts, project.zoneEvents, project.behaviors]) ||
        project.pickups.some(pickup => pickup.candidateZoneIds.some(zoneId => zoneIds.has(zoneId))) ||
        project.doors.some(door => door.power?.candidateZoneIds.some(zoneId => zoneIds.has(zoneId)))
    )
        throw Error(t('authoringMessages.mapObjectiveLayers.remove_objective_event_behavior_or_76c453'));
    const sourceZoneId = bulkheadEntranceZoneId(project, target),
        sourceLayer = bulkheadSourceLayer(project, target);
    project.native.layouts = project.native.layouts.filter(layout => !layoutIds.has(layout.id));
    project.zones = project.zones.filter(zone => !zoneIds.has(zone.id));
    project.rooms = project.rooms.filter(room => !roomIds.has(room.id));
    project.doors = project.doors.filter(door => !doors.has(door.id));
    project.native.blocks = project.native.blocks.filter(block => !blockIds.has(block.id));
    project.levelObjects = project.levelObjects.filter(row => !objectIds.has(row.id));
    delete project.native.levelFields[layerEnabledKey(target)];
    delete project.native.levelFields[buildFromKey(target)];
    delete project.native.levelFields[levelLayerKeys[target]];
    if (sourceZoneId === null || sourceLayer === null) return;
    const controller = bulkheadControllerIn(project, sourceZoneId);
    if (controller && !controller.options.length) {
        removeBulkheadControllerRow(project, sourceZoneId);
        for (const room of project.rooms)
            if (room.zoneId === sourceZoneId && room.fixedItems?.some(item => item.kind === 'bulkhead-controller')) {
                const kept = room.fixedItems.filter(item => item.kind !== 'bulkhead-controller');
                if (kept.length) room.fixedItems = kept;
                else delete room.fixedItems;
            }
    }
    // 钥匙多于剩下的选项：从来源层撤掉最后一组非空钥匙。层里剩下的定点 146 不删——那是作者数据，由导出按
    // `bulkhead_key_excess` 点名。
    if (bulkheadKeyTotal(project) > bulkheadOptionTotal(project)) {
        const groups = bulkheadKeyGroups(project, sourceLayer),
            last = groups.map(group => group.length > 0).lastIndexOf(true);
        if (last >= 0) {
            groups.splice(last, 1);
            writeBulkheadKeyGroups(project, sourceLayer, groups);
        }
    }
}

/** 拓扑问题（同区两台 DC、DC 一项不开、同层两扇门、DC 区域缺失）在工程上的点名入口：`map-native-rules.ts` 读它。 */
