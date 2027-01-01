import {mapGenerationProblemRows} from './map-generation-problems.ts';
import {extractionPoint, extractionPointId} from '../../../forge/map/map-extraction.ts';
import {inspectNativeDesign} from '../../../forge/map/map-native-rules.ts';
import {mapTextProblems} from '../../../forge/map/map-text-references.ts';
import {behaviorTargetPlacements} from '../../../forge/map/map-placed-model.ts';
import {assertVariablesExportable} from '../../../forge/map/map-variables.ts';
import {levelGlobalField} from './map-problem-navigation.ts';
import {errorMessage} from '../../../forge/json.ts';
import {behaviorDisplayName} from '../../../forge/behavior-name.ts';
import {validateProject} from '../../../forge/map/map-project.ts';
import {formatIssue, mapExportBlockingWarningCodes, type MapIssue} from '../../../forge/map/map-issues.ts';
import {placementRoomFacts} from '../../../forge/map/map-validation-placement.ts';
import {mapPlacementIssues} from '../../../forge/map/map-validation-placement.ts';
import {dimensionJourneyProblems, dimensionName, journeyProblemText} from '../../../forge/map/map-dimensions.ts';
import {dimensionsWithIndoorSandstorm} from '../../../forge/map/map-dimension-environment.ts';
import {placementRoomLocatable} from '../../../forge/map/map-room-locators.ts';
import {landingFloor, landingTitle} from '../../../forge/map/map-dimension-landings.ts';
import {interactionPointAtModelPose, interactionPointReachProblem} from '../../../forge/map/map-interaction-point.ts';
import {persistMapRoom} from '../../../forge/map/map-room-references.ts';
import {mountDefinition} from '../../../forge/map/map-mounts.ts';
import {type MapLevelObject} from '../../../forge/map/map-level-objects.ts';
import {logicErrorMessage, logicErrorTarget, logicIssueWhere} from '../../logic/logic-errors.ts';
import {missingLevelResources, levelResourceProblemText, type LevelResourceScope} from '../../logic/level-resource-problems.ts';
import {levelResourceScope} from '../../logic/resource-data.ts';
import {roomIdentity, type RoomLibraryArchive} from '../../../forge/room/room-library-model.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import type {MapProject, NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import type {ProblemField, ProblemSeverity} from '../../../shared/editor/problems.tsx';
import {encodeSelection, type MapSelection} from '../state/map-selection.ts';
import {behaviorHostSelection, mapExportIssueTarget} from './map-export-issues.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {itemTerminalProblems} from './map-terminal-check.ts';
import {enemyVersionProblems} from './map-enemy-version.ts';
import type {EnemyMapLibraryState} from '../../enemy-editor/enemy-map-library.ts';
import {mapObjectiveIssues} from '../../../forge/map/map-objective-checks.ts';
import {mechanismMessageName} from '../mechanism-catalog.ts';
import {mapBehaviorIssueField, mapBehaviorLedgerField} from '../map-behavior-host.ts';
import {loadNativeSchema} from '../../../forge/map/native-schema.ts';
import {mapSentryToolProblems, type MapSentryToolLibraryState} from './map-sentry-tool-problems.ts';
import {waveListField} from '../../../forge/map/map-waves.ts';
import {unlocatableSpawnRooms} from '../../../forge/map/map-wave-anchors.ts';
import {unusedWaves} from '../../../forge/map/map-wave-uses.ts';
import {mapWaveProblems} from '../../../forge/map/map-wave-hosts.ts';
import {isFixedTaskObject} from '../../../forge/map/map-fixed-task-objects.ts';
import {roleRoomProblem, taskObjectRole} from '../../../forge/map/map-task-roles.ts';
import {globalWaveCapWarnings} from '../../../forge/map/map-global-wave-cap.ts';
import {fixedTaskRepairProblem} from './map-repair-target.ts';
import type {MapReadProblem} from './map-native-wave-check.ts';
import {mapProblemCause, objectiveProblemPresentation, type MapProblemPresentation} from './map-problem-presentation.ts';

// The browser's loading boundary waits before enabling the checklist, so the shell cannot cache
// an empty result or a loading row while the native editor is still fetching its own catalogue.
await loadNativeSchema();

/** 一关的问题与待导出改动：外壳的「检查」、状态栏的问题数、大纲的问题角标与「待导出改动」审阅读同一份。 */

export interface MapProblemRow extends MapProblemPresentation {
    code: string;
    text: string;
    objectId: string | null;
    severity: ProblemSeverity;
    where?: string;
    field?: ProblemField;
    readState?: 'loading' | 'failed';
}
function behaviorMountField(project: MapProject, host: MapLevelObject): ProblemField | undefined {
    const selection = behaviorHostSelection(project, host);
    return selection ? {object: encodeSelection(selection), page: 'triggers', field: ''} : undefined;
}
function validationProblemRow(project: MapProject, issue: MapIssue, severity: ProblemSeverity, language: string): MapProblemRow {
    const row: MapProblemRow = {code: issue.code, text: formatIssue(issue, language), objectId: issue.objectIds[0] ?? issue.roomIds[0] ?? null, severity};
    row.diagnostics = [{source: 'project', detail: issue.graphIssue?.diagnostic ?? row.text}];
    row.causeKey = mapProblemCause(
        project,
        issue.graphIssue?.code ?? issue.code,
        issue.behavior ? [issue.behavior, issue.graphIssue?.path ?? issue.path] : [row.objectId, issue.path]
    );
    // A repairable device placement must lead to the device, not just its room. The
    // existing inspector owns both repairs and Delete; keep the saved placement intact.
    const room = project.rooms.find(room => room.fixedItems?.some(item => item.id === row.objectId));
    const item = room?.fixedItems?.find(item => item.id === row.objectId);
    if (
        room &&
        item &&
        isFixedTaskObject(item) &&
        ['fixed_object_generator_ambiguous', 'fixed_object_generator_identity_missing', 'fixed_object_role_missing', 'fixed_object_room_zone'].includes(
            issue.code
        )
    ) {
        const role = taskObjectRole(project, item),
            label = t('mapProject.fixed_object_label_' + item.kind.replace('-', '_'), {}, language);
        Object.assign(
            row,
            fixedTaskRepairProblem({code: issue.code, text: row.text}, room, item, {
                device: label,
                role: role ? {title: role.title, roomProblem: roleRoomProblem(project, role, room.id)} : null
            })
        );
    }
    if (issue.code === 'behavior_unmounted' && issue.objectIds[0]) row.field = mapBehaviorLedgerField(issue.objectIds[0]);
    if (issue.code === 'variable_registration' && issue.objectIds[0]) row.field = levelGlobalField(issue.objectIds[0]);
    if (issue.behavior) {
        const behavior = issue.behavior,
            mount = project.mounts?.find(mount => mount.behavior === behavior.id),
            host = project.levelObjects?.find(object => object.id === mount?.host);
        const document = mountDefinition(project, behavior.id)?.document;
        const target = issue.graphIssue && document ? logicErrorTarget(issue.graphIssue, document) : undefined;
        // An issue worded by the level check itself still names the card and field it points at.
        const located = issue.graphIssue ?? (behavior.node ? {...behavior, code: issue.code, path: issue.path, params: {}, diagnostic: ''} : undefined);
        const where = located && document ? logicIssueWhere(located, document) : undefined;
        if (issue.graphIssue && document)
            row.text = behaviorDisplayName(document, language) + ': ' + logicErrorMessage(issue.graphIssue, document, {located: true});
        row.field = mapBehaviorIssueField({...behavior, ...target});
        row.where = [host?.name, where].filter(Boolean).join(' · ') || undefined;
        if (host) row.field ??= behaviorMountField(project, host);
    }
    return row;
}
/** 问题清单：摆放提醒、原生设计检查、传送门对齐与导出会拒绝的房间定位警告、维度旅程缺的引用。 */
export function mapProblemRows(
    project: MapProject,
    templates: NativeRoomTemplate[],
    language: string,
    archive?: RoomLibraryArchive,
    enemyLibrary?: EnemyMapLibraryState,
    sentryTools?: MapSentryToolLibraryState,
    resources: LevelResourceScope | null = levelResourceScope(project),
    sourceRows?: Set<MapProblemRow>,
    ownItemIds?: ReadonlySet<number>
): MapProblemRow[] {
    const rows: MapProblemRow[] = [];
    const source = (values: MapProblemRow[]) => {
        for (const row of values) sourceRows?.add(row);
        rows.push(...values);
    };
    if (sentryTools) source(mapSentryToolProblems(project, sentryTools, language));
    for (const issue of globalWaveCapWarnings(project, language)) rows.push({...issue, severity: 'warning'});
    for (const problem of mapTextProblems(project, language)) {
        const owner = problem.field;
        const selection: MapSelection | null =
            owner.kind === 'text-resource'
                ? null
                : owner.kind === 'door'
                  ? {type: 'door', id: owner.objectId}
                  : owner.kind === 'terminal-command'
                    ? {type: 'terminal-command', id: JSON.stringify([owner.terminalIndex, owner.commandIndex]), zoneId: owner.zoneId}
                    : {type: 'terminal', id: String(owner.terminalIndex), roomId: owner.zoneId};
        rows.push({
            code: problem.code,
            text: problem.text,
            severity: problem.severity,
            objectId: owner.objectId,
            field: {object: selection ? encodeSelection(selection) : '', page: 'settings', field: owner.field}
        });
    }
    if (enemyLibrary) source(enemyVersionProblems(project, enemyLibrary, language));
    // 出怪点放在游戏里定位不到的房间时，导出写锚点才会停下（wave_anchor_point_room）：这里提前按波次列出，
    // 点一下定位到「刷怪节奏 › 波次清单」里的那一条。区域、区块和坐标本身不合法时工程校验已经拒绝保存。
    for (const {wave, roomId} of unlocatableSpawnRooms(project)) {
        const room = project.rooms.find(row => row.id === roomId);
        rows.push({
            code: 'wave_spawn_room',
            text: t('mapWaves.check.pointRoom', {wave: wave.name, room: room ? roomTitle(project, room, templates) : ''}, language),
            objectId: null,
            severity: 'blocker',
            where: wave.name,
            field: {object: '', page: 'settings', field: waveListField(wave.id)}
        });
    }
    for (const wave of unusedWaves(project))
        rows.push({
            code: 'wave_unused',
            text: t('mapWaves.check.unused', {wave: wave.name}, language),
            objectId: null,
            severity: 'warning',
            where: wave.name,
            field: {object: encodeSelection({type: 'level-row', id: 'reinforcements/' + wave.id}), page: 'settings', field: waveListField(wave.id)}
        });
    for (const problem of mapWaveProblems(project, language)) {
        const terminal = problem.context.terminal,
            layer = problem.context.layer,
            zoneId = problem.entry?.zoneId;
        const selection: MapSelection | null = terminal
            ? {type: 'terminal-command', id: JSON.stringify([terminal.index, terminal.command]), zoneId: terminal.zoneId}
            : layer !== undefined
              ? {type: 'objective', id: layer + ':main'}
              : zoneId
                ? {type: 'zone', id: zoneId}
                : null;
        rows.push({
            code: problem.code,
            text: problem.text,
            objectId: zoneId ?? null,
            severity: 'blocker',
            where: problem.where,
            field:
                problem.code === 'wave_host_missing' || !selection
                    ? {object: encodeSelection({type: 'level-row', id: 'reinforcements/' + problem.wave}), page: 'settings', field: waveListField(problem.wave)}
                    : {object: encodeSelection(selection), page: 'triggers', field: ''}
        });
    }
    for (const issue of mapPlacementIssues(project, templates))
        rows.push({code: issue.code, text: t(issue.key, {}, language), objectId: issue.objectId, severity: 'warning'});
    const validation = validateProject(project);
    for (const issue of mapObjectiveIssues(project, language, ownItemIds))
        rows.push({
            code: issue.code,
            text: issue.message,
            objectId: issue.objectId,
            severity: issue.severity === 'error' ? 'blocker' : 'warning',
            where: t(
                'mapReview.objectiveCheck.where',
                {
                    layer: t(['mapNativeChecks.main', 'mapNativeChecks.secondary', 'mapNativeChecks.overload'][issue.context.layer], {}, language),
                    n: issue.objectiveIndex + 1
                },
                language
            ),
            ...objectiveProblemPresentation(project, issue, language)
        });
    if (validation.valid) rows.push(...itemTerminalProblems(project, language));
    for (const issue of validation.errors) rows.push(validationProblemRow(project, issue, 'blocker', language));
    for (const issue of validation.warnings.filter(
        issue =>
            issue.code === 'mount_idle' ||
            issue.code === 'mount_loop_whole_list' ||
            issue.code === 'message_unheard' ||
            issue.code === 'message_unsent' ||
            issue.code === 'variable_unregistered_shared'
    ))
        rows.push(
            validationProblemRow(
                project,
                typeof issue.params?.message === 'string'
                    ? {...issue, params: {...issue.params, message: mechanismMessageName(project, issue.params.message)}}
                    : issue,
                'warning',
                language
            )
        );
    for (const row of rows.filter(row => row.code === 'mount_misfit' || row.code === 'mount_idle' || row.code === 'mount_loop_whole_list')) {
        const mount = project.mounts?.find(mount => mount.id === row.objectId),
            host = project.levelObjects?.find(object => object.id === mount?.host);
        if (host) {
            row.where = host.name;
            row.field = behaviorMountField(project, host);
        }
    }
    // 每个无法解析的关卡资源都阻断，并直接打开有问题的行为卡片与字段。
    for (const mount of project.mounts ?? []) {
        const document = mountDefinition(project, mount.behavior)?.document,
            host = project.levelObjects?.find(object => object.id === mount.host);
        if (document)
            for (const problem of missingLevelResources(document, resources))
                rows.push({
                    code: 'level_resource_' + problem.state,
                    objectId: mount.id,
                    severity: 'blocker',
                    where: host?.name,
                    ...(problem.state !== 'missing' ? {readState: problem.state} : {}),
                    text: levelResourceProblemText(document, problem, language),
                    ...(problem.state === 'missing' ? {field: mapBehaviorIssueField({id: mount.behavior, ...problem.target})} : {})
                });
    }
    if (validation.valid)
        for (const issue of inspectNativeDesign(project, templates, language).issues) {
            // 撤离点自己的毛病指到撤离点（侧栏里改房间、位置、半径）；没设撤离由工程校验那一条指到目标页的撤离卡。
            const point = extractionPoint(project),
                atPoint =
                    !!point && issue.code.startsWith('extraction-') && issue.code !== 'extraction-extra-host' && issue.code !== 'extraction-room-function';
            const field: ProblemField = {
                object: atPoint ? encodeSelection({type: 'extraction-point', id: extractionPointId, roomId: point!.roomId}) : '',
                page: 'settings',
                field: ''
            };
            rows.push({
                code: issue.code,
                text: issue.message,
                objectId: issue.objectId,
                severity: issue.severity === 'error' ? 'blocker' : 'warning',
                causeKey: mapProblemCause(project, issue.code, issue.objectId),
                diagnostics: [{source: 'design', detail: issue.message}],
                ...(atPoint ? {field, fixAction: {kind: 'field' as const, label: t('mapNativeChecks.fix.extractionPoint', {}, language), field}} : {})
            });
        }
    if (validation.valid) rows.push(...mapGenerationProblemRows(project, templates, language));
    // 传送门对齐，以及编辑期只是警告、导出却会拒绝的房间定位问题（mapExportBlockingWarningCodes）。
    rows.push(...mapValidationWarningRows(project, validation.warnings, language));
    // 维度旅程缺必要引用时游戏包导出会被拦下（§4.2.7），在这里先列出来，定位到宿主所在的区域；单向没有出路只是提示。
    for (const problem of dimensionJourneyProblems(project))
        rows.push({
            code: 'journey:' + problem.code,
            text: journeyProblemText(project, problem),
            objectId: problem.zoneId,
            severity: problem.blocking ? 'blocker' : 'warning'
        });
    // 变量声明要进计划头部才作数：发行版读不了头部时导出拒绝带声明的工程，检查读同一个判断。
    try {
        assertVariablesExportable(project.variables ?? []);
    } catch (error) {
        rows.push({code: 'variables_not_exportable', text: errorMessage(error), objectId: null, severity: 'blocker'});
    }
    // 导出才读得到资源字节、才知道哪些导入资源已被删除：检查没有这个信息，列出可能受影响的放置，明说这一项只在导出时检查。
    const exportOnly = behaviorTargetPlacements([{id: project.id, project}]);
    if (exportOnly.length)
        rows.push({
            code: 'behavior_target_export_only',
            text: t('mapPlacedModel.behaviorTargetExportOnly', {names: exportOnly.map(row => row.name).join('、')}, language),
            objectId: null,
            severity: 'info'
        });
    for (const dimensionId of dimensionsWithIndoorSandstorm(project))
        rows.push({
            code: 'dimension_sandstorm_indoor',
            text: t('mapProject.dimension_sandstorm_indoor', {dimension: dimensionName(project, dimensionId)}, language),
            objectId: dimensionId,
            severity: 'warning'
        });
    // 落点不在能落脚的地方时原版拒绝传送（TryWarpTo「Position is not valid」）：读到场地可落脚范围或房间地面的逐个落点核对，指到落点去吸附。
    for (const room of project.rooms)
        for (const landing of room.dimensionLandings ?? []) {
            const floor = landingFloor(room, landing.position, templates);
            if (floor && !floor.valid) {
                const field: ProblemField = {
                    object: encodeSelection({type: 'dimension-landing', id: landing.id, roomId: room.id}),
                    page: 'settings',
                    field: ''
                };
                const code = floor.site ? 'dimension_landing_site' : 'dimension_landing_floor';
                rows.push({
                    code,
                    text: t('mapProject.' + code, {landing: landingTitle(landing), room: roomTitle(project, room, templates)}, language),
                    objectId: room.id,
                    severity: 'blocker',
                    field,
                    fixAction: {kind: 'field' as const, label: t('mapFlow.landings.snapGo', {}, language), field}
                });
            }
        }
    // 交互物埋进地台或挂得太高时游戏选不中（相机周围的选中球够不到）：读到房间地面时逐个核对，指到交互点去挪。
    for (const point of project.interactionPoints ?? []) {
        const pose = interactionPointAtModelPose(point, project.placedModels ?? []),
            room = project.rooms.find(row => row.id === pose.roomId),
            height = room ? interactionPointReachProblem(room, pose.position) : null;
        if (room && height !== null)
            rows.push({
                code: 'interaction_point_reach',
                text: t('mapProject.interaction_point_reach', {point: point.name, room: roomTitle(project, room, templates), height}, language),
                objectId: point.id,
                severity: 'warning',
                field: {object: encodeSelection({type: 'interaction-point', id: point.id, roomId: room.id}), page: 'settings', field: ''}
            });
    }
    for (const room of placementRoomFacts(project)) {
        const source = project.rooms.find(row => row.id === room.id);
        if (
            source &&
            (source.fixedItems?.length || source.enemySpawns?.length || source.respawnSacks?.length || source.dimensionLandings?.length) &&
            !placementRoomLocatable(room)
        )
            rows.push({
                code: 'room-generation-locator',
                text: t('mapRules.roomGenerationLocator', {room: roomTitle(project, source, templates)}, language),
                objectId: room.id,
                severity: 'blocker'
            });
    }
    if (archive) {
        // A room's parts change only in the room workshop (a copy of a vanilla room is a part-list room); a map-level part or size change never reaches the game.
        for (const room of project.rooms) {
            const reference = room.reference;
            if (!reference || !archive.rooms.some(record => roomIdentity(record.reference) === roomIdentity(reference))) continue;
            const stored = persistMapRoom(room, archive);
            if (stored.overrides.items || stored.overrides.size)
                rows.push({
                    code: 'room_parts_changed',
                    text: t('mapPackageUi.roomGeometryChanged', {room: roomTitle(project, room, templates)}, language),
                    objectId: room.id,
                    severity: 'blocker'
                });
        }
    }
    // One row per cause: the first of every repeat stays (a key of the fields that tell two rows apart, one pass).
    const seen = new Set<string>();
    return rows.filter(row => {
        const key = JSON.stringify([row.causeKey, row.code, row.objectId, row.text, row.where, row.field?.object, row.field?.field], (_name, value) =>
            value === undefined ? '\0' : value
        );
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

/** Preserve validation's exit warning even when a non-empty reference no longer resolves. */
function mapValidationWarningRows(project: MapProject, warnings: readonly MapIssue[], language: string): MapProblemRow[] {
    return warnings
        .filter(
            issue =>
                issue.code === 'exit_missing' ||
                issue.code === 'portal_alignment' ||
                mapExportBlockingWarningCodes.has(issue.code) ||
                issue.code.startsWith('environment.')
        )
        .map(issue => {
            if (issue.code !== 'exit_missing') return validationProblemRow(project, issue, issue.code === 'portal_alignment' ? 'warning' : 'blocker', language);
            // 没设撤离只有这一条（编译诊断带的是同一条，按同一个原因合并）：指到目标页的撤离卡。
            const field: ProblemField = {object: '', page: 'settings', field: 'goal-exit'};
            return {
                ...validationProblemRow(project, issue, 'warning', language),
                causeKey: mapProblemCause(project, 'exit_missing', null),
                field,
                fixAction: {kind: 'field' as const, label: t('mapNativeChecks.fix.extraction', {}, language), field}
            };
        });
}

/** Projection of the same computed rows, shared by the board, badge and export preflight. */
export function mapProblemsFromRows(
    project: MapProject,
    rows: readonly MapProblemRow[],
    templates: NativeRoomTemplate[],
    sourceRows?: ReadonlySet<MapProblemRow>
): MapReadProblem[] {
    return rows.map((row, index): MapReadProblem => {
        const target = mapExportIssueTarget(project, row.objectId);
        const room = target?.roomId ? project.rooms.find(entry => entry.id === target.roomId) : undefined;
        const where =
            row.where ??
            (room
                ? zoneTitle(project, room.zoneId) + ' · ' + roomTitle(project, room, templates)
                : target?.zoneId
                  ? zoneTitle(project, target.zoneId)
                  : target?.type === 'zone'
                    ? zoneTitle(project, target.id)
                    : undefined);
        return {
            id: JSON.stringify([row.causeKey ?? null, row.code, row.objectId, row.field ?? null, index]),
            code: row.code,
            severity: row.severity,
            message: row.text,
            where,
            causeKey: row.causeKey,
            fixAction: row.fixAction,
            waitingChecks: row.waitingChecks,
            diagnostics: row.diagnostics,
            ...(row.readState ? {readState: row.readState} : {}),
            ...(sourceRows?.has(row) ? {sourceOnly: true} : {}),
            ...(row.field ? {field: row.field} : target ? {field: {object: encodeSelection(target), page: 'settings' as const, field: ''}} : {})
        };
    });
}
