import {formatVersion} from '../forge-version.ts';
import {GenerationRefusal} from './map-generation-plan.ts';
import {generationRefusalIssue} from './map-generation-checks.ts';
import {compileMapGeneration} from './map-generation-compile.ts';
import {applyGenerationNativeOptions} from './map-generation-native.ts';
import {bulkheadKeyTotal, projectBulkheadTopology, zoneLayer, type ObjectiveLayer} from './map-objective-layers.ts';
import {bulkheadTopologyIssues} from './map-bulkhead-topology.ts';
import {landingZoneAllowed} from './map-entry-landing.ts';
import {entryShaftLayout, withEntryShaft} from './map-entry-shaft.ts';
import {isBlankRoomResourceKey, blankRoomResourceKey, blankRoomSource, blankRoomStartSource} from '../room/blank-room-design.ts';
import {effectiveComplexResourceSet} from './map-native-resource-set.ts';
import {registerNativeTextResources, vanillaWardenIntel} from './map-native-text.ts';
import {fillVanillaStageTexts} from './map-native-objective-default.ts';
import {isTextResource, lowerTextResource, nameLiteral, textResourceLiteral} from '../text-resource.ts';
import {bindBlankRoomFunctionHost, blankRoomDesignForRoom, compiledBlankRoomLocator, recipeStartRoom} from '../room/blank-room-recipe.ts';
import {t as authoringText} from '../../shared/i18n/i18n.ts';
import {roomGeometryNoteKeys} from './map-room-geometry-notes.ts';
import {recipeRootRole} from './map-dimension-root.ts';
import {dimensionLandingRows, landingDimensionId} from './map-dimension-landings.ts';
import {applyDoorLocks} from './map-door-locks.ts';
import {behaviorDoorOpeners, unresolvedBehaviorDoorOpeners} from './map-behavior-door-openers.ts';
import type {MapProject, MapZone, NativeBlock, NativeMapProject, NativeRoomTemplate} from './map-types.ts';
import {validateProject} from './map-project.ts';
import {formatIssue, mapPlacementExportBlockingWarningCodes, mapReferenceExportBlockingWarningCodes} from './map-issues.ts';
import {placementRoomFacts} from './map-validation-placement.ts';
import {reachableZones} from './map-topology.ts';
import {zoneForDoor, zoneParents, zoneOrder} from './map-zone-tree.ts';
import {isExtractionHost} from './map-room-labels.ts';
import {extractionExit, extractionRoomLocatable, type MapExtractionExit} from './map-extraction.ts';
import {isExtractionRoom} from './map-placement.ts';
import {isNativeBlock, nativeBaseLayoutId, nativeNumber, nativeObject, nativeObjects, nativeString} from './map-native-values.ts';
import {nativeExpedition} from './map-native-document.ts';
import {validateNativeExpedition} from './map-game.ts';
import {nativeDesignSignature} from './map-design-signature.ts';
import type {NativeDataBlock, NativeEditingDocument, NativeGameCatalog, NativeGameData} from './map-native-types.ts';
import {blockFor, nativeDataBlock} from './map-native-lookup.ts';
import {blockedSealedDoors, nativeDoorOpenings} from './map-native-checks.ts';
import {nativeDependencies} from './map-native-references.ts';
import {partitionTerminalCommands} from './map-terminal-layout.ts';
import {
    applyAuthoredNativeFields,
    validateNativeAuthoring,
    registerNativeView,
    bindNativeTerminals,
    nativeStructuralBindings,
    emitNativeDimensions
} from './map-native-authoring.ts';
import {encodeNativeFields, decodeNativeFields} from './map-native-codec.ts';
import {applyObjectiveChain} from './map-native-objective.ts';
import {objectiveLayerKeys, objectiveLayoutKeys} from './map-native-objective-context.ts';
import {nativeBlockIdentity} from './map-native-identity.ts';
import {authoredEnemyReference} from './map-enemy-mounts.ts';

import {
    connectionSide,
    generationRooms,
    layoutIssues,
    layoutReasonKey,
    roomFootprints,
    roomProfiles,
    zoneGrowth,
    type LayoutIssueCode,
    type RoomSide,
    type ZoneGrowth
} from './map-room-layout.ts';
import {roomConnectionIssues, zoneEntryRoom} from './map-room-topology.ts';
import {roomGenerationIssues, roomGenerationWarnings} from './map-room-generation.ts';
import {prepareWaveResourceExport} from './map-wave-resources.ts';
import {isNoGatePlug, isWithGatePlug} from '../room/room-door-match.ts';
import {connectionPlugPool} from './map-connection-style.ts';
import {hasBulkheadKeyDistributionRow, supplyDistributionTypes} from './map-native-supplies.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {isRecord} from '../json.ts';
import {moduleZoneAliasStart, nativeZoneName, zoneAliasText, zoneTitle} from './map-zone-alias.ts';
import {defaultLockTextId, doorKey, openersByDoor, unlockTerminalZones, unlockZoneLockText, zonesBehindDoor} from './map-door-openers.ts';
import {zoneDumbwaiterPlacements} from './map-system-objects.ts';
import type {FogSettings} from './map-environment.ts';
import {writeNativeFog} from './map-native-fog.ts';
import {mapObjectiveIssues} from './map-objective-checks.ts';
import {NativeRuleValidationError, type NativeRuleDiagnostic} from './map-rule-diagnostics.ts';
import {loadNativeSchema} from './native-schema.ts';
import {nativeCompilerBasePreset, resolveNativeEnemyPopulation} from './map-native-population.ts';
import {zoneEnemyPopulationRows, assertZoneEnemyPopulation, assertBloodDoorGroups} from './map-zone-population.ts';
import {
    createNativePopulationPlan,
    nativeBudgetGroups,
    allocatedNativeDifficulty,
    assertNativePopulationPlanOwners,
    registerNativePopulationContext,
    recordNativePopulationDifficulty,
    applyNativeSpawningPopulationPlan,
    type NativePopulationCompileContext
} from './map-native-population-plan.ts';
import {placedEnemyBlock, requiresSquidArena} from './map-enemy-runtime-requirements.ts';

const clone = <T>(value: T): T => structuredClone(value);
const layoutIssueKeys: Record<LayoutIssueCode, string> = {
    'room-unplaced': 'roomUnplaced',
    'room-too-far': 'roomTooFar',
    'room-too-close': 'roomTooClose',
    'entry-origin': 'entryOrigin',
    'room-detached': 'roomDetached',
    'doorway-mark': 'roomDoorwayMark'
};
/** 原版 `eZoneBuildFromExpansionType`（Towards_Random 0 不用）与 `eZoneExpansionType` 的 Directional_*（Directional_Random 7 不用）。 */
const startExpansion: Record<RoomSide, number> = {forward: 1, backward: 2, right: 3, left: 4};
const zoneExpansion: Record<RoomSide, number> = {forward: 3, backward: 4, right: 5, left: 6};
/** 原版 `eZoneBuildFromType`：前驱是父区域第一间用 From_Start，最后一间用 From_Furthest，中间用 From_BetweenStartAndFurthest。 */
const startPosition = (growth: ZoneGrowth) => (growth.fromIndex <= 0 ? 1 : growth.fromIndex === growth.fromCount - 1 ? 3 : 4);
/** 撤离点与房间自带撤离只核验房间身份与定位；放在次要层或附加层只提示（游戏里还没验证过），不拦，房间自带撤离还要求这间房真带原版出口组件；
 *  摆放高度由作者决定，走不走得到要等门的开法编出来再算（`extractionReachDiagnostic`）。 */
function extractionExitIssues(
    project: MapProject,
    exit: MapExtractionExit,
    language: string,
    report: (code: string, objectId: string | null, fieldPath: string, message: string, severity?: 'error' | 'warning') => unknown
): void {
    const room = project.rooms.find(row => row.id === exit.roomId);
    const text = (key: string, params: Record<string, unknown> = {}) => t('mapRules.' + key, params, language);
    if (!room) {
        report('extraction-room', null, 'extraction.roomId', text('extractionRoomMissing'));
        return;
    }
    const params = {room: room.name};
    if (exit.kind === 'room' && !isExtractionRoom(room))
        report('extraction-room-no-native-exit', room.id, 'extraction.roomId', t('mapExtraction.roomNoNativeExit', params, language));
    if (!extractionRoomLocatable(placementRoomFacts(project), exit.roomId))
        report('extraction-room-unlocatable', room.id, 'extraction.roomId', text('extractionUnlocatable', params));
    if (zoneLayer(project, room.zoneId) !== 0) report('extraction-layer', room.id, 'extraction.roomId', text('extractionLayer', params), 'warning');
}
/** 撤离点所在区域从出生区走不走得到：沿区域树，封死的门只有从门外打不开时才挡路（`blockedSealedDoors`，与锁死门卡死检查同一份开法：
 *  原版事件、行为图与多条件门锁、DC）。门经别的卡片转手的开门卡定不了开哪扇门：撤离房只被封死的门挡着、关卡里又有这种卡时，
 *  说清算不出，而不报走不到。 */
function extractionReachDiagnostic(
    project: NativeMapProject,
    game: NativeEditingDocument,
    data: NativeGameData,
    language: string
): NativeRuleDiagnostic | null {
    const exit = extractionExit(project),
        room = exit && project.rooms.find(row => row.id === exit.roomId);
    if (!room) return null;
    const openings = nativeDoorOpenings(game, nativeDependencies(game, data).blocks, (type, id) => blockFor(game, data, type, id));
    const blocked = new Map<number, Set<number>>();
    const opened = (zoneId: string) => {
        const zone = game.bindings.zones[zoneId],
            layout = zone && game.bindings.layouts[zone.layoutId];
        if (!layout || layout.dimension !== 0) return false;
        if (!blocked.has(layout.layer)) blocked.set(layout.layer, blockedSealedDoors(openings, layout.layer));
        return !blocked.get(layout.layer)!.has(zone.index);
    };
    if (reachableZones(project, opened)?.has(room.zoneId)) return null;
    const where = {objectId: room.id, fieldPath: 'extraction.roomId', severity: 'warning' as const};
    const unresolved = unresolvedBehaviorDoorOpeners(project, language);
    if (unresolved.length && reachableZones(project, () => true)?.has(room.zoneId))
        return {
            code: 'extraction-door-unresolved',
            message: t('mapRules.extractionDoorUnresolved', {room: room.name, behaviors: unresolved.join(', ')}, language),
            ...where
        };
    return {code: 'extraction-unreachable', message: t('mapRules.extractionUnreachable', {room: room.name}, language), ...where};
}
// This compiler expresses procedural generation intent. CustomGeomorph and
// the generation plan choose shipped modules; they do not construct Unity meshes or navmeshes.
export function inspectNativeDesign(authored: MapProject, templates: NativeRoomTemplate[], language = 'zh', data?: NativeGameData) {
    validateNativeAuthoring(authored);
    const issues: {code: string; message: string; objectId: string | null; fieldPath: string; severity: 'error' | 'warning'}[] = [];
    const report = (code: string, objectId: string | null, fieldPath: string, message: string, severity: 'error' | 'warning' = 'error') =>
        issues.push({code, objectId, fieldPath, message, severity});
    // 起始房间不是电梯井时按补好电梯井的工程检查（`entryShaftLayout`），接不上就点名起始房间。
    const lowered = entryShaftLayout(authored, templates)?.project,
        project = lowered ?? authored;
    if (!lowered)
        report(
            'entry-shaft-unfit',
            authored.entryRoomId,
            'entryRoomId',
            t('mapRules.entryShaftUnfit', {room: authored.rooms.find(room => room.id === authored.entryRoomId)?.name ?? ''}, language)
        );
    const byRoom = new Map(project.rooms.map(room => [room.id, room]));
    const byTemplate = new Map(templates.map(template => [template.sourcePrefab, template]));
    const entry = project.entryRoomId ? byRoom.get(project.entryRoomId) : undefined;
    const recipeStart = recipeStartRoom(project),
        recipeRoots = project.rooms.filter(room => recipeRootRole(project, room));
    if (!entry) report('entry-required', project.entryRoomId, 'entryRoomId', t('mapRules.entryRequired', {}, language));
    if (
        recipeStart?.tile &&
        (recipeStart.tile.x !== 0 || recipeStart.tile.z !== 0 || recipeStart.tile.rotation !== 0 || (recipeStart.tile.altitude ?? 0) !== 0)
    )
        report('entry-functional-pose', recipeStart.id, 'rooms', t('mapRules.entryFunctionalPose', {}, language), 'warning');
    const usedZones = project.zones.filter(z => project.rooms.some(r => r.zoneId === z.id));
    // 第一个主体房间是 CustomGeomorph；完整作者房间树交给 ForgeMap，区域恰好是作者放的房间。
    for (const zone of project.zones.filter(z => !usedZones.includes(z)))
        report('zone-empty', zone.id, 'rooms', t('mapRules.zoneEmpty', {}, language), 'warning');
    for (const room of project.rooms) {
        if (room.sourceArea) {
            report('room-area', room.id, 'sourceArea', t('mapRules.roomArea', {room: room.name}, language));
            continue;
        }
        const template = room.sourcePrefab ? byTemplate.get(room.sourcePrefab) : undefined;
        if (
            !template &&
            !(
                room.reference &&
                room.sourcePrefab === blankRoomResourceKey(room.reference.id, room.reference.revision) &&
                isBlankRoomResourceKey(room.sourcePrefab)
            )
        )
            report('room-native-required', room.id, 'sourcePrefab', t('mapRules.roomNativeRequired', {room: room.name}, language));
        if (template?.kind === 'entry' && room.id !== project.entryRoomId)
            report('entry-duplicate', room.id, 'sourcePrefab', t('mapRules.entryDuplicate', {room: room.name}, language));
        // A root room's recipe stands in for its floor transition (the elevator, or a dimension's root), so the same room version cannot
        // also be built as an ordinary room or as a second root.
        if (recipeRoots.some(root => room.id !== root.id && room.sourcePrefab === root.sourcePrefab))
            report('entry-room-reused', room.id, 'sourcePrefab', t('mapRules.entryRoomReused', {room: room.name}, language));
        // A dimension's root built from pieces keeps only the donor shaft's spawn points, which stand where the shaft was, not on the
        // author's floor: the team lands on the dimension landings set in this dimension.
        if (recipeRootRole(project, room) === 'dimension' && !dimensionLandingRows(project, landingDimensionId(project, room.id)!).length)
            report('dimension-landing-required', room.id, 'dimensionLandings', t('mapRules.dimensionLandingRequired', {room: room.name}, language));
        // 区块种子沿锁定房间的具名区块校验；支持与执行条件由唯一生成计划检查。
        const seeds = room.tile?.areaSeeds,
            areas = template?.areas?.length;
        if (seeds && seeds.length !== areas)
            report(
                'room-area-seed-count',
                room.id,
                'tile.areaSeeds',
                t('mapProject.room_tile_area_seed_count', {room: room.name, count: seeds.length, areas: areas ?? 0}, language)
            );
    }
    const extraction = project.extraction,
        returnToEntry = extraction?.kind === 'elevator';
    // 没设撤离只由工程校验报一次（`exit_missing`），编译把那一条带进诊断。
    const exit = extractionExit(project);
    if (exit) extractionExitIssues(project, exit, language, report);
    // 降落位置只核验降落房间还在、在主维度里、能按身份定位；点是否悬空、在井内由作者决定，不吸附也不投影。
    if (project.entryLanding) {
        const landingRoom = project.rooms.find(row => row.id === project.entryLanding!.roomId);
        if (!landingRoom || !landingZoneAllowed(project, landingRoom.zoneId))
            report('entry-landing-room', null, 'entryLanding.roomId', t('mapRules.entryLandingRoom', {}, language));
        else if (!extractionRoomLocatable(placementRoomFacts(project), landingRoom.id))
            report(
                'entry-landing-unlocatable',
                landingRoom.id,
                'entryLanding.roomId',
                t('mapRules.entryLandingUnlocatable', {room: landingRoom.name}, language)
            );
    }
    // 撤离只在起始电梯、作者选的那间原版出口房或作者放的撤离点。撤离所在的原版出口房不提醒；
    // 别处的原版出口房只提醒作者那里不是撤离，不拦导出（所有者裁定）。
    for (const room of project.rooms) {
        if (extraction && room.id !== entry?.id && exit?.roomId !== room.id && isExtractionHost(project, room))
            report('extraction-extra-host', room.id, 'sourcePrefab', t('mapRules.extractionExtraHost', {room: room.name}, language), 'warning');
    }
    // 区域树就是生成关系：父子边界即 BuildFromLocalIndex，边界门带开启条件。
    const order = zoneOrder(project),
        parents = zoneParents(project),
        usedDoors = new Set<string>();
    for (const parent of parents.values()) if (parent.door) usedDoors.add(parent.door.id);
    for (const zone of usedZones.filter(z => !order.includes(z.id)))
        report('zone-disconnected', zone.id, 'zones', t('mapRules.zoneDisconnected', {}, language));
    // A zone whose first room has no door attached still builds; players only get in by teleport, which is the author's choice.
    for (const zone of usedZones)
        if (zone.parentZoneId && order.includes(zone.id) && !zoneEntryRoom(project, zone.id)?.connection)
            report('zone-unreachable', zone.id, 'zones', t('mapRules.zoneUnreachable', {zone: zoneTitle(project, zone.id)}, language), 'warning');
    for (const d of project.doors) {
        const zoneId = zoneForDoor(project, d.id),
            key = project.pickups.find(row => row.id === d.keyId);
        if (d.keyRequired && zoneId && key) {
            const behind = zonesBehindDoor(project, zoneId);
            if (key.candidateZoneIds.some(id => behind.has(id)))
                report('key-behind-door', key.id, 'candidateZoneIds', t('map.keyBehindDoor', {door: d.name}, language), 'warning');
            for (const room of project.rooms)
                for (const item of room.fixedItems ?? [])
                    if (item.kind === 'door-key' && item.doorId === d.id && behind.has(room.zoneId))
                        report('key-behind-door', item.id, 'roomId', t('map.keyBehindDoor', {door: d.name}, language), 'warning');
        }
        if (!d.locks && d.sealed && (d.keyRequired || d.power))
            report('door-sealed-key', d.id, 'keyRequired', t('mapRules.doorSealedKey', {door: d.name}, language));
        if (!usedDoors.has(d.id)) report('door-unattached', d.id, 'doors', t('mapRules.doorUnattached', {door: d.name}, language), 'warning');
        // 原版进门谜题一次只有一种；要两个条件都满足走「开启条件」的多重门锁（door.locks，编译为 door-locks.forge）。
        // 门自带的发电机不能与别的条件并用（需另放独立发电机），这种旧写法无法自动展开，只提示并指路。
        if (d.keyRequired && d.power) report('door-combination', d.id, 'power', t('mapRules.doorCombination', {door: d.name}, language), 'warning');
    }
    // 原版样本的开启条件不能证明其他搭配无法加载，只提示玩家可能无法开门。
    for (const zone of usedZones) {
        if (zone.nativeFields?.SecurityGateToEnter !== 1) continue;
        const door = parents.get(zone.id)?.door;
        if (!door?.sealed && !door?.keyRequired && !door?.power && !((nativeNumber(zone.nativeFields.ChainedPuzzleToEnter) ?? 0) > 0))
            report(
                'door-apex-condition',
                zone.id,
                'nativeFields.SecurityGateToEnter',
                t('mapRules.doorApexCondition', {zone: zoneTitle(project, zone.id)}, language),
                'warning'
            );
    }
    // 隔离门控制器的组合只认原版有的：同区两台、一项不开、同层两扇门都拒绝（原版没有，游戏里的行为未证实；没有崩溃证据，都只提醒）。
    // 钥匙：每开一项消耗一把；原版钥匙数等于或少于选项数（R7D1、R8B2 少一把，玩家二选一），从不多于。
    const topology = projectBulkheadTopology(project),
        layerName = (key: ObjectiveLayer) =>
            t(key === 0 ? 'mapNativeChecks.main' : key === 1 ? 'mapNativeChecks.secondary' : 'mapNativeChecks.overload', {}, language);
    for (const issue of bulkheadTopologyIssues(topology)) {
        const zone = zoneTitle(project, issue.zone);
        if (issue.kind === 'controller-zone-duplicate')
            report(
                'bulkhead-controller-duplicate',
                issue.zone,
                'BulkheadDoorControllerPlacements',
                t('mapRules.bulkheadControllerDuplicate', {zone}, language),
                'warning'
            );
        else if (issue.kind === 'controller-options-empty')
            report(
                'bulkhead-controller-empty',
                issue.zone,
                'BulkheadDoorControllerPlacements',
                t('mapRules.bulkheadControllerEmpty', {zone}, language),
                'warning'
            );
        else if (issue.kind === 'controller-key-duplicate')
            report(
                'bulkhead-controller-layer-duplicate',
                issue.zone,
                'ZonesWithBulkheadEntrance',
                t('mapRules.bulkheadControllerLayerDuplicate', {zone, layer: layerName(issue.key)}, language),
                'warning'
            );
        else report('bulkhead-controller-zone', null, 'BulkheadDoorControllerPlacements', t('mapRules.bulkheadControllerZone', {}, language), 'warning');
    }
    if (data)
        for (const zone of bulkheadKeyDistributionZones(project, data))
            report(
                'bulkhead-key-random',
                zone.id,
                'nativeFields',
                t('mapProject.bulkhead-key-random', {zone: zoneTitle(project, zone.id)}, language),
                'warning'
            );
    const options = topology.controllers.reduce((sum, controller) => sum + controller.options.length, 0),
        keys = bulkheadKeyTotal(project);
    const firstController = topology.controllers.find(controller => controller.options.length)?.zone ?? null;
    if (options > 0 && keys === 0)
        report('bulkhead-key-required', firstController, 'BulkheadKeyPlacements', t('mapRules.bulkheadKeyRequired', {count: options}, language), 'warning');
    else if (keys > options)
        report('bulkhead-key-excess', firstController, 'BulkheadKeyPlacements', t('mapRules.bulkheadKeyExcess', {keys, count: options}, language), 'warning');
    // Export consumes committed placements and exact connector identities. It must
    // never silently place an incomplete draft or reconnect it through another door.
    for (const issue of roomConnectionIssues(project, {complete: true}))
        report(
            issue.code,
            issue.roomIds[0] ?? null,
            'rooms.connection',
            issue.message + ' (' + issue.roomIds.map(id => byRoom.get(id)?.name ?? id).join('、') + ')'
        );
    for (const issue of roomGenerationIssues(project, templates, language)) report(issue.code, issue.roomId, 'rooms', issue.message);
    for (const issue of roomGenerationWarnings(project, templates, language)) report(issue.code, issue.roomId, 'rooms', issue.message, 'warning');
    const footprintOf = roomFootprints(templates, project.roomLibrary);
    for (const issue of layoutIssues(project, roomProfiles(templates), footprintOf)) {
        const names = issue.roomIds.map(id => byRoom.get(id)?.name ?? id).join('、');
        const gap = issue.gap ? {dx: Math.abs(issue.gap.dx), dz: Math.abs(issue.gap.dz), turn: issue.gap.turn} : null;
        // A room may have no door, or none attached: players cannot walk into it, which is the author's choice, so it only gets a note.
        if (issue.code === 'room-detached' && !byRoom.get(issue.roomIds[0]!)?.connection) {
            report('room-standalone', issue.roomIds[0]!, 'rooms', t('mapRules.roomStandalone', {rooms: names}, language), 'warning');
            continue;
        }
        report(
            issue.code,
            issue.roomIds[0],
            'rooms',
            issue.reason && !gap
                ? t(
                      issue.code === 'doorway-mark' ? 'mapRules.roomDoorwayMark' : 'mapRules.roomUnjoinable',
                      {rooms: names, reason: t(layoutReasonKey(issue.reason), {}, language)},
                      language
                  )
                : t('mapRules.' + (gap ? (gap.turn ? 'roomDetachedTurn' : 'roomDetachedGap') : layoutIssueKeys[issue.code]), {rooms: names, ...gap}, language)
        );
    }
    // 占地重叠只提醒，不拦（所有者 2026-10-30）：平面图上同一对房间画红框。
    return {
        errors: issues.filter(issue => issue.severity === 'error').map(issue => issue.message),
        warnings: issues.filter(issue => issue.severity === 'warning').map(issue => issue.message),
        issues,
        byRoom,
        entry,
        recipeStart,
        usedZones: project.zones,
        returnToEntry,
        order,
        parents
    };
}

/** 目标链按生成后的区域编号导出；每一层固定不投放神器。 */
function applyObjectiveLayerData(project: NativeMapProject, view: NativeEditingDocument): NativeEditingDocument {
    for (const layer of [0, 1, 2] as const) {
        const target = nativeObject(view.level[objectiveLayerKeys[layer]]);
        if (target) target.ArtifactData = {ArtifactAmountMulti: 0, ArtifactLayerDistributionDataID: 0, ArtifactZoneDistributions: []};
    }
    applyObjectiveChain(project, view);
    // 未显式归属布局的目标，用实际引用它的任务层补齐临时视图上下文；写回时区域编号才能还原为作者引用。
    for (const binding of Object.values(view.bindings.blocks)) {
        if (binding.type !== 'WardenObjective' || binding.layoutId) continue;
        const contexts = objectiveLayerKeys.flatMap((key, layer) => {
            if ((layer === 1 && view.level.SecondaryLayerEnabled !== true) || (layer === 2 && view.level.ThirdLayerEnabled !== true)) return [];
            const target = nativeObject(view.level[key]),
                references = [nativeObject(target?.ObjectiveData), ...nativeObjects(target?.ChainedObjectiveData)];
            if (!references.some(reference => reference?.DataBlockId === binding.id)) return [];
            return Object.keys(view.bindings.layouts).filter(id => {
                const layout = view.bindings.layouts[id];
                return layout.id === view.level[objectiveLayoutKeys[layer]] && layout.layer === layer && layout.dimension === 0;
            });
        });
        if (contexts.length === 1) binding.layoutId = contexts[0];
    }
    return view;
}
/** Bulkhead 钥匙（146）只由原版 `BulkheadKeyPlacements` 生成，作者的定点 146 只负责把生成出来的那一把挪到作者点。
 *  随机分布放出来的 146 能不能开门没有原生证据，也没有崩溃证据，所以只提醒（合同 §1.1），不拦导出。 */
function bulkheadKeyDistributionZones(project: MapProject, data: NativeGameData): MapZone[] {
    return project.zones.filter(zone =>
        supplyDistributionTypes.some(type => {
            const raw = zone.nativeFields?.[type + 'InZone'];
            const owner =
                isRecord(raw) && raw.$ref === 'block' && typeof raw.id === 'string'
                    ? project.native?.blocks.find(block => block.id === raw.id && block.type === type)?.fields
                    : undefined;
            const fields = owner ?? (typeof raw === 'number' && raw > 0 ? nativeDataBlock(data, type, raw) : undefined);
            return hasBulkheadKeyDistributionRow(fields);
        })
    );
}

/** 锁死门上的提示写在门后区域的 `ProgressionPuzzleToEnter.CustomText`。终端要等作者的原生字段落进布局
 *  （`applyAuthoredNativeFields`）以后才在，所以“写明解锁终端的区域”在那之后才算得出来；没有终端能解锁时直接报错。 */
function writeDoorLockTexts(project: NativeMapProject, game: NativeEditingDocument, data: NativeGameData, language: string): void {
    const fallback = defaultLockTextId(data);
    const openers = openersByDoor(Object.entries(game.blocks).flatMap(([type, rows]) => rows.map(block => ({type, block}))));
    for (const zone of project.zones) {
        const door = project.doors.find(row => row.id === zone.entryDoorId),
            binding = game.bindings.zones[zone.id];
        if (!door?.sealed || !binding) continue;
        const layoutBinding = game.bindings.layouts[binding.layoutId];
        const layout = game.blocks.LevelLayout?.find(block => block.persistentID === layoutBinding?.id),
            zones = nativeObjects(layout?.Zones);
        const puzzle = nativeObject(zones.find(row => nativeNumber(row.LocalIndex) === binding.index)?.ProgressionPuzzleToEnter);
        if (!layoutBinding || !puzzle || nativeNumber(puzzle.PuzzleType) !== 3) continue;
        const lock = door.lockText;
        if (lock?.kind === 'custom') {
            puzzle.CustomText = lowerTextResource(lock.text);
            continue;
        }
        if (lock?.kind !== 'terminal') {
            puzzle.CustomText = fallback;
            continue;
        }
        const terminalZones = unlockTerminalZones(openers.get(doorKey(layoutBinding.layer, layoutBinding.dimension, binding.index)) ?? []);
        if (!terminalZones.length) throw Error(t('mapRules.doorLockTextNoTerminal', {door: door.name}, language));
        puzzle.CustomText = unlockZoneLockText(
            terminalZones.map(index => {
                const row = zones.find(item => nativeNumber(item.LocalIndex) === index);
                return row ? nativeZoneName(layout, row) : zoneAliasText(undefined);
            })
        );
    }
}

export async function compileNativeRules(
    authored: MapProject,
    data: NativeGameData,
    catalog: NativeGameCatalog | null,
    templates: NativeRoomTemplate[],
    language = 'zh',
    purpose: 'check' | 'resource-read' = 'check',
    populationContext?: NativePopulationCompileContext
): Promise<NativeEditingDocument> {
    // 编译用补好电梯井的工程；接不上时由 inspectNativeDesign 报 entry-shaft-unfit。编辑视图仍登记在作者工程上。
    const project = (await withEntryShaft(authored, templates)) ?? authored;
    await loadNativeSchema();
    validateNativeAuthoring(project);
    const moduleLayouts = project.native.layouts;
    const mainLayout = moduleLayouts.find(layout => layout.layer === 0 && !layout.dimensionId);
    if (!mainLayout) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !mainLayout`});
    const {
        issues: designIssues,
        byRoom,
        entry,
        recipeStart,
        usedZones,
        returnToEntry,
        order,
        parents
    } = inspectNativeDesign(project, templates, language, data);
    const diagnostics: NativeRuleDiagnostic[] = [
        ...designIssues,
        ...mapObjectiveIssues(project, language, new Set((data.Item?.Blocks ?? []).map(row => row.persistentID))).map(objective => ({...objective, objective}))
    ];
    const warn = (code: string, message: string, objectId: string | null = null, informational = false) =>
        diagnostics.push({code, message, objectId, severity: 'warning', informational});
    for (const room of project.rooms)
        for (const enemy of room.enemySpawns)
            if (requiresSquidArena(placedEnemyBlock(project, enemy, data)))
                warn('squid-arena-required', t('mapInspector.squidArenaRequired', {}, language), enemy.id);
    const errors = diagnostics.filter(issue => issue.severity === 'error');
    if (errors.length) throw new NativeRuleValidationError(errors);
    if (!entry) throw Error(t('authoringMessages.mapNativeRules.map_is_missing_a_compilable_62d234'));
    // 这里只拦工程本身的字段问题，把它们原样抛出来，作者才知道改哪一行。
    const validation = validateProject(project, purpose);
    const invalid = [
        ...validation.errors,
        ...validation.warnings.filter(
            value =>
                mapPlacementExportBlockingWarningCodes.has(value.code) ||
                mapReferenceExportBlockingWarningCodes.has(value.code) ||
                String(value.code).startsWith('environment.')
        )
    ];
    if (invalid.length) throw Error(invalid.map(value => formatIssue(value, language)).join('\n'));
    for (const value of validation.warnings) if (value.code === 'exit_missing') warn(value.code, formatIssue(value, language));
    if (!catalog) throw Error(t('authoringMessages.mapNativeRules.missing_native_game_catalog_ec9c15'));
    const populationPlan = populationContext ?? {
        plan: await createNativePopulationPlan({expeditions: [{id: 'standalone', project}]}, data, language),
        levelId: 'standalone'
    };
    assertNativePopulationPlanOwners(populationPlan, project, language);
    const squidBudgets = new Set(
        populationPlan.plan.groups
            .filter(
                group =>
                    group.levelId === populationPlan.levelId &&
                    requiresSquidArena(
                        placedEnemyBlock(project, {typeId: group.enemyOwnerId ? {$ref: 'block', id: group.enemyOwnerId} : String(group.enemyId)}, data)
                    )
            )
            .map(group => group.budgetId)
    );
    for (const budgetId of squidBudgets) warn('squid-arena-required', t('mapInspector.squidArenaRequired', {}, language), budgetId);
    const preset = catalog.presets.find(entry => entry.id === nativeCompilerBasePreset.id);
    if (!preset) throw Error(authoringText('authoringMessages.mapNativeRules.the_vanilla_r_base_level_8917d3', {}, language));
    // A generated block belongs to a semantic object, never to its compilation position.
    // Reject collisions instead of changing another object's ID when a budget is inserted.
    const used = new Set<string>();
    const game: NativeEditingDocument = {...nativeExpedition(data, preset), bindings: nativeStructuralBindings(project, data, {moduleOrder: order, used})};
    registerNativePopulationContext(game, populationPlan, data);
    const add = (type: string, value: NativeBlock | undefined, name: string, owner: string): NativeDataBlock => {
        if (!value) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !value`});
        const id =
            (type === 'LevelLayout' ? game.bindings.layouts[owner]?.id : game.bindings.blocks[`generated:${type}:${owner}`]?.id) ??
            nativeBlockIdentity(type, owner, data, used);
        const b: NativeDataBlock = {...clone(value), name, internalEnabled: true, persistentID: id};
        (game.blocks[type] ??= []).push(b);
        if (type !== 'LevelLayout') game.bindings.blocks[`generated:${type}:${owner}`] = {...game.bindings.blocks[`generated:${type}:${owner}`], type, id};
        return b;
    };
    const complexResources = data.ComplexResourceSet?.Blocks;
    if (!complexResources) throw Error(t('authoringMessages.mapNativeRules.missing_complexresourceset_data_f3fd64'));
    const entryPrefab = entry.sourcePrefab,
        entryLookupPrefab = recipeStart ? blankRoomStartSource : entryPrefab;
    if (!entryPrefab) throw Error(t('authoringMessages.mapNativeRules.entry_room_is_missing_its_cc0f0a'));
    const entryResources = complexResources.find(resource =>
        nativeObjects(resource.ElevatorShafts_1x1).some(candidate => nativeString(candidate.Prefab) === entryLookupPrefab)
    );
    if (!entryResources) throw Error(authoringText('authoringMessages.mapNativeRules.the_entrance_has_no_vanilla_0a008b', {}, language));
    const resourceBase = effectiveComplexResourceSet(project, data, entryLookupPrefab!, fields => encodeNativeFields(fields, game.bindings));
    if (!resourceBase) throw Error(t('authoringMessages.mapNativeRules.invalid_expedition_base_resource_set_81c102'));
    const resources = add('ComplexResourceSet', resourceBase, project.name + ' resources', 'main');
    const plugCaps = nativeObjects(resources.PlugCaps);
    if (!plugCaps.length) throw Error(t('authoringMessages.mapNativeRules.missing_native_plugcaps_for_boundary_ff565c'));
    const entryShaft = nativeObjects(entryResources.ElevatorShafts_1x1).find(candidate => nativeString(candidate.Prefab) === entryLookupPrefab);
    if (!entryShaft) throw Error(authoringText('authoringMessages.mapNativeRules.the_entrance_has_no_matching_65f13a', {}, language));
    resources.ElevatorShafts_1x1 = [clone(entryShaft)];
    if (recipeStart) {
        const locator = compiledBlankRoomLocator(entry, game.bindings);
        if (!locator || locator.dimension !== 0 || locator.layer !== 0 || locator.localIndex !== 0)
            throw Error('Start room has no compiled main dimension/main layer/zone 0 host');
        bindBlankRoomFunctionHost(game.bindings, 'start', locator);
    }
    const resourceFor = (path: string | undefined): NativeBlock | undefined =>
        path === undefined
            ? undefined
            : complexResources
                  .flatMap(resource => Object.values(resource).flatMap(value => nativeObjects(value)))
                  .find(candidate => nativeString(candidate.Prefab) === (isBlankRoomResourceKey(path) ? blankRoomSource : path));
    // 目录里的插头列表按小写保存；确认选择来自真实资源集。房间树导出时使用资源集的完整拼写。
    const plugResourceFor = (path: string): NativeBlock | undefined =>
        complexResources
            .flatMap(resource => Object.values(resource).flatMap(value => nativeObjects(value)))
            .find(candidate => nativeString(candidate.Prefab)?.toLowerCase() === path.toLowerCase());
    const modules = project.rooms.filter(room => room.id !== entry.id);
    const zoneModules = (zoneId: string) => generationRooms(project, zoneId, modules);
    const objectiveGeomorphs = nativeObjects(resources.CustomGeomorphs_Objective_1x1);
    resources.CustomGeomorphs_Objective_1x1 = objectiveGeomorphs;
    resources.CustomGeomorphs_Exit_1x1 = nativeObjects(resources.CustomGeomorphs_Exit_1x1);
    if (recipeStart) {
        const shell = resourceFor(entryPrefab);
        if (!shell) throw Error(entry.name + authoringText('authoringMessages.mapNativeRules.the_vanilla_resource_list_has_393b71', {}, language));
        if (!objectiveGeomorphs.some(candidate => nativeString(candidate.Prefab) === blankRoomSource)) objectiveGeomorphs.push(clone(shell));
    }
    for (const room of modules) {
        const prefab = room.sourcePrefab,
            res = resourceFor(prefab);
        if (!prefab || !res) throw Error(room.name + authoringText('authoringMessages.mapNativeRules.the_vanilla_resource_list_has_393b71', {}, language));
        // The recipe key is registered by GetCustomGeomorph, never offered to the game asset loader as an asset file.
        const loadedPrefab = isBlankRoomResourceKey(prefab) ? blankRoomSource : prefab;
        if (!objectiveGeomorphs.some(candidate => nativeString(candidate.Prefab) === loadedPrefab)) objectiveGeomorphs.push(clone(res));
    }
    const complexes = [...new Set(project.rooms.map(room => room.sourcePrefab).flatMap(prefab => prefab?.match(/Complex\/([^/]+)\//)?.[1] ?? []))];
    if (complexes.some(complex => !['Mining', 'Service', 'Tech', 'Dimensions'].includes(complex)))
        throw Error(authoringText('authoringMessages.mapNativeRules.the_layout_uses_an_unsupported_821dd7', {}, language));
    // 首房间与原生区域方向保留；区域内部的房间、连接和相对朝向由 ForgeMap 房间树负责。
    const profileOf = roomProfiles(templates);
    const roomPrefab = (room: (typeof project.rooms)[number]): string => {
        if (!room.sourcePrefab) throw Error(t('authoringMessages.englisherrors.roomGameContent'), {cause: `unmet: room ${room.id} has no sourcePrefab`});
        return room.sourcePrefab;
    };
    // All and Transition custom rooms have no concrete expansion family. Follow their actual
    // entry connection, including bulkhead roots, without depending on layout storage order.
    const unresolvedSubComplex = (zoneId: string, roomId: string | undefined) =>
        Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: {code: 'zone-subcomplex-unresolved', zoneId, roomId, fieldPath: 'SubComplex'}});
    const shaftSubComplex = (): number => {
        const family = nativeNumber(entryShaft.SubComplex);
        if (family === undefined || family === 5 || family === 8) throw unresolvedSubComplex(entry.zoneId, entry.id);
        return family;
    };
    const zoneSubComplex = (zoneId: string, seen = new Set<string>()): number => {
        const root = zoneModules(zoneId)[0];
        if (seen.has(zoneId)) throw unresolvedSubComplex(zoneId, root?.id);
        seen.add(zoneId);
        if (!root) {
            if (zoneId === entry.zoneId) return shaftSubComplex();
            throw unresolvedSubComplex(zoneId, undefined);
        }
        const family = nativeNumber(resourceFor(root.sourcePrefab)?.SubComplex);
        if (family === undefined) throw unresolvedSubComplex(zoneId, root.id);
        if (family !== 5 && family !== 8) return family;
        // A single dimension root with no expansions never selects an expansion pool. Preserve its native All/Transition
        // identity; a procedural root must explicitly freeze zero expansions before it can use this rule.
        const layoutId = project.zones.find(row => row.id === zoneId)?.layoutId,
            dimensionId = project.native?.layouts.find(row => row.id === layoutId)?.dimensionId;
        const mode = dimensionId ? project.generation?.dimensions?.[dimensionId]?.mode : undefined;
        if (
            dimensionId &&
            !root.connection &&
            zoneModules(zoneId).length === 1 &&
            (mode === 'static' || (mode === 'native' && project.generation?.zones?.[zoneId]?.expansionCount === 0))
        )
            return family;
        // A pinned assembly from the game's own slot names its SubComplex; otherwise the slot does when every candidate the game may pick agrees
        // (an author may pin another slot's plug, which says nothing about this zone's floor style).
        const native = connectionPlugPool(project, root, profileOf, true) ?? [],
            pin = root.connection?.plugPrefab?.toLowerCase(),
            plugs = pin && native.includes(pin) ? [pin] : native;
        const families = new Set(plugs.map(prefab => nativeNumber(plugResourceFor(prefab)?.SubComplex)));
        const plug = families.size === 1 ? [...families][0] : undefined;
        if (plug !== undefined && plug !== 5 && plug !== 8) return plug;
        const from = byRoom.get(root.connection?.fromRoomId ?? '');
        if (from?.id === entry.id) return shaftSubComplex();
        if (!from) {
            // A dimension root has no neighbour to read the family from: take the sub-complex the original layouts give this very room, when they all agree.
            const vanilla = new Set(
                nativeObjects(data.LevelLayout?.Blocks)
                    .flatMap(layout => nativeObjects(layout.Zones))
                    .filter(zone => nativeString(zone.CustomGeomorph)?.toLowerCase() === root.sourcePrefab?.toLowerCase())
                    .map(zone => nativeNumber(zone.SubComplex))
                    .filter(value => value !== undefined && value !== 5 && value !== 8)
            );
            if (vanilla.size === 1) return [...vanilla][0]!;
            throw unresolvedSubComplex(zoneId, root.id);
        }
        return zoneSubComplex(from.zoneId, seen);
    };
    const compiledZones = new Map<string, NativeBlock>();
    for (const layoutOwner of moduleLayouts) {
        const layoutOrder = order.filter(id => project.zones.find(zone => zone.id === id)?.layoutId === layoutOwner.id);
        const layout = add('LevelLayout', nativeDataBlock(data, 'LevelLayout', nativeBaseLayoutId), project.name, layoutOwner.id),
            index = new Map(layoutOrder.map((id, i) => [id, i]));
        for (const room of layoutOrder.flatMap(zoneModules)) {
            const edge = room.connection;
            if (!edge) continue;
            const side = connectionSide(project, room, profileOf);
            // Bulkhead 门由生成器从 `*BulkheadGates` 建造、位置不可指定：这条边不选也不写任何插头装配。
            if (edge.kind === 'bulkhead') continue;
            // 没钉死的连接由游戏在候选里选（候选是否为空由连接复核负责）；钉死的必须是资源集里真有的装配。
            if (!side || (edge.plugPrefab && !plugResourceFor(edge.plugPrefab)))
                throw Error(room.name + t('authoringMessages.mapNativeRules.connection_is_missing_a_confirmed_315a53'));
            // 无门 / 弱门写的是两个插头族各自的装配：写错族就不是这条边声明的门型。
            if (edge.plugPrefab && ((edge.kind === 'none' && !isNoGatePlug(edge.plugPrefab)) || (edge.kind === 'weak' && !isWithGatePlug(edge.plugPrefab))))
                throw Error(t('mapProject.connection-plug-kind-mismatch', {room: room.name, kind: edge.kind, plug: edge.plugPrefab}, language));
        }
        const layoutSource = nativeDataBlock(data, 'LevelLayout', nativeBaseLayoutId);
        const zoneSource = nativeObjects(layoutSource?.Zones);
        if (!zoneSource.length) throw Error(t('authoringMessages.mapNativeRules.native_base_layout_has_no_5347e1'));
        const layoutZones: NativeBlock[] = [];
        layout.ZoneAliasStart = moduleZoneAliasStart;
        layout.Zones = layoutZones;
        const requireZoneIndex = (zoneId: string): number => {
            const value = index.get(zoneId);
            if (value === undefined) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: value === undefined`});
            return value;
        };
        for (const id of layoutOrder) {
            const zone = usedZones.find(candidate => candidate.id === id),
                rooms = zoneModules(id);
            if (!zone) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !zone`});
            const sourceZone = zoneSource.find(candidate => candidate.CustomGeomorph === rooms[0]?.sourcePrefab) ?? zoneSource[0];
            if (!sourceZone) throw Error(t('authoringMessages.mapNativeRules.native_base_layout_has_no_515780'));
            const z = clone(sourceZone);
            for (const key of Object.keys(z)) if (key.startsWith('Events')) z[key] = [];
            const localIndex = requireZoneIndex(id);
            const parent = parents.get(id),
                parentIndex = parent ? requireZoneIndex(parent.zone) : 0;
            z.LocalIndex = localIndex;
            z.BuildFromLocalIndex = parentIndex;
            z.AliasOverride = -1;
            // 没指定房间的区域保持原版随机选材，不给作者补一个指定房间。
            z.CustomGeomorph = '';
            if (rooms.length) {
                const firstPrefab = roomPrefab(rooms[0]),
                    roomResource = resourceFor(firstPrefab);
                if (!roomResource)
                    throw Error(rooms[0].name + authoringText('authoringMessages.mapNativeRules.the_vanilla_resource_list_has_393b71', {}, language));
                const family = zoneSubComplex(id);
                z.SubComplex = family;
                z.CustomGeomorph = firstPrefab;
            }
            // A zone is exactly the rooms the author placed: the generation plan places every authored room before checking
            // native coverage, and the first room already satisfies a 1–1 coverage, so no random geomorphs are added.
            // The elevator already exists before the first zone job runs. With no authored body
            // rooms, this zone owns only that elevator; growing a random room steals its authored
            // outgoing doorway. ForgeMap finishes this zero-coverage bootstrap before ExpandZone.
            const elevatorOnly = id === entry.zoneId && rooms.length === 0;
            z.CoverageMinMax = elevatorOnly ? {x: 0, y: 0} : {x: 1, y: 1};
            z.IgnoreRandomGeomorphRotation = false;
            // 生长方向不用随机项：起点方向是前驱到第一间房的那一侧，后续方向是第二间房长出去的那一侧。
            if (rooms.length) {
                const growth = zoneGrowth(project, id, profileOf);
                if (!growth) throw Error(t('authoringMessages.mapNativeRules.zone_rooms_are_not_attached_01286d', {value1: zoneTitle(project, zone.id)}));
                z.StartExpansion = startExpansion[growth.start];
                z.ZoneExpansion = zoneExpansion[growth.expansion];
                if (parents.get(id)) z.StartPosition = startPosition(growth);
            }
            let progressionPuzzle: NativeBlock = {PuzzleType: 0, CustomText: 0, PlacementCount: 1, ZonePlacementData: []};
            z.ProgressionPuzzleToEnter = progressionPuzzle;
            z.ChainedPuzzleToEnter = 0;
            z.TerminalPlacements = [];
            // 原版布尔字段未设置时允许终端；禁止只来自作者的显式设置，不继承地形模板的禁用状态。
            z.ForbidTerminalsInZone = false;
            // 门结构与检查点门由作者决定，不从模板区域继承（R7_Tutorial 模板里就有 IsCheckpointDoor=true 的区域）。
            z.SecurityGateToEnter = 0;
            z.IsCheckpointDoor = false;
            z.StaticSpawnDataContainers = [];
            z.EnemySpawningInZone = zoneEnemyPopulationRows(zone);
            z.PowerGeneratorPlacements = [];
            z.ActiveEnemyWave = {HasActiveEnemyWave: false, EnemyGroupInfrontOfDoor: 0, EnemyGroupInArea: 0, EnemyGroupsInArea: 0};
            // Native templates supply terrain only. Allocation from the source level
            // must not silently add supplies, enemies or interactive props.
            for (const key of [
                'HSUClustersInZone',
                'CorpseClustersInZone',
                'ResourceContainerClustersInZone',
                'GeneratorClustersInZone',
                'CorpsesInZone',
                'GroundSpawnersInZone',
                'HSUsInZone',
                'DeconUnitsInZone',
                'ConsumableDistributionInZone',
                'BigPickupDistributionInZone',
                'HealthMulti',
                'WeaponAmmoMulti',
                'ToolAmmoMulti',
                'DisinfectionMulti'
            ])
                z[key] = 0;
            for (const key of ['AllowSmallPickupsAllocation', 'AllowResourceContainerAllocation', 'ForceBigPickupsAllocation', 'EnemyRespawning'])
                z[key] = false;
            for (const key of ['DisinfectionStationPlacements', 'SpecificPickupSpawningDatas', 'SpecificTerminalSpawnDatas']) if (key in z) z[key] = [];
            // 传送箱是原版 Dumbwaiter：区域里的传送箱就是这个区域的放置行，模板区域的放置一律不继承。
            z.DumbwaiterPlacements = zoneDumbwaiterPlacements(project, id);
            const door = parents.get(id)?.door;
            if (door?.sealed) progressionPuzzle.PuzzleType = 3;
            else if (door?.keyRequired) {
                const key = project.pickups.find(p => p.id === door.keyId);
                if (!key || key.kind !== 'key')
                    throw Error(authoringText('authoringMessages.mapNativeRules.a_keycard_is_missing_be1711', {value1: door.name}, language));
                if (project.doors.filter(d => d.keyId === key.id).length > 1)
                    throw Error(authoringText('authoringMessages.mapNativeRules.a_generated_vanilla_keycard_cannot_3202e7', {value1: key.name}, language));
                if (
                    !key.candidateZoneIds.length ||
                    key.candidateZoneIds.some(zoneId => !index.has(zoneId) || project.zones.find(zone => zone.id === zoneId)?.layoutId !== layoutOwner.id)
                )
                    throw Error(authoringText('authoringMessages.mapNativeRules.choose_valid_candidate_zones_in_4cabc9', {value1: key.name}, language));
                progressionPuzzle = {
                    PuzzleType: 1,
                    CustomText: 0,
                    PlacementCount: 1,
                    ZonePlacementData: key.candidateZoneIds.map(zoneId => ({LocalIndex: requireZoneIndex(zoneId), Weights: {Start: 1, Middle: 1, End: 1}}))
                };
                z.ProgressionPuzzleToEnter = progressionPuzzle;
            }
            if (door?.power) {
                const {cellCount, candidateZoneIds} = door.power;
                if (
                    cellCount &&
                    (!candidateZoneIds.length ||
                        candidateZoneIds.some(zoneId => !index.has(zoneId) || project.zones.find(zone => zone.id === zoneId)?.layoutId !== layoutOwner.id))
                )
                    throw Error(t('authoringMessages.englisherrors.doorBatteryZone'));
                progressionPuzzle = {
                    PuzzleType: 2,
                    CustomText: 0,
                    PlacementCount: cellCount,
                    ZonePlacementData: cellCount
                        ? candidateZoneIds.map(zoneId => ({LocalIndex: requireZoneIndex(zoneId), Weights: {Start: 1, Middle: 1, End: 1}}))
                        : []
                };
                z.ProgressionPuzzleToEnter = progressionPuzzle;
            }
            // 区域灯光就是原版 LightSettings 块：选了原版块直接引用；「以此为起点调整」过的落成自己的块，
            // 来源块的其余字段照抄，类别设置换成作者调整后的全部条目。
            if (!zone.light && zone.nativeFields.LightSettings !== undefined) {
                const id = nativeNumber(zone.nativeFields.LightSettings),
                    preset = id === undefined ? undefined : nativeDataBlock(data, 'LightSettings', id);
                if (!preset || preset.internalEnabled === false) throw Error(t('authoringMessages.mapNativeRules.missing_vanilla_lighting_preset_3f1bff'));
                z.LightSettings = id!;
            }
            if (zone.light) {
                const lightBase = nativeDataBlock(data, 'LightSettings', zone.light.base);
                if (!lightBase || lightBase.internalEnabled === false)
                    throw Error(t('authoringMessages.mapNativeRules.missing_vanilla_lighting_preset_3f1bff'));
                const lightBlock = add('LightSettings', lightBase, `${zoneTitle(project, zone.id)} lights`, zone.id);
                lightBlock.LightCategorySettings = structuredClone(zone.light.rows);
                z.LightSettings = lightBlock.persistentID;
            }
            z.authorId = id;
            layoutZones.push(z);
            compiledZones.set(id, z);
        }
    }
    for (const p of project.pickups)
        if (p.kind !== 'key' || !project.doors.some(d => d.keyId === p.id))
            throw Error(authoringText('authoringMessages.mapNativeRules.an_unattached_pickup_cannot_be_4c0ccb', {value1: p.name}, language));
    const populationBase = resolveNativeEnemyPopulation(project.native, data, game.bindings).block;
    if (!populationBase || !Array.isArray(populationBase.RoleDatas) || !populationBase.RoleDatas.every(isNativeBlock))
        throw Error(t('authoringMessages.mapNativeRules.invalid_expedition_base_enemy_population_0088c4'));
    const population = add('EnemyPopulation', populationBase, project.name + ' enemies', 'main');
    const populationRoles = nativeObjects(population.RoleDatas);
    population.RoleDatas = populationRoles;
    for (const z of usedZones)
        for (const budget of z.enemies) {
            // 预算行的 `count` 就是随机生成数量：定点敌人是另一份独立统计，不从它扣减（MAP-RANDOM-CORE-0921）。
            if (!budget.count) continue;
            const planned = populationPlan.plan.budget(populationPlan.levelId, budget.id);
            // 一种敌群一个 EnemyGroup，区里每组一行 Force_One：游戏逐行各放一组，按 area 空余分散（见 nativeBudgetGroups）。
            for (const definition of await nativeBudgetGroups(project, z, budget, data, populationPlan.levelId, language)) {
                const difficulty = allocatedNativeDifficulty(populationPlan, definition, language);
                definition.label = planned.find(row => row.identity === definition.identity)?.label ?? definition.label;
                const binding = definition.enemyOwnerId ? game.bindings.blocks[definition.enemyOwnerId] : null;
                const enemy = definition.enemyOwnerId ? binding?.id : definition.enemyId;
                if (enemy === undefined || (definition.enemyOwnerId && binding?.type !== 'Enemy'))
                    throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {
                        cause: {code: 'zone-enemy-unresolved', zoneId: z.id, enemyOwnerId: definition.enemyOwnerId, enemyId: definition.enemyId}
                    });
                if (!definition.enemyOwnerId && !nativeDataBlock(data, 'Enemy', definition.enemyId))
                    throw Error(
                        t(
                            'authoringMessages.mapNativeRules.enemy_has_no_vanilla_enemy_58926e',
                            {value1: zoneTitle(project, z.id), value2: budget.enemyId},
                            language
                        )
                    );
                const group = add('EnemyGroup', {...definition.groupFields, Difficulty: difficulty}, definition.label, definition.blockOwner);
                recordNativePopulationDifficulty(game, group, 'EnemyGroup', group.persistentID, ['Difficulty'], definition, difficulty);
                const populationRow = {Role: definition.role, Difficulty: difficulty, Enemy: enemy, Cost: definition.cost, Weight: definition.weight};
                populationRoles.push(populationRow);
                recordNativePopulationDifficulty(
                    game,
                    populationRow,
                    'EnemyPopulation',
                    population.persistentID,
                    ['RoleDatas', populationRoles.length - 1, 'Difficulty'],
                    definition,
                    difficulty
                );
                const zoneRow = compiledZones.get(z.id);
                if (!zoneRow) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !zoneRow`});
                const spawning = nativeObjects(zoneRow.EnemySpawningInZone);
                zoneRow.EnemySpawningInZone = spawning;
                const layoutId = game.bindings.layouts[game.bindings.zones[z.id].layoutId]?.id;
                const layout = game.blocks.LevelLayout?.find(block => block.persistentID === layoutId),
                    zoneIndex = nativeObjects(layout?.Zones).indexOf(zoneRow);
                for (let placed = 0; placed < definition.placements; placed++) {
                    const spawn = {GroupType: nativeNumber(definition.groupFields.Type) ?? 0, Difficulty: difficulty, Distribution: 1, DistributionValue: 1};
                    spawning.push(spawn);
                    if (layout && zoneIndex >= 0)
                        recordNativePopulationDifficulty(
                            game,
                            spawn,
                            'LevelLayout',
                            layout.persistentID,
                            ['Zones', zoneIndex, 'EnemySpawningInZone', spawning.length - 1, 'Difficulty'],
                            definition,
                            difficulty
                        );
                }
            }
        }
    bindNativeTerminals(project, game.bindings);
    const mainLayerFields = nativeObject(project.native.levelFields.MainLayerData);
    const objectiveData = nativeObject(mainLayerFields?.ObjectiveData),
        mainReference = nativeObject(objectiveData?.DataBlockId);
    const owner =
        mainReference?.$ref === 'block' && typeof mainReference.id === 'string'
            ? project.native.blocks.find(block => block.id === mainReference.id && block.type === 'WardenObjective')
            : undefined;
    if (!owner) throw Error(t('authoringMessages.mapNativeRules.missing_authored_main_objective_a639c7'));
    const objectiveBinding = game.bindings.blocks[owner.id];
    if (!objectiveBinding) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !objectiveBinding`});
    const objective: NativeDataBlock = {...encodeNativeFields(owner.fields, game.bindings), persistentID: objectiveBinding.id};
    const objectiveEvents = nativeObjects(objective.EventsOnElevatorLand);
    objective.EventsOnElevatorLand = objectiveEvents;
    game.blocks.WardenObjective ??= [];
    game.blocks.WardenObjective.push(objective);
    const level = game.level,
        levelDescriptive = nativeObject(level.Descriptive),
        levelExpedition = nativeObject(level.Expedition);
    if (!levelDescriptive || !levelExpedition)
        throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !levelDescriptive || !levelExpedition`});
    level.LevelLayoutData = game.bindings.layouts[mainLayout.id].id;
    levelDescriptive.PublicName = nameLiteral(project);
    // R7A1 supplies the record shape. Its rewards and briefing do not belong to the author's level.
    level.VanityItemsDropData = {Groups: []};
    for (const key of ['ExpeditionDescription', 'RoleplayedWardenIntel', 'EstimatedDuration']) levelDescriptive[key] = 0;
    levelExpedition.ComplexResourceData = resources.persistentID;
    levelExpedition.EnemyPopulation = population.persistentID;
    level.SecondaryLayerEnabled = !!project.native.levelFields.SecondaryLayerEnabled;
    level.ThirdLayerEnabled = !!project.native.levelFields.ThirdLayerEnabled;
    emitNativeDimensions(project, game);
    // 启用的目标层必须有布局指针（`validateNativeExpedition` 的 `SecondaryLayout` / `ThirdLayout`）：
    // 主层由上面写，次层 / 三层按同一份绑定写出来。
    for (const layoutOwner of moduleLayouts)
        if (!layoutOwner.dimensionId && layoutOwner.layer !== 0) level[objectiveLayoutKeys[layoutOwner.layer]] = game.bindings.layouts[layoutOwner.id].id;
    const mainLayerData = nativeObject(level.MainLayerData);
    if (!mainLayerData) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !mainLayerData`});
    for (const key of ['ZonesWithBulkheadEntrance', 'BulkheadDoorControllerPlacements', 'BulkheadKeyPlacements'])
        if (!Array.isArray(mainLayerData[key])) mainLayerData[key] = [];
    mainLayerData.ObjectiveData = {DataBlockId: objective.persistentID, WinCondition: returnToEntry ? 0 : 1, ZonePlacementDatas: []};
    const fogState = clone(project.environment.fog);
    // 开局雾就是原版单层雾：字段一一写进 FogSettings（`writeNativeFog`），不存在写不出的组合。
    const makeFog = (state: FogSettings, name: string, owner: string) => {
        // 以原版雾为起点的：从那一块复制，界面未开放的原版字段（环境量、颜色透明度）保持原值。
        const f = add('FogSettings', nativeDataBlock(data, 'FogSettings', state.base ?? 1), name, owner);
        if (state.base === undefined) f.FogColor = {a: 1};
        writeNativeFog(f, state);
        return f;
    };
    if (fogState.preset !== undefined) {
        if (!data.FogSettings?.Blocks.some(row => row.persistentID === fogState.preset && row.internalEnabled !== false))
            throw Error(t('authoringMessages.mapNativeRules.missing_vanilla_fog_preset_93ba50'));
        levelExpedition.FogSettings = fogState.preset;
    } else levelExpedition.FogSettings = makeFog(fogState, project.name + ' fog', 'initial').persistentID;
    for (const geometryKey of roomGeometryNoteKeys(project)) warn(geometryKey, t(geometryKey, {}, language), null, geometryKey === 'mapRules.geometryPreview');
    warn('mapRules.enemyBudget', t('mapRules.enemyBudget', {}, language), null, true);
    // The room archive is content-addressed by the references the rooms carry; hashing it again for every level only costs time.
    game.rules = {
        version: formatVersion,
        signature: await nativeDesignSignature({...project, roomLibrary: undefined}),
        warnings: diagnostics.filter(issue => issue.severity === 'warning').map(issue => issue.message),
        diagnostics
    };
    game.privateEnemyGroups = [...new Set([...(game.bindings.privateEnemyGroups || []), ...(game.blocks.EnemyGroup || []).map(block => block.persistentID)])];
    game.bindings.privateEnemyGroups = game.privateEnemyGroups;
    applyAuthoredNativeFields(project, game);
    for (const block of game.blocks.WardenObjective ?? []) fillVanillaStageTexts(block);
    const intel = nativeObject(project.native.levelFields.Descriptive)?.RoleplayedWardenIntel,
        shapedIntel = isTextResource(intel) ? vanillaWardenIntel(intel) : undefined;
    if (shapedIntel) levelDescriptive.RoleplayedWardenIntel = textResourceLiteral(shapedIntel);
    await applyNativeSpawningPopulationPlan(project, game, populationPlan, language);
    // 每台终端最多 5 条指令（运行日志实证）：超出的指令导出时自动拆到新增终端，不拦导出。
    let splitAdded = 0;
    for (const layout of game.blocks.LevelLayout ?? []) splitAdded += partitionTerminalCommands(layout);
    if (splitAdded) {
        const message = t('mapNativeChecks.terminalSplit', {added: splitAdded}, language);
        warn('terminal-capacity-split', message);
        game.rules?.warnings.push(message);
    }
    // 撤离扫描要在作者字段写回之后再定：作者字段里的 ChainedPuzzleAtExit 是原版或共用的扫描，写回会盖掉撤离点要用的那一份。
    const exitScan = extractionExit(project);
    if (exitScan) {
        const authoredPuzzle = nativeNumber(objective.ChainedPuzzleAtExit);
        let exitPuzzle = authoredPuzzle !== undefined && authoredPuzzle > 0 ? authoredPuzzle : 11;
        // 撤离上的半径与颜色要改写撤离扫描：原版或共用的扫描先复制成本关自己的一份，只有撤离用它（合同 §4.2.9）。
        if (exitScan.radius !== undefined || exitScan.colors) {
            const owned = Object.values(game.bindings.blocks).some(binding => binding.type === 'ChainedPuzzle' && binding.id === exitPuzzle);
            if (!owned)
                exitPuzzle = add(
                    'ChainedPuzzle',
                    nativeDataBlock(data, 'ChainedPuzzle', exitPuzzle),
                    project.name + ' exit scan',
                    'extraction-exit-scan'
                ).persistentID;
        }
        objective.ChainedPuzzleAtExit = exitPuzzle;
    }
    // LG_Distribute_TerminalsPerZone requires at least one placement unless the zone explicitly forbids
    // terminals; native distribution does not repair an empty list (RVA 0x144a0b0). Every vanilla zone
    // with an empty list says so with ForbidTerminalsInZone (121 of 121 in revision 34873). The exporter
    // writes that same statement for a zone the author left without a terminal and never adds a terminal.
    for (const layout of game.blocks.LevelLayout ?? [])
        for (const zone of nativeObjects(layout.Zones)) if (!nativeObjects(zone.TerminalPlacements).length) zone.ForbidTerminalsInZone = true;
    // Static zones read their placements from DimensionData, not the corresponding LevelLayout row.
    // An explicit static generation mode is applied before the native dimension constructor in ForgeMap.
    for (const declaration of nativeObjects(game.level.DimensionDatas)) {
        const settings = nativeObject(game.blocks.Dimension?.find(row => row.persistentID === declaration.DimensionData)?.DimensionData);
        const author = project.native.dimensions.find(row => row.index === declaration.DimensionIndex);
        const mode = (author && project.generation?.dimensions?.[author.id]?.mode) ?? (settings?.IsStaticDimension === true ? 'static' : 'native');
        if (!settings || mode !== 'static') continue;
        if (!nativeObjects(settings.StaticTerminalPlacements).length) settings.ForbidTerminalsInDimension = true;
        // A static zone's lights are DimensionData.StaticLightSettings; 0 leaves LG_BuildZoneLightsJob (RVA 0x127B730) with no
        // setting ("GOT NO LIGHT SETTING"). Unset, the dimension takes the lights its own layout's root zone was compiled with.
        if (!nativeNumber(settings.StaticLightSettings)) {
            const root = nativeObjects(game.blocks.LevelLayout?.find(row => row.persistentID === nativeNumber(settings.LevelLayoutData))?.Zones)[0];
            const light = nativeNumber(root?.LightSettings);
            if (light) settings.StaticLightSettings = light;
        }
    }
    // Generated text-port resources belong to the compile result. Never mutate or replace the author's
    // project while registering its native editing view: that view is checked against the saved project.
    registerNativeTextResources(project, game, data, shapedIntel ? [shapedIntel] : []);
    for (const zone of usedZones) assertZoneEnemyPopulation(zone, data, game);
    for (const layout of game.blocks.LevelLayout ?? []) for (const zone of nativeObjects(layout.Zones)) assertBloodDoorGroups(zone, data, game);
    // An enemy work a behavior spawns (a spawn card naming a block of this level) must reach the package like a placed one.
    const behaviorEnemies = new Set<number>();
    const findEnemyWorks = (value: unknown) => {
        if (Array.isArray(value)) {
            for (const row of value) findEnemyWorks(row);
            return;
        }
        if (!value || typeof value !== 'object') return;
        const record = value as Record<string, unknown>,
            binding = typeof record.id === 'string' && typeof record.revision === 'string' ? game.bindings.blocks[record.id] : undefined;
        if (binding?.type === 'Enemy') behaviorEnemies.add(binding.id);
        for (const row of Object.values(record)) findEnemyWorks(row);
    };
    for (const definition of project.behaviors?.definitions ?? []) findEnemyWorks(definition.document.graph.nodes);
    game.fixedEnemyTypes = [
        ...new Set([
            ...project.rooms.flatMap(room =>
                room.enemySpawns.map(enemy => {
                    const reference = authoredEnemyReference(enemy.typeId);
                    if (!reference) return Number(enemy.typeId);
                    const binding = game.bindings.blocks[reference.id];
                    if (binding?.type !== 'Enemy')
                        throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: binding?.type !== 'Enemy'`});
                    return binding.id;
                })
            ),
            ...behaviorEnemies
        ])
    ];
    writeDoorLockTexts(project, game, data, language);
    applyDoorLocks(project, game);
    // 行为图能开的门：隔离门开法、锁死门卡死与撤离可达性检查（`nativeDoorOpenings`）把它与目标阶段、终端命令的原版事件一起算。
    if (game.rules) game.rules.behaviorDoorOpeners = behaviorDoorOpeners(project, game.bindings);
    // 自建房里放了发电机组摆放位的房间（区域的 CustomGeomorph 就是它的资源键）：发电机组宿主检查把它们与原版宿主一起认。
    if (game.rules)
        game.rules.generatorClusterRooms = project.rooms.flatMap(room =>
            room.sourcePrefab && blankRoomDesignForRoom(room, project.roomLibrary)?.markers?.some(marker => marker.category === 'generator-cluster')
                ? [room.sourcePrefab]
                : []
        );
    // 摆了发电机组的区域：机组出在摆的位置上，不靠房间自己的摆放位，宿主检查不再问这个区域的房间。
    if (game.rules)
        game.rules.generatorClusterZones = [
            ...new Set(project.rooms.filter(room => room.fixedItems?.some(item => item.kind === 'generator-cluster')).map(room => room.zoneId))
        ].flatMap(zoneId => {
            const zone = game.bindings.zones[zoneId],
                layout = zone ? game.bindings.layouts[zone.layoutId] : undefined;
            return zone && layout ? [`${layout.id}:${zone.index}`] : [];
        });
    try {
        applyGenerationNativeOptions(project, game, data);
        const generation = await compileMapGeneration(project, game, data, templates);
        game.rules.generation = generation;
    } catch (error) {
        if (!(error instanceof GenerationRefusal)) throw error;
        game.rules.generationIssues = [generationRefusalIssue(error, project, undefined, language)];
    }
    const problems = validateNativeExpedition(game, data);
    if (problems.length) throw Error(problems.join('\n'));
    // 先收尾、后登记：登记会取视图快照，改在登记之后会让拿到的编辑视图立刻过期。
    const compiled = applyObjectiveLayerData(project, game);
    const reach = extractionReachDiagnostic(project, compiled, data, language);
    if (reach) {
        game.rules.diagnostics!.push(reach);
        game.rules.warnings.push(reach.message);
    }
    registerNativeView(authored, compiled, decodeNativeFields(resourceBase, 'ComplexResourceSet', compiled.bindings));
    // 检查与下载都校验导出准备写回的临时工程。检查用作品签名隔离私有波次，原工程不变。
    if (purpose === 'check') await prepareWaveResourceExport(game.rules.signature, authored, compiled, data, language);
    return compiled;
}
