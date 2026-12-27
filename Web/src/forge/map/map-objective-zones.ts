import type {MapProject, NativeBlock} from './map-types.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from './map-native-values.ts';
import {objectiveLayerKeys, type ObjectiveContext} from './map-native-objective-context.ts';
import {collectNativeEvents} from './map-native-event-index.ts';

/**
 * 目标的位置投影：主目标与链式目标共用带角色的区域引用，设备位置与任务的辅助位置不能互换。
 * 纯领域投影，只读工程数据，不依赖编辑器界面。
 */

export type ChainedObjectiveType = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15;
export const chainedObjectiveTypes: readonly (readonly [ChainedObjectiveType, string])[] = [
    [0, 'mapGameUi.hsuSample'],
    [1, 'mapGameUi.reactorStartup'],
    [2, 'mapGameUi.reactorShutdown'],
    [10, 'mapGameUi.specialHsuActivation'],
    [3, 'mapGameUi.gatherItems'],
    [6, 'mapGameUi.retrieveItems'],
    [4, 'mapGameUi.exploreAndExtract'],
    [5, 'mapGameUi.taskTerminal'],
    [9, 'mapGameUi.centralGeneratorCluster'],
    [11, 'mapGameUi.survivalTimer'],
    [8, 'mapGameUi.terminalUplink'],
    [13, 'mapGameUi.corruptedTerminalUplink'],
    [15, 'mapGameUi.timedTerminalSequence'],
    [7, 'mapGameUi.distributePowerCells'],
    [12, 'mapGameUi.terminalDownloadCollection'],
    [14, 'mapGameUi.emptyEventDrivenObjective']
];
/** 目标类型对应的玩家文案键。 */
export const objectiveTypeLabelKey = (type: number | null): string | null => chainedObjectiveTypes.find(([value]) => value === type)?.[1] ?? null;

export interface PlanObjective {
    key: string;
    context: ObjectiveContext;
    /** 作者目标块 id；目标还指着原版块时为 null（就地编辑不可用，要先在目标编辑器里接管）。 */
    blockId: string | null;
    type: ChainedObjectiveType | null;
    zones: PlanObjectiveZone[];
    /** 全部相关区域的去重投影，供关联列表使用；不能拿第一项作为目标所在地。 */
    zoneIds: string[];
}
export type ObjectiveZoneRole = 'device' | 'terminal' | 'item' | 'power-cell' | 'verification-code' | 'event-target';
interface PlanObjectiveZone {
    zoneId: string;
    role: ObjectiveZoneRole;
}
export const isObjectiveLocation = (role: ObjectiveZoneRole): boolean => role === 'device' || role === 'terminal' || role === 'item';

/** 一个目标的稳定键（也是它在编辑器里被选中时的 id）：层号加链上作者 id，主目标写 `main`。 */
export const objectiveKey = (context: ObjectiveContext): string => `${context.layer}:${context.chainId ?? 'main'}`;
export function parseObjectiveKey(key: string): ObjectiveContext | null {
    const at = key.indexOf(':'),
        layer = Number(key.slice(0, at)),
        rest = key.slice(at + 1);
    if (at < 0 || (layer !== 0 && layer !== 1 && layer !== 2) || !rest) return null;
    return rest === 'main' ? {layer} : {layer, chainId: rest};
}

const layerEnabled = (project: MapProject, layer: 0 | 1 | 2) =>
    layer === 0 || !!project.native?.levelFields?.[layer === 1 ? 'SecondaryLayerEnabled' : 'ThirdLayerEnabled'];
const layerOfZone = (project: MapProject, zoneId: string) =>
    project.native?.layouts.find(layout => layout.id === project.zones.find(zone => zone.id === zoneId)?.layoutId)?.layer ?? 0;
/** 目标类型放在区域字段里的那几种：HSU 样本（0）与中央发电机组（9）按区域的数量字段落点。 */
const zoneCountField: Partial<Record<number, string>> = {0: 'HSUsInZone', 9: 'GeneratorClustersInZone'};
/** 候选组的含义由目标类型决定。中央机组的候选组是电池，不是机组；无设备的目标不制造落点。 */
const placementRole: Readonly<Record<ChainedObjectiveType, ObjectiveZoneRole | null>> = {
    0: 'device',
    1: 'device',
    2: 'device',
    3: 'item',
    4: null,
    5: 'terminal',
    6: 'item',
    7: 'device',
    8: 'terminal',
    9: 'power-cell',
    10: 'device',
    11: null,
    12: 'terminal',
    13: 'terminal',
    14: null,
    15: 'terminal'
};
/** `placementRole` 的键就是全部 16 种链式目标类型，不必再查编辑器里的类型列表。 */
export const objectiveType = (block: NativeBlock | undefined): ChainedObjectiveType | null => {
    const value = nativeNumber(block?.Type);
    return value !== undefined && Object.hasOwn(placementRole, value) ? (value as ChainedObjectiveType) : null;
};

export function planObjectives(project: MapProject): PlanObjective[] {
    const native = project.native,
        levels = native?.levelFields;
    if (!native || !levels) return [];
    const rows: PlanObjective[] = [],
        knownZones = new Set(project.zones.map(zone => zone.id));
    const describe = (context: ObjectiveContext, reference: NativeBlock) => {
        const ref = nativeObject(reference.DataBlockId),
            blockId = nativeString(ref?.$ref) === 'block' ? nativeString(ref?.id) : undefined;
        const block = blockId ? native.blocks.find(row => row.id === blockId && row.type === 'WardenObjective') : undefined;
        const type = objectiveType(block?.fields),
            roles = new Map<string, Set<ObjectiveZoneRole>>();
        const add = (zoneId: string, role: ObjectiveZoneRole) => {
            if (!knownZones.has(zoneId)) return;
            const list = roles.get(zoneId) ?? new Set<ObjectiveZoneRole>();
            list.add(role);
            roles.set(zoneId, list);
        };
        // 放置属于这一条目标引用，而非它引用的块：同一个块可在不同层或链条里有不同候选组。
        const role = type === null ? null : placementRole[type];
        if (block && role && Array.isArray(reference.ZonePlacementDatas))
            for (const group of reference.ZonePlacementDatas)
                for (const candidate of nativeObjects(group)) {
                    const zone = nativeObject(candidate.LocalIndex);
                    if (zone?.$ref === 'zone' && typeof zone.id === 'string') add(zone.id, role);
                }
        if (block && (type === 1 || type === 2))
            for (const wave of nativeObjects(block.fields.ReactorWaves)) {
                const zone = nativeObject(wave.ZoneForVerification);
                if (wave.VerifyInOtherZone === true && zone?.$ref === 'zone' && typeof zone.id === 'string') add(zone.id, 'verification-code');
            }
        // 效果的区域来自共用的事件索引，不从引用路径文本猜测设备位置。
        if (block)
            for (const {event} of collectNativeEvents('WardenObjective', block.sourceId ?? 0, block.fields)) {
                const zone = nativeObject(event.LocalIndex);
                if (zone?.$ref === 'zone' && typeof zone.id === 'string') add(zone.id, 'event-target');
            }
        const field = type === null ? undefined : zoneCountField[type];
        if (field && (type !== 9 || context.chainId === undefined))
            for (const zone of project.zones)
                if ((nativeNumber(zone.nativeFields[field]) ?? 0) > 0 && layerOfZone(project, zone.id) === context.layer) add(zone.id, 'device');
        const zones = project.zones.flatMap(zone => [...(roles.get(zone.id) ?? [])].map(role => ({zoneId: zone.id, role})));
        rows.push({
            key: objectiveKey(context),
            context,
            blockId: block ? (blockId ?? null) : null,
            type,
            zones,
            zoneIds: project.zones.map(zone => zone.id).filter(id => roles.has(id))
        });
    };
    for (const layer of [0, 1, 2] as const) {
        if (!layerEnabled(project, layer)) continue;
        const layerData = nativeObject(levels[objectiveLayerKeys[layer]]),
            data = nativeObject(layerData?.ObjectiveData);
        if (!data) continue;
        describe({layer}, data);
        for (const entry of nativeObjects(layerData?.ChainedObjectiveData)) {
            const authorId = nativeString(entry.authorId);
            if (authorId !== undefined) describe({layer, chainId: authorId}, entry);
        }
    }
    return rows;
}
