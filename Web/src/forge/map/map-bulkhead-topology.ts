import {isRecord} from '../json.ts';
/** 隔离门与隔离门控制器（DC）的拓扑：原版怎样决定一台 DC 开哪几扇门（合同 §4.2.1 的 Bulkhead 行）。
 *
 *  依据是 build 20403457 的静态反编译：`LG_BulkheadDoorController_Core.BuildBulkheadLogic`（RVA 0x127C2E0）从
 *  DC 的终端物件取 `SpawnNode.m_zone`，也就是 DC 所在的区域 Z，再遍历 Z 通往外面的隔离门；门表
 *  `m_connectedBulkheadDoors` 的键是门通往的那一层（`LG_LayerType`），所以一台 DC 每层至多开一扇门。
 *  原版数据里这条规则写成三种门：
 *  - 同层隔离门：层数据 `ZonesWithBulkheadEntrance` 里的区域 C（不是层根）从 Z 建出（`BuildFromLocalIndex==Z`），
 *    键是 C 自己的层；
 *  - 次要层门：`BuildSecondaryFrom={Z 的层, Z}`，键是次要层，门后是次要层的根区域；
 *  - 附加层门：`BuildThirdFrom={Z 的层, Z}`，键是附加层。
 *  层根出现在入口表里（原版常见）不产生门；`Build*From` 的来源区域不在入口表里。
 *  一扇隔离门没有 DC 时由门后区域自己的 `ProgressionPuzzleToEnter` 上锁，原版这类门全部是 3（无钥匙锁），
 *  靠目标阶段或终端命令的「解锁 / 打开安全门」事件打开。
 *
 *  这里只算拓扑，不读工程或原生文档：工程适配在 `map-objective-layers.ts`，原生适配在本文件下方。区域用
 *  调用方给的字符串身份，层是它自己的层。 */
export type BulkheadKey = 0 | 1 | 2;
export interface BulkheadZone {
    id: string;
    layer: BulkheadKey;
    parent: string | null;
}
export interface BulkheadTopologyInput {
    /** 各层主维度布局里的区域；层根的 `parent` 为 null。 */
    zones: readonly BulkheadZone[];
    /** 入口表里的区域（各层合在一起，层取区域自己的层）。 */
    entrances: readonly string[];
    /** 启用的次要 / 附加层：根区域与 `Build*From` 指的来源区域（缺失为 null）。 */
    layers: readonly {layer: 1 | 2; root: string; source: string | null}[];
    /** 控制器行所在的区域，按行序；同一区域出现两次由 `bulkheadTopologyIssues` 点名。 */
    controllers: readonly string[];
}
export interface BulkheadDoor {
    key: BulkheadKey;
    target: string;
    source: string | null;
    kind: 'entrance' | 'layer';
}
export interface BulkheadController {
    zone: string;
    layer: BulkheadKey | null;
    options: BulkheadDoor[];
}
export interface BulkheadTopology {
    doors: BulkheadDoor[];
    controllers: BulkheadController[];
}
type BulkheadTopologyIssue =
    | {kind: 'controller-zone-duplicate' | 'controller-options-empty' | 'controller-zone-missing'; zone: string}
    | {kind: 'controller-key-duplicate'; zone: string; key: BulkheadKey};

export function bulkheadTopology(input: BulkheadTopologyInput): BulkheadTopology {
    const zones = new Map(input.zones.map(zone => [zone.id, zone]));
    const doors: BulkheadDoor[] = [];
    for (const id of new Set(input.entrances)) {
        const zone = zones.get(id),
            parent = zone?.parent ? zones.get(zone.parent) : undefined;
        if (!zone || !parent || parent.id === zone.id || parent.layer !== zone.layer) continue;
        doors.push({key: zone.layer, target: zone.id, source: parent.id, kind: 'entrance'});
    }
    for (const layer of input.layers) doors.push({key: layer.layer, target: layer.root, source: layer.source, kind: 'layer'});
    const controllers = input.controllers.map(zone => ({zone, layer: zones.get(zone)?.layer ?? null, options: doors.filter(door => door.source === zone)}));
    return {doors, controllers};
}
/** 原版没有的组合一律点名：同一区域两台 DC（原版没有，行为未证实）、DC 一项都不开、一台 DC 同一层两扇门
 *  （门表按层做键，第二扇进不了表）、DC 所在区域不存在。 */
export function bulkheadTopologyIssues(topology: BulkheadTopology): BulkheadTopologyIssue[] {
    const issues: BulkheadTopologyIssue[] = [],
        seen = new Set<string>();
    for (const controller of topology.controllers) {
        if (seen.has(controller.zone)) {
            issues.push({kind: 'controller-zone-duplicate', zone: controller.zone});
            continue;
        }
        seen.add(controller.zone);
        if (controller.layer === null) {
            issues.push({kind: 'controller-zone-missing', zone: controller.zone});
            continue;
        }
        if (!controller.options.length) issues.push({kind: 'controller-options-empty', zone: controller.zone});
        for (const key of [0, 1, 2] as const)
            if (controller.options.filter(door => door.key === key).length > 1) issues.push({kind: 'controller-key-duplicate', zone: controller.zone, key});
    }
    return issues;
}
/** 没有任何 DC 能开的隔离门：它的锁只看门后区域自己的进入条件（原版全是无钥匙锁，靠事件开）。 */
export function uncontrolledBulkheadDoors(topology: BulkheadTopology): BulkheadDoor[] {
    const zones = new Set(topology.controllers.map(controller => controller.zone));
    return topology.doors.filter(door => door.source === null || !zones.has(door.source));
}

const layerDataKeys = ['MainLayerData', 'SecondaryLayerData', 'ThirdLayerData'] as const;
const record = (value: unknown): Record<string, unknown> | null => (isRecord(value) ? value : null);
const rows = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const index = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null);
/** 原生关卡里的区域身份：`层:LocalIndex`（只看主维度）。 */
export const nativeBulkheadZone = (layer: number, localIndex: number) => layer + ':' + localIndex;
/** 原生关卡（`RundownDataBlock` 的一关）与它各层主维度的 `LevelLayout` 区域表 → 拓扑输入。层根是 LocalIndex 0
 *  （原版根区域的 `BuildFromLocalIndex` 指向自己）。未启用的次要 / 附加层整层不算。 */
export function nativeBulkheadTopologyInput(level: Record<string, unknown>, layoutZones: (layer: BulkheadKey) => unknown): BulkheadTopologyInput {
    const enabled = (layer: BulkheadKey) => layer === 0 || level[layer === 1 ? 'SecondaryLayerEnabled' : 'ThirdLayerEnabled'] === true;
    const zones: BulkheadZone[] = [],
        entrances: string[] = [],
        controllers: string[] = [],
        layers: BulkheadTopologyInput['layers'][number][] = [];
    for (const layer of [0, 1, 2] as const) {
        if (!enabled(layer)) continue;
        for (const zone of rows(layoutZones(layer)).map(record)) {
            const local = index(zone?.LocalIndex),
                from = index(zone?.BuildFromLocalIndex);
            if (local === null) continue;
            zones.push({
                id: nativeBulkheadZone(layer, local),
                layer,
                parent: local === 0 || from === null || from === local ? null : nativeBulkheadZone(layer, from)
            });
        }
        const data = record(level[layerDataKeys[layer]]);
        for (const entrance of rows(data?.ZonesWithBulkheadEntrance)) {
            const local = index(entrance);
            if (local !== null) entrances.push(nativeBulkheadZone(layer, local));
        }
        for (const row of rows(data?.BulkheadDoorControllerPlacements)) {
            const local = index(record(row)?.ZoneIndex);
            if (local !== null) controllers.push(nativeBulkheadZone(layer, local));
        }
        if (layer !== 0) {
            const from = record(level[layer === 1 ? 'BuildSecondaryFrom' : 'BuildThirdFrom']),
                source = index(from?.LayerType),
                zone = index(from?.Zone);
            layers.push({layer, root: nativeBulkheadZone(layer, 0), source: source === null || zone === null ? null : nativeBulkheadZone(source, zone)});
        }
    }
    return {zones, entrances, layers, controllers};
}
