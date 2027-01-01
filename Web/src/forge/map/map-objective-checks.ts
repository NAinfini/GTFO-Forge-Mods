import type {MapProject, MapZone, NativeBlock} from './map-types.ts';
import type {ObjectiveContext} from './map-native-objective-context.ts';
import {objectiveLayerKeys} from './map-native-objective-context.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from './map-native-values.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {nativeBlockName} from './native-schema.ts';
import {powerCellGeneratorCount} from './map-fixed-task-objects.ts';
import {defineDataResource} from '../lib/data-resource.ts';
import type {JsonValue} from '../contracts.ts';
import {isRecord} from '../json.ts';
import {mapFeatureValue, type MapFeature} from './map-features.ts';
import {reactorWaveEventText} from './map-objective-rounds.ts';
import {eventTimingFaults} from './map-event-timing.ts';

export interface MapObjectiveIssue {
    code: string;
    message: string;
    severity: 'error' | 'warning';
    context: ObjectiveContext;
    objectiveIndex: number;
    objectId: string | null;
    path?: (string | number)[];
}

// Match the exact catalog prefab identity, case-insensitively. Ordinary HSU
// allocations and disabled components do not establish an activation device.
const objectiveRoomComponents = defineDataResource(
    'data/catalogs/room-components-objectives.json',
    value =>
        new Map(
            (value as {rooms: {sourcePrefab: string; components: {class: string; enabled: boolean; active: boolean}[]}[]}).rooms.map(room => [
                room.sourcePrefab.toLowerCase(),
                room.components
            ])
        )
);
const hasObjectiveComponent = (prefab: string | undefined, name: string) =>
    objectiveRoomComponents
        .get()
        .get((prefab ?? '').toLowerCase())
        ?.some(component => component.class === name && component.enabled && component.active) ?? false;
export function dedicatedObjectiveRoom(prefab: string): 'reactor' | 'hsu-activation' | null {
    return hasObjectiveComponent(prefab, 'LG_WardenObjective_Reactor')
        ? 'reactor'
        : hasObjectiveComponent(prefab, 'LG_WardenObjective_HSUActivator_Room')
          ? 'hsu-activation'
          : null;
}
const referenceId = (value: NativeBlock[string] | undefined, kind: 'block' | 'zone'): string | null => {
    const ref = nativeObject(value);
    return ref?.$ref === kind ? (nativeString(ref.id) ?? null) : null;
};
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const count = (value: unknown): number => (positive(value) ? value : 0);
const terminals = (zone: MapZone): number =>
    zone.nativeFields.ForbidTerminalsInZone === true ? 0 : nativeObjects(zone.nativeFields.TerminalPlacements).length;
const enabledItem = (project: MapProject, value: NativeBlock[string] | undefined, ownItemIds: ReadonlySet<number>): boolean =>
    (positive(value) && (nativeBlockName('Item', value) !== null || ownItemIds.has(value))) ||
    !!project.native?.blocks.some(block => block.id === referenceId(value, 'block') && block.type === 'Item' && block.fields.internalEnabled !== false);

// Each uplink slot needs a distinct terminal. Total capacity alone misses overlapping alternatives.
function distinctTerminals(groups: readonly MapZone[][], perSlot: number): boolean {
    const occupied = new Map<string, number[]>();
    const assign = (slot: number, seen: Set<string>): boolean => {
        for (const zone of groups[slot]) {
            if (seen.has(zone.id)) continue;
            seen.add(zone.id);
            const slots = occupied.get(zone.id) ?? [];
            occupied.set(zone.id, slots);
            if (slots.length < Math.floor(terminals(zone) / perSlot)) {
                slots.push(slot);
                return true;
            }
            for (const [index, previous] of slots.entries())
                if (assign(previous, seen)) {
                    slots[index] = slot;
                    return true;
                }
        }
        return false;
    };
    return groups.every((_, index) => assign(index, new Set()));
}

/** 「反应堆事件波」机关指定的那一波在反应堆目标上的验证方式：`set` 已设成由事件验证，`unset` 还要验证码，`no-wave` 目标没有这一波，
 *  `no-reactor` 那一层的目标不是反应堆。机关只读这里，目标数据由作者在反应堆的波次设置里改。目标值是层资源（`layer:main` 等），波数从 1 数。 */
export type ReactorEventWaveState = 'set' | 'unset' | 'no-wave' | 'no-reactor';
export const reactorEventWaveMechanism = 'm-reactor-event-wave';
const objectiveLayerIds = ['layer:main', 'layer:secondary', 'layer:third'];
export function reactorEventWaveTarget(
    project: MapProject,
    objective: JsonValue | undefined,
    wave: JsonValue | undefined
): {layer: 0 | 1 | 2; wave: number; state: ReactorEventWaveState} | null {
    const layer = isRecord(objective) ? objectiveLayerIds.indexOf(String(objective.id)) : -1;
    if (layer < 0 || !positive(wave) || !project.native) return null;
    const context = {layer: layer as 0 | 1 | 2, wave};
    const reference = nativeObject(nativeObject(project.native.levelFields[objectiveLayerKeys[layer]])?.ObjectiveData),
        block = project.native.blocks.find(row => row.id === referenceId(reference?.DataBlockId, 'block') && row.type === 'WardenObjective');
    // 还是原版目标（没有自己的块）时原版的波都要验证码：作者在波次设置里改一次就有了自己的块。
    if (block && ![1, 2].includes(nativeNumber(block.fields.Type) ?? -1)) return {...context, state: 'no-reactor'};
    const row = block ? nativeObjects(block.fields.ReactorWaves)[wave - 1] : undefined;
    if (block && !row) return {...context, state: 'no-wave'};
    return {...context, state: row && reactorWaveEventText(row) !== undefined ? 'set' : 'unset'};
}
/** 放下的「反应堆事件波」机关此刻指向哪一波；绑定的是机关 `logic` 部件的 `objective`、`wave` 两个输入。 */
export const reactorEventWaveOf = (project: MapProject, feature: MapFeature) =>
    reactorEventWaveTarget(
        project,
        mapFeatureValue(project, feature, {bind: [{part: 'logic', input: 'objective'}]}),
        mapFeatureValue(project, feature, {bind: [{part: 'logic', input: 'wave'}]})
    );

/** Authoring checks and the native export gate consume this same list; no repairs or defaults here. */
/** ownItemIds：整份 Rundown 自带的物品编号（自定义任务品），不在原版物品表里但目标可以引用。 */
export function mapObjectiveIssues(project: MapProject, language: string, ownItemIds: ReadonlySet<number> = new Set()): MapObjectiveIssue[] {
    if (!project.native) return [];
    // Synchronous callers must never read unloaded tables or mistake unavailable checks for a pass.
    try {
        nativeBlockName('Item', 0);
    } catch (error) {
        if (!(error instanceof Error) || error.message !== 'NATIVE_SCHEMA_NOT_LOADED') throw error;
        return [
            {
                code: 'objective-native-data-loading',
                message: t('mapReview.objectiveCheck.nativeDataLoading', {}, language),
                severity: 'error',
                context: {layer: 0},
                objectiveIndex: 0,
                objectId: null
            }
        ];
    }
    const issues: MapObjectiveIssue[] = [],
        native = project.native;
    const zones = new Map(project.zones.map(zone => [zone.id, zone]));
    for (const layer of [0, 1, 2] as const) {
        if (layer > 0 && native.levelFields[layer === 1 ? 'SecondaryLayerEnabled' : 'ThirdLayerEnabled'] !== true) continue;
        const layout = native.layouts.find(row => row.layer === layer && !row.dimensionId);
        const layerData = nativeObject(native.levelFields[objectiveLayerKeys[layer]]);
        const references = [nativeObject(layerData?.ObjectiveData), ...nativeObjects(layerData?.ChainedObjectiveData)];
        for (const [objectiveIndex, reference] of references.entries()) {
            const context: ObjectiveContext = {layer, ...(objectiveIndex > 0 ? {chainId: nativeString(reference?.authorId)} : {})};
            const add = (
                code: string,
                key: string,
                params: Record<string, unknown> = {},
                severity: 'error' | 'warning' = 'error',
                objectId: string | null = null,
                path?: (string | number)[]
            ) => {
                issues.push({
                    code: 'objective-' + code,
                    message: t('mapReview.objectiveCheck.' + key, params as never, language),
                    severity,
                    context,
                    objectiveIndex,
                    objectId,
                    ...(path ? {path} : {})
                });
            };
            const block = native.blocks.find(row => row.id === referenceId(reference?.DataBlockId, 'block') && row.type === 'WardenObjective');
            if (!reference || !block) {
                add('missing', 'missing');
                continue;
            }
            const fields = block.fields,
                type = nativeNumber(fields.Type);
            if (type === undefined || !Number.isInteger(type) || type < 0 || type > 15) {
                add('type', 'type');
                continue;
            }
            const primaryZones = project.zones.filter(zone => zone.layoutId === layout?.id);
            const groups = Array.isArray(reference.ZonePlacementDatas) ? reference.ZonePlacementDatas.map(group => nativeObjects(group)) : [];
            const candidates = groups.map(group =>
                group.flatMap(candidate => {
                    const zone = zones.get(referenceId(candidate.LocalIndex, 'zone') ?? '');
                    const owner = zone && native.layouts.find(row => row.id === zone.layoutId);
                    return zone && owner && (owner.id === layout?.id || owner.dimensionId) ? [zone] : [];
                })
            );
            for (const [index, group] of groups.entries()) {
                const path = ['ZonePlacementDatas', index];
                if (group.length !== candidates[index].length) add('zone-reference', 'zoneReference', {n: index + 1}, 'error', null, path);
                if (!group.length) add('zone-empty', 'zoneEmpty', {n: index + 1}, 'warning', null, path);
            }
            const chosen = [...new Map(candidates.flat().map(zone => [zone.id, zone])).values()];
            const destinations = groups.length ? chosen : primaryZones;
            const requireZones = () => {
                if (!chosen.length) add('zone-missing', 'zoneMissing', {}, 'warning');
            };
            const allocation = (small: boolean) => {
                // ForceBigPickupsAllocation forces allocation; false does not prohibit it. Vanilla
                // retrieval / power-cell goals use false as well, so only the small-item allow flag
                // supplies a proven prohibition here.
                const available = destinations.filter(zone => !small || zone.nativeFields.AllowSmallPickupsAllocation === true);
                if (!available.length)
                    add(
                        'item-allocation',
                        'itemAllocation',
                        {kind: t(small ? 'mapReview.objectiveCheck.smallItems' : 'mapReview.objectiveCheck.bigItems', {}, language)},
                        'warning',
                        destinations[0]?.id ?? primaryZones[0]?.id ?? null
                    );
                else if (!groups.length) add('item-zones-auto', 'itemZonesAuto', {}, 'warning');
                return available;
            };
            const terminalCapacity = (needed: number, requireGroups: boolean, targets = destinations) => {
                if (requireGroups) requireZones();
                for (const zone of chosen.filter(zone => targets.includes(zone)))
                    if (terminals(zone) === 0) add('terminal-unavailable', 'terminalUnavailable', {}, 'warning', zone.id);
                const available = targets.reduce((sum, zone) => sum + terminals(zone), 0);
                if (needed > available)
                    add(
                        'terminals-missing',
                        'terminalsMissing',
                        {needed, available},
                        'warning',
                        chosen.find(zone => terminals(zone) === 0)?.id ?? chosen[0]?.id ?? null
                    );
                return available;
            };
            const requiredCount = (key: string, label: string) => {
                const value = nativeNumber(fields[key]);
                if (!positive(value))
                    add(
                        key.includes('NumberOfTerminals') ? 'terminal-count' : 'count-' + key,
                        'positiveCount',
                        {name: t('mapReview.objectiveCheck.' + label, {}, language)},
                        value !== undefined && Number.isInteger(value) && value >= -0x80000000 && value <= 0x7fffffff ? 'warning' : 'error'
                    );
                return count(value);
            };
            const item = (value: NativeBlock[string] | undefined, name: string, path?: (string | number)[]) => {
                const label = t('mapReview.objectiveCheck.' + name, {}, language);
                if (!enabledItem(project, value, ownItemIds)) add('item-missing', 'itemMissing', {name: label}, 'error', null, path);
            };
            const rooms = project.rooms.filter(room => primaryZones.some(zone => zone.id === room.zoneId) || chosen.some(zone => zone.id === room.zoneId));
            const hasRoom = (component: string) => rooms.some(room => hasObjectiveComponent(room.sourcePrefab, component));
            // Events the game never runs. Vanilla levels hold a few of them too, so an imported one is a reminder; a timing field that holds no timing cannot be exported.
            const faults = eventTimingFaults(fields),
                landing = faults.filter(fault => fault.kind === 'landing');
            for (const fault of faults) if (fault.kind === 'exit') add('event-exit-timing', 'eventExitTiming', {}, 'error', null, fault.path);
            const unrun = new Map<string, (string | number)[][]>();
            for (const fault of faults)
                if (fault.kind === 'moment') {
                    const list = JSON.stringify(fault.path.slice(0, -1));
                    unrun.set(list, [...(unrun.get(list) ?? []), fault.path]);
                }
            for (const paths of unrun.values()) {
                const [table, wave] = paths[0]!;
                const name =
                    table === 'ReactorWaves'
                        ? t('mapReview.objectiveCheck.eventTable.reactor', {n: Number(wave) + 1}, language)
                        : t('mapReview.objectiveCheck.eventTable.hsu', {}, language);
                add('event-no-moment', 'eventNoMoment', {table: name, count: paths.length}, 'warning', null, paths[0]);
            }
            if (landing.length) add('event-landing-moment', 'eventLandingMoment', {count: landing.length}, 'warning', null, landing[0]!.path);
            // A goal the players cannot finish is a reminder (contract 1.1), not an export error: none of these has native or crash evidence. Errors stay for a missing reference or a value outside the native type.
            switch (type) {
                case 0:
                    if (!destinations.some(zone => count(zone.nativeFields.HSUsInZone) > 0))
                        add('hsu-missing', 'hsuMissing', {}, 'warning', destinations[0]?.id ?? null);
                    if (!groups.length) add('hsu-zone-auto', 'deviceZoneAuto', {}, 'warning');
                    break;
                case 1:
                case 2:
                    // The room supplies the reactor and its own terminal; a plain terminal is not a reactor.
                    if (!hasRoom('LG_WardenObjective_Reactor')) add('reactor-room', 'reactorRoom', {}, 'warning');
                    if (!nativeObjects(fields.ReactorWaves).length) add('reactor-waves', 'reactorWaves', {}, 'warning');
                    if (!groups.length && hasRoom('LG_WardenObjective_Reactor')) add('reactor-zone-auto', 'deviceZoneAuto', {}, 'warning');
                    for (const [index, wave] of nativeObjects(fields.ReactorWaves).entries())
                        if (wave.VerifyInOtherZone === true) {
                            const zone = zones.get(referenceId(wave.ZoneForVerification, 'zone') ?? '');
                            if (!zone)
                                add('reactor-verify-zone', 'reactorVerifyZone', {n: index + 1}, 'error', null, ['ReactorWaves', index, 'ZoneForVerification']);
                            else if (terminals(zone) === 0) add('reactor-verify-terminal', 'reactorVerifyTerminal', {n: index + 1}, 'warning', zone.id);
                        }
                    break;
                case 3: {
                    const needed = requiredCount('Gather_RequiredCount', 'itemsRequired'),
                        spawn = count(fields.Gather_SpawnCount);
                    item(fields.Gather_ItemId, 'gatherItem', ['Gather_ItemId']);
                    if (spawn < needed) add('item-count', 'itemCount', {needed, available: spawn}, 'warning');
                    const max = requiredCount('Gather_MaxPerZone', 'itemsPerZone');
                    const available = allocation(true);
                    if (max > 0 && available.length * max < needed)
                        add('item-capacity', 'itemCapacity', {needed, available: available.length * max}, 'warning');
                    break;
                }
                case 4:
                    break; // Extraction and room connectivity are already checked by inspectNativeDesign.
                case 5:
                    if (!nativeString(fields.SpecialTerminalCommand)?.trim()) add('terminal-command', 'terminalCommand', {}, 'warning');
                    terminalCapacity(1, true);
                    break;
                case 6: {
                    const items = Array.isArray(fields.Retrieve_Items) ? fields.Retrieve_Items : [];
                    if (!items.length) add('retrieve-items', 'retrieveItems', {}, 'warning');
                    // Unmarked pickups do not enter the native required-item collection.
                    if (items.length && fields.DoNotMarkPickupItemsAsWardenObjectives === true) add('retrieve-unmarked', 'retrieveUnmarked', {}, 'warning');
                    for (const [index, value] of items.entries()) item(value, 'retrieveItem', ['Retrieve_Items', index]);
                    if (items.length) allocation(false);
                    break;
                }
                case 7: {
                    const needed = requiredCount('PowerCellsToDistribute', 'powerCells');
                    const generators = powerCellGeneratorCount(project, context);
                    if (generators < needed)
                        add('generators-missing', 'generatorsMissing', {needed, available: generators}, 'warning', destinations[0]?.id ?? null);
                    if (needed) allocation(false);
                    break;
                }
                case 8:
                case 13: {
                    const needed = requiredCount('Uplink_NumberOfTerminals', 'uplinkTerminals');
                    requiredCount('Uplink_NumberOfVerificationRounds', 'uplinkRounds');
                    const active = candidates.slice(0, needed),
                        targets = [...new Map(active.flat().map(zone => [zone.id, zone])).values()];
                    // The native objective consumes a source placement; a corrupted source also needs
                    // a distinct ordinary receiver in that same zone, selected by its linker job.
                    const perSlot = type === 13 ? 2 : 1,
                        total = needed * perSlot;
                    const available = terminalCapacity(Math.max(1, total), true, targets);
                    if (candidates.length < needed) add('uplink-zones-missing', 'uplinkZonesMissing', {missing: needed - candidates.length}, 'warning');
                    for (const [index, group] of candidates.slice(0, needed).entries())
                        if (group.length && !group.some(zone => terminals(zone) >= perSlot))
                            add('uplink-terminal-unavailable', 'uplinkTerminalUnavailable', {n: index + 1}, 'warning', group[0].id);
                    if (
                        available >= total &&
                        active.length === needed &&
                        active.every(group => group.some(zone => terminals(zone) >= perSlot)) &&
                        !distinctTerminals(active, perSlot)
                    )
                        add('uplink-overlap', 'uplinkOverlap', {}, 'warning');
                    break;
                }
                case 9: {
                    const needed = requiredCount('CentralPowerGenClustser_NumberOfGenerators', 'generators');
                    if (!primaryZones.some(zone => count(zone.nativeFields.GeneratorClustersInZone) > 0))
                        add('generator-cluster', 'generatorCluster', {}, 'warning', primaryZones[0]?.id ?? null);
                    const supply = nativeNumber(fields.CentralPowerGenClustser_NumberOfPowerCells);
                    if (supply === undefined || !Number.isInteger(supply) || supply < -0x80000000 || supply > 0x7fffffff)
                        add('power-cell-count', 'powerCellCount');
                    else if (supply < 0) add('power-cell-count', 'powerCellCount', {}, 'warning');
                    if (count(supply) > 0) allocation(false);
                    // Native objective 281 has three generators and only one local cell. Other sources can
                    // supply the rest; a local shortfall is a reminder, not proof of a softlock.
                    if (count(supply) < needed) add('power-cell-supply', 'powerCellSupply', {needed, available: count(supply)}, 'warning');
                    break;
                }
                case 10: {
                    // The native objective picks a placement zone, then looks for its activator.
                    // A device elsewhere in the layer cannot satisfy that selected zone.
                    const targets = candidates[0] ?? []; // TryGetRandomPlacementZone consumes the first placement group.
                    if (!targets.length) add('zone-missing', 'zoneMissing');
                    for (const zone of targets)
                        if (
                            !project.rooms.some(
                                room => room.zoneId === zone.id && hasObjectiveComponent(room.sourcePrefab, 'LG_WardenObjective_HSUActivator_Room')
                            )
                        )
                            add('hsu-activation-room', 'hsuActivationRoom', {}, 'error', zone.id);
                    item(fields.ActivateHSU_ItemFromStart, 'hsuBefore', ['ActivateHSU_ItemFromStart']);
                    if (fields.ActivateHSU_RequireItemAfterActivationInExitScan === true)
                        item(fields.ActivateHSU_ItemAfterActivation, 'hsuAfter', ['ActivateHSU_ItemAfterActivation']);
                    if (fields.ActivateHSU_BringItemInElevator !== true) add('hsu-item-source', 'hsuItemSource', {}, 'warning');
                    break;
                }
                case 11:
                    for (const key of ['Survival_TimeToActivate', 'Survival_TimeToSurvive']) {
                        const value = nativeNumber(fields[key]);
                        if (value === undefined) add('survival-time', 'survivalTime', {}, 'error', null, [key]);
                        else if (value < 0) add('survival-time', 'survivalTime', {}, 'warning', null, [key]);
                        else if (value === 0) add('survival-instant', 'survivalInstant', {}, 'warning', null, [key]);
                    }
                    break;
                case 12: {
                    const needed = requiredCount('GatherTerminal_RequiredCount', 'downloadsRequired'),
                        spawn = count(fields.GatherTerminal_SpawnCount);
                    if (spawn < needed) add('download-count', 'downloadCount', {needed, available: spawn}, 'warning');
                    if (!nativeString(fields.GatherTerminal_Command)?.trim()) add('download-command', 'downloadCommand', {}, 'warning');
                    terminalCapacity(Math.max(needed, spawn), false);
                    if (!groups.length) add('download-zone-auto', 'deviceZoneAuto', {}, 'warning');
                    break;
                }
                case 14:
                    add('completion-unverified', 'completionUnverified', {}, 'warning');
                    break;
                case 15: {
                    const needed = requiredCount('TimedTerminalSequence_NumberOfTerminals', 'sequenceTerminals');
                    requiredCount('TimedTerminalSequence_NumberOfRounds', 'sequenceRounds');
                    // NumberOfTerminals counts receivers; their source terminal is additional.
                    terminalCapacity(Math.max(1, needed + (fields.TimedTerminalSequence_UseFilterForSourceTerminalPicking === true ? 0 : 1)), true);
                    if (fields.TimedTerminalSequence_UseFilterForSourceTerminalPicking === true) {
                        if (!nativeString(fields.TimedTerminalSequence_SourceTerminalWorldEventObjectFilter)?.trim())
                            add('sequence-filter', 'sequenceFilter', {}, 'warning');
                        else add('sequence-source-unverified', 'sequenceSourceUnverified', {}, 'warning');
                    }
                    break;
                }
            }
        }
    }
    // 「反应堆事件波」只在那一波设成由事件验证时才通得过：没设就拦下导出，修复入口是反应堆的波次设置。
    for (const feature of project.features ?? []) {
        const target = feature.mechanism === reactorEventWaveMechanism ? reactorEventWaveOf(project, feature) : null;
        if (!target || target.state === 'set') continue;
        issues.push({
            code: 'objective-reactor-event-wave-' + target.state,
            message: t('mapReview.objectiveCheck.reactorEventWave.' + target.state, {name: feature.name, n: target.wave}, language),
            severity: 'error',
            context: {layer: target.layer},
            objectiveIndex: 0,
            objectId: null
        });
    }
    return issues;
}
