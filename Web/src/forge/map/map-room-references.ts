import {roomRecordPrefab} from '../room/blank-room-recipe.ts';
import type {ResourceReference} from '../resource-contracts.ts';
import {workOriginSchema} from '../published-project-identity.ts';
import {requireResource, sameResourceContent, validateResourceReference} from '../resource-schema.ts';
import {
    isNativeRoomPortal,
    linkStoredRoomArchive,
    roomIdentity,
    validateRoomArchiveShape,
    writeRoomArchiveValue,
    type NativeRoomPortal,
    type RoomDefinitionRecord,
    type RoomLibraryArchive,
    type StoreRoomArchive
} from '../room/room-library-model.ts';
import {connectorGeometry, portableRoomArchive, structuralRoomProjection} from '../room/room-library-sources.ts';
import type {MapProject, MapRoom, MapRoomPart, MaterializedMapRoom} from './map-types.ts';
import type {MapRundown} from './map-document.ts';
import {assertForgeJson, cloneForgeSnapshot, freezeForgeJson, isImmutableForgeJson, isRecord, isFiniteNumber, deepCopyForgeJson} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {completeRoomPartBindings, partIdentityPattern, roomPartBindings, sparseRoomPartBindings} from '../room/room-resolution.ts';

// 房间实例只带自身尺寸与部件身份，没有落点、朝向或连接口。
export interface MapRoomBindings {
    parts: Record<string, string>;
}
type MapRoomPartPatch = Partial<Omit<MapRoomPart, 'id'>>;
type CollectionOverride = {changed: Record<string, MapRoomPartPatch>; removed: string[]; added: MapRoomPart[]};
export interface MapRoomOverrides {
    size?: number[];
    items?: CollectionOverride;
}
export interface StoredMapRoom {
    id: string;
    name: string;
    zoneId: string;
    tags: string[];
    enemySpawns: MapRoom['enemySpawns'];
    fixedItems?: MapRoom['fixedItems'];
    respawnSacks?: MapRoom['respawnSacks'];
    dimensionLandings?: MapRoom['dimensionLandings'];
    tile?: MapRoom['tile'];
    connection?: MapRoom['connection'];
    reference: ResourceReference;
    bindings?: MapRoomBindings;
    origin?: MapRoom['origin'];
    overrides: MapRoomOverrides;
}
type MapRoomInstance = MapRoom | StoredMapRoom;
type MapRoomSeed = Pick<MapRoom, 'id' | 'name' | 'zoneId'> & Partial<Omit<MapRoom, 'id' | 'name' | 'zoneId'>>;
const copy = cloneForgeSnapshot;
type AssertFields = (value: unknown, allowed: readonly string[], label: string) => asserts value is Record<string, unknown>;
const fields: AssertFields = (value, allowed, label) =>
    requireResource(isRecord(value) && Object.keys(value).every(key => allowed.includes(key)), 'Unknown or invalid ' + label);
const same = (a: unknown, b: unknown): boolean => {
    if (a === undefined || b === undefined) return a === b;
    if (a === b && isImmutableForgeJson(a)) return true;
    return sameResourceContent(a, b);
};
const groups = ['expeditions'] as const;
const validatedBindings = new WeakSet<MapRoomBindings>();

/** Keep editor fields independently mutable without duplicating locked room definitions
 * for every level/compile. Only archives validated and deeply frozen by the JSON gate
 * share content; mutable caller archives are still isolated. Preserve property order. */
export function snapshotMapProject<T extends MapProject>(project: T): T {
    return {...cloneForgeSnapshot(project)};
}

export function validateMapRoomReference(room: MapRoomInstance): void {
    if (room.origin !== undefined) workOriginSchema.parse(room.origin);
    const reference = room.reference;
    requireResource(reference, 'Missing room reference');
    validateResourceReference(reference);
    // 没写绑定的实例用默认零件身份（`roomPartBindings`），定义可用时才算得出。
    const identityBindings = room.bindings;
    if (identityBindings !== undefined) {
        fields(identityBindings, ['parts'], 'room identity bindings');
        const bindings = identityBindings.parts;
        requireResource(isRecord(bindings), 'Missing room identity bindings');
        if (!validatedBindings.has(identityBindings)) {
            const ids = new Set<string>();
            for (const [local, id] of Object.entries(bindings)) {
                requireResource(
                    local.length > 0 && local.length <= 512 && typeof id === 'string' && partIdentityPattern.test(id) && !ids.has(id),
                    'Invalid or duplicate room binding'
                );
                ids.add(id);
            }
            if (isImmutableForgeJson(identityBindings)) validatedBindings.add(identityBindings);
        }
    }
    if (room.overrides !== undefined) validateMapRoomOverrides(room.overrides);
} /** 覆盖只有在定义可用时才能按部件核对，这里先核对存档形状本身。 */
function validateMapRoomOverrides(overrides: unknown): asserts overrides is MapRoomOverrides {
    fields(overrides, ['size', 'items'], 'room overrides');
    if (overrides.size !== undefined)
        requireResource(
            Array.isArray(overrides.size) && overrides.size.length === 3 && overrides.size.every(value => isFiniteNumber(value)),
            'Invalid room size override'
        );
    if (overrides.items === undefined) return;
    const items = overrides.items;
    fields(items, ['changed', 'removed', 'added'], 'room collection override');
    requireResource(
        isRecord(items.changed) &&
            Array.isArray(items.removed) &&
            items.removed.every(id => typeof id === 'string' && partIdentityPattern.test(id)) &&
            Array.isArray(items.added) &&
            items.added.every(row => isRecord(row) && typeof row.id === 'string' && partIdentityPattern.test(row.id)) &&
            new Set(items.removed).size === items.removed.length,
        'Invalid room instance collection override'
    );
    for (const [id, patch] of Object.entries(items.changed)) {
        requireResource(partIdentityPattern.test(id), 'Invalid room part override identity');
        fields(patch, ['assetId', 'position', 'rotation', 'scale', 'geometryTransform', 'dependency'], 'room part override');
    }
}
function definition(archive: RoomLibraryArchive, reference: ResourceReference): RoomDefinitionRecord {
    const record = archive.rooms.find(row => roomIdentity(row.reference) === roomIdentity(reference));
    requireResource(record, 'Room revision is missing from the project archive: ' + roomIdentity(reference));
    return record;
}
/** A locked definition's parts, every part resource resolved in the archive (one projection per definition and read). */
function projectDefinition(record: RoomDefinitionRecord, archive: RoomLibraryArchive) {
    const resources = new Map(archive.resources.map(row => [roomIdentity(row.resource.reference), row.resource]));
    for (const row of archive.rooms) resources.set(roomIdentity(row.reference), row.resource);
    return structuralRoomProjection(record, resourceReference => {
        const resource = resources.get(roomIdentity(resourceReference));
        requireResource(resource, 'Missing locked room dependency: ' + roomIdentity(resourceReference));
        return resource;
    });
}
/** The instance identities of a definition's parts: the bindings must name exactly those parts. */
function boundPartIds(bindingParts: Record<string, string>, partIds: readonly string[]): string[] {
    requireResource(Object.keys(bindingParts).length === partIds.length, 'Room identity mapping does not match its locked definition');
    return partIds.map(part => {
        const id = bindingParts[part];
        requireResource(id, 'Missing local room identity: ' + part);
        return id;
    });
}
const partOverrideFields = ['assetId', 'position', 'rotation', 'scale', 'geometryTransform', 'dependency'];
/** An instance's part override against the parts its definition gives it (`ids`, the bound identities): removed and
 *  changed parts must exist, added ones must not, and a changed or added part's model must be one the archive knows. */
function checkCollection(
    ids: Set<string>,
    override: CollectionOverride | undefined,
    allowed: readonly string[],
    knownModel?: (assetId: string) => boolean
): void {
    if (!override) return;
    validateMapRoomOverrides({items: override});
    for (const id of override.removed) requireResource(ids.has(id), 'Removed room part is missing from definition');
    requireResource(new Set(override.removed).size === override.removed.length, 'Duplicate removed room part');
    fields(override.changed, [...ids], 'changed room parts');
    for (const [id, patch] of Object.entries(override.changed)) {
        requireResource(!override.removed.includes(id), 'Removed room part has a conflicting override');
        fields(patch, allowed, 'room part override');
    }
    for (const row of override.added) {
        requireResource(!ids.has(row.id), 'Added room part already belongs to definition');
        ids.add(row.id);
    }
    if (knownModel)
        for (const row of [...Object.values(override.changed), ...override.added])
            requireResource(
                row.assetId === undefined || (typeof row.assetId === 'string' && knownModel(row.assetId)),
                'Room part override uses a model the room library does not hold: ' + String(row.assetId)
            );
}
/** Every check materializing a stored room instance makes, in the same order, without building its parts: the publication
 *  check reads definitions once and each instance by reference, bindings and override keys. `partIds` gives a definition's
 *  part identities (projected once per definition by the caller); `knownModel` admits the models overrides may bring in. */
export function checkStoredRoomInstance(
    room: MapRoomInstance,
    archive: RoomLibraryArchive,
    partIds: (record: RoomDefinitionRecord) => readonly string[],
    knownModel: (assetId: string) => boolean
): void {
    // An instance that already carries its parts is checked by the document schema, as materialization leaves it alone.
    if (isRecord(room) && Array.isArray(room.items)) return;
    requireResource(room.reference, 'Room reference is missing');
    const overrides = room.overrides ?? {};
    validateMapRoomOverrides(overrides);
    const record = definition(archive, room.reference),
        bindings = completeRoomPartBindings(room.id, record, room.bindings);
    assertForgeJson(bindings, 'immutable snapshot');
    validateMapRoomReference({...room, bindings});
    checkCollection(new Set(boundPartIds(bindings.parts, partIds(record))), overrides.items, partOverrideFields, knownModel);
}
/** A definition's parts (definition-local identities), every part resource resolved in the archive. */
export const definitionParts = (record: RoomDefinitionRecord, archive: RoomLibraryArchive): MapRoomPart[] => projectDefinition(record, archive).items;
interface MaterializedRoomBase {
    size: number[];
    items: MapRoomPart[];
    sourcePrefab?: string;
    sourceArea?: MapRoom['sourceArea'];
}
const roomBases = new WeakMap<RoomLibraryArchive, WeakMap<MapRoomBindings, {reference: string; base: MaterializedRoomBase}>>();
function baseRoom(room: MapRoomInstance, archive: RoomLibraryArchive, referenceValidated = false): MaterializedRoomBase {
    if (!referenceValidated) validateMapRoomReference(room);
    const reference = room.reference,
        identityBindings = room.bindings;
    requireResource(reference && identityBindings, 'Room reference identity is incomplete');
    const bindingParts = identityBindings.parts;
    const reusable = isImmutableForgeJson(archive) && isImmutableForgeJson(identityBindings),
        key = roomIdentity(reference);
    const cached = reusable ? roomBases.get(archive)?.get(identityBindings) : undefined;
    if (cached?.reference === key) return cached.base;
    const record = definition(archive, reference),
        base = projectDefinition(record, archive);
    const checkBindings = (values: MapRoomPart[]): MapRoomPart[] => {
        // structuralRoomProjection just allocated every part and its transform arrays for this read.
        // Relabel that owned projection, without copying each part a second time.
        const ids = boundPartIds(
            bindingParts,
            values.map(value => value.id)
        );
        values.forEach((value, index) => {
            value.id = ids[index]!;
        });
        return values;
    };
    // 作者版本带着它锁定的原版来源（`verifyRoomArchive` 核对过与父版本一致），游戏按这条 prefab 生成它；
    // 与 `room-resolution.ts` 的 `factsFromRecord` 读同一个字段。
    const items = checkBindings(base.items),
        native = record.document.native;
    const result = freezeForgeJson({
        size: copy(base.size),
        items,
        ...(record.document.build ? {connectors: copy(record.document.connectors), build: copy(record.document.build)} : {}),
        ...(roomRecordPrefab(record) ? {sourcePrefab: roomRecordPrefab(record)} : {}),
        ...(native?.sourceArea ? {sourceArea: copy(native.sourceArea)} : {})
    });
    if (reusable) {
        let bases = roomBases.get(archive);
        if (!bases) {
            bases = new WeakMap();
            roomBases.set(archive, bases);
        }
        bases.set(identityBindings, {reference: key, base: result});
    }
    return result;
}
function collectionDifference(current: MapRoomPart[], base: MapRoomPart[]): CollectionOverride | undefined {
    if (current === base && isImmutableForgeJson(current)) return undefined;
    const original = new Map(base.map(row => [row.id, row])),
        currentIds = new Set(current.map(row => row.id));
    const changed: Record<string, MapRoomPartPatch> = {},
        added: MapRoomPart[] = [];
    for (const row of current) {
        const source = original.get(row.id);
        if (!source) {
            added.push(copy(row));
            continue;
        }
        if (row === source && isImmutableForgeJson(row)) continue;
        // Compare only authored fields. Optional undefined values keep the per-field rule rather
        // than attempting and swallowing a failed validation of the complete row.
        const patch: MapRoomPartPatch = Object.fromEntries(Object.entries(row).filter(([key, value]) => key !== 'id' && !same(value, source[key])));
        for (const key of Object.keys(source)) requireResource(key in row, 'Required room instance field was removed: ' + key);
        if (Object.keys(patch).length) changed[row.id] = patch;
    }
    const removed = base.filter(row => !currentIds.has(row.id)).map(row => row.id);
    return added.length || removed.length || Object.keys(changed).length ? {changed, removed, added} : undefined;
}
function applyCollection(base: MapRoomPart[], override: CollectionOverride | undefined, allowed: readonly string[]): MapRoomPart[] {
    if (!override) return base;
    checkCollection(new Set(base.map(row => row.id)), override, allowed);
    const retained = base
        .filter(row => !override.removed.includes(row.id))
        .map(row => (override.changed[row.id] ? Object.assign({...row}, copy(override.changed[row.id])) : row));
    return [...retained, ...copy(override.added)];
}
export function materializeMapRoom(room: MapRoomInstance, archive: RoomLibraryArchive): MaterializedMapRoom {
    requireResource(isRecord(room), 'Stored room instance is invalid');
    if (roomPartsLoaded(room) && Array.isArray(room.size)) return room;
    requireResource(room.reference, 'Room reference is missing');
    fields(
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
        'stored room instance'
    );
    const overrides = room.overrides ?? {};
    validateMapRoomOverrides(overrides);
    const {overrides: _overrides, ...identity} = room;
    const snapshot = copy(identity);
    snapshot.bindings = freezeForgeJson(completeRoomPartBindings(room.id, definition(archive, room.reference), snapshot.bindings));
    const base = baseRoom({...room, bindings: snapshot.bindings}, archive);
    return {
        ...snapshot,
        ...base,
        ...(overrides.size ? {size: copy(overrides.size)} : {}),
        items: applyCollection(base.items, overrides.items, partOverrideFields)
    };
}
/** 部件是否已经解码：存档里的房间只有引用，实例带部件清单才算物化。 */
export function roomPartsLoaded(room: unknown): room is MaterializedMapRoom {
    return isRecord(room) && Array.isArray(room.items);
}
/** 编辑会话里的档案是一份逐步填起来的缓存：一间房第一次要部件时才解码，在那之前它的定义
 *  本来就不在档案里。只有引用的实例是合法状态（落盘时原样写回），所以读成运行态时只展开
 *  手里真有定义的那几间，其余的继续做引用——把这当成错误会把一份正常的文档变成读不回来的文档。 */
function materializable(room: unknown, archive: RoomLibraryArchive): boolean {
    if (!isRecord(room) || roomPartsLoaded(room)) return false;
    const reference = room.reference;
    if (!isRecord(reference) || typeof reference.id !== 'string' || typeof reference.revision !== 'string') return false;
    const key = roomIdentity({id: reference.id, revision: reference.revision});
    return archive.rooms.some(row => roomIdentity(row.reference) === key);
}
const sparseBindings = new WeakMap<MapRoomBindings, {roomId: string; value: MapRoomBindings | undefined}>();
/** 文件里只写不同于默认零件身份的那几条绑定（`sparseRoomPartBindings`），读时补回。 */
function storedBindings(room: MapRoom): MapRoomBindings | undefined {
    const bindings = room.bindings;
    if (!bindings) return undefined;
    const cached = sparseBindings.get(bindings);
    if (cached?.roomId === room.id) return cached.value && copy(cached.value);
    const value = sparseRoomPartBindings(room.id, bindings);
    if (isImmutableForgeJson(bindings)) sparseBindings.set(bindings, {roomId: room.id, value});
    return value && copy(value);
}
export function persistMapRoom(room: MapRoom, archive?: RoomLibraryArchive): StoredMapRoom {
    requireResource(room.reference, 'Inline room definitions are unsupported. Choose a room from the Room Library; the original document is unchanged.');
    validateMapRoomReference(room);
    // 部件未解码的引用实例原样落盘：尺寸与来源身份是打开时解析出的元数据，不是存档字段。
    let overrides = copy(room.overrides ?? {});
    if (roomPartsLoaded(room)) {
        requireResource(archive, 'Map room archive is missing');
        // This synchronous writer has just checked room. Reuse that check only when materialization
        // returned the exact same value; a newly materialized value still crosses the full gate.
        const resolved = materializeMapRoom(room, archive),
            base = baseRoom(resolved, archive, resolved === room);
        overrides = {};
        if (!same(resolved.size, base.size)) overrides.size = copy(resolved.size);
        const items = collectionDifference(resolved.items, base.items);
        if (items) overrides.items = items;
        requireResource(
            resolved.sourcePrefab === base.sourcePrefab && same(resolved.sourceArea ?? null, base.sourceArea ?? null),
            'A map instance cannot replace the source identity of its room definition'
        );
    }
    const bindings = storedBindings(room);
    return {
        id: room.id,
        name: room.name,
        zoneId: room.zoneId,
        tags: copy(room.tags),
        enemySpawns: copy(room.enemySpawns),
        ...(room.fixedItems ? {fixedItems: copy(room.fixedItems)} : {}),
        ...(room.respawnSacks ? {respawnSacks: copy(room.respawnSacks)} : {}),
        ...(room.dimensionLandings ? {dimensionLandings: copy(room.dimensionLandings)} : {}),
        ...(room.tile ? {tile: copy(room.tile)} : {}),
        ...(room.connection ? {connection: copy(room.connection)} : {}),
        reference: copy(room.reference),
        ...(bindings ? {bindings} : {}),
        ...(room.origin ? {origin: copy(room.origin)} : {}),
        overrides
    };
}
// 结构共享下，未改动的档案与房间引用在多次校验之间保持同一个对象身份：按引用缓存档案形状校验与
// 房间物化结果，免得同一份没变的房间档案、同一个没变的房间引用在每次编辑触发的校验里被重新算一遍。
const validatedArchiveShapes = new WeakSet<RoomLibraryArchive>();
function ensureRoomArchiveShapeValidated(archive: RoomLibraryArchive): void {
    if (validatedArchiveShapes.has(archive)) return;
    validateRoomArchiveShape(archive);
    validatedArchiveShapes.add(archive);
}
const materializedRoomCache = new WeakMap<object, {archive: RoomLibraryArchive; room: MapRoom}>();
function cachedMaterializeMapRoom(room: MapRoomInstance, archive: RoomLibraryArchive): MapRoom {
    const cached = materializedRoomCache.get(room as object);
    if (cached && cached.archive === archive) return cached.room;
    const result = materializeMapRoom(room, archive);
    materializedRoomCache.set(room as object, {archive, room: result});
    return result;
}
/** 一组 Rundown 条目（远征或模板）里，把还只是引用的房间换成物化结果；没有房间需要换时原样返回同一个
 *  数组引用，好让上一层据此判断要不要往上克隆。 */
// 不可变的关卡对同一份档案只展开一次，展开结果也冻结：没改动的关卡在下一次校验里还是同一个对象，按身份命中校验缓存。
const projectedProjects = new WeakMap<object, {archive: RoomLibraryArchive; project: MapProject}>();
function withMaterializedRooms<Entry extends {project: MapProject}>(entries: readonly Entry[], archive: RoomLibraryArchive): readonly Entry[] {
    let next: Entry[] | undefined;
    entries.forEach((entry, entryIndex) => {
        const source = entry.project,
            immutable = isImmutableForgeJson(source),
            known = immutable ? projectedProjects.get(source) : undefined;
        let project = known?.archive === archive ? known.project : undefined;
        if (!project) {
            const rooms = source.rooms;
            let nextRooms: MapRoom[] | undefined;
            rooms.forEach((room, roomIndex) => {
                if (!materializable(room, archive)) return;
                nextRooms ??= [...rooms];
                nextRooms[roomIndex] = cachedMaterializeMapRoom(room, archive);
            });
            project = nextRooms ? {...source, rooms: nextRooms} : source;
            if (immutable && project !== source) {
                project = freezeForgeJson(cloneForgeSnapshot(project));
                projectedProjects.set(source, {archive, project});
            }
        }
        if (project === source) return;
        next ??= [...entries];
        next[entryIndex] = {...entry, project};
    });
    return next ?? entries;
}
export function projectRundownRooms(rundown: MapRundown): MapRundown {
    if (rundown?.roomLibrary !== undefined) ensureRoomArchiveShapeValidated(rundown.roomLibrary);
    // 没有档案时实例保持引用形状：存档里的 Rundown 就是这样，定义由按引用解析给出。
    if (!rundown?.roomLibrary) return rundown;
    const archive = rundown.roomLibrary;
    const expeditions = withMaterializedRooms(rundown.expeditions, archive);
    // 没有房间需要展开时原样返回同一个文档：调用方（校验的每一步）接着按引用共享，不再整份复制。
    if (expeditions === rundown.expeditions) return rundown;
    return {...rundown, expeditions: expeditions as MapRundown['expeditions']};
}
/** 作品文件里的房间实例只存引用；作者房间的定义在文件自带的房间清单（`roomLibrary`，存档行写法）里，原版房间只存身份。
 *  清单只在文件这一层：Rundown 的每一关不再各带一份。 */
export function assertStoredRoomDocument(value: unknown): void {
    requireResource(isRecord(value), 'Stored room document is invalid');
    requireResource(
        value.roomLibrary === undefined || (isRecord(value.roomLibrary) && value.roomLibrary.format === 'gtfo-forge-room-library'),
        'Stored room library is invalid'
    );
    const projects: unknown[] = [];
    if (value.format === 'infini-gtfo-rundown') {
        for (const group of groups) {
            const entries = value[group];
            requireResource(Array.isArray(entries), 'Stored rundown group is invalid');
            for (const entry of entries) {
                requireResource(isRecord(entry) && isRecord(entry.project), 'Stored rundown entry is invalid');
                requireResource(entry.project.roomLibrary === undefined, 'Stored map projects cannot embed room libraries');
                projects.push(entry.project);
            }
        }
    } else projects.push(value);
    for (const project of projects) {
        requireResource(isRecord(project) && Array.isArray(project.rooms), 'Stored map rooms are invalid');
        for (const room of project.rooms)
            requireResource(
                isRecord(room) && room.reference !== undefined && 'overrides' in room && !('items' in room) && !('size' in room),
                'Unsupported inline room document. Its original data has not been changed.'
            );
    }
}
const storedLibraries = new WeakMap<RoomLibraryArchive, Map<string, StoreRoomArchive>>();
/** 随作品带走的房间：作者自建房（去重）。原版房间只留引用，从原版目录解析，不进作品自带的房间清单。 */
export function authoredRoomReferences(rooms: Iterable<MapRoom>): ResourceReference[] {
    const references = new Map<string, ResourceReference>();
    for (const room of rooms) if (room.reference?.id.startsWith('forge.room:')) references.set(roomIdentity(room.reference), room.reference);
    return [...references.values()];
}
/** 文件自带的房间清单：引用到的作者房间连同它们的零件闭包，没有就不写。同一份不可变档案、同一批引用只写一次（每次保存都会走到这里）。 */
function storedRoomLibrary(archive: RoomLibraryArchive, rooms: readonly MapRoom[]): StoreRoomArchive | undefined {
    const references = authoredRoomReferences(rooms);
    if (!references.length) return undefined;
    const key = references.map(roomIdentity).sort().join('\n'),
        reusable = isImmutableForgeJson(archive),
        known = reusable ? storedLibraries.get(archive)?.get(key) : undefined;
    if (known) return known;
    for (const reference of references)
        requireResource(
            archive.rooms.some(row => roomIdentity(row.reference) === roomIdentity(reference)),
            t('contentPack.roomSource.localMissing')
        );
    const closure = freezeForgeJson({...portableRoomArchive(archive, references), heads: []}),
        stored = freezeForgeJson(writeRoomArchiveValue(closure));
    linkStoredRoomArchive(stored, closure);
    storedLibraries.set(closure, new Map([[key, stored]]));
    if (reusable) {
        let rows = storedLibraries.get(archive);
        if (!rows) {
            rows = new Map();
            storedLibraries.set(archive, rows);
        }
        rows.set(key, stored);
    }
    return stored;
}
function isStoredRoomReference(room: unknown): boolean {
    return isRecord(room) && !('items' in room) && !('size' in room);
}
export function persistRundownRooms(rundown: MapRundown) {
    const {roomLibrary, ...result} = rundown;
    if (!roomLibrary)
        requireResource(
            groups.every(group => result[group].every(entry => entry.project.rooms.every(isStoredRoomReference))),
            'Rundown room archive is missing'
        );
    const persistEntry = <T extends {project: MapProject}>(entry: T) => {
        requireResource(!entry.project.roomLibrary, 'Nested room archives must be promoted to the rundown boundary');
        return {...entry, project: persistMapProject(entry.project, roomLibrary)};
    };
    return {...result, expeditions: result.expeditions.map(persistEntry)};
}
/** 一个 Rundown 写成文件：引用加上自带的房间清单（存档行写法，读进来时由 withDecodedRoomLibrary 换回内存写法）。 */
export function persistRundownDocument(rundown: MapRundown) {
    const library =
        rundown.roomLibrary &&
        storedRoomLibrary(
            rundown.roomLibrary,
            groups.flatMap(group => rundown[group].flatMap(entry => entry.project.rooms))
        );
    return {...persistRundownRooms(rundown), ...(library ? {roomLibrary: library as unknown as RoomLibraryArchive} : {})};
}
export function projectMapRooms(project: MapProject): MapProject {
    const archive = project.roomLibrary;
    if (archive !== undefined) ensureRoomArchiveShapeValidated(archive);
    if (!archive || !project.rooms.some(room => materializable(room, archive))) return project;
    return {...project, rooms: project.rooms.map(room => (materializable(room, archive) ? cachedMaterializeMapRoom(room, archive) : room))};
}
/** 第二个参数是解析这份工程引用的房间档案；返回值不含档案本身，也不替调用方展开房间：
 *  已解码的实例按定义重算覆盖，仍只有引用的实例原样落盘。要写成文件用 `persistMapDocument`。 */
export function persistMapProject(project: MapProject, archive: RoomLibraryArchive | undefined = project.roomLibrary) {
    const {roomLibrary, ...rest} = project;
    if (!rest.rooms.length) return {...copy(rest), rooms: []};
    if (!archive) requireResource(rest.rooms.every(isStoredRoomReference), 'Map room archive is missing');
    // persistMapRoom already produces independent stored rooms. Copying them into rest first
    // copies every materialized part only to discard it. Keep an empty placeholder in the same
    // property position so serialized document field order is unchanged too.
    return {...copy({...rest, rooms: []}), rooms: rest.rooms.map(room => persistMapRoom(room, archive))};
}
/** 一张地图写成文件：引用加上自带的房间清单。 */
export function persistMapDocument(project: MapProject, archive: RoomLibraryArchive | undefined = project.roomLibrary) {
    const stored = persistMapProject(project, archive),
        library = archive && storedRoomLibrary(archive, project.rooms);
    return {...stored, ...(library ? {roomLibrary: library as unknown as RoomLibraryArchive} : {})};
}
/** 房间文档必须带原版来源或零件清单，否则游戏没有可建的内容。房间实例在地图里改了零件或尺寸进不了游戏，明确拒绝：
 *  零件只在房间工坊里改（原版房间先复制成零件清单房间）。 */
export function assertNativeRoomExport(rundown: MapRundown) {
    requireResource(rundown.roomLibrary, 'Rundown room archive is missing');
    for (const entry of rundown.expeditions || [])
        for (const room of entry.project.rooms || []) {
            if (!room.reference) continue;
            const record = definition(rundown.roomLibrary, room.reference),
                stored = persistMapRoom(room, rundown.roomLibrary);
            requireResource(record.document.native || record.document.build, t('mapPackageUi.roomAuthored', {room: room.name}));
            requireResource(!stored.overrides.size && !stored.overrides.items, t('mapPackageUi.roomGeometryChanged', {room: room.name}));
        }
}
export function linkMapRoom(room: MapRoomSeed, record: RoomDefinitionRecord, archive: RoomLibraryArchive, bindings?: MapRoomBindings): MapRoom {
    const identity = {
        ...room,
        id: room.id,
        name: room.name,
        zoneId: room.zoneId,
        size: copy(room.size ?? record.document.size),
        tags: copy(room.tags ?? []),
        items: room.items ?? [],
        ...(room.tile ? {tile: copy(room.tile)} : {}),
        ...(room.connection ? {connection: copy(room.connection)} : {}),
        enemySpawns: copy(room.enemySpawns ?? []),
        ...(room.fixedItems ? {fixedItems: copy(room.fixedItems)} : {}),
        reference: copy(record.reference),
        bindings: freezeForgeJson(copy(bindings ?? roomPartBindings(room.id, record, (_part, index) => room.items?.[index]?.id || undefined)))
    };
    return {...identity, ...baseRoom(identity, archive)};
}
/** 门口位置只在房间文档或发布数据里，工程不保存它；两种表示都换到预览空间（发布空间）：
    `portals` 已是发布数据，房间文档的 `connectors` 是它的 x 镜像，`side/offset/inset` 不变。 */
export interface MapRoomConnector extends NativeRoomPortal {
    kind?: string | null;
}
const connectorValue = (value: unknown): MapRoomConnector | null => {
    if (!isRecord(value) || !isNativeRoomPortal(value)) return null;
    const kind = typeof value.kind === 'string' ? value.kind : null;
    return {...value, name: value.name ?? value.id, kind, ...(value.sealOrigin !== undefined ? {sealOrigin: deepCopyForgeJson(value.sealOrigin)} : {})};
};
export function roomConnectors(room: unknown) {
    if (!isRecord(room)) return [];
    const values = room.size;
    const size: [number, number, number] =
        Array.isArray(values) && values.length === 3 && values.every(value => isFiniteNumber(value)) ? [values[0], values[1], values[2]] : [0, 0, 0];
    const raw = Array.isArray(room.portals) ? room.portals : Array.isArray(room.connectors) ? room.connectors : [];
    const portals = raw.map(connectorValue).filter((portal): portal is MapRoomConnector => portal !== null);
    return portals.map(portal => ({...portal, name: portal.name ?? portal.id, kind: portal.kind ?? null, ...connectorGeometry(portal, size, 'published')}));
}
export function referencedRooms(rundown: MapRundown): ResourceReference[] {
    const refs = new Map<string, ResourceReference>();
    for (const group of groups)
        for (const entry of rundown[group] || [])
            for (const room of entry.project?.rooms || []) if (room.reference) refs.set(roomIdentity(room.reference), room.reference);
    return [...refs.values()];
}
