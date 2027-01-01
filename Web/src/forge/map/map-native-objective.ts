import {t} from '../../shared/i18n/i18n.ts';
import {
    objectiveLayerOf,
    objectiveLayoutKeys,
    objectiveReference,
    resolveObjectiveContext,
    type ObjectiveChain,
    type ObjectiveContext
} from './map-native-objective-context.ts';
import {createTerminalPlacement} from './map-native-terminal.ts';
import {terminalCommandProblem} from './map-native-commands.ts';
import {blockFor, nativeDataBlock} from './map-native-lookup.ts';
import {editNativeBlock} from './map-native-document.ts';
import {isNativeBlock, nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import type {NativeDataBlock, NativeEditingDocument, NativeGameData, NativeGameDocument} from './map-native-types.ts';
import type {MapProject, NativeBlock, NativeMapProject} from './map-types.ts';
import {isRecord, deepCopyForgeJson} from '../json.ts';
import {newNativeObjective} from './map-native-objective-default.ts';
import type {ChainedObjectiveType} from './map-objective-zones.ts';
import {generatorClusterRegistrationProblem} from './map-generator-clusters.ts';
import {copyNativeText} from './map-native-text.ts';
import type {JsonValue} from '../contracts.ts';

type RequiredObjective = {
    reference: NativeBlock & {DataBlockId: number};
    objective: NativeDataBlock;
    layout: NativeDataBlock & {Zones: NativeBlock[]};
    layoutId: number;
};
const hasObjectiveId = (value: NativeBlock | undefined): value is NativeBlock & {DataBlockId: number} => !!value && typeof value.DataBlockId === 'number';
const hasZones = (value: NativeDataBlock): value is NativeDataBlock & {Zones: NativeBlock[]} => Array.isArray(value.Zones) && value.Zones.every(isNativeBlock);
const isUnknownArray = (value: unknown): value is unknown[] => Array.isArray(value);

function objectiveFor(game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext, types: readonly number[], message: string): RequiredObjective {
    const {reference, objective, layout, layoutId} = resolveObjectiveContext(game, data, context);
    if (!hasObjectiveId(reference) || !objective || typeof objective.Type !== 'number' || !types.includes(objective.Type)) throw Error(message);
    if (!hasZones(layout)) throw Error(t('authoringMessages.englisherrors.objectiveLayer'));
    return {reference, objective, layout, layoutId};
}
export function terminalObjective(game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext): RequiredObjective {
    return objectiveFor(game, data, context, [5], t('authoringMessages.mapNativeObjective.the_objective_is_not_a_ef52aa'));
}
export function taskTerminalZones(game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext): NativeBlock[] {
    const {layout} = resolveObjectiveContext(game, data, context);
    if (!hasZones(layout)) throw Error(t('authoringMessages.englisherrors.objectiveLayer'));
    return layout.Zones.filter(zone => {
        if (zone.TerminalPlacements === undefined) return true;
        if (!Array.isArray(zone.TerminalPlacements) || !zone.TerminalPlacements.every(isNativeBlock))
            throw Error(t('authoringMessages.englisherrors.placementInvalid'));
        if (!zone.TerminalPlacements.length) return true;
        const starting = nativeObject(zone.TerminalPlacements[0]?.StartingStateData);
        return (
            zone.ForbidTerminalsInZone !== true &&
            zone.TerminalPlacements.length === 1 &&
            starting !== undefined &&
            nativeNumber(starting.StartingState) === 0 &&
            starting.PasswordProtected === false
        );
    });
}
export function editTerminalObjective(
    game: NativeGameDocument,
    data: NativeGameData,
    context: ObjectiveContext,
    {
        zoneIndex,
        command,
        description,
        outputs,
        commandRule,
        scanId,
        createTerminal = false
    }: {createTerminal: boolean; zoneIndex: number; command: string; description: JsonValue; outputs: JsonValue[]; commandRule: number; scanId: number}
): void {
    const {reference, layoutId} = terminalObjective(game, data, context),
        zone = taskTerminalZones(game, data, context).find(candidate => candidate.LocalIndex === zoneIndex);
    if (!zone) throw Error(t('authoringMessages.mapNativeObjective.choose_an_empty_current_layer_0de16d'));
    if (!(Array.isArray(zone.TerminalPlacements) && zone.TerminalPlacements.length) && !createTerminal)
        throw Error(t('authoringMessages.mapNativeObjective.explicitly_create_the_task_terminal_52f8a5'));
    const commandIssue = terminalCommandProblem(command);
    if (commandIssue) throw Error(commandIssue);
    const commandDescription = copyNativeText(game, data, description) ?? 0,
        commandOutput = outputs.map(value => copyNativeText(game, data, value) ?? 0);
    if (![0, 1, 2].includes(commandRule)) throw Error(t('authoringMessages.mapNativeObjective.invalid_command_use_rule_e945a2'));
    if (!Number.isInteger(scanId) || scanId < 0 || (scanId !== 0 && !blockFor(game, data, 'ChainedPuzzle', scanId)))
        throw Error(t('authoringMessages.mapNativeObjective.missing_scan_preset_641e94'));
    const terminal = !(Array.isArray(zone.TerminalPlacements) && zone.TerminalPlacements.length) ? createTerminalPlacement(data) : null;
    if (terminal)
        editNativeBlock(game, data, 'LevelLayout', layoutId, layout => {
            if (!hasZones(layout)) throw Error(t('authoringMessages.englisherrors.objectiveLayer'));
            const target = layout.Zones.find(candidate => nativeNumber(candidate.LocalIndex) === zoneIndex);
            if (!target) throw Error(t('authoringMessages.englisherrors.zoneMissing'));
            target.TerminalPlacements = [terminal];
            target.ForbidTerminalsInZone = false;
        });
    editNativeBlock(game, data, 'WardenObjective', reference.DataBlockId, objective =>
        Object.assign(objective, {
            SpecialTerminalCommand: command,
            SpecialTerminalCommandDesc: commandDescription,
            PostCommandOutput: commandOutput,
            SpecialCommandRule: commandRule,
            ChainedPuzzleToActive: scanId
        })
    );
    reference.ZonePlacementDatas = [[{DimensionIndex: 0, LocalIndex: zoneIndex, Weights: {Start: 1, Middle: 0, End: 0}}]];
}
export function generatorObjective(game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext): RequiredObjective {
    return objectiveFor(game, data, context, [9], t('authoringMessages.mapNativeObjective.the_objective_is_not_a_315d3a'));
}
type GeneratorPatch = {
    generatorCount?: number;
    cellCount?: number;
    midScanId?: number;
    fogSteps?: NativeBlock[];
    clusterPlacements?: {zoneIndex: number; count: number}[];
    cellZoneGroups?: number[][];
};
export function editGeneratorObjective(game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext, patch: GeneratorPatch): void {
    const {reference, layout, layoutId} = generatorObjective(game, data, context),
        fields: NativeBlock = {};
    const count = (value: number, label: string): void => {
        if (!Number.isSafeInteger(value) || value < 0) throw Error(t('authoringMessages.englisherrors.objectiveValue'));
    };
    const zone = (index: number): NativeBlock => {
        const found = layout.Zones.find(candidate => candidate.LocalIndex === index);
        if (!found) throw Error(t('authoringMessages.englisherrors.zoneMissing'));
        return found;
    };
    if (patch.generatorCount !== undefined) {
        count(patch.generatorCount, 'generator count');
        fields.CentralPowerGenClustser_NumberOfGenerators = patch.generatorCount;
    }
    if (patch.cellCount !== undefined) {
        count(patch.cellCount, 'cell count');
        fields.CentralPowerGenClustser_NumberOfPowerCells = patch.cellCount;
    }
    if (patch.midScanId !== undefined) {
        count(patch.midScanId, 'mid-objective scan');
        if (patch.midScanId !== 0 && !blockFor(game, data, 'ChainedPuzzle', patch.midScanId))
            throw Error(t('authoringMessages.englisherrors.objectiveScanMissing'));
        fields.ChainedPuzzleMidObjective = patch.midScanId;
    }
    if (patch.fogSteps !== undefined) {
        for (const step of patch.fogSteps) {
            const fogId = nativeNumber(step.m_fogDataId),
                transition = nativeNumber(step.m_transitionToTime);
            if (fogId === undefined || !Number.isSafeInteger(fogId) || fogId < 0 || (fogId !== 0 && !blockFor(game, data, 'FogSettings', fogId)))
                throw Error(t('authoringMessages.englisherrors.objectiveFogMissing'));
            if (transition === undefined || transition < 0) throw Error(t('authoringMessages.englisherrors.objectiveFogTime'));
        }
        fields.CentralPowerGenClustser_FogDataSteps = deepCopyForgeJson(patch.fogSteps);
    }
    if (patch.clusterPlacements !== undefined) {
        if (new Set(patch.clusterPlacements.map(entry => entry.zoneIndex)).size !== patch.clusterPlacements.length)
            throw Error(t('authoringMessages.englisherrors.objectiveValue'));
        for (const placement of patch.clusterPlacements) {
            zone(placement.zoneIndex);
            if (!Number.isInteger(placement.count) || placement.count < -2147483648 || placement.count > 2147483647)
                throw Error(t('mapNativeGeneratorObjectiveUi.invalidClusterCount'));
        }
        if (patch.clusterPlacements.some(entry => entry.count > 0)) {
            const problem = generatorClusterRegistrationProblem(game, data, layoutId);
            if (problem) throw Error(problem);
        }
    }
    if (patch.cellZoneGroups !== undefined) {
        if (patch.cellZoneGroups.some(group => !group.length || new Set(group).size !== group.length))
            throw Error(t('authoringMessages.englisherrors.objectivePlacementDistinct'));
        for (const group of patch.cellZoneGroups) for (const index of group) zone(index);
        if (patch.cellCount !== undefined && patch.cellCount !== patch.cellZoneGroups.length)
            throw Error(t('authoringMessages.englisherrors.objectiveResetCount'));
        fields.CentralPowerGenClustser_NumberOfPowerCells = patch.cellZoneGroups.length;
    }
    editNativeBlock(game, data, 'WardenObjective', reference.DataBlockId, objective => Object.assign(objective, fields));
    if (patch.clusterPlacements !== undefined) {
        const placements = patch.clusterPlacements;
        editNativeBlock(game, data, 'LevelLayout', layoutId, target => {
            if (!hasZones(target)) throw Error(t('authoringMessages.englisherrors.objectiveLayer'));
            for (const current of target.Zones)
                current.GeneratorClustersInZone = placements.find(entry => entry.zoneIndex === nativeNumber(current.LocalIndex))?.count ?? 0;
        });
    }
    if (patch.cellZoneGroups !== undefined) {
        reference.ZonePlacementDatas = patch.cellZoneGroups.map(group =>
            group.map(LocalIndex => ({DimensionIndex: 0, LocalIndex, Weights: {Start: 1, Middle: 1, End: 1}}))
        );
        const targets = new Set(patch.cellZoneGroups.flat());
        editNativeBlock(game, data, 'LevelLayout', layoutId, target => {
            if (!hasZones(target)) throw Error(t('authoringMessages.englisherrors.objectiveLayer'));
            for (const current of target.Zones) {
                const localIndex = nativeNumber(current.LocalIndex);
                if (localIndex !== undefined && targets.has(localIndex)) current.ForceBigPickupsAllocation = true;
            }
        });
    }
}
function collectionObjective(game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext, type: number): RequiredObjective {
    return objectiveFor(game, data, context, [type], 'The objective has a different collection mode');
}
export const gatherObjective = (game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext) => collectionObjective(game, data, context, 3);
export const retrieveObjective = (game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext) => collectionObjective(game, data, context, 6);
type BlockReference = NativeBlock & {$ref: 'block'; id: string};
const itemIdentity = (data: NativeGameData, id: number, slot: number): void => {
    if (!Number.isInteger(id) || id <= 0 || id > 0xffffffff) throw Error(t('authoringMessages.englisherrors.objectiveItems'));
    const item = nativeDataBlock(data, 'Item', id);
    if (!item) throw Error(t('authoringMessages.englisherrors.objectiveItems'));
    if (item.inventorySlot !== slot) throw Error(t('authoringMessages.englisherrors.objectiveItems'));
};
const itemReference = (game: NativeGameDocument, data: NativeGameData, entry: number | BlockReference, slot: number): number | BlockReference => {
    if (typeof entry === 'number') {
        itemIdentity(data, entry, slot);
        return entry;
    }
    const binding = game.bindings?.blocks[entry.id];
    if (entry.$ref !== 'block' || !binding || binding.type !== 'Item') throw Error(t('authoringMessages.englisherrors.objectiveItems'));
    return deepCopyForgeJson(entry);
};
export function editGatherObjective(
    game: NativeGameDocument,
    data: NativeGameData,
    context: ObjectiveContext,
    patch: {requiredCount?: number; itemId?: number | BlockReference; spawnCount?: number; maxPerZone?: number; overrideNoRequiredItemsForExit?: boolean}
): void {
    const {reference} = gatherObjective(game, data, context),
        fields: NativeBlock = {};
    const mappings = [
        ['requiredCount', 'Gather_RequiredCount'],
        ['spawnCount', 'Gather_SpawnCount'],
        ['maxPerZone', 'Gather_MaxPerZone']
    ] as const;
    for (const [key, field] of mappings) {
        const value = patch[key];
        if (value !== undefined) {
            if (!Number.isSafeInteger(value) || value < 0) throw Error(t('authoringMessages.englisherrors.objectiveValue'));
            fields[field] = value;
        }
    }
    if (patch.itemId !== undefined) fields.Gather_ItemId = itemReference(game, data, patch.itemId, 7);
    if (patch.overrideNoRequiredItemsForExit !== undefined) fields.OverrideNoRequiredItemsForExit = patch.overrideNoRequiredItemsForExit;
    editNativeBlock(game, data, 'WardenObjective', reference.DataBlockId, objective => Object.assign(objective, fields));
}
export function editRetrieveObjective(
    game: NativeGameDocument,
    data: NativeGameData,
    context: ObjectiveContext,
    patch: {items?: (number | BlockReference)[]; overrideNoRequiredItemsForExit?: boolean}
): void {
    const {reference} = retrieveObjective(game, data, context),
        items = patch.items?.map(entry => itemReference(game, data, entry, 8));
    editNativeBlock(game, data, 'WardenObjective', reference.DataBlockId, objective => {
        if (items !== undefined) objective.Retrieve_Items = items;
        if (patch.overrideNoRequiredItemsForExit !== undefined) objective.OverrideNoRequiredItemsForExit = patch.overrideNoRequiredItemsForExit;
    });
}
/** 一条区域摆放：`located` 是调用方对它 LocalIndex 的判定（区序号或区引用两种写法），维度号与权重在这里核对。 */
function assertZonePlacement(placement: NativeBlock, located: boolean): void {
    const dimension = nativeNumber(placement.DimensionIndex);
    if (
        !located ||
        (placement.DimensionIndex !== undefined && (dimension === undefined || !Number.isSafeInteger(dimension) || dimension < 0)) ||
        (placement.Weights !== undefined &&
            (!isRecord(placement.Weights) ||
                Object.values(placement.Weights).some(weight => typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0)))
    )
        throw Error(t('authoringMessages.englisherrors.placementInvalid'));
}
export function editObjectivePlacements(game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext, zonePlacementDatas: NativeBlock[][]): void {
    const {reference} = objectiveFor(game, data, context, [0, 1, 2, 3, 6, 7, 8, 9, 10, 12, 13, 14, 15], 'Unsupported objective supply editing mode');
    for (const group of zonePlacementDatas)
        for (const placement of group) {
            const localIndex = nativeNumber(placement.LocalIndex);
            assertZonePlacement(placement, localIndex !== undefined && Number.isSafeInteger(localIndex) && localIndex >= 0);
        }
    reference.ZonePlacementDatas = deepCopyForgeJson(zonePlacementDatas);
}
export function resetObjectiveSupplies(game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext, zoneGroups: number[][]): void {
    const {objective, layout, layoutId} = objectiveFor(
        game,
        data,
        context,
        [0, 1, 2, 3, 6, 7, 8, 10, 12, 13, 14, 15],
        'Use the objective-specific supply reset for this mode'
    );
    if (zoneGroups.some(group => !group.length || new Set(group).size !== group.length))
        throw Error(t('authoringMessages.englisherrors.objectivePlacementDistinct'));
    for (const group of zoneGroups)
        for (const index of group)
            if (!layout.Zones.some(zone => nativeNumber(zone.LocalIndex) === index)) throw Error(t('authoringMessages.englisherrors.zoneMissing'));
    const objectiveType = nativeNumber(objective.Type);
    if (objectiveType === 3 || objectiveType === 6) {
        const targets = new Set(zoneGroups.flat()),
            field = objectiveType === 3 ? 'AllowSmallPickupsAllocation' : 'ForceBigPickupsAllocation';
        editNativeBlock(game, data, 'LevelLayout', layoutId, target => {
            if (!hasZones(target)) throw Error(t('authoringMessages.englisherrors.objectiveLayer'));
            for (const zone of target.Zones) {
                const localIndex = nativeNumber(zone.LocalIndex);
                if (localIndex !== undefined && targets.has(localIndex)) zone[field] = true;
            }
        });
    }
    editObjectivePlacements(
        game,
        data,
        context,
        zoneGroups.map(group => group.map(LocalIndex => ({DimensionIndex: 0, LocalIndex, Weights: {Start: 1, Middle: 1, End: 1}})))
    );
}
function timedObjective(game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext, types: number[]): RequiredObjective {
    return objectiveFor(game, data, context, types, 'The objective has a different timed mode');
}
const survivalObjective = (game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext) => timedObjective(game, data, context, [11]);
const uplinkObjective = (game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext) => timedObjective(game, data, context, [8, 13]);
const timedTerminalObjective = (game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext) => timedObjective(game, data, context, [15]);
function objectiveParameters(
    game: NativeGameDocument,
    data: NativeGameData,
    reference: {DataBlockId: number},
    patch: object,
    mapping: Record<string, [string, string]>
): void {
    const fields: NativeBlock = {},
        values = Object.fromEntries(Object.entries(patch));
    for (const [key, [field, kind]] of Object.entries(mapping)) {
        const value = values[key];
        if (value === undefined) continue;
        if (
            (kind === 'count' && (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 2147483647)) ||
            (kind === 'time' && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) ||
            (kind === 'boolean' && typeof value !== 'boolean') ||
            (kind === 'string' && typeof value !== 'string') ||
            (kind === 'wave' && (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 6))
        )
            throw Error(t('authoringMessages.englisherrors.objectiveValue'));
        if (kind === 'events' && (!Array.isArray(value) || value.some(group => !Array.isArray(group) || group.some(event => !isRecord(event)))))
            throw Error(t('authoringMessages.englisherrors.objectiveValue'));
        fields[field] = kind === 'text' ? (copyNativeText(game, data, value) ?? 0) : deepCopyForgeJson(value);
    }
    editNativeBlock(game, data, 'WardenObjective', reference.DataBlockId, objective => Object.assign(objective, fields));
}
export function editSurvivalObjective(
    game: NativeGameDocument,
    data: NativeGameData,
    context: ObjectiveContext,
    patch: {timeToActivate?: number; timeToSurvive?: number; timerTitle?: JsonValue; timerToActivateTitle?: JsonValue}
): void {
    const {reference} = survivalObjective(game, data, context);
    objectiveParameters(game, data, reference, patch, {
        timeToActivate: ['Survival_TimeToActivate', 'time'],
        timeToSurvive: ['Survival_TimeToSurvive', 'time'],
        timerTitle: ['Survival_TimerTitle', 'text'],
        timerToActivateTitle: ['Survival_TimerToActivateTitle', 'text']
    });
}
export function editUplinkObjective(
    game: NativeGameDocument,
    data: NativeGameData,
    context: ObjectiveContext,
    patch: {verificationRounds?: number; terminalCount?: number; waveSpawnType?: number}
): void {
    const {reference} = uplinkObjective(game, data, context);
    objectiveParameters(game, data, reference, patch, {
        verificationRounds: ['Uplink_NumberOfVerificationRounds', 'count'],
        terminalCount: ['Uplink_NumberOfTerminals', 'count'],
        waveSpawnType: ['Uplink_WaveSpawnType', 'wave']
    });
}
export function editTimedTerminalObjective(
    game: NativeGameDocument,
    data: NativeGameData,
    context: ObjectiveContext,
    patch: {
        rounds?: number;
        terminalCount?: number;
        timePerRound?: number;
        timeForConfirmation?: number;
        useSourceFilter?: boolean;
        sourceFilter?: string;
        eventsOnSequenceStart?: NativeBlock[][];
        eventsOnSequenceDone?: NativeBlock[][];
        eventsOnSequenceFail?: NativeBlock[][];
    }
): void {
    const {reference} = timedTerminalObjective(game, data, context);
    objectiveParameters(game, data, reference, patch, {
        rounds: ['TimedTerminalSequence_NumberOfRounds', 'count'],
        terminalCount: ['TimedTerminalSequence_NumberOfTerminals', 'count'],
        timePerRound: ['TimedTerminalSequence_TimePerRound', 'time'],
        timeForConfirmation: ['TimedTerminalSequence_TimeForConfirmation', 'time'],
        useSourceFilter: ['TimedTerminalSequence_UseFilterForSourceTerminalPicking', 'boolean'],
        sourceFilter: ['TimedTerminalSequence_SourceTerminalWorldEventObjectFilter', 'string'],
        eventsOnSequenceStart: ['TimedTerminalSequence_EventsOnSequenceStart', 'events'],
        eventsOnSequenceDone: ['TimedTerminalSequence_EventsOnSequenceDone', 'events'],
        eventsOnSequenceFail: ['TimedTerminalSequence_EventsOnSequenceFail', 'events']
    });
}
const hsuObjective = (game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext) => timedObjective(game, data, context, [0]);
const activateHsuObjective = (game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext) => timedObjective(game, data, context, [10]);
export function editHsuObjective(
    game: NativeGameDocument,
    data: NativeGameData,
    context: ObjectiveContext,
    patch: {hsuPlacements?: {zoneIndex: number; count: number}[]}
): void {
    const {layout, layoutId} = hsuObjective(game, data, context),
        placements = patch.hsuPlacements;
    if (placements === undefined) return;
    if (new Set(placements.map(entry => entry.zoneIndex)).size !== placements.length) throw Error(t('authoringMessages.englisherrors.placementInvalid'));
    for (const entry of placements)
        if (!layout.Zones.some(zone => zone.LocalIndex === entry.zoneIndex) || !Number.isInteger(entry.count) || entry.count < 0 || entry.count > 2147483647)
            throw Error(t('authoringMessages.englisherrors.placementInvalid'));
    editNativeBlock(game, data, 'LevelLayout', layoutId, target => {
        if (!hasZones(target)) throw Error(t('authoringMessages.englisherrors.objectiveLayer'));
        for (const zone of target.Zones) zone.HSUsInZone = placements.find(entry => entry.zoneIndex === nativeNumber(zone.LocalIndex))?.count ?? 0;
    });
}
type ActivateHsuPatch = {
    ActivateHSU_ItemFromStart?: number;
    ActivateHSU_ItemAfterActivation?: number;
    ActivateHSU_BringItemInElevator?: boolean;
    ActivateHSU_MarkItemInElevatorAsWardenObjective?: boolean;
    ActivateHSU_StopEnemyWavesOnActivation?: boolean;
    ActivateHSU_ObjectiveCompleteAfterInsertion?: boolean;
    ActivateHSU_RequireItemAfterActivationInExitScan?: boolean;
    ActivateHSU_Events?: NativeBlock[];
};
export function editActivateHsuObjective(game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext, patch: ActivateHsuPatch): void {
    const {reference} = activateHsuObjective(game, data, context),
        fields: NativeBlock = {};
    for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) continue;
        if (key === 'ActivateHSU_ItemFromStart' || key === 'ActivateHSU_ItemAfterActivation') {
            if (
                typeof value !== 'number' ||
                !Number.isInteger(value) ||
                value < 0 ||
                value > 0xffffffff ||
                (value !== 0 && !nativeDataBlock(data, 'Item', value))
            )
                throw Error(t('authoringMessages.englisherrors.objectiveItems'));
        } else if (key === 'ActivateHSU_Events') {
            if (!Array.isArray(value) || value.some(event => !isRecord(event))) throw Error(t('authoringMessages.englisherrors.objectiveValue'));
        } else if (
            ![
                'ActivateHSU_BringItemInElevator',
                'ActivateHSU_MarkItemInElevatorAsWardenObjective',
                'ActivateHSU_StopEnemyWavesOnActivation',
                'ActivateHSU_ObjectiveCompleteAfterInsertion',
                'ActivateHSU_RequireItemAfterActivationInExitScan'
            ].includes(key) ||
            typeof value !== 'boolean'
        )
            throw Error(t('authoringMessages.englisherrors.objectiveValue'));
        fields[key] = deepCopyForgeJson(value);
    }
    editNativeBlock(game, data, 'WardenObjective', reference.DataBlockId, objective => Object.assign(objective, fields));
}
const powerCellObjective = (game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext) => timedObjective(game, data, context, [7]);
const terminalGatherObjective = (game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext) => timedObjective(game, data, context, [12]);
export function editPowerCellObjective(game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext, patch: {cellCount?: number}): void {
    const {reference} = powerCellObjective(game, data, context);
    objectiveParameters(game, data, reference, patch, {cellCount: ['PowerCellsToDistribute', 'count']});
}
export function editTerminalGatherObjective(
    game: NativeGameDocument,
    data: NativeGameData,
    context: ObjectiveContext,
    patch: {
        spawnCount?: number;
        requiredCount?: number;
        command?: string;
        commandHelp?: JsonValue;
        downloadingText?: JsonValue;
        downloadCompleteText?: JsonValue;
        downloadTime?: number;
    }
): void {
    const {reference} = terminalGatherObjective(game, data, context);
    if (patch.downloadTime !== undefined && (!Number.isFinite(patch.downloadTime) || (patch.downloadTime < 0 && patch.downloadTime !== -1)))
        throw Error(t('authoringMessages.englisherrors.downloadTime'));
    objectiveParameters(game, data, reference, patch, {
        spawnCount: ['GatherTerminal_SpawnCount', 'count'],
        requiredCount: ['GatherTerminal_RequiredCount', 'count'],
        command: ['GatherTerminal_Command', 'string'],
        commandHelp: ['GatherTerminal_CommandHelp', 'text'],
        downloadingText: ['GatherTerminal_DownloadingText', 'text'],
        downloadCompleteText: ['GatherTerminal_DownloadCompleteText', 'text']
    });
    if (patch.downloadTime !== undefined) {
        const downloadTime = patch.downloadTime;
        editNativeBlock(game, data, 'WardenObjective', reference.DataBlockId, objective => {
            objective.GatherTerminal_DownloadTime = downloadTime;
        });
    }
}
const cloneLayer = <T>(value: T): T => deepCopyForgeJson(value);
const zoneRefId = (value: unknown): string | null => (isRecord(value) && value.$ref === 'zone' && typeof value.id === 'string' ? value.id : null);
type ZoneIndexes = Record<string, {index: number}>;
type ObjectiveSource = MapProject | NativeEditingDocument;
const isMapProject = (value: ObjectiveSource): value is MapProject => 'format' in value && value.format === 'gtfo-forge-map';
const layerLayout = (project: MapProject, layer: 0 | 1 | 2) => project.native?.layouts.find(layout => layout.layer === layer && !layout.dimensionId);
function viewLayerZones(project: NativeGameDocument, layer: 0 | 1 | 2): string[] {
    const layoutId = nativeNumber(project.level[objectiveLayoutKeys[layer]]);
    const zones = layoutId === undefined ? [] : nativeObjects(project.blocks.LevelLayout?.find(block => block.persistentID === layoutId)?.Zones);
    return zones
        .flatMap(zone => {
            const index = nativeNumber(zone.LocalIndex);
            return index === undefined ? [] : [index];
        })
        .sort((a, b) => a - b)
        .map(String);
}
export function objectiveZoneOrder(project: ObjectiveSource, layer: 0 | 1 | 2, indexes?: ZoneIndexes): string[] {
    if (!isMapProject(project)) return viewLayerZones(project, layer);
    if (!project.native) return [];
    const layout = layerLayout(project, layer);
    if (!layout) return [];
    const zones = project.zones.filter(zone => zone.layoutId === layout.id);
    if (!indexes) return zones.map(zone => zone.id);
    return zones
        .map(zone => ({id: zone.id, index: indexes[zone.id]?.index}))
        .filter((zone): zone is {id: string; index: number} => Number.isInteger(zone.index))
        .sort((a, b) => a.index - b.index)
        .map(zone => zone.id);
}
export function objectiveLayerFields(project: ObjectiveSource, layer: 0 | 1 | 2): NativeBlock | undefined {
    const source = isMapProject(project) ? project.native?.levelFields : project.level;
    return source ? objectiveLayerOf(source, {layer}) : undefined;
}
/** 缺层、缺主目标或作者块已删除是可修复的草稿状态；严格读取目标链仍拒绝缺层。 */
export function objectiveLayerMissing(project: MapProject, layer: 0 | 1 | 2): boolean {
    const reference = project.native && objectiveReference(project.native.levelFields, {layer}),
        id = reference?.DataBlockId;
    if (typeof id === 'number') return !Number.isSafeInteger(id) || id <= 0;
    return (
        !isRecord(id) ||
        id.$ref !== 'block' ||
        typeof id.id !== 'string' ||
        !project.native?.blocks.some(block => block.id === id.id && block.type === 'WardenObjective')
    );
}
/** A layer's chained objective entries, in order (the objective layers panel lists them). */
export function chainEntries(project: ObjectiveSource, layer: 0 | 1 | 2): NativeBlock[] {
    const chain = objectiveLayerFields(project, layer)?.ChainedObjectiveData;
    if (chain === undefined) return [];
    if (!Array.isArray(chain) || !chain.every(isNativeBlock)) throw Error(t('authoringMessages.englisherrors.objectiveChainData'));
    return chain;
}
function objectiveChainIds(project: ObjectiveSource, layer: 0 | 1 | 2): Set<string> {
    const ids = new Set<string>();
    for (const entry of chainEntries(project, layer)) {
        if (typeof entry.authorId !== 'string') throw Error(t('authoringMessages.englisherrors.objectiveChainData'));
        if (ids.has(entry.authorId)) throw Error(t('authoringMessages.englisherrors.objectiveChainData'));
        ids.add(entry.authorId);
    }
    return ids;
}
function layerDataFor(project: ObjectiveSource, layer: 0 | 1 | 2): NativeBlock {
    const data = objectiveLayerFields(project, layer);
    if (!data) throw Error(t('authoringMessages.englisherrors.objectiveLayer'));
    return data;
}
function isObjectiveReference(value: unknown): boolean {
    return (typeof value === 'number' && Number.isInteger(value)) || (isRecord(value) && value.$ref === 'block' && typeof value.id === 'string');
}
function objectiveChain(project: ObjectiveSource, layer: 0 | 1 | 2): ObjectiveChain {
    const data = layerDataFor(project, layer),
        entries = chainEntries(project, layer);
    if (isMapProject(project) && project.native) objectiveChainIds(project, layer);
    if (entries.some(entry => !isObjectiveReference(entry.DataBlockId))) throw Error(t('authoringMessages.englisherrors.objectiveChainData'));
    const main = isRecord(data.ObjectiveData) ? cloneLayer(data.ObjectiveData) : null;
    return {
        main,
        entries: entries.map(entry => {
            if (typeof entry.authorId !== 'string') throw Error(t('authoringMessages.englisherrors.objectiveChainData'));
            return {authorId: entry.authorId, fields: cloneLayer(entry)};
        })
    };
}
export function addChainedObjective(
    project: NativeMapProject,
    layer: 0 | 1 | 2,
    type: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15,
    reference: BlockReference
): string {
    const data = layerDataFor(project, layer),
        ids = objectiveChainIds(project, layer);
    if (type < 0 || type > 15 || !Number.isInteger(type)) throw Error(t('authoringMessages.englisherrors.objectiveValue'));
    if (reference.$ref !== 'block' || !reference.id) throw Error(t('authoringMessages.englisherrors.objectiveChainData'));
    data.ChainedObjectiveData ??= [];
    if (!Array.isArray(data.ChainedObjectiveData)) throw Error(t('authoringMessages.englisherrors.objectiveChainData'));
    let authorId = `chain:${crypto.randomUUID()}`;
    while (ids.has(authorId)) authorId = `chain:${crypto.randomUUID()}`;
    data.ChainedObjectiveData.push({authorId, DataBlockId: cloneLayer(reference), WinCondition: 0, ZonePlacementDatas: []});
    return authorId;
}
/** 追加链式目标：先落一个作者目标块，再把它按顺序接进本层目标链（两个顺序都归 `forge` 拥有）。目标层面板与 `objective.addChained` 共用。返回链上的作者 id。 */
export function appendChainedObjective(draft: NativeMapProject, layer: 0 | 1 | 2, type: ChainedObjectiveType, ownerId: string): string {
    draft.native.blocks.push({
        id: ownerId,
        type: 'WardenObjective',
        layoutId: draft.native.layouts.find(layout => layout.layer === layer && !layout.dimensionId)?.id,
        fields: newNativeObjective(type)
    });
    return addChainedObjective(draft, layer, type, {$ref: 'block', id: ownerId});
}
export function removeChainedObjective(project: NativeMapProject, layer: 0 | 1 | 2, chainId: string): NativeBlock {
    const entries = chainEntries(project, layer),
        index = entries.findIndex(entry => entry.authorId === chainId);
    if (index < 0) throw Error(t('authoringMessages.englisherrors.objectiveChainMissing'));
    const removed = entries.splice(index, 1)[0],
        reference = removed.DataBlockId;
    if (isRecord(reference) && reference.$ref === 'block' && typeof reference.id === 'string' && !referencedObjectiveBlock(project, reference.id))
        project.native.blocks = project.native.blocks.filter(block => block.id !== reference.id);
    return removed;
}
export function moveChainedObjective(project: NativeMapProject, layer: 0 | 1 | 2, chainId: string, offset: number): string[] {
    if (!Number.isInteger(offset) || offset === 0) throw Error(t('authoringMessages.englisherrors.objectiveChainMove'));
    const entries = chainEntries(project, layer),
        index = entries.findIndex(entry => entry.authorId === chainId),
        target = index + offset;
    if (index < 0) throw Error(t('authoringMessages.englisherrors.objectiveChainMissing'));
    if (target < 0 || target >= entries.length) throw Error(t('authoringMessages.englisherrors.objectiveChainEnd'));
    const moved = entries.splice(index, 1)[0];
    entries.splice(target, 0, moved);
    return entries.map(entry => {
        if (typeof entry.authorId !== 'string') throw Error(t('authoringMessages.englisherrors.objectiveChainData'));
        return entry.authorId;
    });
}
export function editChainedObjective(
    project: NativeMapProject,
    _data: NativeGameData,
    context: ObjectiveContext,
    patch: {winCondition?: number; zonePlacementDatas?: NativeBlock[][]}
): void {
    if (context.chainId === undefined) throw Error(t('authoringMessages.englisherrors.objectiveMainCondition'));
    const reference = objectiveReference(project.native.levelFields, context),
        fields: NativeBlock = {};
    if (!reference) throw Error(t('authoringMessages.englisherrors.objectiveChainMissing'));
    if (patch.winCondition !== undefined) {
        if (![0, 1].includes(patch.winCondition)) throw Error(t('authoringMessages.englisherrors.objectiveChainCondition'));
        fields.WinCondition = patch.winCondition;
    }
    if (patch.zonePlacementDatas !== undefined) {
        if (!isUnknownArray(patch.zonePlacementDatas) || patch.zonePlacementDatas.some(group => !isUnknownArray(group)))
            throw Error(t('authoringMessages.englisherrors.placementInvalid'));
        for (const group of patch.zonePlacementDatas) for (const placement of group) assertZonePlacement(placement, !!zoneRefId(placement.LocalIndex));
        fields.ZonePlacementDatas = cloneLayer(patch.zonePlacementDatas);
    }
    Object.assign(reference, fields);
}
function referencedObjectiveBlock(project: NativeMapProject, id: string): boolean {
    const seen = new WeakSet<object>();
    const visit = (value: unknown): boolean => {
        if (value === null || typeof value !== 'object') return false;
        if (seen.has(value)) return false;
        seen.add(value);
        if (isRecord(value) && value.$ref === 'block' && value.id === id) return true;
        return Object.values(value).some(visit);
    };
    return visit([project.native.levelFields, ...project.native.blocks, ...project.native.dimensions]);
}
interface LayerChainCompile {
    layer: 0 | 1 | 2;
    zoneIds: string[];
    entries: {authorId: string; objectiveId: number}[];
}
function resolveChainPlacements(placements: unknown, zoneIndex: (zoneId: string) => number): NativeBlock[][] {
    if (placements === undefined) return [];
    if (!isUnknownArray(placements) || placements.some(group => !isUnknownArray(group))) throw Error(t('authoringMessages.englisherrors.placementInvalid'));
    return placements.map(group => {
        if (!isUnknownArray(group)) throw Error(t('authoringMessages.englisherrors.placementInvalid'));
        return group.map(candidate => {
            if (!isRecord(candidate)) throw Error(t('authoringMessages.englisherrors.placementInvalid'));
            const zoneId = zoneRefId(candidate.LocalIndex);
            if (!zoneId) throw Error(t('authoringMessages.englisherrors.placementInvalid'));
            return {...cloneLayer(candidate), DimensionIndex: 0, LocalIndex: zoneIndex(zoneId)};
        });
    });
}
export function applyObjectiveChain(project: NativeMapProject, game: NativeEditingDocument): LayerChainCompile[] {
    const applied: LayerChainCompile[] = [];
    for (const layer of [0, 1, 2] as const) {
        if ((layer === 1 && game.level.SecondaryLayerEnabled !== true) || (layer === 2 && game.level.ThirdLayerEnabled !== true)) continue;
        if (!objectiveLayerFields(project, layer)) continue;
        const chain = objectiveChain(project, layer),
            target = objectiveLayerOf(game.level, {layer});
        if (!target) throw Error(t('authoringMessages.englisherrors.objectiveLayer'));
        const order = objectiveZoneOrder(project, layer, game.bindings.zones),
            entries = chain.entries.map(entry => {
                const reference = entry.fields.DataBlockId;
                if (!isRecord(reference) || reference.$ref !== 'block' || typeof reference.id !== 'string')
                    throw Error(t('authoringMessages.englisherrors.objectiveChainData'));
                const objectiveId = game.bindings.blocks[reference.id]?.id;
                if (
                    typeof objectiveId !== 'number' ||
                    !Number.isInteger(objectiveId) ||
                    !game.blocks.WardenObjective?.some(block => block.persistentID === objectiveId)
                )
                    throw Error(t('authoringMessages.englisherrors.objectiveChainMissing'));
                return {authorId: entry.authorId, objectiveId, fields: entry.fields};
            });
        target.ChainedObjectiveData = entries.map(entry => ({
            authorId: entry.authorId,
            DataBlockId: entry.objectiveId,
            WinCondition: entry.fields.WinCondition ?? 0,
            ZonePlacementDatas: resolveChainPlacements(entry.fields.ZonePlacementDatas, zoneId => {
                const binding = game.bindings.zones[zoneId];
                if (!binding) throw Error(t('authoringMessages.englisherrors.placementInvalid'));
                return binding.index;
            })
        }));
        applied.push({layer, zoneIds: order, entries: entries.map(entry => ({authorId: entry.authorId, objectiveId: entry.objectiveId}))});
    }
    return applied;
}

/**
 * 目标开始、去撤离两张事件表里新事件的 `Trigger`（eWardenObjectiveEventTrigger：0 None、1 OnStart、2 OnMid、3 OnEnd），照原版的写法。
 * 游戏执行这两张表时不看它，写什么都执行；真正按它挑时机的只有反应堆每一波与激活 HSU 的事件（`map-event-timing.ts`）。
 */
export const objectiveEventTriggers = {EventsOnActivate: 1, EventsOnGotoWin: 3} as const;
