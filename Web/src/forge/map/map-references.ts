import {t as authoringText} from '../../shared/i18n/i18n.ts';
import type {MapProject, NativeBlock} from './map-types.ts';
import {collectNativeEvents, type NativeEventEntry} from './map-native-event-index.ts';
import {doorTriggers} from './map-native-audio.ts';
import type {MapLevelObject} from './map-level-objects.ts';
import type {JsonValue} from '../contracts.ts';
import {isNativeBlock, nativeObject} from './map-native-values.ts';
import {terminalObjectTarget, parseTerminalObjectTarget} from './map-level-objects.ts';
import {zoneForDoor, bulkheadDoorId, bulkheadDoorZone} from './map-zone-tree.ts';
import {isRecord} from '../json.ts';

// 「谁引用了我 / 我会触发什么」的唯一一张关系表：地图里对象之间的关系都收成 from → to 的边。
// 边的方向是「引用与作用的方向」：钥匙 → 门、电池 → 发电机 → 门、事件 → 它指向的区域或门。
// 引用索引只读工程与已加载的原生数据，不改任何东西；也不重复已有的解析，对象身份沿用工程自己的拼写：
// `site/map-level-objects.ts` 的 `terminal:<区域 id>:<序号>`、`site/map-project.ts` 进度模型的
// `power:<门 id>` / `cell:<门 id>:<序号>`，原生事件沿用 `site/map-native-event-index.ts`
// （本模块不写第二个事件遍历），门触发字段沿用 `site/map-native-audio.ts` 的 `doorTriggers`。
//
// 对象类别（type）就是地图已有的那几类：
//   zone          `MapZone.id`
//   door          `MapDoor.id`
//   terminal      `terminal:<MapZone.id>:<0 起序号>`
//   generator     `power:<MapDoor.id>`（门的发电机组条件），或具名发电机写下的那条发电机地址
//                 （`generator/<维度>/<层>/<区域>/<序号|group序号>`，键里的序号是关卡生成时的读数）
//   cell          `cell:<MapDoor.id>:<序号>`（门的第几块电池）
//   key           `MapPickup.id`
//   trigger_zone  `MapTriggerZone.id`
//   objective     `NativeAuthoring.blocks[].id`（WardenObjective）
//   scan          `WorldEventChainedPuzzleDatas[].authorId`
//   enemy         官方敌人类型 id（区域配额与房间实例都用同一个拼写）；作者敌人变体是它的工程块 id
//   behavior      `project.behaviors.references[].id`（挂载 `project.mounts[].behavior` 用的同一个拼写）
//   level         固定 `level`
//   level_event   原生事件在工程里的位置（`levelEventRef`）

const mapReferenceObjectTypes = [
    'zone',
    'door',
    'terminal',
    'generator',
    'cell',
    'key',
    'trigger_zone',
    'objective',
    'scan',
    'enemy',
    'behavior',
    'level',
    'level_event'
] as const;
export type MapReferenceObjectType = (typeof mapReferenceObjectTypes)[number];
export interface ObjectRef {
    type: MapReferenceObjectType;
    id: string;
}

/** 边的种类就是关系的名字，界面按它分组，不解析话术。 */
const mapReferenceKinds = [
    'zone-parent',
    'zone-boundary',
    'door-key',
    'door-power',
    'power-cell',
    'key-zone',
    'cell-zone',
    'terminal-zone',
    'scan-zone',
    'object-target',
    'event-source',
    'event-target',
    'event-door',
    'objective-zone',
    'behavior-mount',
    'trigger-zone-zone',
    'enemy-budget',
    'enemy-spawn'
] as const;
type MapReferenceKind = (typeof mapReferenceKinds)[number];
/** 断链原因只有这几种，界面据此说清「断在哪」。 */
const mapReferenceReasons = [
    'missing-object',
    'missing-zone',
    'missing-door',
    'static-zone',
    'unresolved-zone',
    'layer-mismatch',
    'dimension-mismatch',
    'missing-terminal',
    'missing-behavior'
] as const;
type MapReferenceReason = (typeof mapReferenceReasons)[number];

export interface MapReferenceEdge {
    from: ObjectRef;
    to: ObjectRef;
    kind: MapReferenceKind;
    via: string;
    broken: boolean;
    reason?: MapReferenceReason;
}
export interface MapReferenceIndex {
    edges: MapReferenceEdge[];
    bySource: Map<string, MapReferenceEdge[]>;
    byTarget: Map<string, MapReferenceEdge[]>;
}

const mapReferenceKey = (ref: ObjectRef): string => ref.type + '\0' + ref.id;
/** 一个非出生区域的原生入口安全门由区域自己蕴含（`site/map-object-address.ts` 的门地址就是这条规则：
 *  被守卫区域自己的入口闸）。导入的原版关卡里没有 `MapDoor` 记录，所以这种门用 `gate:<区域 id>`
 *  当身份，和作者自己建的门（`MapDoor.id`）一样只是一个对象引用，不新增工程实体。 */
const impliedZoneGateId = (zoneId: string): string => 'gate:' + zoneId;
/** 这个区域的入口门引用：作者建的门、目标层根隔离门、区域蕴含的原生门；出生根没有。 */
function zoneDoorRef(project: MapProject, zone: {id: string; entryDoorId: string | null; parentZoneId: string | null} | null | undefined): ObjectRef | null {
    if (!zone) return null;
    if (zone.entryDoorId) return {type: 'door', id: zone.entryDoorId};
    if (bulkheadDoorZone(project, bulkheadDoorId(zone.id))) return {type: 'door', id: bulkheadDoorId(zone.id)};
    if (zone.parentZoneId === null) return null;
    return {type: 'door', id: impliedZoneGateId(zone.id)};
}
/** 原生事件在工程里的位置：ownerType + ownerId + 事件在 owner 里的路径。事件不是工程实体，身份由
 *  位置决定，所以重新索引同一份工程得到同一个 id。 */
export const levelEventRef = (ownerType: string, ownerId: number | string, path: readonly (string | number)[]): ObjectRef => ({
    type: 'level_event',
    id: ['event', ownerType, ownerId, ...path].join('.')
});
export const powerGeneratorRef = (doorId: string): ObjectRef => ({type: 'generator', id: 'power:' + doorId});
const powerCellRef = (doorId: string, index: number): ObjectRef => ({type: 'cell', id: `cell:${doorId}:${index}`});

const nativeBlocks = (value: JsonValue | undefined, label: string): NativeBlock[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || !value.every(isNativeBlock)) throw Error(authoringText('authoringMessages.englisherrors.authoringData'));
    return value;
};
const doorTriggerFields = new Set<string>(doorTriggers.map(([field]) => field));
/** 作用在区域入口门上的原生事件类型（开门、解锁、锁门）：它们的 `LocalIndex` 指的是那个区域的入口门。 */
export const doorEventTypes: ReadonlySet<number> = new Set([1, 2, 20]);
/** 需要「工程里真的存在」才算闭合的类别；敌人类型由模型目录管、事件按位置自证，都不查存在性。 */
const declaredTypes = new Set<MapReferenceObjectType>([
    'zone',
    'door',
    'terminal',
    'generator',
    'cell',
    'key',
    'trigger_zone',
    'objective',
    'scan',
    'behavior',
    'level'
]);
const layerKeys = ['MainLayerData', 'SecondaryLayerData', 'ThirdLayerData'] as const;

/** 具名对象落到真实对象上的身份：门、终端、发电机、触发区、区域、关卡。解析不出来的具名对象不进
 *  这张表（终端目标文本写不出区域与序号、发电机目标不是一条发电机地址），界面按「没有对象」处理。 */
function namedObjectRefs(project: MapProject): {object: MapLevelObject; type: MapReferenceObjectType; id: string}[] {
    const rows: {object: MapLevelObject; type: MapReferenceObjectType; id: string}[] = [];
    for (const object of project.levelObjects ?? []) {
        const target = String(object?.target ?? '');
        if (!target) continue;
        if (object.category === 'door' && ((project.doors ?? []).some(door => door.id === target) || bulkheadDoorZone(project, target)))
            rows.push({object, type: 'door', id: target});
        else if (object.category === 'terminal' && parseTerminalObjectTarget(project, target)) rows.push({object, type: 'terminal', id: target});
        else if (object.category === 'trigger_zone' && (project.triggerZones ?? []).some(zone => zone.id === target))
            rows.push({object, type: 'trigger_zone', id: target});
        else if (object.category === 'generator' && project.rooms.some(room => room.fixedItems?.some(item => item.kind === 'generator' && item.id === target)))
            rows.push({object, type: 'generator', id: target});
        else if (object.category === 'zone' && project.zones.some(zone => zone.id === target)) rows.push({object, type: 'zone', id: target});
        else if (object.category === 'level') rows.push({object, type: 'level', id: 'level'});
    }
    return rows;
}

/** 工程里现在真实存在的对象，按类别。断链判定与「改完还在不在」共用这一份。 */
export function declaredObjectRefs(project: MapProject): Map<MapReferenceObjectType, Set<string>> {
    const table = new Map<MapReferenceObjectType, Set<string>>(mapReferenceObjectTypes.map(type => [type, new Set<string>()]));
    const add = (type: MapReferenceObjectType, id: string) => {
        if (id) table.get(type)!.add(id);
    };
    for (const zone of project.zones ?? []) {
        add('zone', zone.id);
        const gate = zoneDoorRef(project, zone);
        if (gate) add('door', gate.id);
        for (const [index] of nativeBlocks(zone.nativeFields?.TerminalPlacements, 'TerminalPlacements').entries())
            add('terminal', terminalObjectTarget(project, zone.id, index));
        for (const [index, placement] of nativeBlocks(zone.nativeFields?.WorldEventChainedPuzzleDatas, 'WorldEventChainedPuzzleDatas').entries())
            add('scan', String(placement.authorId ?? 'scan:' + zone.id + ':' + index));
    }
    for (const door of project.doors ?? []) {
        add('door', door.id);
        if (!door.power) continue;
        add('generator', 'power:' + door.id);
        const count = Number.isInteger(door.power.cellCount) && door.power.cellCount > 0 ? door.power.cellCount : 0;
        for (let index = 0; index < count; index++) add('cell', `cell:${door.id}:${index}`);
    }
    for (const pickup of project.pickups ?? []) add('key', pickup.id);
    for (const zone of project.triggerZones ?? []) add('trigger_zone', zone.id);
    for (const block of project.native?.blocks ?? []) if (block?.type === 'WardenObjective' && typeof block.id === 'string') add('objective', block.id);
    for (const reference of project.behaviors?.references ?? []) add('behavior', reference.id);
    for (const block of project.native?.blocks ?? [])
        if (block?.type === 'Enemy') for (const definition of block.behaviors?.definitions ?? []) add('behavior', definition.document.id);
    add('level', 'level');
    for (const row of namedObjectRefs(project)) add(row.type, row.id);
    return table;
}

/** 一个原生事件根：工程自己持有的原生块与区域字段。`collectNativeEvents` 只认这些根里的事件字段，
 *  所以「有哪些事件」与「事件在哪」在整个网站里仍然只有那一条遍历。 */
interface ReferenceRoot {
    ownerType: string;
    ownerId: number;
    layoutId: string | null;
    owner: ObjectRef;
    root: NativeBlock;
}
function referenceRoots(project: MapProject): ReferenceRoot[] {
    const roots: ReferenceRoot[] = [];
    for (const layout of project.native?.layouts ?? []) {
        // `collectNativeEvents` 按数组下标回读区域的 `authorId`，所以这里按同一个顺序拼出 Zones，
        // 并把区域 id 写成 authorId：事件落在哪个工程区域上不靠猜。
        const zones = project.zones.filter(zone => zone.layoutId === layout.id);
        roots.push({
            ownerType: 'LevelLayout',
            ownerId: 0,
            layoutId: layout.id,
            owner: {type: 'level', id: 'level'},
            root: {name: layout.id, Zones: zones.map(zone => ({...zone.nativeFields, authorId: zone.id}))}
        });
    }
    for (const block of project.native?.blocks ?? []) {
        const objective = block.type === 'WardenObjective' && typeof block.id === 'string';
        roots.push({
            ownerType: block.type,
            ownerId: block.sourceId ?? 0,
            layoutId: block.layoutId ?? null,
            owner: objective ? {type: 'objective', id: block.id} : {type: 'level', id: 'level'},
            root: block.fields
        });
    }
    return roots;
}

/** 只读已解码的工程数据：`$ref:'zone'` 是区域引用，`missing-zone`/`static-zone`/`missing-terminal`
 *  是编码器明确写下的「解析不出来」，断链判定读的就是它们。 */
function visitZoneRefs(value: unknown, path: string[], visit: (zoneId: string, path: string[], via: string) => void, via: string): void {
    if (Array.isArray(value)) {
        value.forEach((child, index) => visitZoneRefs(child, [...path, String(index)], visit, via));
        return;
    }
    if (!isRecord(value)) return;
    if (value.$ref === 'zone' && typeof value.id === 'string') {
        visit(value.id, path, via);
        return;
    }
    for (const [key, child] of Object.entries(value)) visitZoneRefs(child, [...path, key], visit, via);
}
function visitBrokenRefs(value: unknown, path: string[], visit: (reason: MapReferenceReason, path: string[], detail: string) => void): void {
    if (Array.isArray(value)) {
        value.forEach((child, index) => visitBrokenRefs(child, [...path, String(index)], visit));
        return;
    }
    if (!isRecord(value)) return;
    if (value.$ref === 'missing-zone') visit('unresolved-zone', path, `${String(value.layoutId ?? '')}[${String(value.index ?? '')}]`);
    else if (value.$ref === 'static-zone') visit('static-zone', path, `${String(value.id ?? '')}[${String(value.index ?? '')}]`);
    else if (value.$ref === 'missing-terminal') visit('missing-terminal', path, `${String(value.zoneId ?? '')}[${String(value.index ?? '')}]`);
    for (const [key, child] of Object.entries(value)) visitBrokenRefs(child, [...path, key], visit);
}
/** 事件指向的区域：解码后的 `{$ref:'zone'}` 直接在边上；静态维度与未解析引用按「指不到区域」处理。 */
function eventZoneTarget(value: unknown): {zoneId: string | null; reason?: MapReferenceReason} {
    if (isRecord(value) && value.$ref === 'zone' && typeof value.id === 'string') return {zoneId: value.id};
    if (isRecord(value) && (value.$ref === 'missing-zone' || value.$ref === 'missing-terminal')) return {zoneId: null, reason: 'unresolved-zone'};
    if (isRecord(value) && value.$ref === 'static-zone') return {zoneId: null, reason: 'static-zone'};
    if (typeof value === 'number' && value) return {zoneId: null, reason: 'unresolved-zone'};
    return {zoneId: null};
}

/** `$ref:'block'` 的目标是否还在：工程文档自己持有的原生块表是唯一判据。原生编辑器把导入的块放进
 *  `project.native.blocks`，视图（`data` 或 `game`）只是它的来源，所以这里不再接受第二张表。 */
function nativeBlockExists(project: MapProject, blockId: string): boolean {
    return (project.native?.blocks ?? []).some(block => String(block.id) === blockId);
}

export function buildMapReferenceIndex(project: MapProject): MapReferenceIndex {
    const declared = declaredObjectRefs(project);
    const objectiveExists = (id: string): boolean => nativeBlockExists(project, id);
    const edges: MapReferenceEdge[] = [];
    const push = (from: ObjectRef, to: ObjectRef, kind: MapReferenceKind, via: string, reason?: MapReferenceReason) => {
        const missing = reason === undefined && declaredTypes.has(to.type) && !declared.get(to.type)!.has(to.id);
        const finalReason = reason ?? (missing ? 'missing-object' : undefined);
        edges.push({from, to, kind, via, broken: finalReason !== undefined, ...(finalReason ? {reason: finalReason} : {})});
    };
    const zoneRef = (zoneId: string): ObjectRef => ({type: 'zone', id: zoneId});
    const zoneExists = (zoneId: string) => declared.get('zone')!.has(zoneId);
    /** 事件指向的区域必须与事件所在的层/维度一致，否则运行期指不到那个区域。 */
    const placement = (layoutId: string | null) => {
        const layout = layoutId ? (project.native?.layouts ?? []).find(row => row.id === layoutId) : null;
        return layout ? {layer: layout.layer, dimension: layout.dimensionId} : null;
    };
    const layoutOfZone = (zoneId: string) =>
        (project.native?.layouts ?? []).find(layout => layout.id === project.zones.find(zone => zone.id === zoneId)?.layoutId) ?? null;
    const pushZone = (from: ObjectRef, zoneId: string, kind: MapReferenceKind, via: string, ownerLayout: string | null) => {
        if (!zoneExists(zoneId)) {
            push(from, zoneRef(zoneId), kind, via, 'missing-zone');
            return;
        }
        const owner = placement(ownerLayout),
            target = placement(layoutOfZone(zoneId)?.id ?? null);
        const reason =
            !owner || !target
                ? undefined
                : owner.layer !== target.layer
                  ? 'layer-mismatch'
                  : owner.dimension !== target.dimension
                    ? 'dimension-mismatch'
                    : undefined;
        push(from, zoneRef(zoneId), kind, via, reason);
    };

    // 区域树：父区域与进入区域的门。这是工程里唯一的边界定义，所以边界边也只有这一处产出。
    for (const zone of project.zones ?? []) {
        if (zone.parentZoneId) pushZone(zoneRef(zone.id), zone.parentZoneId, 'zone-parent', 'MapZone.parentZoneId', zone.layoutId);
        const gate = zoneDoorRef(project, zone);
        if (gate)
            push(
                zoneRef(zone.id),
                gate,
                'zone-boundary',
                zone.entryDoorId ? 'MapZone.entryDoorId' : authoringText('authoringMessages.mapReferences.parent_zone_zone_entrance_door_3633a1', {})
            );
    }
    // 钥匙与电池/发电机：门上的条件就是这三条边；钥匙与电池的落点仍由门的候选区域决定。
    for (const door of project.doors ?? []) {
        if (door.keyId) push({type: 'key', id: door.keyId}, {type: 'door', id: door.id}, 'door-key', 'MapDoor.keyId');
        if (!door.power) continue;
        const generator = powerGeneratorRef(door.id);
        push(generator, {type: 'door', id: door.id}, 'door-power', 'MapDoor.power');
        const candidates = (door.power.candidateZoneIds ?? []).map(String),
            layout = project.zones.find(zone => zone.id === zoneForDoor(project, door.id))?.layoutId ?? null;
        const count = Number.isInteger(door.power.cellCount) && door.power.cellCount > 0 ? door.power.cellCount : 0;
        for (let index = 0; index < count; index++) {
            const cell = powerCellRef(door.id, index);
            push(cell, generator, 'power-cell', 'MapDoor.power.cellCount');
            for (const zoneId of candidates) pushZone(cell, zoneId, 'cell-zone', 'MapDoor.power.candidateZoneIds', layout);
        }
    }
    for (const pickup of project.pickups ?? [])
        for (const zoneId of pickup.candidateZoneIds ?? []) pushZone({type: 'key', id: pickup.id}, zoneId, 'key-zone', 'MapPickup.candidateZoneIds', null);
    // 终端与场景扫描：区域里的每个已放置终端/扫描都是这个区域的对象，事件之外也要能反查。
    for (const zone of project.zones ?? []) {
        for (const [index] of nativeBlocks(zone.nativeFields?.TerminalPlacements, 'TerminalPlacements').entries())
            push(
                {type: 'terminal', id: terminalObjectTarget(project, zone.id, index)},
                zoneRef(zone.id),
                'terminal-zone',
                'MapZone.nativeFields.TerminalPlacements'
            );
        for (const [index, scan] of nativeBlocks(zone.nativeFields?.WorldEventChainedPuzzleDatas, 'WorldEventChainedPuzzleDatas').entries())
            push(
                {type: 'scan', id: String(scan.authorId ?? 'scan:' + zone.id + ':' + index)},
                zoneRef(zone.id),
                'scan-zone',
                'MapZone.nativeFields.WorldEventChainedPuzzleDatas'
            );
    }
    // 原生事件：区域/门/终端/扫描/目标上的事件 → 事件 → 它指向的区域与门。事件遍历只有
    // `collectNativeEvents` 一条，本模块只把结果接成边。
    for (const root of referenceRoots(project)) {
        // 层/维度一致性只在区域自己的事件上判：目标与撤离区本来就可能在别的层或维度里。
        const eventLayout = root.ownerType === 'LevelLayout' ? root.layoutId : null;
        for (const entry of collectNativeEvents(root.ownerType, root.ownerId, root.root)) {
            const zone = typeof entry.zoneId === 'string' ? (project.zones.find(row => row.id === entry.zoneId) ?? null) : null;
            const event = levelEventRef(entry.ownerType, entry.ownerId, entry.path);
            push(eventOwnerRef(project, root, entry, zone), event, 'event-source', `${entry.collection} @ ${entry.path.join('.')}`);
            const target = eventZoneTarget(entry.event?.LocalIndex),
                verify = eventZoneTarget(entry.event?.ZoneForVerification);
            if (target.zoneId) pushZone(event, target.zoneId, 'event-target', `${entry.collection}.LocalIndex`, eventLayout);
            else if (target.reason) push(event, zoneRef(`unresolved:${entry.collection}`), 'event-target', `${entry.collection}.LocalIndex`, target.reason);
            if (verify.zoneId) pushZone(event, verify.zoneId, 'event-target', `${entry.collection}.ZoneForVerification`, eventLayout);
            else if (verify.reason)
                push(
                    event,
                    zoneRef(`unresolved:${entry.collection}.ZoneForVerification`),
                    'event-target',
                    `${entry.collection}.ZoneForVerification`,
                    verify.reason
                );
            // 只对「开门/解锁/锁门/门扫描」这几类事件报门：别的事件没有门这个作用对象。
            const doorAction = doorTriggerFields.has(entry.collection) || doorEventTypes.has(Number(entry.event?.Type));
            if (!doorAction) continue;
            const zoneId = target.zoneId ?? zone?.id ?? null,
                zoneEntry = (zoneId ? project.zones.find(row => row.id === zoneId) : null) ?? zone ?? null;
            const gate = zoneDoorRef(project, zoneEntry);
            if (gate) push(event, gate, 'event-door', authoringText('authoringMessages.mapReferences.zone_entrance_door_cf47ab', {value1: entry.collection}));
        }
    }
    // 目标：任务目标的区域放置与它自己字段里的区域引用。目标块不在了，指向它的每条区域边都如实标断。
    // 目标指向别的层或别的维度是原版就有的事（撤离区、维度里的目标），所以这里不做层一致性判定，
    // 层/维度不一致只在区域自己的事件上判（见上）。
    const objectiveVisits: {blockId: string; zoneId: string; via: string; reason?: MapReferenceReason}[] = [];
    const collectObjective = (value: unknown, path: string[], blockId: string, reason?: MapReferenceReason) => {
        const owner = path.join('.');
        visitZoneRefs(value, path, (zoneId, zonePath, via) => objectiveVisits.push({blockId, zoneId, via: `${via}.${zonePath.join('.')}`, reason}), owner);
        visitBrokenRefs(value, path, (brokenReason, brokenPath, detail) =>
            objectiveVisits.push({blockId, zoneId: `unresolved:${detail}`, via: `${owner}.${brokenPath.join('.')}`, reason: reason ?? brokenReason})
        );
    };
    for (const layerKey of layerKeys) {
        const layer = nativeObject(project.native?.levelFields?.[layerKey]);
        const data = nativeObject(layer?.ObjectiveData);
        const visitReference = (reference: unknown, via: string) => {
            if (!isRecord(reference)) return;
            const blockId = isRecord(reference.DataBlockId) && reference.DataBlockId.$ref === 'block' ? String(reference.DataBlockId.id) : '';
            const reason = blockId && !objectiveExists(blockId) ? 'missing-object' : undefined;
            if (blockId) collectObjective(reference, [layerKey, via], blockId, reason);
            const chained = reference.ChainedObjectiveData;
            if (chained !== undefined && !Array.isArray(chained)) throw Error(authoringText('authoringMessages.englisherrors.authoringData'));
            const chainedEntries = Array.isArray(chained) ? chained : [];
            for (const [index, entry] of chainedEntries.entries()) visitReference(entry, via + '.ChainedObjectiveData[' + index + ']');
        };
        visitReference(data, 'ObjectiveData');
    }
    for (const block of project.native?.blocks ?? []) {
        if (block.type !== 'WardenObjective' || typeof block.id !== 'string') continue;
        collectObjective(block.fields, [`blocks[${block.id}]`], block.id);
    }
    const objectiveRef = (blockId: string): ObjectRef => ({type: 'objective', id: blockId || 'unresolved'});
    for (const visit of objectiveVisits) {
        if (visit.reason) push(objectiveRef(visit.blockId), zoneRef(visit.zoneId), 'objective-zone', visit.via, visit.reason);
        else pushZone(objectiveRef(visit.blockId), visit.zoneId, 'objective-zone', visit.via, null);
    }
    // 触发区：区挂在房间上，房间属于区域，所以区的归属区域由房间决定。
    for (const zone of project.triggerZones ?? []) {
        const room = (project.rooms ?? []).find(row => row.id === zone.roomId),
            ref: ObjectRef = {type: 'trigger_zone', id: zone.id};
        if (!room) push(ref, zoneRef(`unresolved:${zone.roomId}`), 'trigger-zone-zone', 'MapTriggerZone.roomId', 'missing-object');
        else pushZone(ref, room.zoneId, 'trigger-zone-zone', 'MapTriggerZone.roomId', null);
    }
    // 敌人：区域配额与房间里摆下的实例都指向官方敌人类型。
    for (const zone of project.zones ?? [])
        for (const budget of zone.enemies ?? []) push(zoneRef(zone.id), {type: 'enemy', id: String(budget?.enemyId ?? '')}, 'enemy-budget', 'MapZone.enemies');
    for (const room of project.rooms ?? [])
        for (const spawn of room.enemySpawns ?? [])
            push(zoneRef(room.zoneId), {type: 'enemy', id: String(spawn?.enemyId ?? '')}, 'enemy-spawn', `room:${room.id}.enemySpawns`);
    // 行为挂载：挂载表是唯一记录（`project.mounts`），作者手挂的和功能生成的都在里面；敌人行为挂在
    // 变体块自己身上（合同 §4.1），所以那一条边的宿主就是工程里那一块 Enemy。
    // 挂载目标由挂载表说出，不从触发端口猜。
    const hosts = new Map<string, ObjectRef>(namedObjectRefs(project).map(row => [row.object.id, {type: row.type, id: row.id}]));
    for (const block of project.native?.blocks ?? [])
        if (block?.type === 'Enemy')
            for (const definition of block.behaviors?.definitions ?? [])
                push({type: 'behavior', id: definition.document.id}, {type: 'enemy', id: block.id}, 'behavior-mount', 'native.blocks[].behaviors');
    const behaviorExists = (id: string) => declared.get('behavior')!.has(id);
    for (const mount of project.mounts ?? []) {
        const ref: ObjectRef = {type: 'behavior', id: mount.behavior},
            host = hosts.get(mount.host) ?? null;
        // 挂载指着的行为必须还在行为库里：文档被删掉就是挂载断了，不静默降级成「没有行为」。
        const missingBehavior = behaviorExists(mount.behavior) ? undefined : ('missing-behavior' as MapReferenceReason);
        if (host) push(ref, host, 'behavior-mount', `mount:${mount.id}`, missingBehavior);
        else push(ref, {type: 'level', id: 'level'}, 'behavior-mount', `mount:${mount.id}`, missingBehavior ?? 'missing-object');
    }
    // 具名对象 → 它指向的真实对象：终端与触发区都归到区域的坐标上，所以反查得到区域。
    for (const row of namedObjectRefs(project)) {
        const ref: ObjectRef = {type: row.type, id: row.id};
        if (row.type === 'terminal') {
            const parsed = parseTerminalObjectTarget(project, row.id);
            if (parsed) pushZone(ref, parsed.zoneId, 'object-target', 'MapLevelObject.target', null);
            else push(ref, zoneRef(`unresolved:${row.id}`), 'object-target', 'MapLevelObject.target', 'missing-terminal');
        } else if (row.type === 'trigger_zone') {
            const zone = (project.triggerZones ?? []).find(candidate => candidate.id === row.id);
            const room = (project.rooms ?? []).find(candidate => candidate.id === zone?.roomId);
            if (room) pushZone(ref, room.zoneId, 'object-target', 'MapLevelObject.target', null);
        }
    }
    const bySource = new Map<string, MapReferenceEdge[]>(),
        byTarget = new Map<string, MapReferenceEdge[]>();
    const into = (map: Map<string, MapReferenceEdge[]>, ref: ObjectRef, edge: MapReferenceEdge) => {
        const key = mapReferenceKey(ref),
            rows = map.get(key);
        if (rows) rows.push(edge);
        else map.set(key, [edge]);
    };
    for (const edge of edges) {
        into(bySource, edge.from, edge);
        into(byTarget, edge.to, edge);
    }
    return {edges, bySource, byTarget};
}

/** 事件属于谁：区域、门、终端、扫描与目标各有自己的对象身份。维度里的定点终端事件没有区域可归
 *  （`collectNativeEvents` 只在 LevelLayout 上回读区域），退到整关，界面按整关显示。 */
function eventOwnerRef(project: MapProject, root: ReferenceRoot, entry: NativeEventEntry, zone: {id: string; entryDoorId: string | null} | null): ObjectRef {
    if (entry.source === 'objective') return root.owner;
    if (entry.source === 'scan' && zone) {
        const placementIndex = Number(entry.path[3]);
        const placements = nativeBlocks(
            project.zones.find(row => row.id === zone.id)?.nativeFields?.WorldEventChainedPuzzleDatas,
            'WorldEventChainedPuzzleDatas'
        );
        const placement = Number.isInteger(placementIndex) && placementIndex >= 0 ? placements[placementIndex] : undefined;
        return {type: 'scan', id: String(placement?.authorId ?? 'scan:' + zone.id + ':' + String(entry.path[3]))};
    }
    if (entry.source === 'terminal' && zone) return {type: 'terminal', id: terminalObjectTarget(project, zone.id, Number(entry.path[3]))};
    if (zone && doorTriggerFields.has(entry.collection) && zone.entryDoorId) return {type: 'door', id: zone.entryDoorId};
    if (zone) return {type: 'zone', id: zone.id};
    return root.owner;
}

export function referencesTo(index: MapReferenceIndex, ref: ObjectRef): MapReferenceEdge[] {
    return index.byTarget.get(mapReferenceKey(ref)) ?? [];
}
export function referencesFrom(index: MapReferenceIndex, ref: ObjectRef): MapReferenceEdge[] {
    return index.bySource.get(mapReferenceKey(ref)) ?? [];
}
