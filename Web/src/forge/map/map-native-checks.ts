import {hasMessage, t as translate} from '../../shared/i18n/i18n.ts';
import {terminalCommandLimit} from './map-terminal-layout.ts';
import {sameTerminalCommand, terminalCommandProblem} from './map-native-commands.ts';
import {terminalPasswordIssues} from './map-terminal-password.ts';
import {reactorIssues} from './map-reactor.ts';
import {objectiveRoundIssues} from './map-objective-rounds.ts';
import {sceneScans} from './map-native-scene-scan.ts';
import {doorKey, doorSoftlockIssues, openersByDoor} from './map-door-openers.ts';
import {bulkheadTopology, nativeBulkheadTopologyInput, nativeBulkheadZone, uncontrolledBulkheadDoors} from './map-bulkhead-topology.ts';
import {nativeZoneName} from './map-zone-alias.ts';
import type {NativeDataBlock, NativeDependency, NativeGameData, NativeGameDocument} from './map-native-types.ts';
import type {NativeBlock} from './map-types.ts';
import type {ObjectiveContext, ResolvedObjectiveContext} from './map-native-objective-context.ts';
import {isRecord, jsonEqual} from '../json.ts';
import {nativeDataBlock} from './map-native-lookup.ts';
import type {JsonValue} from '../contracts.ts';
import {nativeGroupAllocationIsolated, nativePopulationEncodingProblems, nativePopulationProblemObject} from './map-native-population-plan.ts';
import {nativeEnum} from './native-schema.ts';
import {nativeEnemyEncodingProblemText, nativeEnemyGroupKey, isNativeEnemySelector} from './map-native-population-buckets.ts';
import {generatorClusterRegistrationProblem} from './map-generator-clusters.ts';
import {isValidTerminalStartingState} from './map-native-terminal.ts';
import {isNativeBlock, nativeNumber, nativeObject, nativeObjects, nativeString} from './map-native-values.ts';

/** Native 34873: zone aliases exist for LocalIndex 0..20 (LG_Factory.SetZoneIndexAlias, RVA 0x1456C10) and light replication for 0..23
 *  (pEnvironmentLightStateLayer.LIGHT_STATE_ZONE_COUNT). Geometry still loads beyond both, so these are warnings, not a zone cap. */
export const nativeZoneAliasCount = 21,
    nativeZoneLightCount = 24;
type IssueLocation = Partial<Pick<NativeIssue, 'layoutId' | 'zoneIndex' | 'terminalIndex' | 'objectiveId' | 'layer' | 'objectId'>>;
type ResolvedZone = {zone: NativeBlock; layoutId: number};
type NativeLayerRow = readonly [name: string, index: 0 | 1 | 2, layoutId: number | undefined, layer: NativeBlock | undefined];
const nativeList = (value: JsonValue | undefined): JsonValue[] => (Array.isArray(value) ? value : []);
/** A count the native Int32 cannot hold is an error; a negative one it can hold is only a reminder (contract 1.1). */
const countSeverity = (value: number | undefined): 'error' | 'warning' | null =>
    value === undefined || !Number.isInteger(value) || value < -0x80000000 || value > 0x7fffffff ? 'error' : value < 0 ? 'warning' : null;
function flattenedNativeBlocks(value: JsonValue | undefined): NativeBlock[] {
    const result: NativeBlock[] = [],
        pending: JsonValue[] = Array.isArray(value) ? [...value] : [];
    while (pending.length) {
        const entry = pending.pop();
        if (entry === undefined) continue;
        if (Array.isArray(entry)) pending.push(...entry);
        else if (isNativeBlock(entry)) result.push(entry);
    }
    return result;
}
// Messages name what the author sees: the zone's in-game “ZONE N”, the terminal's number in its zone,
// the objective's layer and position, and field labels. Block ids, field keys and data paths stay in
// the issue's location for navigation and never reach the sentence.
const layerKeys = ['mapNativeChecks.main', 'mapNativeChecks.secondary', 'mapNativeChecks.overload'] as const;
const layerText = (layer: number): string => translate(layerKeys[layer] ?? layerKeys[0]);
const zoneText = (layout: NativeBlock | undefined, zone: NativeBlock): string => nativeZoneName(layout, zone);
const terminalText = (zone: string, index: number): string => translate('mapNativeChecks.terminalLabel', {zone, n: index + 1});
const specificTerminalText = (zone: string, index: number): string => translate('mapNativeChecks.specificTerminalLabel', {zone, n: index + 1});
const dimensionTerminalText = (dimension: string | number, index: number): string =>
    translate('mapNativeChecks.dimensionTerminalLabel', {dimension, n: index + 1});
const objectiveText = (layer: number, index: number): string => translate('mapReview.objectiveCheck.where', {layer: layerText(layer), n: index + 1});
const fieldText = (key: string): string => translate('mapNativeChecks.field.' + key);
const eventsText = (key: string): string =>
    hasMessage('mapGameUi.nativeField.' + key) ? translate('mapGameUi.nativeField.' + key) : translate('mapNativeChecks.events');
const objectiveOwnerText = (type: JsonValue | undefined): string =>
    typeof type === 'number' && hasMessage('authoringMessages.objectiveNames.' + type)
        ? translate('mapNativeChecks.owner.objective', {type: translate('authoringMessages.objectiveNames.' + type)})
        : translate('mapNativeChecks.owner.objectiveUnknown');

export interface NativeIssue {
    code: string;
    severity: 'error' | 'warning';
    message: string;
    layoutId?: number;
    zoneIndex?: number;
    terminalIndex?: number;
    objectiveId?: number;
    layer?: number;
    objectId?: string;
}

/** Objective display caption shared by the objective editor and the panel summary. */
function objectiveCaptionText(chainIndex: string | number, entry: ResolvedObjectiveContext): string {
    const layer = [translate('mapNativeChecks.main'), translate('mapNativeChecks.secondary'), translate('mapNativeChecks.overload')][entry.context.layer];
    return (
        layer +
        ' · ' +
        (entry.context.chainId ? translate('mapNativeChecks.chainedObjective') + chainIndex : translate('mapNativeChecks.layerObjective')) +
        ' · ' +
        (entry.objective?.name || translate('mapNativeChecks.missingObjective'))
    );
}

/** Panel summary: resolves the active objective and projects its own check errors. */
export function objectiveSummary(entries: ResolvedObjectiveContext[], target: ObjectiveContext, issues: NativeIssue[], typeName: (type: unknown) => string) {
    const layerEntries = entries.filter(entry => entry.context.layer === target.layer);
    const active = layerEntries.find(entry => entry.context.chainId === target.chainId) || layerEntries[0];
    if (!active)
        return {
            layer: target.layer,
            chainId: target.chainId ?? null,
            type: null,
            name: '',
            caption: '',
            referenceValid: false,
            missing: [translate('mapNativeChecks.thisObjectiveLayerHasNoEnabledObjective')]
        };
    const id = active.reference?.DataBlockId,
        block = active.objective;
    // Without a referenced objective no issue belongs to it; most issues carry no objectiveId at all.
    const owned = Number.isInteger(id) ? issues.filter(issue => issue.severity === 'error' && issue.objectiveId === id).map(issue => issue.message) : [];
    const base = {
        layer: active.context.layer,
        chainId: active.context.chainId ?? null,
        caption: objectiveCaptionText(
            layerEntries.findIndex(entry => entry === active),
            active
        ),
        missing: owned
    };
    if (!Number.isInteger(id) || !block)
        return {
            ...base,
            type: null,
            name: '',
            referenceValid: false,
            missing: [translate('mapNativeChecks.objectiveDataBlockIsMissingOrAnInvalidReference'), ...owned]
        };
    return {...base, type: block.Type ?? null, name: block.name || typeName(block.Type) || '', referenceValid: true};
}

function nativeTerminalSelectionIssues(layouts: NativeDataBlock[]): NativeIssue[] {
    return layouts.flatMap(layout =>
        nativeObjects(layout.Zones)
            .filter(zone => zone.TurnOffAlarmOnTerminal === true && isRecord(zone.TerminalPuzzleZone) && zone.TerminalPuzzleZone.SeedType === 0)
            .map(zone => ({
                code: 'terminal-shutoff-selection-unverified',
                severity: 'warning' as const,
                layoutId: layout.persistentID,
                zoneIndex: typeof zone.LocalIndex === 'number' ? zone.LocalIndex : undefined,
                message: translate('mapNativeChecks.alarmTerminalFixedUnverified', {zone: zoneText(layout, zone)})
            }))
    );
}
/** 门的开法，隔离门检查、锁死门卡死检查与撤离可达性读同一份：原版事件按目标门分好（`openersByDoor`），行为图与多条件门锁
 *  会开的门（`door/<维>/<层>/<区>/security`），各层的隔离门拓扑。
 *  隔离门的开法（build 20403457 静态反编译，`map-bulkhead-topology.ts`）：有 DC 的门处于控制器锁（`eDoorStatus` 15），
 *  由 DC 插钥匙打开；「打开安全门」事件（`ForceOpenSecurityDoor`）任何状态都开，「解锁安全门」事件只认 1..7 的状态，
 *  对控制器锁无效。没有 DC 的门由门后区域自己的进入条件上锁，原版全部是无钥匙锁（进入条件 3，门状态 7），
 *  靠目标阶段、终端命令等事件或行为图的开门 / 解锁门卡打开；三者都没有时这扇门打不开。 */
export function nativeDoorOpenings(
    game: NativeGameDocument,
    dependencies: NativeDependency[],
    lookup: (type: string, id: number) => NativeDataBlock | undefined
) {
    const layouts = [
        nativeNumber(game.level.LevelLayoutData),
        game.level.SecondaryLayerEnabled === true ? nativeNumber(game.level.SecondaryLayout) : undefined,
        game.level.ThirdLayerEnabled === true ? nativeNumber(game.level.ThirdLayout) : undefined
    ];
    const layoutOf = (layer: number) => {
        const id = layouts[layer];
        return id === undefined ? undefined : lookup('LevelLayout', id);
    };
    const bulkheads = bulkheadTopology(nativeBulkheadTopologyInput(game.level, layer => layoutOf(layer)?.Zones));
    return {
        layoutOf,
        openers: openersByDoor(dependencies),
        bulkheads,
        uncontrolled: new Set(uncontrolledBulkheadDoors(bulkheads).map(door => door.target)),
        behaviorDoors: new Set([...(game.rules?.compositeDoorLocks ?? []), ...(game.rules?.behaviorDoorOpeners ?? [])])
    };
}
/** 一层现实世界里从门外打不开的锁死门（门后区域的序号）：没有任何开法，或能开它的只有门后的终端（`doorSoftlockIssues`）。
 *  有 DC 的隔离门由 DC 打开，不算。 */
export function blockedSealedDoors(openings: ReturnType<typeof nativeDoorOpenings>, layer: number): Set<number> {
    const controlled = (index: number) => {
        const key = nativeBulkheadZone(layer, index);
        return openings.bulkheads.doors.some(door => door.target === key) && !openings.uncontrolled.has(key);
    };
    return new Set(
        doorSoftlockIssues(nativeObjects(openings.layoutOf(layer)?.Zones), layer, openings.openers, openings.behaviorDoors)
            .filter(issue => (issue.code === 'door-sealed-no-opener' || issue.code === 'door-opener-behind') && !controlled(issue.zoneIndex))
            .map(issue => issue.zoneIndex)
    );
}

// Check engine constraints independently of ID/reference validity. No repairs
// happen here: validation must never silently change the author's design.
export function inspectNativeContent(
    game: NativeGameDocument,
    data: NativeGameData,
    dependencies: NativeDependency[],
    lookup: (type: string, id: number) => NativeDataBlock | undefined
): NativeIssue[] {
    const issues: NativeIssue[] = nativeTerminalSelectionIssues(
        dependencies.filter((entry: {type: string}) => entry.type === 'LevelLayout').map(entry => entry.block)
    );
    const add = (code: string, message: string, where: IssueLocation = {}, severity: 'error' | 'warning' = 'error'): void => {
        issues.push({code, severity, message, ...where});
    };
    const inspectTerminalStartingState = (terminal: NativeBlock, label: string, where: IssueLocation = {}): void => {
        const value = nativeNumber(nativeObject(terminal.StartingStateData)?.StartingState);
        if (value !== undefined && !isValidTerminalStartingState(value))
            add('terminal-start-state', translate('mapNativeChecks.terminalStartState', {terminal: label, value}), where);
    };
    const groups = [...new Map([...(data.EnemyGroup?.Blocks || []), ...(game.blocks.EnemyGroup || [])].map(g => [g.persistentID, g])).values()];
    // Rundown packs emit owned blocks and register them into the existing native tables.
    // They never replace the game's Text table; missing references are checked by the closure.
    const layers: NativeLayerRow[] = [
        [layerText(0), 0, nativeNumber(game.level.LevelLayoutData), nativeObject(game.level.MainLayerData)],
        ...(game.level.SecondaryLayerEnabled === true
            ? [[layerText(1), 1, nativeNumber(game.level.SecondaryLayout), nativeObject(game.level.SecondaryLayerData)] as const]
            : []),
        ...(game.level.ThirdLayerEnabled === true
            ? [[layerText(2), 2, nativeNumber(game.level.ThirdLayout), nativeObject(game.level.ThirdLayerData)] as const]
            : [])
    ];
    const resolveZone = (layout: NativeDataBlock | undefined, placement: JsonValue | undefined): ResolvedZone | null | undefined => {
        if (placement === undefined || !isNativeBlock(placement) || !Number.isInteger(placement.LocalIndex) || Number(placement.LocalIndex) < 0) return null;
        let targetLayout = layout;
        if ((placement.DimensionIndex ?? 0) !== 0) {
            const dimension = nativeObjects(game.level.DimensionDatas).find(
                candidate => candidate.Enabled === true && candidate.DimensionIndex === placement.DimensionIndex
            );
            if (!dimension || typeof dimension.DimensionData !== 'number') return null;
            const dimensionBlock = lookup('Dimension', dimension.DimensionData);
            const dimensionData = isRecord(dimensionBlock?.DimensionData) ? dimensionBlock.DimensionData : undefined;
            if (!dimensionData) return null;
            if (dimensionData.IsStaticDimension === true) return undefined; // Static arenas have runtime zones, not a LevelLayout list.
            if (typeof dimensionData.LevelLayoutData !== 'number') return null;
            targetLayout = lookup('LevelLayout', dimensionData.LevelLayoutData);
        }
        if (!targetLayout) return null;
        const zone = nativeObjects(targetLayout.Zones).find(candidate => candidate.LocalIndex === placement.LocalIndex);
        return zone ? {zone, layoutId: targetLayout.persistentID} : null;
    };
    const inspectEvents = (value: JsonValue, where: IssueLocation, owner: string): void => {
        if (!isNativeBlock(value) && !Array.isArray(value)) return;
        for (const [key, child] of Object.entries(value)) {
            if (Array.isArray(child) && (key.startsWith('Events') || key === 'CommandEvents')) {
                const events = flattenedNativeBlocks(child),
                    list = eventsText(key);
                for (const [index, event] of events.entries()) {
                    const at = {owner, events: list, n: index + 1};
                    // These actions address an actual zone/entrance door. Audio and global
                    // actions may carry unused default indices and must not be treated as references.
                    if (event.Type === 22) {
                        const filter = event.WorldEventObjectFilter;
                        const placed =
                            typeof filter === 'string' &&
                            dependencies.some(
                                entry =>
                                    entry.type === 'LevelLayout' &&
                                    nativeObjects(entry.block.Zones).some(zone =>
                                        nativeObjects(zone.WorldEventChainedPuzzleDatas).some(
                                            scan => typeof scan.ChainedPuzzle === 'number' && scan.ChainedPuzzle > 0 && scan.WorldEventObjectFilter === filter
                                        )
                                    )
                            );
                        if (!placed) add('scene-scan-host-unverified', translate('mapNativeChecks.sceneScanHostUnverified', at), where, 'warning');
                        continue;
                    }
                    if (typeof event.Type !== 'number' || ![1, 2, 20].includes(event.Type)) continue;
                    const layer = layers.find(row => row[1] === (event.Layer ?? 0));
                    const layout = layer && typeof layer[2] === 'number' ? lookup('LevelLayout', layer[2]) : undefined;
                    const target = layout && resolveZone(layout, event);
                    // 区域 0 没有入口门，只有次要 / 附加层现实世界的根区域例外：它的入口就是这一层的隔离门。
                    const bulkheadRoot =
                        target && target.zone.LocalIndex === 0 && (event.Layer === 1 || event.Layer === 2) && (event.DimensionIndex ?? 0) === 0;
                    if (
                        !layout ||
                        target === null ||
                        (target && (!Number.isInteger(event.LocalIndex) || Number(event.LocalIndex) < 0 || (target.zone.LocalIndex === 0 && !bulkheadRoot)))
                    )
                        add('event-target-missing', translate('mapNativeChecks.eventTargetMissing', at), where);
                    else if (target === undefined)
                        add('event-static-target-unverified', translate('mapNativeChecks.eventStaticTargetUnverified', at), where, 'warning');
                }
            }
            inspectEvents(child, where, owner);
        }
    };
    inspectEvents(game.level, {}, translate('mapNativeChecks.owner.level'));
    for (const {type, block: layout} of dependencies) {
        const scanName = typeof layout.name === 'string' && layout.name.trim() ? layout.name : translate('mapNativeChecks.unnamedScan');
        if (type === 'WardenObjective') inspectEvents(layout, {objectiveId: layout.persistentID}, objectiveOwnerText(layout.Type));
        else if (type === 'Dimension') {
            inspectEvents(layout, {}, translate('mapNativeChecks.owner.dimension'));
            const reference = nativeObjects(game.level.DimensionDatas).find(row => nativeNumber(row.DimensionData) === layout.persistentID);
            const dimension = nativeNumber(reference?.DimensionIndex) ?? nativeString(layout.name) ?? '?';
            nativeObjects(nativeObject(layout.DimensionData)?.StaticTerminalPlacements).forEach((terminal, index) =>
                inspectTerminalStartingState(terminal, dimensionTerminalText(dimension, index))
            );
        } else if (type === 'ChainedPuzzle') inspectEvents(layout, {}, translate('mapNativeChecks.owner.scan', {name: scanName}));
        // 自定义扫描从空白开始逐轮添加；一轮都没有的扫描走不完，只提醒（没有原生或崩溃证据，合同 §1.1：软锁只提示）。
        if (type === 'ChainedPuzzle' && !nativeObjects(layout.ChainedPuzzle).length && !nativeDataBlock(data, 'ChainedPuzzle', layout.persistentID))
            add('scan-no-rounds', translate('mapNativeChecks.scanNoRounds', {name: scanName}), {}, 'warning');
        // Native groups intentionally share the declared type/difficulty pools. Only generated private selectors require isolation proof.
        const nativeGroupSelectors =
            type === 'EnemyGroup' &&
            !game.privateEnemyGroups?.includes(layout.persistentID) &&
            nativeEnum('eEnemyGroupType')!.members.some(row => row.value === layout.Type) &&
            nativeEnum('eEnemyRoleDifficulty')!.members.some(row => row.value === layout.Difficulty);
        if (
            type === 'EnemyGroup' &&
            !nativeGroupSelectors &&
            !jsonEqual(layout, nativeDataBlock(data, 'EnemyGroup', layout.persistentID)) &&
            (!game.privateEnemyGroups?.includes(layout.persistentID) ||
                !nativeGroupAllocationIsolated(game, layout) ||
                !!nativeDataBlock(data, 'EnemyGroup', layout.persistentID))
        )
            add('enemy-group-export-isolation', translate('mapNativeChecks.enemyGroupIsolation'));
        if (type !== 'LevelLayout') continue;
        // 密码来源必须存在；来源就是自己仅提示登录风险。固定密码不能是空的。
        for (const issue of terminalPasswordIssues(nativeObjects(layout.Zones))) {
            const where = {layoutId: layout.persistentID, zoneIndex: issue.owner.zoneIndex, terminalIndex: issue.owner.terminalIndex},
                n = issue.owner.terminalIndex + 1;
            const part = 'part' in issue ? issue.part + 1 : 0;
            const message =
                issue.code === 'password-part-empty'
                    ? translate('mapNativeChecks.passwordPartEmpty', {n, part})
                    : issue.code === 'password-holder-zone'
                      ? translate('mapNativeChecks.passwordHolderZone', {n, part})
                      : issue.code === 'password-holder-terminal'
                        ? translate('mapNativeChecks.passwordHolderTerminal', {n, part, terminal: issue.terminalIndex + 1})
                        : issue.code === 'password-holder-self'
                          ? translate('mapNativeChecks.passwordHolderSelf', {n, part})
                          : translate('mapNativeChecks.passwordFixedEmpty', {n});
            // An empty password part or fixed password is a terminal nobody can open: a reminder. A holder that is not there is a missing reference.
            add(issue.code, message, where, ['password-holder-self', 'password-part-empty', 'password-fixed-empty'].includes(issue.code) ? 'warning' : 'error');
        }
        for (const zone of nativeObjects(layout.Zones)) {
            const zoneIndex = nativeNumber(zone.LocalIndex);
            const where: IssueLocation = {layoutId: layout.persistentID, ...(zoneIndex === undefined ? {} : {zoneIndex})},
                label = zoneText(layout, zone);
            const clusterCount = zone.GeneratorClustersInZone;
            if (
                clusterCount !== undefined &&
                (typeof clusterCount !== 'number' || !Number.isInteger(clusterCount) || clusterCount < -2147483648 || clusterCount > 2147483647)
            )
                add('generator-cluster-count', translate('mapNativeGeneratorObjectiveUi.invalidClusterCount'), where);
            if (typeof clusterCount === 'number' && clusterCount > 0) {
                const problem = generatorClusterRegistrationProblem(game, data, layout.persistentID);
                if (problem) add('generator-cluster-registration', problem, where);
            }
            if (zoneIndex !== undefined && zoneIndex >= nativeZoneAliasCount)
                add('zone-alias-native-bound', translate('mapNativeChecks.zoneAliasNativeBound', {zone: label, count: zoneIndex + 1}), where, 'warning');
            if (zoneIndex !== undefined && zoneIndex >= nativeZoneLightCount)
                add('zone-light-native-bound', translate('mapNativeChecks.zoneLightNativeBound', {zone: label, count: zoneIndex + 1}), where, 'warning');
            inspectEvents(zone, where, label);
            // 错误警报（扫完仍刷怪）要有一台能关掉它的终端，否则这扇门后会一直刷怪。
            const scanId = nativeNumber(zone.ChainedPuzzleToEnter),
                scan = scanId ? lookup('ChainedPuzzle', scanId) : undefined;
            if (scan?.TriggerAlarmOnActivate === true && scan.DisableSurvivalWaveOnComplete !== true && zone.TurnOffAlarmOnTerminal !== true)
                add('error-alarm-no-shutoff', translate('mapNativeChecks.errorAlarmNoShutoff'), where, 'warning');
            for (const [ti, t] of nativeObjects(zone.TerminalPlacements).entries()) {
                const loc: IssueLocation = {...where, terminalIndex: ti},
                    terminal = terminalText(label, ti),
                    commands = nativeObjects(t.UniqueCommands);
                inspectTerminalStartingState(t, terminal, loc);
                if (commands.length > terminalCommandLimit)
                    add(
                        'terminal-capacity',
                        translate('mapNativeChecks.terminalCapacity', {terminal, count: commands.length, max: terminalCommandLimit}),
                        loc,
                        'warning'
                    );
                const names: string[] = [];
                for (const [ci, c] of commands.entries()) {
                    const name = typeof c.Command === 'string' ? c.Command.trim() : '',
                        problem = terminalCommandProblem(name);
                    if (problem) add('terminal-command-name', translate('mapShell.terminalCommand.checkName', {where: terminal, n: ci + 1, problem}), loc);
                    if (names.some(other => sameTerminalCommand(other, name)))
                        add('terminal-command-duplicate', translate('mapNativeChecks.terminalDuplicate', {terminal, command: name}), loc);
                    names.push(name);
                    if (![0, 1, 2].includes(nativeNumber(c.SpecialCommandRule) ?? -1))
                        add('terminal-command-rule', translate('mapNativeChecks.terminalRule', {terminal, command: name}), loc);
                }
                // The game spawns no terminal in a zone that forbids them, whatever its terminal rows say (the rows stay for when it is allowed again).
                if (zone.ForbidTerminalsInZone) add('terminal-forbidden', translate('mapNativeChecks.terminalForbidden', {terminal}), loc, 'warning');
            }
            nativeObjects(zone.SpecificTerminalSpawnDatas).forEach((terminal, index) =>
                inspectTerminalStartingState(terminal, specificTerminalText(label, index), where)
            );
            for (const spawn of nativeObjects(zone.EnemySpawningInZone)) {
                if (!((nativeNumber(spawn.DistributionValue) ?? 0) > 0)) continue;
                if (
                    !groups.some(
                        g =>
                            g.internalEnabled !== false &&
                            isNativeEnemySelector(g.Type) &&
                            isNativeEnemySelector(g.Difficulty) &&
                            isNativeEnemySelector(spawn.GroupType) &&
                            isNativeEnemySelector(spawn.Difficulty) &&
                            nativeEnemyGroupKey(g.Type, g.Difficulty) === nativeEnemyGroupKey(spawn.GroupType, spawn.Difficulty) &&
                            (nativeNumber(g.RelativeWeight) ?? 0) > 0
                    )
                )
                    add('enemy-group-missing', translate('mapNativeChecks.enemyGroupMissing', {zone: label}), where);
            }
            const puzzle = nativeObject(zone.ProgressionPuzzleToEnter);
            const puzzleType = nativeNumber(puzzle?.PuzzleType),
                placementCount = nativeNumber(puzzle?.PlacementCount);
            if (puzzle && puzzleType !== undefined && [1, 2].includes(puzzleType)) {
                const minimum = puzzleType === 2 ? 0 : 1;
                // A count the Int32 cannot hold is an error; a count below what the gate needs (no key or battery spawns) only a reminder.
                if (placementCount === undefined || countSeverity(placementCount) === 'error' || placementCount < minimum)
                    add(
                        'pickup-count',
                        translate(minimum === 0 ? 'mapNativeChecks.batteryCount' : 'mapNativeChecks.keyCount', {zone: label}),
                        where,
                        placementCount !== undefined && countSeverity(placementCount) !== 'error' ? 'warning' : 'error'
                    );
                // A powered gate can use cells generated elsewhere (R7C1); zero
                // controls additional cell generation, not the gate's power requirement.
                if ((placementCount ?? 0) > 0 && !nativeObjects(puzzle.ZonePlacementData).length)
                    add('pickup-placement-missing', translate('mapNativeChecks.pickupPlacementMissing', {zone: label}), where, 'warning');
                for (const placement of (placementCount ?? 0) > 0 ? nativeObjects(puzzle.ZonePlacementData) : []) {
                    const target = resolveZone(layout, placement);
                    if (target === null) add('pickup-zone-missing', translate('mapNativeChecks.pickupZoneMissing', {zone: label}), where);
                    else if (target === undefined)
                        add('static-placement-unverified', translate('mapNativeChecks.pickupStaticUnverified', {zone: label}), where, 'warning');
                    else if (puzzleType === 2 && !target.zone.ForceBigPickupsAllocation)
                        add(
                            'battery-allocation',
                            translate('mapNativeChecks.batteryAllocation', {
                                zone: label,
                                source: zoneText(lookup('LevelLayout', target.layoutId), target.zone)
                            }),
                            {layoutId: target.layoutId, zoneIndex: nativeNumber(target.zone.LocalIndex)},
                            'warning'
                        );
                }
            }
            if (nativeObjects(zone.SpecificPickupSpawningDatas).length && zone.AllowSmallPickupsAllocation === false)
                add('small-pickup-allocation', translate('mapNativeChecks.smallPickupAllocation', {zone: label}), where, 'warning');
            for (const [index, pickup] of nativeObjects(zone.SpecificPickupSpawningDatas).entries()) {
                const pickupId = nativeNumber(pickup.PickupToSpawn);
                if (pickupId === undefined || !Number.isInteger(pickupId) || pickupId <= 0 || pickupId > 4294967295)
                    add('specific-pickup-id', translate('mapNativeChecks.specificPickupItem', {zone: label, n: index + 1}), where);
                if (typeof pickup.WorldEventObjectFilter !== 'string' || !pickup.WorldEventObjectFilter.trim())
                    add('specific-pickup-filter', translate('mapNativeChecks.specificPickupFilter', {zone: label, n: index + 1}), where, 'warning');
            }
        }
    }
    const openings = nativeDoorOpenings(game, dependencies, lookup),
        {openers, bulkheads, uncontrolled, behaviorDoors, layoutOf} = openings;
    const scans = sceneScans(game, data);
    for (const door of bulkheads.doors) {
        const [layer, index] = door.target.split(':').map(Number) as [number, number];
        const layout = layoutOf(layer),
            zone = nativeObjects(layout?.Zones).find(row => row.LocalIndex === index);
        if (!layout || !zone) continue;
        const where = {layoutId: layout.persistentID, zoneIndex: index, layer},
            label = zoneText(layout, zone),
            events = openers.get(doorKey(layer, 0, index)) ?? [];
        if (!uncontrolled.has(door.target)) {
            if (events.some(row => row.type === 2))
                add('bulkhead-unlock-ignored', translate('mapNativeChecks.bulkheadUnlockIgnored', {zone: label}), where, 'warning');
            continue;
        }
        const puzzle = nativeNumber(nativeObject(zone.ProgressionPuzzleToEnter)?.PuzzleType) ?? 0;
        if (puzzle !== 3) add('bulkhead-door-lock-unverified', translate('mapNativeChecks.bulkheadDoorLockUnverified', {zone: label}), where, 'warning');
        else if (!events.length && !behaviorDoors.has(`door/0/${layer}/${index}/security`))
            add('bulkhead-door-no-opener', translate('mapNativeChecks.bulkheadDoorNoOpener', {zone: label}), where, 'warning');
    }
    for (const [name, layerIndex, id, layer] of layers) {
        const layout = typeof id === 'number' ? lookup('LevelLayout', id) : undefined;
        if (!layout) continue;
        // 锁死的门：有没有人开、开门的终端是不是在门后、那台终端的密码是不是写在门后。
        const zones = nativeObjects(layout.Zones);
        const zoneName = (index: number) => {
            const zone = zones.find(row => row.LocalIndex === index);
            return zone ? nativeZoneName(layout, zone) : String(index);
        };
        for (const issue of doorSoftlockIssues(zones, layerIndex, openers, behaviorDoors)) {
            // 隔离门有没有开法由上面那一条按行为图一起判，这里不重复报。
            if (issue.code === 'door-sealed-no-opener' && bulkheads.doors.some(door => door.target === nativeBulkheadZone(layerIndex, issue.zoneIndex)))
                continue;
            const where = {layoutId: layout.persistentID, zoneIndex: issue.zoneIndex, layer: layerIndex};
            if (issue.code === 'door-sealed-no-opener')
                add(issue.code, translate('mapNativeChecks.doorSealedNoOpener', {zone: zoneName(issue.zoneIndex)}), where, 'warning');
            else if (issue.code === 'door-opener-behind')
                add(
                    issue.code,
                    translate('mapNativeChecks.doorOpenerBehind', {
                        zone: zoneName(issue.zoneIndex),
                        terminalZone: zoneName(issue.terminal.zoneIndex),
                        n: issue.terminal.terminalIndex + 1
                    }),
                    {...where, zoneIndex: issue.terminal.zoneIndex, terminalIndex: issue.terminal.terminalIndex},
                    'warning'
                );
            else
                add(
                    issue.code,
                    translate(issue.every ? 'mapNativeChecks.doorPasswordBehind' : 'mapNativeChecks.doorPasswordMaybeBehind', {
                        zone: zoneName(issue.zoneIndex),
                        terminalZone: zoneName(issue.owner.zoneIndex),
                        n: issue.owner.terminalIndex + 1,
                        part: issue.part + 1
                    }),
                    {...where, zoneIndex: issue.owner.zoneIndex, terminalIndex: issue.owner.terminalIndex},
                    'warning'
                );
        }
        const checkReference = (targetLayout: NativeDataBlock | undefined, placement: NativeBlock, subject: string, owner: IssueLocation = {}) => {
            const target = resolveZone(targetLayout, placement);
            if (target === null)
                add('layer-zone-missing', translate('mapNativeChecks.zoneMissing', {subject}), {layoutId: targetLayout?.persistentID ?? id, ...owner});
            else if (target === undefined)
                add('layer-static-zone-unverified', translate('mapNativeChecks.zoneStaticUnverified', {subject}), {layoutId: id, ...owner}, 'warning');
        };
        for (const [index, placement] of nativeObjects(layer?.BulkheadDoorControllerPlacements).entries())
            checkReference(layout, {LocalIndex: placement?.ZoneIndex}, translate('mapNativeChecks.subject.bulkheadController', {layer: name, n: index + 1}));
        for (const [index, zoneIndex] of nativeList(layer?.ZonesWithBulkheadEntrance).entries())
            if (!nativeObjects(layout.Zones).some(zone => zone.LocalIndex === zoneIndex))
                add(
                    'bulkhead-entrance-zone-unverified',
                    translate('mapNativeChecks.bulkheadEntranceUnverified', {layer: name, n: index + 1}),
                    {layoutId: id},
                    'warning'
                );
        for (const [index, placement] of flattenedNativeBlocks(layer?.BulkheadKeyPlacements).entries())
            checkReference(layout, placement, translate('mapNativeChecks.subject.bulkheadKey', {layer: name, n: index + 1}));
        if (layerIndex !== 0) {
            const key = layerIndex === 1 ? 'BuildSecondaryFrom' : 'BuildThirdFrom',
                from = nativeObject(game.level[key]);
            const source = layers.find(row => row[1] === nativeNumber(from?.LayerType));
            checkReference(
                source?.[2] === undefined ? undefined : lookup('LevelLayout', source[2]),
                {LocalIndex: nativeNumber(from?.Zone) ?? -1},
                translate('mapNativeChecks.subject.layerSource', {layer: name})
            );
        }
        const objectiveReference = nativeObject(layer?.ObjectiveData);
        const references: NativeBlock[] = [...(objectiveReference ? [objectiveReference] : []), ...flattenedNativeBlocks(layer?.ChainedObjectiveData)];
        for (const [referenceIndex, ref] of references.entries()) {
            const objectiveId = nativeNumber(ref.DataBlockId);
            const owner: IssueLocation = {...(objectiveId === undefined ? {} : {objectiveId}), layer: layerIndex};
            const prefix = objectiveText(layerIndex, referenceIndex);
            for (const [index, placement] of flattenedNativeBlocks(ref.ZonePlacementDatas).entries())
                checkReference(layout, placement, translate('mapNativeChecks.subject.objectiveZones', {objective: prefix, n: index + 1}), owner);
            const objective = objectiveId === undefined ? undefined : lookup('WardenObjective', objectiveId);
            if (!objective) continue;
            const objectiveType = nativeNumber(objective.Type);
            const where = {layoutId: layout.persistentID, ...owner};
            // ElevatorCargoCage always initializes this through the native big-pickup path.
            const startingItem = nativeNumber(objective.GenericItemFromStart);
            const startingBlock = startingItem ? lookup('Item', startingItem) : undefined;
            if (startingBlock && nativeNumber(startingBlock.inventorySlot) !== 8)
                add(
                    'objective-start-item-not-carry',
                    translate('mapNativeChecks.startItemNotCarry', {item: nativeString(startingBlock.publicName) ?? nativeString(startingBlock.name) ?? ''}),
                    owner
                );
            // 反应堆启动 / 关闭：至少一波；验证码在别处时那里要有终端，锁死的门要在那一波验证前被打开。
            if ([1, 2].includes(objectiveType ?? -1))
                for (const issue of reactorIssues(objective, objective.persistentID, zones, layerIndex, openers)) {
                    if (issue.code === 'reactor-no-waves') add(issue.code, translate('mapNativeChecks.reactorNoWaves'), where, 'warning');
                    else if (issue.code === 'reactor-verify-zone-locked')
                        add(
                            issue.code,
                            translate('mapNativeChecks.reactorVerifyZoneLocked', {n: issue.wave + 1, zone: zoneName(issue.door)}),
                            {...where, zoneIndex: issue.door},
                            'warning'
                        );
                    else
                        add(
                            issue.code,
                            translate(
                                issue.code === 'reactor-verify-zone-missing'
                                    ? 'mapNativeChecks.reactorVerifyZoneMissing'
                                    : 'mapNativeChecks.reactorVerifyZoneTerminal',
                                {n: issue.wave + 1}
                            ),
                            {...where, zoneIndex: issue.zoneIndex},
                            issue.code === 'reactor-verify-zone-missing' ? 'error' : 'warning'
                        );
                }
            for (const issue of objectiveRoundIssues(objective, scans))
                add(
                    issue.code,
                    translate(
                        issue.code === 'objective-round-scan-shared' ? 'mapNativeChecks.objectiveRoundScanShared' : 'mapNativeChecks.objectiveRoundScanMissing',
                        {n: issue.round + 1}
                    ),
                    where
                );
            if ([8, 11, 13, 15].includes(objectiveType ?? -1)) {
                const counts =
                    objectiveType === 15
                        ? ['TimedTerminalSequence_NumberOfRounds', 'TimedTerminalSequence_NumberOfTerminals']
                        : [8, 13].includes(objectiveType ?? -1)
                          ? ['Uplink_NumberOfVerificationRounds', 'Uplink_NumberOfTerminals']
                          : [];
                const times =
                    objectiveType === 11
                        ? ['Survival_TimeToActivate', 'Survival_TimeToSurvive']
                        : objectiveType === 15
                          ? ['TimedTerminalSequence_TimePerRound', 'TimedTerminalSequence_TimeForConfirmation']
                          : [];
                for (const key of counts) {
                    const value = nativeNumber(objective[key]);
                    const severity = countSeverity(value);
                    if (severity)
                        add(
                            'objective-round-count',
                            translate('mapNativeChecks.objectiveInteger', {objective: prefix, field: fieldText(key)}),
                            where,
                            severity
                        );
                }
                for (const key of times) {
                    const value = nativeNumber(objective[key]);
                    if (value === undefined || !Number.isFinite(Math.fround(value)))
                        add('objective-duration', translate('mapNativeChecks.objectiveDuration', {objective: prefix, field: fieldText(key)}), where);
                    else if (value < 0)
                        add('objective-duration', translate('mapNativeChecks.objectiveDuration', {objective: prefix, field: fieldText(key)}), where, 'warning');
                }
                // 每台上行终端（第 i 组候选区域）都要有候选区域，候选区域要能放终端。
                if ([8, 13].includes(objectiveType ?? -1)) {
                    const groups = nativeList(ref.ZonePlacementDatas),
                        count = Math.max(1, nativeNumber(objective.Uplink_NumberOfTerminals) ?? 1);
                    if (groups.length < count)
                        add('uplink-terminal-zone-missing', translate('mapNativeChecks.uplinkTerminalZoneMissing', {n: groups.length + 1}), where, 'warning');
                    for (let index = 0; index < Math.min(count, groups.length); index++) {
                        const group = Array.isArray(groups[index]) ? nativeObjects(groups[index] as JsonValue) : [];
                        if (!group.length) {
                            add('uplink-terminal-zone-missing', translate('mapNativeChecks.uplinkTerminalZoneMissing', {n: index + 1}), where, 'warning');
                            continue;
                        }
                        // 其他维度的候选区域不在这个布局里，这里只核对本层（维度 0）的区域。
                        for (const candidate of group.filter(row => (nativeNumber(row.DimensionIndex) ?? 0) === 0)) {
                            const zone = nativeObjects(layout.Zones).find(row => row.LocalIndex === candidate.LocalIndex);
                            if (!zone || zone.ForbidTerminalsInZone === true)
                                add(
                                    'uplink-terminal-zone-forbidden',
                                    translate('mapNativeChecks.uplinkTerminalZoneForbidden', {n: index + 1}),
                                    where,
                                    zone ? 'warning' : 'error'
                                );
                        }
                    }
                }
                const waveSpawnType = nativeNumber(objective.Uplink_WaveSpawnType);
                if (
                    [8, 13].includes(objectiveType ?? -1) &&
                    (waveSpawnType === undefined || !Number.isInteger(waveSpawnType) || waveSpawnType < 0 || waveSpawnType > 6)
                )
                    add('uplink-wave-location', translate('mapNativeChecks.uplinkWaveLocation', {objective: prefix}), where);
                if (objectiveType === 15) {
                    for (const key of [
                        'TimedTerminalSequence_EventsOnSequenceStart',
                        'TimedTerminalSequence_EventsOnSequenceDone',
                        'TimedTerminalSequence_EventsOnSequenceFail'
                    ])
                        if (!Array.isArray(objective[key]) || nativeList(objective[key]).some(group => !Array.isArray(group)))
                            add(
                                'timed-terminal-event-groups',
                                translate('mapNativeChecks.timedEventGroups', {objective: prefix, field: fieldText(key)}),
                                where
                            );
                    if (objective.TimedTerminalSequence_UseFilterForSourceTerminalPicking)
                        add(
                            'timed-terminal-source-unverified',
                            translate('mapNativeChecks.timedSourceUnverified', {
                                objective: prefix,
                                name: nativeString(objective.TimedTerminalSequence_SourceTerminalWorldEventObjectFilter) ?? ''
                            }),
                            where,
                            'warning'
                        );
                }
            }
            if ([3, 6].includes(objectiveType ?? -1)) {
                if (objectiveType === 3)
                    for (const key of ['Gather_RequiredCount', 'Gather_SpawnCount', 'Gather_MaxPerZone']) {
                        const value = nativeNumber(objective[key]);
                        const severity = countSeverity(value);
                        if (severity)
                            add(
                                'item-objective-count',
                                translate('mapNativeChecks.objectiveCount', {objective: prefix, field: fieldText(key)}),
                                where,
                                severity
                            );
                    }
                const items = objectiveType === 3 ? [objective.Gather_ItemId] : objective.Retrieve_Items;
                if (!Array.isArray(items)) add('item-objective-items', translate('mapNativeChecks.itemObjectiveItems', {objective: prefix}), where);
                else
                    for (const id of items) {
                        if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
                            add('item-objective-id', translate('mapNativeChecks.itemObjectiveId', {objective: prefix}), where);
                            continue;
                        }
                        // 物品引用要么是原版目录里的物品，要么是本工程导出时带着走的作者 Item 块（工程层是
                        // `$ref`，编译视图里是它自己的编号）。后者按它自己的字段核对槽位，不算「版本里没有」。
                        const item = nativeDataBlock(data, 'Item', id) ?? game.blocks?.Item?.find(block => block.persistentID === id);
                        if (!item) add('item-objective-missing', translate('mapNativeChecks.itemObjectiveMissing', {objective: prefix}), where);
                        else if (item.inventorySlot !== (objectiveType === 3 ? 7 : 8))
                            add(
                                'item-objective-slot-unverified',
                                translate('mapNativeChecks.itemObjectiveSlot', {
                                    objective: prefix,
                                    item: nativeString(item.publicName) ?? nativeString(item.name) ?? ''
                                }),
                                where,
                                'warning'
                            );
                    }
            }
            if (objectiveType === 9) {
                // 原版里放过发电机组的房间，加上放了发电机组摆放位的自建房。
                const knownHosts = new Set([
                    ...(data.LevelLayout?.Blocks || []).flatMap(block =>
                        nativeObjects(block.Zones)
                            .filter(zone => (nativeNumber(zone.GeneratorClustersInZone) ?? 0) > 0 && typeof zone.CustomGeomorph === 'string')
                            .map(zone => nativeString(zone.CustomGeomorph) ?? '')
                    ),
                    ...(game.rules?.generatorClusterRooms ?? [])
                ]);
                for (const zone of nativeObjects(layout.Zones).filter(
                    zone =>
                        (nativeNumber(zone.GeneratorClustersInZone) ?? 0) > 0 &&
                        typeof zone.CustomGeomorph === 'string' &&
                        !knownHosts.has(zone.CustomGeomorph) &&
                        !game.rules?.generatorClusterZones?.includes(`${layout.persistentID}:${nativeNumber(zone.LocalIndex)}`)
                ))
                    add(
                        'generator-cluster-host-unverified',
                        translate('mapNativeChecks.generatorHostUnverified', {objective: prefix, zone: zoneText(layout, zone)}),
                        {...where, zoneIndex: nativeNumber(zone.LocalIndex)},
                        'warning'
                    );
                for (const key of ['CentralPowerGenClustser_NumberOfGenerators', 'CentralPowerGenClustser_NumberOfPowerCells']) {
                    const value = nativeNumber(objective[key]);
                    const severity = countSeverity(value);
                    if (severity)
                        add(
                            'generator-objective-count',
                            translate('mapNativeChecks.objectiveCount', {objective: prefix, field: fieldText(key)}),
                            where,
                            severity
                        );
                }
                const steps = objective.CentralPowerGenClustser_FogDataSteps;
                if (!Array.isArray(steps)) add('generator-fog-steps', translate('mapNativeChecks.generatorFogSteps', {objective: prefix}), where);
                else
                    for (const [index, step] of steps.entries())
                        if (!isNativeBlock(step) || nativeNumber(step.m_transitionToTime) === undefined)
                            add('generator-fog-duration', translate('mapNativeChecks.generatorFogDuration', {objective: prefix, n: index + 1}), where);
                        else if (nativeNumber(step.m_transitionToTime)! < 0)
                            add(
                                'generator-fog-duration',
                                translate('mapNativeChecks.generatorFogDuration', {objective: prefix, n: index + 1}),
                                where,
                                'warning'
                            );
                // Native goals can finish through scene events; absent local devices
                // or sparse supply groups cannot prove that the expedition is impossible.
                if (
                    objective.CentralPowerGenClustser_NumberOfGenerators === 0 ||
                    !nativeObjects(layout.Zones).some(zone => (nativeNumber(zone.GeneratorClustersInZone) ?? 0) > 0)
                )
                    add(
                        'generator-objective-devices-unverified',
                        translate('mapNativeChecks.generatorDevicesUnverified', {objective: prefix}),
                        where,
                        'warning'
                    );
                if (
                    (nativeNumber(objective.CentralPowerGenClustser_NumberOfPowerCells) ?? 0) > 0 &&
                    !nativeList(ref.ZonePlacementDatas).some(group => Array.isArray(group) && group.length > 0)
                )
                    add('generator-objective-supply-unverified', translate('mapNativeChecks.generatorSupplyUnverified', {objective: prefix}), where, 'warning');
            }
            if (objectiveType !== 5) continue;
            if (!(nativeString(objective.SpecialTerminalCommand) ?? '').trim())
                add('objective-command-empty', translate('mapNativeChecks.objectiveCommandEmpty', {objective: prefix}), where, 'warning');
            const placements = flattenedNativeBlocks(ref.ZonePlacementDatas);
            if (!placements.length)
                add('objective-terminal-placement', translate('mapNativeChecks.objectiveTerminalPlacement', {objective: prefix}), where, 'warning');
            for (const placement of placements) {
                const target = resolveZone(layout, placement);
                const location = {
                    layoutId: target?.layoutId ?? layout.persistentID,
                    zoneIndex: typeof placement.LocalIndex === 'number' ? placement.LocalIndex : undefined,
                    ...owner
                };
                if (target === null)
                    add('objective-terminal-unavailable', translate('mapNativeChecks.objectiveTerminalZoneMissing', {objective: prefix}), location);
                else if (target && (target.zone.ForbidTerminalsInZone || !nativeObjects(target.zone.TerminalPlacements).length))
                    add(
                        'objective-terminal-unavailable',
                        translate('mapNativeChecks.objectiveTerminalUnavailable', {
                            objective: prefix,
                            zone: zoneText(lookup('LevelLayout', target.layoutId), target.zone)
                        }),
                        location,
                        'warning'
                    );
                else if (target === undefined)
                    add('static-terminal-unverified', translate('mapNativeChecks.objectiveTerminalStatic', {objective: prefix}), where, 'warning');
            }
        }
    }
    for (const problem of nativePopulationEncodingProblems(game, data))
        add('native-' + problem.code, nativeEnemyEncodingProblemText(problem), {objectId: nativePopulationProblemObject(game, problem)});
    return issues;
}
