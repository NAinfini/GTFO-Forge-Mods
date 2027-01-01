import {formatVersion} from '../forge-version.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {reconcileScanCoverageRows} from './map-scan-coverage.ts';
import {releaseRemovedPlacements} from './map-fixed-ownership.ts';
import type {MapProject, MapZone, NativeAuthoring, NativeBlock, NativeMapProject} from './map-types.ts';
import {blockFor, nativeDataBlock} from './map-native-lookup.ts';
import {gameTypes, nativeDependencies, walkReferences} from './map-native-references.ts';
import {isNativeBlock, nativeNumber, nativeObject, nativeObjects, nativeString} from './map-native-values.ts';
import type {NativeDataBlock, NativeEditingDocument, NativeGameData, NativeGameDocument} from './map-native-types.ts';
import {
    assignNativeAuthorIds,
    decodeNativeFields,
    encodeNativeFields,
    copyNativeAuthoredValue,
    stripNativeAuthorIds,
    type NativeBindings
} from './map-native-codec.ts';
import {editAuthoredNativeGame, nativeOwnedFields, nativeGeneratedEnemyGroupFields, canvasProgressionPuzzleFields} from './map-native-ownership.ts';
import {dropWaveHostsOf} from './map-wave-data.ts';
import {objectiveReference, objectiveLayerKeys, type ObjectiveContext} from './map-native-objective-context.ts';
import {newNativeObjective} from './map-native-objective-default.ts';
import {nativeBlockIdentity} from './map-native-identity.ts';
import type {RuntimeZoneCoordinates} from './map-balance-report.ts';
import {deepCopyForgeJson, isImmutableForgeJson, isRecord, jsonDigest, jsonEqual} from '../json.ts';
import type {JsonValue} from '../contracts.ts';
import {validateEnemySourceStamp} from '../enemy/enemy-source.ts';
import {enemyNativeExportIssues} from '../enemy/enemy-native-blocks.ts';
import {enemyProfileCompatibilityIssues} from '../enemy/enemy-material-compatibility.ts';
import {officialEnemyType} from './map-enemy-mounts.ts';
import {validateNativeMapFieldValues} from './map-native-field-validation.ts';
import {spawnRequirementsSchema} from '../spawn-space.ts';
import {readCustomSounds} from '../custom-sound.ts';
import {readCustomAnimations} from '../custom-animation.ts';
import {withEnemyName} from '../enemy/enemy-actions.ts';
import {nativeCompilerBasePreset, resolveNativeEnemyPopulation} from './map-native-population.ts';
import {zoneEnemyPopulationRows, saveZoneEnemyPopulation} from './map-zone-population.ts';
import {snapshotMapProject} from './map-room-references.ts';
import {nativeTextResources, restoreNativeTextResources, registerNativeTextResources} from './map-native-text.ts';
import {nameLiteral} from '../text-resource.ts';

// Edits may copy values out of an editor draft, which structuredClone cannot read.
const clone = deepCopyForgeJson;
/** 陈旧判据里的工程指纹。`waves`（波次库）、`waveHosts`（每个宿主的有序波次列表）、`waveStarts`（列表里每条的开始时机）、`scanCoverage`（扫描覆盖）与 `audio`
 *  是**库写入**的字段：`createWave` / `assignWaves` / `deleteWave` / `ownScan` / `setScanCoverage` 在编辑 draft 的同时
 *  改在工程上（`waveHosts` 是宿主列表在原生投影之外的那一半，必须和投影同一笔提交），`audio` 由效果编码同样写在工程上，
 *  再随同一次 `submitNativeEdit` 写回，所以它们和视图属于同一个事务，不能当陈旧判据。其余工程字段改了才算视图过期。
 *  `roomLibrary` 也不进指纹：档案按内容寻址，房间上的引用已经钉住它用到的每一份定义，档案本身可达几十兆，
 *  每个登记的视图都留一份它的文本会把一次整份检查的内存撑到数 GB。 */
function revisionProject(project: MapProject): string {
    const {
        waves: _waves,
        waveHosts: _waveHosts,
        waveStarts: _waveStarts,
        scanCoverage: _scanCoverage,
        audio: _audio,
        zoneEvents: _zoneEvents,
        roomLibrary: _roomLibrary,
        rooms,
        ...rest
    } = project;
    // 零件清单与零件绑定占去几乎全部文本，用摘要代替。
    return JSON.stringify([rest, rooms.map(room => ({...room, items: jsonDigest(room.items), bindings: jsonDigest(room.bindings)}))]);
}
const nativeViews = new WeakMap<object, {project: string; view: string; resourceBase?: NativeBlock}>();
export function registerNativeView(project: MapProject, view: NativeEditingDocument, resourceBase?: NativeBlock): NativeEditingDocument {
    nativeViews.set(view, {project: revisionProject(project), view: JSON.stringify(view), resourceBase: resourceBase && clone(resourceBase)});
    return view;
}
/** Serialized with a compiled level so a cache/worker can restore the same edit gate. */
export function nativeViewResourceBase(view: NativeEditingDocument): NativeBlock | undefined {
    const state = nativeViews.get(view);
    if (!state) throw Error('Native compilation view is not registered');
    return state.resourceBase && clone(state.resourceBase);
}
const layoutKeys = ['LevelLayoutData', 'SecondaryLayout', 'ThirdLayout'] as const;
export const canvasZoneFields = [
    'LocalIndex',
    'BuildFromLocalIndex',
    'CustomGeomorph',
    'SubComplex',
    'CoverageMinMax',
    'IgnoreRandomGeomorphRotation',
    'StartPosition',
    'StartExpansion',
    'ZoneExpansion'
];
const canvasLevelPaths = [
    ['MainLayerData', 'ObjectiveData', 'WinCondition'],
    ['Expedition', 'FogSettings']
];
const remove = (value: NativeBlock, path: readonly (string | number)[]): void => {
    let parent: object = value;
    for (const key of path.slice(0, -1)) {
        const child = Reflect.get(parent, key);
        if (child === null || typeof child !== 'object') return;
        parent = child;
    }
    const key = path.at(-1);
    if (key !== undefined) Reflect.deleteProperty(parent, key);
};
export const emptyNativeAuthoring = (): NativeAuthoring => ({
    tier: 'A',
    source: null,
    levelFields: {MainLayerData: {ObjectiveData: {DataBlockId: {$ref: 'block', id: 'objective:main'}, ZonePlacementDatas: []}}},
    layouts: [{id: 'layout:main', layer: 0, dimensionId: null, rootZoneId: null, fields: {}}],
    blocks: [{id: 'objective:main', type: 'WardenObjective', sourceId: 12, fields: newNativeObjective()}],
    dimensions: []
});

export function createObjective(project: MapProject, context: ObjectiveContext, type: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15) {
    validateNativeAuthoring(project);
    if (![0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].includes(type)) throw Error(t('authoringMessages.englisherrors.objectiveLayer'));
    const layout = project.native.layouts.find(candidate => candidate.layer === context.layer && !candidate.dimensionId);
    if (!layout) throw Error(t('authoringMessages.englisherrors.objectiveLayer'));
    const key = objectiveLayerKeys[context.layer];
    if (!key) throw Error(t('authoringMessages.englisherrors.objectiveLayer'));
    const layerFields = nativeObject(project.native.levelFields[key]) ?? {};
    project.native.levelFields[key] = layerFields;
    const reference = objectiveReference(project.native.levelFields, context),
        previous = nativeObject(reference?.DataBlockId);
    const owner = {id: 'objective:' + crypto.randomUUID(), type: 'WardenObjective', layoutId: layout.id, fields: newNativeObjective(type)};
    project.native.blocks.push(owner);
    if (reference) {
        reference.DataBlockId = {$ref: 'block', id: owner.id};
        reference.ZonePlacementDatas = [];
    } else layerFields.ObjectiveData = {DataBlockId: {$ref: 'block', id: owner.id}, ZonePlacementDatas: []};
    if (
        previous?.$ref === 'block' &&
        typeof previous.id === 'string' &&
        project.native.blocks.some(block => block.id === previous.id && block.type === 'WardenObjective')
    ) {
        const previousId = previous.id;
        const referenced = (value: unknown): boolean =>
            (isRecord(value) && ((value.$ref === 'block' && value.id === previousId) || Object.values(value).some(referenced))) ||
            (Array.isArray(value) && value.some(referenced));
        const others = {...project.native, blocks: project.native.blocks.filter(block => block.id !== previousId)};
        if (!referenced([others, ...project.zones.map(zone => zone.nativeFields)])) {
            project.native.blocks = project.native.blocks.filter(block => block.id !== previousId);
            dropWaveHostsOf(project, previousId);
        }
    }
    return owner;
}
/** Stored levels carried a `native.presetId` that never followed the tier and was not read: every level compiles on the fixed
 *  base ({@link nativeCompilerBasePreset}). Reading drops it. */
export function withoutStoredPreset<T extends MapProject>(project: T): T {
    const native = project.native as (NativeAuthoring & {presetId?: unknown}) | undefined;
    if (!isRecord(native) || !('presetId' in native)) return project;
    const {presetId: _presetId, ...rest} = native;
    return {...project, native: rest};
}
export function initializeNativeAuthoring(project: MapProject) {
    const result = clone(project);
    result.format = 'gtfo-forge-map';
    result.native ??= emptyNativeAuthoring();
    for (const zone of result.zones) {
        zone.layoutId ??= 'layout:main';
        zone.nativeFields ??= {};
        if (zone.parentZoneId === undefined) zone.parentZoneId = null;
        if (zone.entryDoorId === undefined) zone.entryDoorId = null;
    }
    return result;
}

export function bindNativeTerminals(project: {zones: readonly Pick<MapZone, 'id' | 'nativeFields'>[]}, bindings: NativeBindings) {
    bindings.terminals = {};
    for (const zone of project.zones) {
        if (zone.nativeFields.TerminalPlacements !== undefined && !Array.isArray(zone.nativeFields.TerminalPlacements))
            throw Error(t('authoringMessages.englisherrors.authoringData'));
        for (const [index, terminal] of nativeObjects(zone.nativeFields.TerminalPlacements).entries()) {
            const authorId = nativeString(terminal.authorId);
            if (!authorId) continue;
            if (bindings.terminals[authorId]) throw Error(t('authoringMessages.englisherrors.authoringData'));
            bindings.terminals[authorId] = {zoneId: zone.id, index};
        }
    }
}
const validatedNativeInputs = new WeakMap<NativeAuthoring, readonly {layoutId: string; fields: NativeBlock}[]>();
export function validateNativeAuthoring(project: MapProject): asserts project is NativeMapProject {
    const n = project.native;
    const cached = n && validatedNativeInputs.get(n);
    if (
        cached &&
        Array.isArray(project.zones) &&
        cached.length === project.zones.length &&
        cached.every((zone, index) => {
            const current = project.zones[index];
            return (
                isRecord(current) &&
                Object.getOwnPropertyDescriptor(current, 'layoutId')?.value === zone.layoutId &&
                Object.getOwnPropertyDescriptor(current, 'nativeFields')?.value === zone.fields
            );
        })
    )
        return;
    if (
        !n ||
        !['A', 'B', 'C', 'D', 'E'].includes(n.tier) ||
        !(n.source === null || isNativeBlock(n.source)) ||
        !Array.isArray(n.layouts) ||
        !Array.isArray(n.blocks) ||
        !Array.isArray(n.dimensions) ||
        !isNativeBlock(n.levelFields)
    )
        throw Error(t('authoringMessages.englisherrors.authoringData'));
    if (Object.keys(n).some(key => !['tier', 'source', 'levelFields', 'layouts', 'blocks', 'dimensions'].includes(key)))
        throw Error(t('authoringMessages.englisherrors.authoringData'));
    const ids = new Set<string>();
    for (const owner of [...n.layouts, ...n.blocks, ...n.dimensions]) {
        if (typeof owner.id !== 'string' || ids.has(owner.id)) throw Error(t('authoringMessages.englisherrors.authoringData'));
        ids.add(owner.id);
    }
    for (const layout of n.layouts) {
        if (
            Object.keys(layout).some(key => !['id', 'layer', 'dimensionId', 'rootZoneId', 'fields'].includes(key)) ||
            ![0, 1, 2].includes(layout.layer) ||
            !layout.fields ||
            'Zones' in layout.fields ||
            'persistentID' in layout.fields
        )
            throw Error(t('authoringMessages.englisherrors.authoringData'));
        // 区域编号与生成字段属于画布，由房间与连接推出。
        for (const zone of project.zones.filter(z => z.layoutId === layout.id)) {
            if (!zone.nativeFields || typeof zone.nativeFields !== 'object') throw Error(t('authoringMessages.englisherrors.authoringData'));
            zoneEnemyPopulationRows(zone);
            if (canvasZoneFields.some(key => key in zone.nativeFields)) throw Error(t('authoringMessages.englisherrors.authoringData'));
            const puzzle = nativeObject(zone.nativeFields.ProgressionPuzzleToEnter);
            if (puzzle && canvasProgressionPuzzleFields.some(key => key in puzzle)) throw Error(t('authoringMessages.englisherrors.authoringData'));
        }
    }
    if (project.zones.some(z => typeof z.layoutId !== 'string' || !z.nativeFields)) throw Error(t('authoringMessages.englisherrors.authoringData'));
    for (const zone of project.zones) validateNativeMapFieldValues(zone.nativeFields, 'ExpeditionZoneData');
    for (const path of canvasLevelPaths) {
        let value: JsonValue | undefined = n.levelFields;
        for (const key of path) value = nativeObject(value)?.[key];
        if (value !== undefined) throw Error(t('authoringMessages.englisherrors.authoringData'));
    }
    const descriptive = nativeObject(n.levelFields.Descriptive);
    if (
        layoutKeys.some(
            (key, layer) =>
                key in n.levelFields &&
                (layer === 0 ||
                    n.layouts.some(layout => layout.layer === layer && !layout.dimensionId) ||
                    n.levelFields[layer === 1 ? 'SecondaryLayerEnabled' : 'ThirdLayerEnabled'] !== false)
        ) ||
        'DimensionDatas' in n.levelFields ||
        descriptive?.PublicName !== undefined
    )
        throw Error(t('authoringMessages.englisherrors.authoringData'));
    for (const block of n.blocks) {
        if (!gameTypes.includes(block.type) || ['Rundown', 'LevelLayout'].includes(block.type) || !block.fields || 'persistentID' in block.fields)
            throw Error(t('authoringMessages.englisherrors.authoringData'));
        validateNativeMapFieldValues(block.fields, block.type);
        if (block.type === 'Enemy') {
            const issues = [
                ...enemyNativeExportIssues({...block.fields, persistentID: block.sourceId ?? 0}),
                ...enemyProfileCompatibilityIssues(block.fields, block.profile)
            ];
            if (issues.length) throw Error(issues.join('; '));
        }
        if ('spawnRequirements' in block.fields) throw Error(t('authoringMessages.englisherrors.authoringData'));
        if ('enemySource' in block.fields) throw Error(t('authoringMessages.englisherrors.authoringData'));
        if (
            (block.behaviors !== undefined ||
                block.profile !== undefined ||
                block.audio !== undefined ||
                block.animations !== undefined ||
                block.enemySource !== undefined ||
                block.spawnRequirements !== undefined) &&
            block.type !== 'Enemy'
        )
            throw Error(t('authoringMessages.englisherrors.authoringData'));
        // 地图收敌人块的入口：带字节的音频与动作在这里按唯一读法核对 revision，对不上时点名这只敌人。
        withEnemyName(String(block.fields.name ?? block.id), () => {
            if (block.audio !== undefined) readCustomSounds(block.audio);
            if (block.animations !== undefined) readCustomAnimations(block.animations);
        });
        if (block.spawnRequirements !== undefined) spawnRequirementsSchema.parse(block.spawnRequirements);
        if (block.enemySource !== undefined) {
            validateEnemySourceStamp(block.enemySource, block.id);
            if (!officialEnemyType(block.sourceId)) throw Error(t('authoringMessages.englisherrors.authoringData'));
        }
    }
    let nodes = 0;
    const authorIds = new Set<string>();
    const inspect = (value: unknown, depth = 0): void => {
        if (++nodes > 500000) throw Error(t('authoringMessages.englisherrors.authoringTooLarge'));
        if (isRecord(value) && value.authorId !== undefined) {
            if (typeof value.authorId !== 'string' || authorIds.has(value.authorId)) throw Error(t('authoringMessages.englisherrors.authoringData'));
            authorIds.add(value.authorId);
        }
        if (depth > 40) throw Error(t('authoringMessages.englisherrors.authoringTooLarge'));
        if (typeof value === 'number' && !Number.isFinite(value)) throw Error(t('authoringMessages.englisherrors.authoringData'));
        if (value !== null && typeof value === 'object')
            for (const [key, child] of Object.entries(value)) {
                if (['__proto__', 'constructor', 'prototype', 'game', 'baseline'].includes(key))
                    throw Error(t('authoringMessages.englisherrors.authoringData'));
                inspect(child, depth + 1);
            }
    };
    inspect([n, ...project.zones.map(zone => zone.nativeFields)]);
    if (
        isImmutableForgeJson(n) &&
        project.zones.every(
            zone =>
                isImmutableForgeJson(zone.nativeFields) &&
                Object.getOwnPropertyDescriptor(zone, 'layoutId')?.value === zone.layoutId &&
                Object.getOwnPropertyDescriptor(zone, 'nativeFields')?.value === zone.nativeFields
        )
    )
        validatedNativeInputs.set(
            n,
            project.zones.map(zone => ({layoutId: zone.layoutId, fields: zone.nativeFields}))
        );
}

/** 写时沿引用链向上复制：工程里的块编译后都换了编号，原版块里的数字引用仍指着原版。所以改过的块
 *  只要还被没进工程的原版块引用，就把那个原版块也复制进 `game.blocks`，再看谁引用它，直到关卡自己的引用。
 *  已在工程里的引用方编译时会改写成新编号，它自己也算改过，继续往上查它的原版引用方。没改动的块不复制。 */
export function copyEditedReferrers(game: NativeGameDocument, data: NativeGameData): void {
    const vanilla = (type: string, block: NativeDataBlock) => nativeDataBlock(data, type, block.persistentID);
    const edited = new Set(
        Object.entries(game.blocks).flatMap(([type, blocks]) =>
            blocks
                .filter(block => JSON.stringify(stripNativeAuthorIds(block)) !== JSON.stringify(vanilla(type, block)))
                .map(block => `${type}:${block.persistentID}`)
        )
    );
    if (!edited.size) return;
    const dependencies = nativeDependencies(game, data).blocks.filter(b => b.type !== 'LevelLayout');
    for (let grew = true; grew; ) {
        grew = false;
        for (const dependency of dependencies) {
            const token = `${dependency.type}:${dependency.id}`;
            if (edited.has(token)) continue;
            let hit = false;
            walkReferences(dependency.block, dependency.type, (type, id) => {
                if (edited.has(`${type}:${id}`)) hit = true;
            });
            if (!hit) continue;
            edited.add(token);
            grew = true;
            if (!game.blocks[dependency.type]?.some(b => b.persistentID === dependency.id)) (game.blocks[dependency.type] ??= []).push(clone(dependency.block));
        }
    }
}

/** 区域编号：每个布局按调用方给的 `moduleOrder`（`site/map-project.ts` 的 `zoneOrder`）排。
 *  `nativeStructuralBindings` 与 `nativeZoneCoordinates` 共用这一处；第二套编号就是把区的位姿放进别的区域。 */
function zoneIndexBindings(project: MapProject, moduleOrder: readonly string[]): Record<string, {layoutId: string; index: number}> {
    validateNativeAuthoring(project);
    const zones: Record<string, {layoutId: string; index: number}> = {};
    for (const layout of project.native.layouts) {
        const owned = project.zones.filter(zone => zone.layoutId === layout.id);
        const order = moduleOrder.filter(id => owned.some(zone => zone.id === id));
        if (order.length !== owned.length || new Set(order).size !== order.length) throw Error(t('authoringMessages.englisherrors.authoringData'));
        order.forEach((id, index) => (zones[id] = {layoutId: layout.id, index}));
    }
    return zones;
}

/** 工程里每个区域的原生三元定位（dimension / layer / localIndex）：区域编号走 `zoneIndexBindings`，
 *  层与维度取它自己的布局。地图编辑器与 `validateProject` 用它拼房间定位符；导出读的是编译后的同一组数
 *  （`site/map-package.ts` 的 `packageRoomLocators`），两边不会各算一份。 */
export function nativeZoneCoordinates(project: MapProject, {moduleOrder = []}: {moduleOrder?: readonly string[]} = {}): Map<string, RuntimeZoneCoordinates> {
    validateNativeAuthoring(project);
    const zones = zoneIndexBindings(project, moduleOrder),
        dimensions = new Map(project.native.dimensions.map(dimension => [dimension.id, dimension.index]));
    return new Map(
        project.zones.map(zone => {
            const binding = zones[zone.id],
                layout = project.native.layouts.find(row => row.id === zone.layoutId);
            if (!binding || !layout) throw Error(t('authoringMessages.mapNativeAuthoring.zone_layout_is_missing_15f252'));
            return [zone.id, {dimension: layout.dimensionId ? (dimensions.get(layout.dimensionId) ?? 0) : 0, layer: layout.layer, localIndex: binding.index}];
        })
    );
}

export function nativeStructuralBindings(
    project: MapProject,
    data: NativeGameData,
    {moduleOrder = [], used = new Set<string>()}: {moduleOrder?: string[]; used?: Set<string>} = {}
): NativeBindings {
    validateNativeAuthoring(project);
    const bindings: NativeBindings = {layouts: {}, zones: {}, blocks: {}, dimensions: {}};
    for (const dimension of project.native.dimensions) bindings.dimensions[dimension.id] = {index: dimension.index, static: true};
    for (const layout of project.native.layouts) {
        const dimension = layout.dimensionId ? bindings.dimensions[layout.dimensionId] : undefined;
        if (layout.dimensionId && !dimension) throw Error(t('authoringMessages.englisherrors.authoringData'));
        bindings.layouts[layout.id] = {id: nativeBlockIdentity('LevelLayout', layout.id, data, used), layer: layout.layer, dimension: dimension?.index ?? 0};
        if (dimension) dimension.static = false;
    }
    bindings.zones = zoneIndexBindings(project, moduleOrder);
    if (project.zones.some((zone: {layoutId: string | number}) => !bindings.layouts[zone.layoutId]))
        throw Error(t('authoringMessages.mapNativeAuthoring.zone_layout_is_missing_15f252'));
    for (const block of project.native.blocks) {
        const prefix = `generated:${block.type}:`;
        bindings.blocks[block.id] = {
            type: block.type,
            id: nativeBlockIdentity(block.type, block.id.startsWith(prefix) ? block.id.slice(prefix.length) : block.id, data, used),
            ...(block.sourceId === undefined ? {} : {sourceId: block.sourceId}),
            ...(block.layoutId ? {layoutId: block.layoutId} : {})
        };
    }
    // Profile references are outside native DataBlock fields, but belong to the same export closure.
    const spawningTypes: Record<string, string> = {
        Group: 'EnemyGroup',
        Population: 'EnemyPopulation',
        WaveSettings: 'SurvivalWaveSettings',
        WavePopulation: 'SurvivalWavePopulation'
    };
    for (const block of project.native.blocks) {
        if (block.type !== 'Enemy' || !block.profile) continue;
        const attacks = nativeObject(nativeObject(block.profile.blocks)?.['forge.enemySpawning'])?.Attacks;
        if (!Array.isArray(attacks)) continue;
        const references: {type: string; id: number}[] = [];
        for (const attack of attacks) {
            if (!isRecord(attack)) continue;
            const name = typeof attack.SourceName === 'string' ? attack.SourceName : project.name;
            for (const [field, type] of Object.entries(spawningTypes)) {
                const ref = attack[field];
                if (!isRecord(ref)) continue;
                const binding = ref.$ref === 'block' && typeof ref.id === 'string' ? bindings.blocks[ref.id] : undefined;
                if (Object.keys(ref).length !== 2 || !binding || binding.type !== type) throw Error(t('enemy.spawning.referenceInvalid', {name}));
                references.push({type, id: binding.id});
            }
        }
        if (references.length) bindings.blocks[block.id].profileReferences = references;
    }
    const generatedOwners = new Set(
        project.zones.flatMap(zone => zone.enemies.filter(budget => !!budget.count).map(budget => 'generated:EnemyGroup:' + budget.id))
    );
    bindings.privateEnemyGroups = project.native.blocks
        .filter(block => block.type === 'EnemyGroup' && generatedOwners.has(block.id))
        .map(block => {
            const binding = bindings.blocks[block.id];
            if (!binding) throw Error(t('authoringMessages.englisherrors.authoringData'));
            return binding.id;
        });
    bindNativeTerminals(project, bindings);
    return bindings;
}

/** Authoring indices resolve references; they do not assert a generated route or geometry. */
export function createNativeEditingView(project: MapProject, data: NativeGameData): NativeEditingDocument {
    validateNativeAuthoring(project);
    const layouts = project.native.layouts;
    const entryZone = project.rooms.find(room => room.id === project.entryRoomId)?.zoneId;
    const moduleOrder = project.zones.map(zone => zone.id).sort((a, b) => Number(b === entryZone) - Number(a === entryZone));
    const bindings = nativeStructuralBindings(project, data, {moduleOrder});
    const game = authoredNativeView(project, data, bindings);
    game.editingModuleLayouts = layouts.map(layout => {
        const binding = bindings.layouts[layout.id];
        if (!binding) throw Error(t('authoringMessages.englisherrors.authoringData'));
        return binding.id;
    });
    for (const layout of layouts) {
        const id = bindings.layouts[layout.id].id;
        (game.blocks.LevelLayout ??= []).push({
            ...encodeNativeFields(layout.fields, bindings),
            persistentID: id,
            Zones: project.zones
                .filter(zone => zone.layoutId === layout.id)
                .map(zone => ({...encodeNativeFields(zone.nativeFields, bindings), authorId: zone.id, LocalIndex: bindings.zones[zone.id].index}))
        });
        if (!layout.dimensionId) game.level[layoutKeys[layout.layer]] = id;
    }
    registerNativeTextResources(project, game, data);
    return registerNativeView(project, game);
}

function authoredNativeView(project: NativeMapProject, data: NativeGameData, bindings: NativeBindings): NativeEditingDocument {
    const n = project.native,
        game: NativeEditingDocument = {
            version: formatVersion,
            presetId: nativeCompilerBasePreset.id,
            tier: n.tier,
            level: encodeNativeFields(n.levelFields, bindings),
            blocks: {},
            bindings
        };
    const descriptive = nativeObject(game.level.Descriptive) ?? {};
    game.level.Descriptive = descriptive;
    descriptive.PublicName = nameLiteral(project);
    for (const key of layoutKeys) game.level[key] ??= 0;
    emitNativeDimensions(project, game);
    for (const block of n.blocks) {
        const binding = bindings.blocks[block.id];
        if (!binding) throw Error(t('authoringMessages.englisherrors.authoringData'));
        (game.blocks[block.type] ??= []).push({...encodeNativeFields(block.fields, bindings), persistentID: binding.id});
    }
    const population = resolveNativeEnemyPopulation(n, data, bindings);
    if (population.inherited && population.block) {
        const expedition = nativeObject(game.level.Expedition) ?? {};
        game.level.Expedition = expedition;
        expedition.EnemyPopulation = population.block.persistentID;
    }
    game.privateEnemyGroups = bindings.privateEnemyGroups;
    const mainLayer = nativeObject(game.level.MainLayerData),
        objectiveData = nativeObject(mainLayer?.ObjectiveData),
        mainId = nativeNumber(objectiveData?.DataBlockId);
    if (mainId === undefined || !Number.isInteger(mainId) || mainId <= 0 || !blockFor(game, data, 'WardenObjective', mainId))
        throw Error(t('authoringMessages.englisherrors.objectiveLayer'));
    return game;
}

/** Emit the authored dimension list after every owner has a binding. */
export function emitNativeDimensions(project: NativeMapProject, game: NativeEditingDocument): void {
    game.level.DimensionDatas = project.native.dimensions.map(d => ({...encodeNativeFields(d.fields, game.bindings), DimensionIndex: d.index}));
}

export function applyAuthoredNativeFields(project: NativeMapProject, game: NativeEditingDocument): NativeEditingDocument {
    const n = project.native,
        bindings: NativeBindings = game.bindings;
    bindNativeTerminals(project, bindings);
    const before = clone(game);
    const canvasEvents: {blockId: number; event: NativeBlock}[] = [];
    for (const block of game.blocks.WardenObjective ?? [])
        for (const event of nativeObjects(block.EventsOnElevatorLand))
            if (nativeString(event.authorId)?.startsWith('canvas:')) canvasEvents.push({blockId: block.persistentID, event: clone(event)});
    const merge = (target: NativeBlock, fields: NativeBlock): void => {
        for (const [key, value] of Object.entries(fields)) {
            const current = target[key];
            if (isNativeBlock(value) && isNativeBlock(current)) merge(current, value);
            else target[key] = clone(value);
        }
    };
    const levelFields = encodeNativeFields(n.levelFields, bindings);
    // The authored reference selects the one base population. The module
    // compiler emits a temporary population with its private budget rows added.
    const levelExpedition = nativeObject(levelFields.Expedition);
    if (game.rules && levelExpedition) for (const key of ['EnemyPopulation', 'ComplexResourceData']) delete levelExpedition[key];
    merge(game.level, levelFields);
    game.tier = n.tier;
    for (const layout of n.layouts) {
        const target = game.blocks.LevelLayout?.find((b: {persistentID: number}) => b.persistentID === bindings.layouts[layout.id]?.id);
        if (target) merge(target, encodeNativeFields(layout.fields, bindings));
    }
    for (const zone of project.zones) {
        const binding = bindings.zones[zone.id],
            layout = game.blocks.LevelLayout?.find(block => block.persistentID === bindings.layouts[binding?.layoutId]?.id),
            target = nativeObjects(layout?.Zones).find(candidate => nativeNumber(candidate.LocalIndex) === binding?.index);
        if (target) {
            const fields = encodeNativeFields(zone.nativeFields, bindings);
            if (game.rules) delete fields.EnemySpawningInZone;
            merge(target, fields);
        }
    }
    for (const owner of n.blocks) {
        if (game.rules && owner.id === 'generated:ComplexResourceSet:main' && nativeObject(n.levelFields.Expedition)?.ComplexResourceData !== undefined)
            continue;
        const binding = bindings.blocks[owner.id];
        if (!binding) throw Error(t('authoringMessages.englisherrors.authoringData'));
        let target = game.blocks[owner.type]?.find((b: {persistentID: number}) => b.persistentID === binding.id);
        if (!target) {
            target = {persistentID: binding.id};
            (game.blocks[owner.type] ??= []).push(target);
        }
        const fields = encodeNativeFields(owner.fields, bindings);
        if (
            game.rules &&
            owner.type === 'EnemyGroup' &&
            project.zones.some(zone => zone.enemies.some(budget => owner.id === 'generated:EnemyGroup:' + budget.id))
        )
            for (const key of nativeGeneratedEnemyGroupFields) delete fields[key];
        if (game.rules && owner.id === 'generated:EnemyPopulation:main') delete fields.RoleDatas;
        merge(target, fields);
    }
    for (const {blockId, event} of canvasEvents) {
        const block = game.blocks.WardenObjective?.find(candidate => candidate.persistentID === blockId);
        if (!block) throw Error(t('authoringMessages.englisherrors.authoringData'));
        const events = nativeObjects(block.EventsOnElevatorLand);
        block.EventsOnElevatorLand = events;
        if (!events.some(candidate => candidate.authorId === event.authorId)) events.push(event);
    }
    editAuthoredNativeGame(before, draft => Object.assign(draft, game));
    return game;
}

/** draft 相对视图的作者块身份表。库写入（`createWave` / `adoptHostWave` / `deleteWave` / `ownScan`）就发生在
 *  `edit(draft)` 里：它同时改 draft 的块、draft 的 bindings 和工程的库字段，所以身份表必须取自 draft。
 *  只接受这一种变化：已有键在 draft 里原样保留或连同它的块一起删掉，不许改指向；新增键只允许
 *  `block:<uuid>`，指向 draft 里存在、且还没有别的键指着的同类型块。 */
const authoredBlockKey = /^block:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function draftBlockBindings(view: NativeEditingDocument, draft: NativeEditingDocument): NativeBindings['blocks'] {
    const before = view.bindings.blocks,
        edited = draft.bindings.blocks,
        result: NativeBindings['blocks'] = {};
    for (const [key, binding] of Object.entries(before)) {
        const kept = edited[key];
        if (kept) {
            if (JSON.stringify(kept) !== JSON.stringify(binding))
                throw Error(t('authoringMessages.mapNativeAuthoring.an_authored_block_identity_cannot_c6ec0b'));
            result[key] = clone(kept);
            continue;
        }
        if (draft.blocks[binding.type]?.some(block => block.persistentID === binding.id))
            throw Error(t('authoringMessages.mapNativeAuthoring.an_authored_block_identity_may_2d8f86'));
    }
    for (const [key, binding] of Object.entries(edited)) {
        if (before[key]) continue;
        if (!authoredBlockKey.test(key)) throw Error(t('authoringMessages.mapNativeAuthoring.a_new_authored_block_identity_ef1fcf'));
        if (!draft.blocks[binding.type]?.some(block => block.persistentID === binding.id))
            throw Error(t('authoringMessages.mapNativeAuthoring.a_new_authored_block_identity_fc8acb', {value1: key, value2: key}));
        if (Object.entries(edited).some(([other, row]) => other !== key && row.type === binding.type && row.id === binding.id))
            throw Error(
                t('authoringMessages.mapNativeAuthoring.the_block_already_holds_an_590374', {
                    value1: binding.type,
                    value2: binding.id,
                    value3: binding.type,
                    value4: binding.id
                })
            );
        result[key] = clone(binding);
    }
    return result;
}

/** Commit one revision's temporary AST back into disjoint author-owned fields. */
export function submitNativeEdit(
    project: MapProject,
    view: NativeEditingDocument,
    draft: NativeEditingDocument,
    data: NativeGameData,
    exportOwner?: string
): MapProject {
    validateNativeAuthoring(project);
    const revision = nativeViews.get(view);
    if (!revision || revision.project !== revisionProject(project) || revision.view !== JSON.stringify(view))
        throw Error(t('authoringMessages.mapNativeAuthoring.native_editing_view_is_stale_7b2c68'));
    const next = snapshotMapProject(project),
        game = editAuthoredNativeGame(view, target => {
            for (const key of Reflect.ownKeys(target)) Reflect.deleteProperty(target, key);
            Object.assign(target, clone(draft));
        });
    const texts = nativeTextResources(draft, data, project, draft);
    const textIds = new Set([...texts.keys()].map(literal => Number(literal.split(':')[2].split('@')[0])));
    const decode = (...args: Parameters<typeof decodeNativeFields>) => restoreNativeTextResources(decodeNativeFields(...args), texts) as NativeBlock;
    // These are the branches this edit writes; other immutable project content stays shared.
    next.native = {...next.native, layouts: next.native.layouts.map(layout => ({...layout}))};
    next.zones = next.zones.map(zone => ({...zone}));
    next.rooms = next.rooms.map(room => ({...room}));
    if (next.scanCoverage) next.scanCoverage = next.scanCoverage.map(entry => ({...entry}));
    const bindings: NativeBindings = clone(view.bindings);
    bindings.blocks = draftBlockBindings(view, draft);
    game.bindings = bindings;
    reconcileScanCoverageRows(next, view, game);
    releaseRemovedPlacements(next, view, draft);
    const assign = (value: NativeBlock, owner = 'level') => assignNativeAuthorIds(value, owner, new Set<string>(), exportOwner);
    const previousSelections = new Map<string, {raw: NativeBlock; reference: NativeBlock}>();
    const collect = (raw: JsonValue, decoded: JsonValue | undefined): void => {
        if (Array.isArray(raw)) {
            const decodedRows = Array.isArray(decoded) ? decoded : [];
            raw.forEach((child, index) => collect(child, decodedRows[index]));
            return;
        }
        if (!isNativeBlock(raw)) return;
        const decodedRecord = nativeObject(decoded),
            reference = nativeObject(decodedRecord?.TerminalIndex);
        if (typeof raw.authorId === 'string' && reference?.$ref === 'terminal') previousSelections.set(raw.authorId, {raw, reference});
        for (const [key, child] of Object.entries(raw)) collect(child, decodedRecord?.[key]);
    };
    for (const layout of view.blocks.LevelLayout || []) {
        const owner = Object.entries(view.bindings.layouts).find(([, row]) => row.id === layout.persistentID)?.[0];
        const decoded = decodeNativeFields(layout, 'LevelLayout', view.bindings, owner);
        collect(layout, decoded);
        if (!Array.isArray(layout.Zones) || !isRecord(decoded) || !Array.isArray(decoded.Zones)) continue;
        for (let index = 0; index < layout.Zones.length; index++) {
            const zone = layout.Zones[index],
                decodedZone = decoded.Zones[index];
            if (!isRecord(zone) || !isRecord(decodedZone)) continue;
            const raw = zone.TerminalPuzzleZone,
                reference = isRecord(decodedZone.TerminalPuzzleZone) ? decodedZone.TerminalPuzzleZone.TerminalIndex : undefined;
            if (typeof zone.authorId === 'string' && isRecord(raw) && isRecord(reference) && reference.$ref === 'only-terminal')
                previousSelections.set(zone.authorId + ':alarm', {raw, reference});
        }
    }
    const preserve = (value: unknown): void => {
        if (Array.isArray(value)) {
            for (const child of value) preserve(child);
            return;
        }
        if (!isRecord(value)) return;
        const authorId = typeof value.authorId === 'string' ? value.authorId : '';
        const alarm = previousSelections.get(authorId + ':alarm');
        if (alarm && value.TurnOffAlarmOnTerminal === true && isRecord(value.TerminalPuzzleZone) && jsonEqual(value.TerminalPuzzleZone, alarm.raw))
            value.TerminalPuzzleZone.TerminalIndex = clone(alarm.reference);
        const previous = previousSelections.get(authorId);
        if (previous && ['SeedType', 'LocalIndex', 'TerminalIndex', 'DimensionIndex'].every(key => value[key] === previous.raw[key]))
            value.TerminalIndex = clone(previous.reference);
        for (const child of Object.values(value)) preserve(child);
    };
    preserve(game);
    const terminalOwners: Pick<MapZone, 'id' | 'nativeFields'>[] = [];
    for (const layout of game.blocks.LevelLayout ?? [])
        for (const zone of nativeObjects(layout.Zones)) {
            if (typeof zone.authorId !== 'string') throw Error(t('authoringMessages.englisherrors.authoringData'));
            assign(zone, zone.authorId);
            terminalOwners.push({id: zone.authorId, nativeFields: zone});
        }
    bindNativeTerminals({zones: terminalOwners}, bindings);
    copyEditedReferrers(game, data);
    for (const [type, blocks] of Object.entries(game.blocks))
        for (const block of blocks)
            if (
                !(type === 'Text' && textIds.has(block.persistentID)) &&
                !Object.values(bindings.blocks).some(row => row.type === type && row.id === block.persistentID) &&
                !Object.values(bindings.layouts).some(row => type === 'LevelLayout' && row.id === block.persistentID)
            ) {
                const contexts =
                    type === 'WardenObjective'
                        ? objectiveLayerKeys.flatMap((key, layer) => {
                              if ((layer === 1 && !game.level.SecondaryLayerEnabled) || (layer === 2 && !game.level.ThirdLayerEnabled)) return [];
                              const owner = game.level[key];
                              const references = isRecord(owner)
                                  ? [owner.ObjectiveData, ...(Array.isArray(owner.ChainedObjectiveData) ? owner.ChainedObjectiveData : [])]
                                  : [];
                              return references.some(reference => isRecord(reference) && reference.DataBlockId === block.persistentID)
                                  ? Object.keys(bindings.layouts).filter(id => bindings.layouts[id].layer === layer && bindings.layouts[id].dimension === 0)
                                  : [];
                          })
                        : [];
                if (contexts.length > 1) throw Error(t('authoringMessages.englisherrors.objectiveLayer'));
                const layoutId = contexts[0];
                const owner =
                    exportOwner === undefined ? `block:${crypto.randomUUID()}` : `generated:${type}:${JSON.stringify([exportOwner, block.persistentID])}`;
                bindings.blocks[owner] = {type, id: block.persistentID, ...(layoutId ? {layoutId} : {})};
            }
    const level = clone(game.level);
    layoutKeys.forEach(key => delete level[key]);
    canvasLevelPaths.forEach(path => remove(level, path));
    delete level.DimensionDatas;
    if (isRecord(level.Descriptive)) delete level.Descriptive.PublicName;
    next.native.levelFields = decode(assign(level), 'Rundown', bindings);
    const projectExpedition = nativeObject(project.native.levelFields.Expedition);
    const nextExpedition = nativeObject(next.native.levelFields.Expedition) ?? {};
    next.native.levelFields.Expedition = nextExpedition;
    for (const key of ['EnemyPopulation', 'ComplexResourceData']) {
        if (projectExpedition?.[key] !== undefined) nextExpedition[key] = clone(projectExpedition[key]);
        else delete nextExpedition[key];
    }
    next.native.tier = game.tier;
    for (const layout of next.native.layouts) {
        const binding = bindings.layouts[layout.id];
        const block = binding && game.blocks.LevelLayout?.find(candidate => candidate.persistentID === binding.id);
        if (!block || !Array.isArray(block.Zones)) throw Error(t('authoringMessages.englisherrors.authoringData'));
        const {Zones: _zones, persistentID: _persistentID, ...fields} = clone(block);
        layout.fields = decode(assign(fields, layout.id), 'LevelLayout', bindings, layout.id);
        for (const zone of next.zones.filter(candidate => candidate.layoutId === layout.id)) {
            const zoneBinding = bindings.zones[zone.id];
            const source = block.Zones.find(candidate => isRecord(candidate) && candidate.LocalIndex === zoneBinding?.index);
            if (!isRecord(source)) throw Error(t('authoringMessages.englisherrors.authoringData'));
            const previous = game.rules ? view.blocks.LevelLayout?.find(candidate => candidate.persistentID === block.persistentID)?.Zones : undefined;
            const before = nativeObjects(previous).find(candidate => candidate.LocalIndex === zoneBinding?.index) ?? source;
            const population = saveZoneEnemyPopulation(zone, before, source, !!game.rules);
            const zoneFields = clone(source);
            delete zoneFields.authorId;
            zoneFields.EnemySpawningInZone = population;
            canvasZoneFields.forEach(key => delete zoneFields[key]);
            const puzzle = nativeObject(zoneFields.ProgressionPuzzleToEnter);
            if (puzzle) canvasProgressionPuzzleFields.forEach(key => delete puzzle[key]);
            zone.nativeFields = decode(assign(zoneFields, zone.id), 'LevelLayout', bindings, layout.id, ['Zones', 0]);
        }
    }
    next.native.blocks = [];
    const ownedFields = nativeOwnedFields(view);
    const spawningFields = new Map<string, readonly string[]>();
    for (const enemy of project.native.blocks) {
        if (enemy.type !== 'Enemy') continue;
        for (const attack of nativeObjects(nativeObject(enemy.profile?.blocks['forge.enemySpawning'])?.Attacks)) {
            const group = nativeObject(attack.Group),
                population = nativeObject(attack.Population);
            if (group?.$ref === 'block' && typeof group.id === 'string' && population?.$ref === 'block' && typeof population.id === 'string') {
                spawningFields.set(group.id, [...nativeGeneratedEnemyGroupFields, 'internalEnabled']);
                spawningFields.set(population.id, ['RoleDatas', 'internalEnabled']);
            }
        }
    }
    for (const [id, binding] of Object.entries(bindings.blocks)) {
        if (game.rules && ['generated:EnemyPopulation:main', 'generated:ComplexResourceSet:main'].includes(id)) continue;
        const block = game.blocks[binding.type]?.find(candidate => candidate.persistentID === binding.id);
        if (!block) continue;
        const {persistentID: _persistentID, ...fields} = clone(block);
        const owned = ownedFields.find(owner => owner.type === binding.type && owner.id === binding.id);
        if (owned) {
            for (const path of owned.paths) remove(fields, path);
            delete fields.internalEnabled;
        }
        if (binding.type === 'WardenObjective' && Array.isArray(fields.EventsOnElevatorLand))
            fields.EventsOnElevatorLand = nativeObjects(fields.EventsOnElevatorLand).filter(
                event => typeof event.authorId !== 'string' || !event.authorId.startsWith('canvas:')
            );
        const prior = project.native.blocks.find(candidate => candidate.id === id);
        // Allocated selectors belong to this compilation, never to the saved work.
        // Keep the editor's attack recipe so it can be compiled in another Rundown.
        if (game.rules && prior)
            for (const key of spawningFields.get(id) ?? []) {
                if (prior.fields[key] === undefined) delete fields[key];
                else fields[key] = clone(prior.fields[key]);
            }
        const metadata =
            binding.type === 'Enemy' && prior?.type === 'Enemy'
                ? {
                      ...(prior.behaviors !== undefined ? {behaviors: clone(prior.behaviors)} : {}),
                      ...(prior.profile !== undefined ? {profile: clone(prior.profile)} : {}),
                      ...(prior.audio !== undefined ? {audio: clone(prior.audio)} : {}),
                      ...(prior.animations !== undefined ? {animations: clone(prior.animations)} : {}),
                      ...(prior.models !== undefined ? {models: clone(prior.models)} : {}),
                      ...(prior.enemySource !== undefined ? {enemySource: clone(prior.enemySource)} : {}),
                      ...(prior.spawnRequirements !== undefined ? {spawnRequirements: clone(prior.spawnRequirements)} : {})
                  }
                : {};
        next.native.blocks.push({
            id,
            type: binding.type,
            ...((binding.sourceId ?? prior?.sourceId) ? {sourceId: binding.sourceId ?? prior?.sourceId} : {}),
            ...(binding.layoutId ? {layoutId: binding.layoutId} : {}),
            ...metadata,
            fields: decode(assign(fields, id), binding.type, bindings, binding.layoutId)
        });
    }
    if (game.rules) {
        const projectExpedition = nativeObject(project.native.levelFields.Expedition),
            ref = projectExpedition?.ComplexResourceData,
            reference = nativeObject(ref);
        const owner =
            reference?.$ref === 'block' && typeof reference.id === 'string'
                ? project.native.blocks.find(block => block.id === reference.id && block.type === 'ComplexResourceSet')
                : null;
        const source = owner ? next.native.blocks.find(block => block.id === owner.id)?.fields : revision.resourceBase;
        if (!source) throw Error(t('authoringMessages.englisherrors.authoringData'));
        const resourceId = nativeNumber(nativeObject(game.level.Expedition)?.ComplexResourceData);
        const emitted = resourceId === undefined ? undefined : game.blocks.ComplexResourceSet?.find(block => block.persistentID === resourceId);
        const beforeId = nativeNumber(nativeObject(view.level.Expedition)?.ComplexResourceData);
        const beforeBlock = beforeId === undefined ? undefined : view.blocks.ComplexResourceSet?.find(block => block.persistentID === beforeId);
        if (!emitted || !beforeBlock) throw Error(t('authoringMessages.englisherrors.authoringData'));
        const decoded = decode(emitted, 'ComplexResourceSet', bindings),
            before = decode(beforeBlock, 'ComplexResourceSet', view.bindings),
            fields = clone(source);
        delete fields.persistentID;
        const managed = new Set([
            'persistentID',
            'authorId',
            'internalEnabled',
            'name',
            'ElevatorShafts_1x1',
            'CustomGeomorphs_Exit_1x1',
            'CustomGeomorphs_Objective_1x1'
        ]);
        let changed = false;
        const savedExtension = ref === undefined ? project.native.blocks.find(block => block.id === 'generated:ComplexResourceSet:main')?.fields : null;
        if (savedExtension?.name !== undefined) {
            fields.name = clone(savedExtension.name);
            changed = true;
        }
        for (const [key, value] of Object.entries(savedExtension || {}))
            if (!managed.has(key)) {
                fields[key] = clone(value);
                changed = true;
            }
        for (const key of new Set([...Object.keys(before), ...Object.keys(decoded)]))
            if (!managed.has(key) && JSON.stringify(stripNativeAuthorIds(before[key])) !== JSON.stringify(stripNativeAuthorIds(decoded[key]))) {
                changed = true;
                if (decoded[key] === undefined) delete fields[key];
                else fields[key] = clone(decoded[key]);
            }
        // Prior saved generated resource extensions are absorbed into this one
        // author base, preserving their settings without retaining a second source.
        if (changed) {
            const occurrences = (value: unknown): number =>
                Array.isArray(value)
                    ? value.reduce((sum, child) => sum + occurrences(child), 0)
                    : isRecord(value)
                      ? Number(value.$ref === 'block' && value.id === owner?.id) +
                        Object.values(value).reduce<number>((sum, child) => sum + occurrences(child), 0)
                      : 0;
            const exclusive = owner && occurrences([project.native, ...project.zones.map(zone => zone.nativeFields)]) === 1;
            const id = exclusive
                ? owner.id
                : `resource-base:${exportOwner === undefined ? crypto.randomUUID() : JSON.stringify([exportOwner, owner?.id ?? 'native'])}`;
            const previous = next.native.blocks.find(block => block.id === id);
            if (previous) previous.fields = fields;
            else next.native.blocks.push({id, type: 'ComplexResourceSet', fields: copyNativeAuthoredValue(fields, exportOwner === undefined ? undefined : id)});
            const nextExpedition = nativeObject(next.native.levelFields.Expedition) ?? {};
            next.native.levelFields.Expedition = nextExpedition;
            nextExpedition.ComplexResourceData = {$ref: 'block', id};
        }
    }
    validateNativeAuthoring(next);
    return next;
}
