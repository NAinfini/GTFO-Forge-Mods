import {mapGenerationOptionsSchema} from './map-generation-options.ts';
import {globalLightProblems} from './map-global-light.ts';
import {botSlotsProblems, botSlotProblemText} from './map-bot-slots.ts';
import {carryOnBackProblems, carryOnBackProblemText} from './map-carry-on-back.ts';
import {blankRoomInstanceDesign} from './map-blank-room-ground.ts';
import {blankRoomConnectors, blankRoomResourceKey} from '../room/blank-room-design.ts';
import {MapProjectReadError} from './map-project-read-error.ts';
import type {MapDoor, MapRoom, MapZone, MapProject} from './map-types.ts';
import {waveAssignmentIssues} from './map-wave-data.ts';
import {BehaviorDocumentReadError} from '../behavior-library.ts';
import {readCustomSounds} from '../custom-sound.ts';
import {readCustomImages} from '../custom-image.ts';
import {readCustomAnimations} from '../custom-animation.ts';
import {isAuthorResourceRefusal} from '../enemy/enemy-actions.ts';
import {zoneEventIssues} from './map-zone-events.ts';
import {doorLockProblems} from './map-door-locks.ts';
import {roomLinkIssues} from './map-room-links.ts';
import {balanceSettingsIssues} from './map-balance-settings.ts';
import {defaultEnvironment, formatEnvironmentIssue, validateEnvironment} from './map-environment.ts';
import {emptyNativeAuthoring, validateNativeAuthoring} from './map-native-authoring.ts';
import {projectMapRooms, validateMapRoomReference, assertStoredRoomDocument} from './map-room-references.ts';
import {withDecodedRoomLibrary} from '../room/room-library-model.ts';
import {budgetEnemyTarget, familyEnemyTypes, familyPopulationType} from './map-enemy-mounts.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {importJsonDiagnostics} from './map-gtfo-checks.ts';
import {assertForgeJson, isImmutableForgeJson, deepCopyForgeJson} from '../json.ts';
import {derivedMemo} from '../derived-memo.ts';
import {validateTeleportAreas} from './map-teleport-areas.ts';
import {elevatorExtraction, extractionShapeProblems} from './map-extraction.ts';
import {entryLandingShapeProblems, normalizeStartLanding, startLandingConflict} from './map-entry-landing.ts';
import {enemyBudgetVersion, fixedEnemyProblems, fixedItemProblems, normalizeFixedEnemyIntents} from './map-fixed-placement.ts';
import {isFixedTaskObject} from './map-fixed-task-objects.ts';
import {AREA_SEED_MAX, isAreaSeedList, isTileShape} from './map-room-layout.ts';
import {roomConnectionIssues} from './map-room-topology.ts';
import {isWeakLockType} from './map-door-build.ts';
import {readTextResource, validNameText} from '../text-resource.ts';
import {validateCarriedEquipment} from '../rundown-equipment-reference.ts';
import {FORMAT, ROOM_LIMIT, ROOM_SIZE_LIMIT, ZONE_LIMIT} from './map-project-base.ts';
import {DataResourceError} from '../lib/data-resource.ts';
import {type MapIssue, issue, mapProjectReadError, mapPlacementExportBlockingWarningCodes} from './map-issues.ts';
import {fields, validText, vector, array, validateTags, uniqueIds, uniqueReferences} from './map-validation-fields.ts';
import {
    validateBehaviorDraft,
    behaviorDraftIssues,
    validateVariantBehaviors,
    validateLevelObjects,
    validateVariables,
    validateFeatures,
    validateMounts
} from './map-validation-authoring.ts';
import {validateTriggerZones, validateInteractionPoints, validatePlacedModels, validateSystemObjects} from './map-validation-placement.ts';
import type {PlacedModelSourceChecks} from './map-placed-model.ts';
import {
    globallyUniqueIds,
    validateWaves,
    validateScoutWaves,
    validateScanCoverage,
    validateRespawnSacks,
    validateDimensionLandings,
    validateRuleCounts,
    validateJourneyCountdownLabels
} from './map-validation-collections.ts';
import {errorMessage, isRecord} from '../json.ts';
import {gameCoordinates, migrateProjectCoordinates} from './map-coordinate-migration.ts';

const clone = <T>(value: T): T => deepCopyForgeJson(value);

export function createMapProject(overrides: Partial<MapProject> = {}): MapProject {
    // 调用方给了 id 就不抽随机数（只读的临时工程不应改变后续 ID 序列）。
    const project: MapProject = {
        id: overrides.id ?? makeId('level'),
        format: FORMAT,
        enemyBudgetVersion,
        coordinates: gameCoordinates,
        name: 'Untitled map',
        zones: [{id: 'zone:main', tags: [], enemies: [], layoutId: 'layout:main', parentZoneId: null, entryDoorId: null, nativeFields: {}}],
        rooms: [{id: 'room:start', name: 'Start', zoneId: 'zone:main', tags: [], size: [12, 4, 12], items: [], enemySpawns: []}],
        doors: [],
        pickups: [],
        environment: defaultEnvironment(),
        levelObjects: [],
        variables: [],
        features: [],
        mounts: [],
        interactionPoints: [],
        placedModels: [],
        entryRoomId: 'room:start',
        extraction: elevatorExtraction(),
        native: emptyNativeAuthoring()
    };
    return {...project, ...clone(overrides)};
}

export function makeId(prefix = 'item') {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,25}$/.test(prefix)) throw new TypeError('Invalid id prefix');
    return `${prefix}:${crypto.randomUUID()}`;
}

/** Data that failed to load says nothing about the level: it must reach the caller as itself, never as a level problem. */
const rethrowUnready = (error: unknown): void => {
    if (error instanceof DataResourceError) throw error;
};
/** A refused sound or motion record already says which one (and which enemy) and what to do: show it as it is, not as a generic data error. */
const resourceIssue = (path: string, error: unknown): MapIssue =>
    issue(isAuthorResourceRefusal(error) ? 'resource_revision' : 'game_document', path, {detail: errorMessage(error)});
type ProjectValidation = {valid: boolean; complete: boolean; errors: MapIssue[]; warnings: MapIssue[]};
type ValidationPurpose = 'check' | 'read' | 'resource-read';
/** 编辑期增量校验的单元结果，按不可变对象记：空白房间投影按房间，模型来源按摆放模型。只有 `incremental` 的调用读写它，
 *  导出与读档走全量。 */
const validationUnits = {rooms: new WeakMap<object, boolean>(), modelSources: new WeakMap() as PlacedModelSourceChecks};
// 结构共享下没改动的关卡在多次校验之间是同一个不可变对象：一次编辑只重新校验改到的那一关。只记通过的结果（与 derivedProof
// 一样，被拒的输入每次都重新检查），按档案身份、用途与语言区分；交出去的是副本，调用方改它碰不到缓存。增量算出的只给增量调用方。
const validatedProjects = new WeakMap<object, Map<string, {archive: object | undefined; incremental: boolean; result: ProjectValidation}>>();
/** `incremental`：编辑提交用，没改动的房间与摆放模型沿用 `validationUnits`，结果与全量逐项相同。 */
export function validateProject(
    project: MapProject,
    purpose: ValidationPurpose = 'check',
    {incremental = false}: {incremental?: boolean} = {}
): ProjectValidation {
    // The room archive is shared by every level; it is digested once per object, not once per project.
    const {roomLibrary, ...own} = project,
        language = getLanguage();
    const reusable = isImmutableForgeJson(project) && (roomLibrary === undefined || isImmutableForgeJson(roomLibrary));
    const known = reusable ? validatedProjects.get(project)?.get(purpose + '\0' + language) : undefined;
    if (known && known.archive === roomLibrary && (incremental || !known.incremental)) return deepCopyForgeJson(known.result);
    // 检查与读取只差几条的去向：要检查时一遍同时算出两份。读取只算读取：检查要逐份核对行为卡（大作品要几十秒），读档、打开、存盘不付这份钱。
    const purposes: ValidationPurpose[] = purpose === 'check' ? ['check', 'read'] : [purpose];
    const results = derivedMemo(
        'validate-project',
        roomLibrary ? [roomLibrary] : [],
        () => [purposes.join('+'), language, own],
        () => validateProjectUncached(project, purposes, incremental)
    );
    if (reusable)
        for (const name of purposes) {
            const result = results[name]!;
            if (!result.valid) continue;
            let rows = validatedProjects.get(project);
            if (!rows) validatedProjects.set(project, (rows = new Map()));
            rows.set(name + '\0' + language, {archive: roomLibrary, incremental, result: deepCopyForgeJson(result)});
        }
    return results[purpose]!;
}
/** 空白房间的投影（设计、身份与门口）只看房间自己：增量校验按不可变房间记住结论。 */
function blankRoomProjectionValid(room: MapRoom, incremental: boolean): boolean {
    const known = incremental ? validationUnits.rooms.get(room) : undefined;
    if (known !== undefined) return known;
    let valid = true;
    try {
        const design = blankRoomInstanceDesign(room);
        if (!design || !room.reference || room.sourcePrefab !== blankRoomResourceKey(room.reference.id, room.reference.revision))
            throw Error('blank room projection identity');
        const connectors = (room as unknown as {connectors: unknown}).connectors;
        if (JSON.stringify(connectors) !== JSON.stringify(blankRoomConnectors(design))) throw Error('blank room projection connector');
    } catch {
        valid = false;
    }
    if (incremental && isImmutableForgeJson(room)) validationUnits.rooms.set(room, valid);
    return valid;
}
function validateProjectUncached(
    project: MapProject,
    purposes: readonly ValidationPurpose[],
    incremental: boolean
): Partial<Record<ValidationPurpose, ProjectValidation>> {
    const language = getLanguage(),
        errors: MapIssue[] = [],
        warnings: MapIssue[] = [],
        purpose = purposes[0]!;
    // 两份一起算时只属于检查或只属于读取的条目记在这里，其余两份都有；各自的次序与单算一遍相同。
    const checkOnly = new Set<MapIssue>(),
        readOnly = new Set<MapIssue>(),
        both = purposes.length > 1;
    const finish = () =>
        Object.fromEntries(
            purposes.map(name => {
                const other = name === 'check' ? readOnly : checkOnly,
                    own = errors.filter(row => !other.has(row)),
                    notes = warnings.filter(row => !other.has(row));
                return [name, {valid: !own.length, complete: !own.length && !notes.length, errors: own, warnings: notes}];
            })
        );
    try {
        project = projectMapRooms(project);
    } catch (error) {
        rethrowUnready(error);
        errors.push(issue('game_document', 'roomLibrary', {detail: errorMessage(error)}));
        return finish();
    }
    if (
        !fields(
            project,
            [
                'id',
                'format',
                'enemyBudgetVersion',
                'coordinates',
                'name',
                'nameText',
                'zones',
                'rooms',
                'doors',
                'pickups',
                'environment',
                'entryRoomId',
                'entryLanding',
                'extraction',
                'native',
                'botSlots',
                'carryOnBack',
                'balance',
                'roomLibrary',
                'behaviors',
                'animations',
                'mounts',
                'levelObjects',
                'variables',
                'features',
                'triggerZones',
                'teleportAreas',
                'interactionPoints',
                'placedModels',
                'placedModelRules',
                'systemObjects',
                'waves',
                'scoutTypeWaves',
                'waveHosts',
                'waveStarts',
                'scanCoverage',
                'audio',
                'images',
                'zoneEvents',
                'roomLinks',
                'carriedEquipment',
                'generation',
                'randomRuleAttached',
                'randomRuleCount',
                'journeyCountdownLabels'
            ],
            '',
            errors
        )
    ) {
        return finish();
    }
    if (project.generation !== undefined) {
        const parsed = mapGenerationOptionsSchema.safeParse(project.generation);
        if (!parsed.success) errors.push(issue('game_document', 'generation', {detail: t('mapEditor.generation.refusal.gen-format', {}, language)}));
    }
    // 具名对象、变量声明、功能实例、挂载四层是工程自带的字段：缺字段按无效处理，不补空数组。
    // Resource reads share every native/wave/placement guard below, but never inspect unrelated
    // behavior drafts or mount wiring. Their malformed shape cannot poison native resource facts.
    const requiredCollections =
        purpose === 'resource-read' ? (['levelObjects', 'variables', 'features'] as const) : (['levelObjects', 'variables', 'features', 'mounts'] as const);
    for (const field of requiredCollections) if (!Array.isArray(project[field])) array(project[field], field, field, errors);
    if (errors.some(error => (requiredCollections as readonly string[]).includes(error.path))) return finish();
    if (project.format !== FORMAT) errors.push(issue('format.unsupported', 'format'));
    validText(project.id, 'id', 'id', errors, {id: true});
    // 只读取带当前随机预算标记的文档。
    // 走到校验还没有标记，说明这份文档没经过边界，或标记是别的版本。
    if (project.enemyBudgetVersion !== enemyBudgetVersion) errors.push(issue('format.unsupported', 'enemyBudgetVersion'));
    // 没有坐标标记的是不带房间清单的旧工程，打开时才迁（`RoomResolver.open`）。
    if (project.coordinates !== undefined && project.coordinates !== gameCoordinates) errors.push(issue('format.unsupported', 'coordinates'));
    validText(project.name, 'name', 'name', errors);
    if (!validNameText(project)) errors.push(issue('game_document', 'nameText', {detail: t('logic.textInvalid', {}, language)}));
    if (project.carriedEquipment !== undefined)
        try {
            validateCarriedEquipment(project.carriedEquipment);
        } catch (error) {
            rethrowUnready(error);
            errors.push(issue('game_document', 'carriedEquipment', {detail: errorMessage(error)}));
        }
    if (purpose !== 'resource-read' && project.behaviors !== undefined) {
        const failed = (error: unknown): readonly MapIssue[] =>
            error instanceof MapProjectReadError
                ? error.issues
                : [
                      issue('behavior_document', 'behaviors', {
                          detail: errorMessage(error),
                          ...(error instanceof BehaviorDocumentReadError ? error.context : {})
                      })
                  ];
        let library: ReturnType<typeof validateBehaviorDraft> | undefined;
        try {
            library = validateBehaviorDraft(project.behaviors, 'map');
        } catch (error) {
            errors.push(...failed(error));
        }
        // 卡片引用与卡片内容的问题只有检查要。
        if (library && purposes.includes('check')) {
            let rows: readonly MapIssue[];
            try {
                rows = behaviorDraftIssues(library, 'map', 'behaviors', project);
                warnings.push(...rows);
            } catch (error) {
                rows = failed(error);
                errors.push(...rows);
            }
            if (both) for (const row of rows) checkOnly.add(row);
        }
    }
    validateVariantBehaviors(project, errors);
    if (project.audio !== undefined)
        try {
            readCustomSounds(project.audio);
        } catch (error) {
            rethrowUnready(error);
            errors.push(resourceIssue('audio', error));
        }
    if (project.images !== undefined)
        try {
            readCustomImages(project.images);
        } catch (error) {
            rethrowUnready(error);
            errors.push(issue('game_document', 'images', {detail: errorMessage(error)}));
        }
    if (project.animations !== undefined)
        try {
            readCustomAnimations(project.animations);
        } catch (error) {
            rethrowUnready(error);
            errors.push(resourceIssue('animations', error));
        }
    for (const path of zoneEventIssues(project)) errors.push(issue('game_document', 'zoneEvents', {detail: path}));
    for (const path of roomLinkIssues(project)) errors.push(issue('game_document', 'roomLinks', {detail: path}));
    if (purpose !== 'resource-read' && project.balance !== undefined)
        for (const path of balanceSettingsIssues(project.balance)) errors.push(issue('balance_settings', path, {detail: path}));
    try {
        validateNativeAuthoring(project);
    } catch (error) {
        rethrowUnready(error);
        errors.push(resourceIssue('native', error));
    }
    const collections = ['zones', 'rooms', 'doors', 'pickups'] as const;
    for (const field of collections) array(project[field], field, field, errors);
    if (!collections.every(field => Array.isArray(project[field]))) return finish();
    if (project.rooms.length > ROOM_LIMIT) warnings.push(issue('room_limit', 'rooms', {limit: ROOM_LIMIT}));
    const minimumZones = 1;
    if (project.zones.length < minimumZones) errors.push(issue('zone_limit', 'zones', {min: minimumZones, max: ZONE_LIMIT}));
    else if (project.zones.length > ZONE_LIMIT) warnings.push(issue('zone_limit', 'zones', {min: minimumZones, max: ZONE_LIMIT}));

    const zoneIds = uniqueIds(project.zones, 'zones', errors);
    const roomIds = uniqueIds(project.rooms, 'rooms', errors);
    const doorIds = uniqueIds(project.doors, 'doors', errors);
    const pickupIds = uniqueIds(project.pickups, 'pickups', errors);
    validateLevelObjects(project, errors, warnings);
    validateVariables(project, errors);
    validateFeatures(project, errors, purpose);
    if (purpose !== 'resource-read') validateMounts(project, errors, warnings);
    validateTriggerZones(project, errors, warnings);
    if (project.botSlots !== undefined)
        for (const problem of botSlotsProblems(project.botSlots)) errors.push(issue('game_document', 'botSlots', {detail: botSlotProblemText(problem)}));
    if (project.carryOnBack !== undefined)
        for (const problem of carryOnBackProblems(project.carryOnBack))
            errors.push(issue('game_document', 'carryOnBack', {detail: carryOnBackProblemText(problem)}));
    if (project.teleportAreas !== undefined)
        try {
            validateTeleportAreas(project.teleportAreas, new Set(project.rooms.map(room => room.id)));
        } catch (error) {
            rethrowUnready(error);
            errors.push(issue('game_document', 'teleportAreas', {detail: errorMessage(error)}));
        }
    validateInteractionPoints(project, errors, warnings);
    validatePlacedModels(
        project,
        errors,
        warnings,
        row => {
            if (purpose === 'check') {
                errors.push(row);
                if (both) checkOnly.add(row);
            }
            if (purpose !== 'check' || both) {
                const note = {...row};
                warnings.push(note);
                if (both) readOnly.add(note);
            }
        },
        incremental ? validationUnits.modelSources : undefined
    );
    validateSystemObjects(project, errors);
    validateWaves(project, errors, zoneIds, roomIds);
    validateScoutWaves(project, errors);
    errors.push(...waveAssignmentIssues(project).map(problem => issue(problem.code, problem.path)));
    validateScanCoverage(project, errors, warnings);
    validateRuleCounts(project, errors);
    validateJourneyCountdownLabels(project, errors);
    validateDimensionLandings(project, errors);
    globallyUniqueIds(project, errors);

    const environmentValidation = validateEnvironment(project.environment);
    for (const value of environmentValidation.errors) {
        const normalized: MapIssue = {
            code: value.code,
            path: value.path ? `environment.${value.path}` : 'environment',
            params: value.params ?? {},
            objectIds: [],
            roomIds: []
        };
        normalized.message = formatEnvironmentIssue({code: normalized.code, path: normalized.path, params: normalized.params}, 'zh');
        errors.push(normalized);
    }
    for (const [index, zone] of project.zones.entries()) {
        const path = `zones[${index}]`;
        if (
            !fields(
                zone,
                [
                    'id',
                    'name',
                    'tags',
                    'enemies',
                    'layoutId',
                    'parentZoneId',
                    'entryDoorId',
                    'nativeFields',
                    'light',
                    'globalLight',
                    'doorBuild',
                    'scoutWave',
                    'size',
                    'graphAt'
                ],
                path,
                errors
            )
        )
            continue;
        if (zone.name !== undefined) validText(zone.name, 'name', `${path}.name`, errors);
        if (
            zone.graphAt !== undefined &&
            fields(zone.graphAt, ['x', 'y'], `${path}.graphAt`, errors) &&
            !(Number.isFinite(zone.graphAt.x) && Number.isFinite(zone.graphAt.y))
        )
            errors.push(issue('number', `${path}.graphAt`, {field: 'graphAt'}, [zone.id]));
        if (zone.globalLight !== undefined)
            for (const code of globalLightProblems(zone.globalLight, true))
                errors.push({code: 'environment.global_light.' + code, path: path + '.globalLight', params: {}, objectIds: [zone.id], roomIds: []});
        if (zone.doorBuild !== undefined && fields(zone.doorBuild, ['openAtStart', 'flipSecurity', 'weakLock'], `${path}.doorBuild`, errors)) {
            const build = zone.doorBuild as Record<string, unknown>;
            for (const key of ['openAtStart', 'flipSecurity'])
                if (build[key] !== undefined && build[key] !== true) errors.push(issue('boolean', `${path}.doorBuild.${key}`, {field: key}, [zone.id]));
            if ((build.openAtStart || build.flipSecurity) && zone.parentZoneId === null)
                errors.push(issue('door_build_entrance', `${path}.doorBuild`, {}, [zone.id]));
            if (build.weakLock !== undefined && !isWeakLockType(build.weakLock))
                errors.push(issue('enum', `${path}.doorBuild.weakLock`, {field: 'weakLock', value: String(build.weakLock)}, [zone.id]));
        }
        validateTags(zone.tags, 'zone tags', `${path}.tags`, errors, [zone.id]);
        if (
            validText(zone.layoutId, 'layoutId', `${path}.layoutId`, errors, {id: true}) &&
            project.native?.layouts.length &&
            !project.native.layouts.some(layout => layout.id === zone.layoutId)
        )
            errors.push(issue('reference', `${path}.layoutId`, {field: 'layoutId', id: zone.layoutId}, [zone.id]));
        if (
            zone.parentZoneId !== null &&
            (!validText(zone.parentZoneId, 'parentZoneId', `${path}.parentZoneId`, errors, {id: true}) || !zoneIds.has(zone.parentZoneId))
        )
            errors.push(issue('reference', `${path}.parentZoneId`, {field: 'parentZoneId', id: zone.parentZoneId}, [zone.id], []));
        if (
            zone.entryDoorId !== null &&
            (!validText(zone.entryDoorId, 'entryDoorId', `${path}.entryDoorId`, errors, {id: true}) || !doorIds.has(zone.entryDoorId))
        )
            errors.push(issue('reference', `${path}.entryDoorId`, {field: 'entryDoorId', id: zone.entryDoorId}, [zone.id]));
        // 出生区域是树根：只有它没有父区域，也只有它没有入口门。
        if ((zone.parentZoneId === null) !== (zone.entryDoorId === null)) errors.push(issue('zone_parent_required', path, {field: 'entryDoorId'}, [zone.id]));
        if (zone.parentZoneId !== null) {
            const parent = project.zones.find(value => isRecord(value) && value.id === zone.parentZoneId);
            if (parent && parent.layoutId !== zone.layoutId)
                errors.push(issue('reference', `${path}.parentZoneId`, {field: 'parentZoneId', id: zone.parentZoneId}, [zone.id]));
        }
        if (array(zone.enemies, 'zone enemies', `${path}.enemies`, errors)) {
            // 行 id 在区域里唯一，`globallyUniqueIds` 再要求整个工程唯一：编译身份按 id 分配。
            uniqueIds(zone.enemies, `${path}.enemies`, errors);
            for (const [enemyIndex, enemy] of zone.enemies.entries()) {
                const enemyPath = `${path}.enemies[${enemyIndex}]`;
                if (!fields(enemy, ['id', 'enemyId', 'count', 'typeId', 'role', 'groupType', 'placement', 'companions'], enemyPath, errors)) continue;
                // 同一区域里同类型的多行是各自独立的作者分组（MAP-RANDOM-CORE-0921），不按目标判重。
                validText(enemy.enemyId, 'enemyId', `${enemyPath}.enemyId`, errors, {max: 1024});
                if (enemy.typeId !== undefined) {
                    const typePath = `${enemyPath}.typeId`;
                    // 预算行只能指官方类型或工程里真实的作者变体：判定与导出共用 `budgetEnemyTarget`，
                    // 变体被删除/改名、或来源对不上这里的码与文案就是面板上看到的那一条。
                    const resolution = budgetEnemyTarget(project, enemy.typeId, enemy.enemyId);
                    if (resolution.problem) errors.push(issue(resolution.problem.code, typePath, resolution.problem.params));
                }
                // 名册认识的模型家族里没有一个类型能被游戏当敌人生成（都缺平衡或移动块）：预算行生成不出来。
                // 名册不认识的 id 仍然只是草稿：导出时才会指名它没有原版 Enemy 映射。
                else if (typeof enemy.enemyId === 'string' && familyEnemyTypes(enemy.enemyId).length && !familyPopulationType(enemy.enemyId))
                    errors.push(issue('enemy_budget_spawnable', `${enemyPath}.enemyId`, {enemyId: enemy.enemyId}));
                const count = typeof enemy.count === 'number' ? enemy.count : NaN;
                const enemyObjectId = typeof enemy.id === 'string' ? enemy.id : zone.id;
                if (!Number.isFinite(count) || count < 0) errors.push(issue('enemy_budget_count', `${enemyPath}.count`, {}, [zone.id, enemyObjectId]));
            }
        }
    }

    for (const [index, room] of project.rooms.entries()) {
        const path = `rooms[${index}]`;
        if (
            !fields(
                room,
                [
                    'build',
                    'connectors',
                    'id',
                    'name',
                    'zoneId',
                    'tags',
                    'tile',
                    'connection',
                    'size',
                    'items',
                    'enemySpawns',
                    'fixedItems',
                    'respawnSacks',
                    'dimensionLandings',
                    'sourcePrefab',
                    'sourceArea',
                    'reference',
                    'bindings',
                    'overrides',
                    'origin'
                ],
                path,
                errors
            )
        )
            continue;
        if (('build' in room || 'connectors' in room) && !blankRoomProjectionValid(room, incremental)) errors.push(issue('format.unsupported', path));
        // 位置只查存储形状（整数格加有限偏移、四分之一转）；离电梯多远、接没接上是 `layoutIssues` 的事，要门洞档案。
        if (
            room.tile !== undefined &&
            (!fields(room.tile, ['x', 'z', 'rotation', 'offsetX', 'offsetZ', 'altitude', 'areaSeeds'], `${path}.tile`, errors) || !isTileShape(room.tile))
        )
            errors.push(issue('room_tile', `${path}.tile`, {}, [room.id], [room.id]));
        else if (room.tile?.altitude !== undefined && (typeof room.tile.altitude !== 'number' || !Number.isFinite(room.tile.altitude)))
            errors.push(issue('room_tile_altitude', `${path}.tile.altitude`, {}, [room.id], [room.id]));
        // 个数与模块 Area 数是否一致要看模板，导出前在 `map-native-rules.ts` 逐格核对；这里只查形状。
        else if (room.tile?.areaSeeds !== undefined && !isAreaSeedList(room.tile.areaSeeds))
            errors.push(issue('room_tile_area_seeds', `${path}.tile.areaSeeds`, {max: AREA_SEED_MAX}, [room.id], [room.id]));
        if (room.reference !== undefined)
            try {
                validateMapRoomReference(room);
            } catch (error) {
                rethrowUnready(error);
                errors.push(issue('game_document', path + '.reference', {detail: errorMessage(error)}));
            }
        validText(room.name, 'room name', `${path}.name`, errors);
        validateTags(room.tags, 'room tags', `${path}.tags`, errors, [room.id], [room.id]);
        if (validText(room.zoneId, 'zoneId', `${path}.zoneId`, errors, {id: true}) && !zoneIds.has(room.zoneId))
            errors.push(issue('reference', `${path}.zoneId`, {field: 'zoneId', id: room.zoneId}, [room.id, room.zoneId], [room.id]));
        // 放置身份属于房间实例，即使房间定义尚未物化也必须在读取边界核对。
        if (room.fixedItems !== undefined && array(room.fixedItems, 'fixedItems', `${path}.fixedItems`, errors)) {
            uniqueIds(room.fixedItems, `${path}.fixedItems`, errors);
            for (const [itemIndex, item] of room.fixedItems.entries()) {
                const itemPath = `${path}.fixedItems[${itemIndex}]`;
                const own =
                    isRecord(item) && item.kind === 'door-key'
                        ? 'doorId'
                        : isRecord(item) && item.kind === 'container'
                          ? 'containerType'
                          : isRecord(item) && item.kind === 'bulkhead-controller'
                            ? null
                            : 'itemId';
                if (
                    !fields(
                        item,
                        [
                            'id',
                            'kind',
                            ...(isRecord(item) && isFixedTaskObject(item) ? ['role'] : own ? [own] : []),
                            'accepts',
                            'hideBody',
                            'group',
                            ...(isRecord(item) && item.kind === 'item' ? ['reference', 'objectiveCargo', 'startsOff'] : []),
                            'containerId',
                            ...(isRecord(item) && item.kind === 'container' ? ['taskItemsOnly', 'lock'] : []),
                            'position',
                            'yaw',
                            'amount'
                        ],
                        itemPath,
                        errors
                    )
                )
                    continue;
                for (const problem of fixedItemProblems(project, item, null, itemPath))
                    if (problem.code !== 'id')
                        (problem.severity === 'warning' || mapPlacementExportBlockingWarningCodes.has(problem.code) ? warnings : errors).push(
                            issue(problem.code, problem.path, problem.params, [item.id, room.id], [room.id])
                        );
            }
        }
        // 存档里的房间只有引用：部件、尺寸与来源身份由解析出的定义给出，不在这里重复校验。
        if ('overrides' in room) {
            if (room.reference === undefined)
                errors.push(issue('game_document', path, {detail: 'A stored room instance needs its locked reference'}, [room.id]));
            continue;
        }
        if (room.sourcePrefab !== undefined) validText(room.sourcePrefab, 'sourcePrefab', `${path}.sourcePrefab`, errors, {max: 1024});
        if (room.sourceArea !== undefined && fields(room.sourceArea, ['prefab', 'path'], `${path}.sourceArea`, errors)) {
            validText(room.sourceArea.prefab, 'prefab', `${path}.sourceArea.prefab`, errors, {max: 1024});
            validText(room.sourceArea.path, 'path', `${path}.sourceArea.path`, errors, {max: 2048});
        }
        if (vector(room.size, 'room size', `${path}.size`, errors, 'positive') && room.size.some(axis => axis > ROOM_SIZE_LIMIT))
            errors.push(issue('vector', `${path}.size`, {field: 'room size'}));
        if (array(room.items, 'items', `${path}.items`, errors)) {
            uniqueIds(room.items, `${path}.items`, errors);
            for (const [itemIndex, item] of room.items.entries()) {
                const itemPath = `${path}.items[${itemIndex}]`;
                if (!fields(item, ['id', 'assetId', 'position', 'rotation', 'scale', 'geometryTransform', 'dependency'], itemPath, errors)) continue;
                if (item.dependency !== undefined) errors.push(issue('reference', itemPath, {field: 'model dependency', id: item.assetId}));
                if ('geometryTransform' in item) {
                    const m = item.geometryTransform;
                    if (!Array.isArray(m) || m.length !== 16 || !m.every(Number.isFinite) || m[3] !== 0 || m[7] !== 0 || m[11] !== 0 || m[15] !== 1)
                        errors.push(issue('geometry_matrix', `${itemPath}.geometryTransform`));
                }
                validText(item.assetId, 'assetId', `${itemPath}.assetId`, errors, {id: true});
                vector(item.position, 'item position', `${itemPath}.position`, errors);
                vector(item.rotation, 'item rotation', `${itemPath}.rotation`, errors);
                vector(item.scale, 'item scale', `${itemPath}.scale`, errors, 'nonzero');
            }
        }
        // 定点敌人与区域随机预算解耦（point-placement §8.4）：这里只查它自己的字段，不看区域预算行。
        if (array(room.enemySpawns, 'enemySpawns', `${path}.enemySpawns`, errors)) {
            uniqueIds(room.enemySpawns, `${path}.enemySpawns`, errors);
            for (const [enemyIndex, enemy] of room.enemySpawns.entries()) {
                const enemyPath = `${path}.enemySpawns[${enemyIndex}]`;
                if (!fields(enemy, ['id', 'enemyId', 'typeId', 'intent', 'position', 'yaw', 'scoutWave'], enemyPath, errors)) continue;
                validText(enemy.enemyId, 'enemyId', `${enemyPath}.enemyId`, errors, {max: 1024});
                for (const problem of fixedEnemyProblems(enemy, enemyPath, project, room))
                    if (problem.code !== 'id') errors.push(issue(problem.code, problem.path, problem.params, [enemy.id, room.id], [room.id]));
            }
        }
        validateRespawnSacks(room, path, errors);
    }

    // 连接只在其余都没错时查：两份一起算时按各自的错误判，只给还干净的那份。
    const clean = purposes.filter(name => errors.every(row => (name === 'check' ? readOnly : checkOnly).has(row)));
    if (clean.length)
        for (const problem of roomConnectionIssues(project)) {
            const row = issue('game_document', 'rooms.connection', {detail: problem.message}, problem.roomIds, problem.roomIds);
            errors.push(row);
            if (clean.length < purposes.length) (clean[0] === 'check' ? checkOnly : readOnly).add(row);
        }

    const declaredDoors = new Map<string, string>();
    for (const [index, zone] of project.zones.entries()) {
        if (!isRecord(zone) || typeof zone.entryDoorId !== 'string') continue;
        const owner = declaredDoors.get(zone.entryDoorId);
        if (owner) errors.push(issue('door_contract', `zones[${index}].entryDoorId`, {field: 'entryDoorId'}, [owner, zone.id, zone.entryDoorId]));
        else declaredDoors.set(zone.entryDoorId, zone.id);
    }

    for (const [index, door] of project.doors.entries()) {
        const path = `doors[${index}]`;
        if (!fields(door, ['id', 'name', 'sealed', 'keyRequired', 'power', 'keyId', 'lockText', 'locks'], path, errors)) continue;
        validText(door.name, 'door name', `${path}.name`, errors);
        if (door.locks !== undefined && doorLockProblems(door.locks).length) errors.push(issue('door_contract', path, {}, [door.id]));
        if (door.lockText !== undefined && fields(door.lockText, ['kind', 'text'], `${path}.lockText`, errors)) {
            const lock = door.lockText as Record<string, unknown>;
            if (lock.kind === 'custom') {
                try {
                    readTextResource(lock.text);
                } catch {
                    errors.push(issue('text', `${path}.lockText.text`, {field: 'lockText'}, [door.id]));
                }
            } else if (lock.kind !== 'terminal' || lock.text !== undefined)
                errors.push(issue('unknown_field', `${path}.lockText`, {field: 'lockText'}, [door.id]));
        }
        for (const field of ['sealed', 'keyRequired'])
            if (typeof door[field] !== 'boolean') errors.push(issue('boolean', `${path}.${field}`, {field}, [door.id]));
        const key = project.pickups.find(value => value.id === door.keyId);
        if (door.keyId !== null && !pickupIds.has(door.keyId))
            errors.push(issue('reference', `${path}.keyId`, {field: 'keyId', id: door.keyId}, [door.id, door.keyId]));
        if (door.power !== null) {
            if (!fields(door.power, ['cellCount', 'candidateZoneIds'], `${path}.power`, errors)) continue;
            if (!Number.isInteger(door.power.cellCount) || door.power.cellCount < 0 || door.power.cellCount > 2147483647)
                errors.push(issue('number', `${path}.power.cellCount`, {field: 'cellCount'}, [door.id]));
            if (array(door.power.candidateZoneIds, 'candidateZoneIds', `${path}.power.candidateZoneIds`, errors)) {
                uniqueReferences(door.power.candidateZoneIds, 'candidateZoneIds', `${path}.power.candidateZoneIds`, errors);
                door.power.candidateZoneIds.forEach((id: string, i) => validText(id, 'zoneId', `${path}.power.candidateZoneIds[${i}]`, errors, {id: true}));
            }
        }
        // 门必须真的能开：钥匙门要有钥匙拾取物，其它条件组合才是草稿。
        const contract = door.keyRequired ? key?.kind === 'key' : door.keyId === null;
        if (!contract) warnings.push(issue('door_contract', path, {}, door.keyId ? [door.id, door.keyId] : [door.id]));
        if (!declaredDoors.has(door.id)) warnings.push(issue('door_unattached', path, {}, [door.id]));
    }

    for (const [index, pickup] of project.pickups.entries()) {
        const path = `pickups[${index}]`;
        if (!fields(pickup, ['id', 'name', 'kind', 'candidateZoneIds'], path, errors)) continue;
        validText(pickup.name, 'pickup name', `${path}.name`, errors);
        if (pickup.kind !== 'key') errors.push(issue('enum', `${path}.kind`, {field: 'pickup kind', value: pickup.kind}, [pickup.id]));
        if (!array(pickup.candidateZoneIds, 'candidateZoneIds', `${path}.candidateZoneIds`, errors)) continue;
        uniqueReferences(pickup.candidateZoneIds, 'candidateZoneIds', `${path}.candidateZoneIds`, errors);
        pickup.candidateZoneIds.forEach((id: string, i) => validText(id, 'zoneId', `${path}.candidateZoneIds[${i}]`, errors, {id: true}));
    }

    if (project.entryRoomId === null) warnings.push(issue('entry_missing', 'entryRoomId'));
    else if (!roomIds.has(project.entryRoomId)) errors.push(issue('entry_missing', 'entryRoomId', {}, [], [project.entryRoomId]));
    else {
        const entry = project.rooms.find(room => isRecord(room) && room.id === project.entryRoomId);
        const entryZone = project.zones.find(zone => isRecord(zone) && zone.id === entry?.zoneId);
        if (entryZone && entryZone.parentZoneId !== null) errors.push(issue('entry_missing', 'entryRoomId', {}, [entryZone.id], [project.entryRoomId]));
        if (entryZone)
            for (const zone of project.zones.filter(
                value => isRecord(value) && value.layoutId === entryZone.layoutId && value.parentZoneId === null && value.id !== entryZone.id
            ))
                errors.push(issue('zone_parent_required', `zones[${project.zones.indexOf(zone)}]`, {field: 'parentZoneId'}, [zone.id]));
    }
    if (project.extraction === null) warnings.push(issue('exit_missing', 'extraction'));
    else
        for (const problem of extractionShapeProblems(project.extraction, roomIds))
            errors.push(issue(problem.code, problem.path, problem.params, [], problem.code === 'extraction_room' ? [String(problem.params.room)] : []));
    for (const problem of entryLandingShapeProblems(project.entryLanding, roomIds))
        errors.push(issue(problem.code, problem.path, problem.params, [], problem.code === 'entry_landing_room' ? [String(problem.params.room)] : []));
    return finish();
}

function isMapProjectEnvelope(value: unknown): value is MapProject {
    return (
        isRecord(value) &&
        Array.isArray(value.zones) &&
        Array.isArray(value.rooms) &&
        Array.isArray(value.doors) &&
        Array.isArray(value.pickups) &&
        (value.extraction === null || isRecord(value.extraction)) &&
        (value.entryLanding === undefined || isRecord(value.entryLanding)) &&
        Array.isArray(value.levelObjects) &&
        Array.isArray(value.variables) &&
        Array.isArray(value.features) &&
        Array.isArray(value.mounts) &&
        isRecord(value.environment)
    );
}

/** Validates a loaded or published project at its trust boundary without changing the caller's document. */
export function readMapProject(value: unknown, path = 'map project'): MapProject {
    assertForgeJson(value, path);
    if (!isMapProjectEnvelope(value)) throw new Error(t('authoringMessages.englisherrors.mapFileInvalid'));
    const raw = withDecodedRoomLibrary(clone(value));
    const project = normalizeStartLanding(normalizeFixedEnemyIntents(migrateProjectCoordinates(projectMapRooms(raw))), String(raw.id));
    const validation = validateProject(project, 'read');
    if (!validation.valid) throw mapProjectReadError(validation.errors);
    return project;
}
export function parseProject(json: string) {
    // 手写导入文件最常见的两类错（尾逗号、注释）在这里换成人能读的行列号：解析器只报位置。
    const parsed = importJsonDiagnostics(json, getLanguage());
    if (!parsed.ok) throw new Error(parsed.message);
    const raw = parsed.value;
    assertStoredRoomDocument(raw);
    if (!isMapProjectEnvelope(raw)) throw new Error(t('authoringMessages.englisherrors.mapFileInvalid'));
    // 解析只做结构校验：房间实例是引用，定义的核对发生在按引用解析之后。
    const project = normalizeStartLanding(normalizeFixedEnemyIntents(migrateProjectCoordinates(projectMapRooms(withDecodedRoomLibrary(raw)))), String(raw.id));
    const validation = validateProject(project, 'read');
    if (!validation.valid) throw mapProjectReadError(validation.errors);
    const restored = clone(project);
    return restored;
}

export type {MapRoom, MapZone, MapDoor};
